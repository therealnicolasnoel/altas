// France: SIRENE / RNE facts by SIREN (recherche-entreprises.api.gouv.fr, about 7 requests a second).
// Remembered for 60 days in scripts/data/enrich/sirene.json, so an interrupted run resumes. No directors are stored.
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { ROOT } from "../enrich/lib.mjs";
import { UA, sleep } from "./util.mjs";

const FILE = resolve(ROOT, "scripts/data/enrich/sirene.json");
export async function sirene(ids, { fetchMissing = true } = {}) {
  let seen = {}; try { seen = JSON.parse(await readFile(FILE, "utf8")); } catch { /* first run */ }
  if (!fetchMissing) return seen;
  const todo = [...new Set(ids)].filter((id) => !(Date.now() - (seen[id]?.at ?? 0) < 60 * 864e5)), t0 = Date.now();
  let done = 0, fails = 0;
  await Promise.all([0, 1, 2, 3].map(async () => {
    while (todo.length && fails < 40) {
      const id = todo.shift();
      const r = await fetch(`https://recherche-entreprises.api.gouv.fr/search?q=${id}`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20000) }).catch(() => null);
      if (!r?.ok) { fails++; todo.push(id); await sleep(3000); continue; }
      fails = 0;
      const x = (await r.json()).results?.find((e) => e.siren === id);
      seen[id] = x ? { at: Date.now(), name: x.nom_raison_sociale ?? x.nom_complet, state: x.etat_administratif, date: x.date_fermeture ?? x.siege?.date_fermeture ?? null, created: x.date_creation ?? null, naf: x.activite_principale ?? null, staff: x.tranche_effectif_salarie ?? null } : { at: Date.now(), none: true };
      if (++done % 500 === 0) { await writeFile(FILE, JSON.stringify(seen)); console.log(`  sirene: ${done} checked, about ${Math.ceil(((Date.now() - t0) / done) * todo.length / 60000)} min left`); }
      await sleep(380);
    }
  }));
  await writeFile(FILE, JSON.stringify(seen));
  if (todo.length) console.warn(`  ! sirene: stopped with ${todo.length} left (the next run continues)`);
  return seen;
}
