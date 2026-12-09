// Denmark — CVR, the Central Business Register (Erhvervsstyrelsen), via "system-til-system" Elasticsearch.
//   http://distribution.virk.dk/cvr-permanent/virksomhed/_search  (free, but needs a username/password:
//   email cvrselvbetjening@erst.dk — see https://erhvervsstyrelsen.dk/kom-godt-igang-med-elasticSearch)
//   Set CVR_USER and CVR_PASSWORD (repo secrets in CI). Without them the Danish scraper runs on AI research,
//   the main scraper's companies and CORDIS only, and this adapter is skipped.
//   NOTE: written against the documented CVR schema but not yet run against the live service (no credentials).
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { UA } from "../../lib/util.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const CACHE = resolve(ROOT, ".scrape-cache/cvr");
const BASE = resolve(CACHE, "base.json");
const ES = "http://distribution.virk.dk/cvr-permanent/virksomhed";
const fresh = async (p, days) => { try { return Date.now() - (await stat(p)).mtimeMs < days * 864e5; } catch { return false; } };

export const available = () => !!(process.env.CVR_USER && process.env.CVR_PASSWORD);
export const label = "CVR register (Virk)";
export const companyUrl = (bid) => `https://datacvr.virk.dk/enhed/virksomhed/${bid}`;
/** CORDIS VAT "DK12345678" → CVR number. */
export const vatToBid = (vat) => { const m = String(vat).match(/^DK(\d{8})$/); return m ? m[1] : null; };
export const fmtBid = (s) => { const d = String(s ?? "").replace(/\D/g, ""); return d.length === 8 ? d : null; };

async function es(path, body) {
  const auth = Buffer.from(`${process.env.CVR_USER}:${process.env.CVR_PASSWORD}`).toString("base64");
  const res = await fetch(`${ES}/${path}`, {
    method: "POST",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json", "User-Agent": UA },
    body: JSON.stringify(body), signal: AbortSignal.timeout(120000),
  });
  if (!res.ok) throw new Error(`CVR ${path} HTTP ${res.status}`);
  return res.json();
}

/** Active ApS / A/S / IVS founded since `since`. */
export async function loadBase({ since = "2008-01-01" } = {}) {
  if (!available()) return null;
  if (await fresh(BASE, 6)) return JSON.parse(await readFile(BASE, "utf8"));
  console.log("  scrolling the CVR register…");
  const query = {
    size: 3000,
    _source: ["Vrvirksomhed.cvrNummer", "Vrvirksomhed.virksomhedMetadata", "Vrvirksomhed.hjemmeside", "Vrvirksomhed.navne"],
    query: { bool: { filter: [
      { terms: { "Vrvirksomhed.virksomhedMetadata.nyesteVirksomhedsform.kortBeskrivelse": ["APS", "A/S", "IVS"] } },
      { term: { "Vrvirksomhed.virksomhedMetadata.sammensatStatus": "Normal" } },
      { range: { "Vrvirksomhed.virksomhedMetadata.stiftelsesDato": { gte: since } } },
    ] } },
  };
  const out = [];
  let page = await es("_search?scroll=1m", query);
  while (page.hits?.hits?.length) {
    for (const h of page.hits.hits) {
      const v = h._source.Vrvirksomhed, m = v.virksomhedMetadata ?? {};
      const web = (v.hjemmeside ?? []).find((x) => !x.periode?.gyldigTil)?.kontaktoplysning ?? null;
      out.push({
        bid: String(v.cvrNummer),
        name: m.nyesteNavn?.navn ?? "?",
        aux: [], former: (v.navne ?? []).filter((x) => x.periode?.gyldigTil).map((x) => x.navn),
        reg: m.stiftelsesDato,
        tol: m.nyesteHovedbranche?.branchekode ?? null,
        tolDesc: m.nyesteHovedbranche?.branchetekst ?? null,
        web,
        city: m.nyesteBeliggenhedsadresse?.postdistrikt ?? null,
        employees: m.nyesteAarsbeskaeftigelse?.antalAnsatte ?? m.nyesteKvartalsbeskaeftigelse?.antalAnsatte ?? null,
      });
    }
    if (out.length % 30000 < 3000) console.log(`    ${out.length.toLocaleString()}`);
    page = await fetch(`http://distribution.virk.dk/_search/scroll`, {
      method: "POST",
      headers: { Authorization: `Basic ${Buffer.from(`${process.env.CVR_USER}:${process.env.CVR_PASSWORD}`).toString("base64")}`, "Content-Type": "application/json" },
      body: JSON.stringify({ scroll: "1m", scroll_id: page._scroll_id }),
    }).then((r) => r.json());
  }
  console.log(`  ${out.length.toLocaleString()} active ApS/A/S since ${since}`);
  await mkdir(CACHE, { recursive: true });
  await writeFile(BASE, JSON.stringify(out));
  return out;
}

// Capital increases are published in the CVR change log; not used yet.
export const events = () => [];
