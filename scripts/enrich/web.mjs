// Web traction, keyless:
//  - Tranco top-1M list (research-grade domain popularity ranking, refreshed daily): rank of the company domain.
//  - Wayback Machine CDX: first and latest archived capture of the website (age of the web presence).
import AdmZip from "adm-zip";
import { cache, registrable, sleep } from "./lib.mjs";
import { UA } from "../lib/util.mjs";

export async function tranco(startups) {
  const r = await fetch("https://tranco-list.eu/top-1m.csv.zip", { headers: { "User-Agent": UA } });
  if (!r.ok) throw new Error(`Tranco ${r.status}`);
  const zip = new AdmZip(Buffer.from(await r.arrayBuffer()));
  const rank = new Map();
  for (const line of zip.getEntries()[0].getData().toString("utf8").split("\n")) {
    const [n, d] = line.trim().split(",");
    if (d) rank.set(d, Number(n));
  }
  // A domain shared by several companies is not anyone's own site.
  const uses = new Map();
  for (const s of startups) { const d = registrable(s.website); if (d) uses.set(d, (uses.get(d) ?? 0) + 1); }
  const out = new Map();
  for (const s of startups) {
    const d = registrable(s.website);
    if (d && uses.get(d) > 1) continue;
    const n = d && (rank.get(d) ?? rank.get(`www.${d}`));
    if (n) out.set(s.id, { rank: n, domain: d });
  }
  return out;
}

// The Wayback CDX API rate-limits hard: one request at a time, ~1.5 s apart, pause on 429,
// and at most WAYBACK_MAX lookups per run (the cache fills in over successive runs).
export async function wayback(startups) {
  const c = await cache("wayback");
  const max = Number(process.env.WAYBACK_MAX ?? 800);
  const todo = startups.filter((s) => registrable(s.website) && !c.fresh(s.id, 180)).slice(0, max);
  console.log(`  ${todo.length} domains this run (max ${max})`);
  let pause = 0;
  for (const [i, s] of todo.entries()) {
    const d = registrable(s.website);
    let r;
    try { r = await fetch(`https://web.archive.org/cdx/search/cdx?url=${d}&output=json&limit=1&fl=timestamp`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(30000) }); } catch { continue; }
    if (r.status === 429) { if (++pause > 3) { console.log("  rate-limited; stopping, will continue next run"); break; } await sleep(60000); continue; }
    pause = 0;
    if (r.ok) {
      const ts = (await r.json().catch(() => null))?.[1]?.[0];
      await c.set(s.id, ts ? { firstSeen: `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}` } : { none: true });
    }
    if ((i + 1) % 100 === 0) console.log(`  wayback ${i + 1}/${todo.length}`);
    await sleep(1500);
  }
  await c.save();
  return new Map(Object.entries(c.data).filter(([, v]) => v.firstSeen));
}
