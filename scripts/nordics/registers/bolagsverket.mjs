// Sweden — Bolagsverket "värdefulla datamängder" bulk file (EU high-value dataset, free, no key).
//   https://vardefulla-datamangder.bolagsverket.se/bolagsverket/bolagsverket_bulkfil.zip (≈250 MB, weekly)
//   Org number, name, company form, registration date, business description (free text), postal address.
//   No SNI codes, website or share-issue history in the free file, so the business description is
//   classified with keywords (Swedish + English) instead of industry codes.
import { createWriteStream } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { parse } from "csv-parse";
import { UA } from "../../lib/util.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const CACHE = resolve(ROOT, ".scrape-cache/bolagsverket");
const ZIP = resolve(CACHE, "bulkfil.zip");
const BASE = resolve(CACHE, "base.json");
const URL = "https://vardefulla-datamangder.bolagsverket.se/bolagsverket/bolagsverket_bulkfil.zip";
const fresh = async (p, days) => { try { return Date.now() - (await stat(p)).mtimeMs < days * 864e5; } catch { return false; } };

export const label = "Bolagsverket (Swedish companies register)";
export const companyUrl = (bid) => `https://www.allabolag.se/${bid.replace("-", "")}`;
/** CORDIS VAT "SE556677889901" → "556677-8899". */
export const vatToBid = (vat) => { const m = String(vat).match(/^SE(\d{6})(\d{4})01$/); return m ? `${m[1]}-${m[2]}` : null; };
export const fmtBid = (s) => { const d = String(s ?? "").replace(/\D/g, ""); return d.length === 10 ? `${d.slice(0, 6)}-${d.slice(6)}` : null; };

// Business-description classifier. Strong: building and selling own technology / R&D.
const PRODUCT = /(utveckl\w*|develop\w*|kommersialiser\w*|commerciali[sz]\w*|forskning|research|innovation|patent)/i;
const TECH = [
  ["Software", /(?:^|[^\p{L}])(mjuk(-|vara)|hårdvar\w*|programvar\w*|software|saas|plattform\w*|platform|app(ar|likation\w*)?|molntjänst\w*|cloud)\b/iu],
  ["AI & data", /\b(artificiell intelligens|ai|maskininlärning|machine learning|dataanalys|data analytics)\b/i],
  ["Gaming", /\b(dataspel|datorspel|spelutveckl\w*|video ?games?|mobilspel)\b/i],
  ["Medtech", /\b(medicinteknisk\w*|medicinteknik|medical device\w*|diagnosti\w*)\b/i],
  ["Pharma & biotech", /\b(läkemedel\w*|bioteknik\w*|biotech\w*|pharma\w*|terapi\w*|vaccin\w*|antikropp\w*)\b/i],
  ["Climate & energy", /\b(batteri\w*|vätgas|hydrogen|solcell\w*|energilagring|fossilfri\w*|koldioxid\w*|carbon capture|elektrolys\w*)\b/i],
  ["Electronics & hardware", /\b(sensor\w*|halvledar\w*|semiconductor\w*|elektronik\w*|robot\w*|drönar\w*|fotonik|photonic\w*|kvant\w*|quantum)\b/i],
  ["Fintech", /\b(betaltjänst\w*|betalningslösning\w*|fintech|e-pengar|kryptotillgång\w*)\b/i],
];
export function classify(desc) {
  const d = desc ?? "";
  const hit = TECH.find(([, re]) => re.test(d));
  if (!hit) return null;
  return { industry: hit[0], strong: PRODUCT.test(d) };
}

async function download() {
  await mkdir(CACHE, { recursive: true });
  if (await fresh(ZIP, 6)) return;
  console.log("  downloading Bolagsverket bulk file (≈250 MB)…");
  const res = await fetch(URL, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`Bolagsverket bulk HTTP ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(ZIP));
}

const cityOf = (addr) => (addr ?? "").split("$")[2] || null;

/** Every active Swedish aktiebolag registered since `since`, compact. */
export async function loadBase({ since = "2008-01-01" } = {}) {
  await download();
  if ((await fresh(BASE, 6)) && (await stat(BASE)).mtimeMs > (await stat(ZIP)).mtimeMs) return JSON.parse(await readFile(BASE, "utf8"));
  console.log("  scanning the register…");
  const out = [];
  let n = 0;
  const rows = spawn("unzip", ["-p", ZIP]).stdout.pipe(parse({ delimiter: ";", columns: true, relax_quotes: true, relax_column_count: true }));
  for await (const r of rows) {
    n++;
    if (r.organisationsform !== "AB-ORGFO" || r.avregistreringsdatum || r.pagandeAvvecklingsEllerOmstruktureringsforfarande) continue;
    const reg = r.registreringsdatum;
    if (!reg || reg < since) continue;
    const names = (r.organisationsnamn ?? "").split("$");
    const desc = (r.verksamhetsbeskrivning ?? "").replace(/\s+/g, " ").trim();
    const c = classify(desc);
    out.push({
      bid: fmtBid(r.organisationsidentitet.split("$")[0]),
      name: names[0],
      aux: [], former: [],
      reg,
      tol: null, tolDesc: null,
      industry: c?.industry ?? null,
      strong: !!c?.strong, weak: !!c && !c.strong,
      web: null,
      city: cityOf(r.postadress),
      purpose: desc.slice(0, 400) || null,
    });
  }
  console.log(`  ${n.toLocaleString()} register entries → ${out.length.toLocaleString()} active AB since ${since}`);
  await writeFile(BASE, JSON.stringify(out));
  return out;
}

export const events = () => [];
