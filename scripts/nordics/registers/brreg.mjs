// Norway — Brønnøysund Register Centre, Central Coordinating Register (Enhetsregisteret).
//   Bulk CSV: https://data.brreg.no/enhetsregisteret/api/enheter/lastned/csv (≈155 MB gzip, NLOD 2.0, no key)
//   Includes website, employees, NACE (SN2025), purpose text and the date of the last share-capital change.
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { createGunzip } from "node:zlib";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { parse } from "csv-parse";
import { UA } from "../../lib/util.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const CACHE = resolve(ROOT, ".scrape-cache/brreg");
const GZ = resolve(CACHE, "enheter.csv.gz");
const BASE = resolve(CACHE, "base.json");
const URL = "https://data.brreg.no/enhetsregisteret/api/enheter/lastned/csv";
const fresh = async (p, days) => { try { return Date.now() - (await stat(p)).mtimeMs < days * 864e5; } catch { return false; } };

export const label = "Brønnøysund register (Enhetsregisteret)";
export const companyUrl = (bid) => `https://virksomhet.brreg.no/nb/oppslag/enheter/${bid}`;
/** CORDIS VAT "NO123456789MVA" → org number. */
export const vatToBid = (vat) => { const m = String(vat).match(/^NO(\d{9})/); return m ? m[1] : null; };
export const fmtBid = (s) => (String(s ?? "").replace(/\D/g, "").length === 9 ? String(s).replace(/\D/g, "") : null);

async function download() {
  await mkdir(CACHE, { recursive: true });
  if (await fresh(GZ, 6)) return;
  console.log("  downloading Brønnøysund bulk register (≈155 MB)…");
  const res = await fetch(URL, { headers: { "User-Agent": UA, Accept: "application/vnd.brreg.enhetsregisteret.enhet.v2+gzip;charset=UTF-8" } });
  if (!res.ok) throw new Error(`Brreg bulk HTTP ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(GZ));
}

/** Every active Norwegian limited company (AS / ASA) founded since `since`, compact. */
export async function loadBase({ since = "2008-01-01" } = {}) {
  await download();
  if ((await fresh(BASE, 6)) && (await stat(BASE)).mtimeMs > (await stat(GZ)).mtimeMs) return JSON.parse(await readFile(BASE, "utf8"));
  console.log("  scanning the register…");
  const out = [];
  let n = 0;
  const rows = createReadStream(GZ).pipe(createGunzip()).pipe(parse({ columns: true, relax_quotes: true, relax_column_count: true }));
  for await (const r of rows) {
    n++;
    const form = r["organisasjonsform.kode"];
    if (form !== "AS" && form !== "ASA") continue;
    if (r.konkurs === "true" || r.underAvvikling === "true" || r.underTvangsavviklingEllerTvangsopplosning === "true") continue;
    const reg = r.stiftelsesdato || r.registreringsdatoenhetsregisteret;
    if (!reg || reg < since) continue;
    const nace = (r["naeringskode1.kode"] || "").replace(/\D/g, "") || null;
    const capDate = r["kapital.innfortDato"] || null;
    out.push({
      bid: r.organisasjonsnummer,
      name: r.navn,
      aux: [],
      former: [],
      reg,
      form,
      tol: nace,
      tolDesc: r["naeringskode1.beskrivelse"] || null,
      web: r.hjemmeside || null,
      city: r["forretningsadresse.poststed"] || r["postadresse.poststed"] || null,
      employees: r.antallAnsatte ? +r.antallAnsatte : null,
      capital: r["kapital.belop"] ? +r["kapital.belop"] : null,
      capitalDate: capDate,
      purpose: (r.aktivitet || r.vedtektsfestetFormaal || "").slice(0, 400) || null,
      group: r.erIKonsern === "true",
    });
  }
  console.log(`  ${n.toLocaleString()} register entries → ${out.length.toLocaleString()} active AS/ASA since ${since}`);
  await writeFile(BASE, JSON.stringify(out));
  return out;
}

/**
 * Funding events visible in the register. Brreg keeps only the latest share-capital change:
 * a change registered well after founding, with capital above the 30k NOK minimum, is almost
 * always a share issue (new money in).
 */
export function events(b) {
  if (!b.capitalDate || !b.reg) return [];
  const days = (Date.parse(b.capitalDate) - Date.parse(b.reg)) / 864e5;
  if (!(days > 90) || !(b.capital > 30000)) return [];
  return [{ date: b.capitalDate, text: `Share capital changed to NOK ${Math.round(b.capital).toLocaleString("en")} (registered ${b.capitalDate})` }];
}
