// IP signals: European patent publications where a tracked startup is an applicant.
// EPO Linked Data SPARQL endpoint (public, no key). Exact legal-name matching keeps it fast and precise.
import { chunk, sleep, UA } from "../lib/util.mjs";
import { variantsFor } from "../lib/match.mjs";

const ENDPOINT = "https://data.epo.org/linked-data/query";
const SINCE = "2021-01-01";
const PER_STARTUP = 8;

const lit = (s) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

async function query(names) {
  const q = `PREFIX pat: <http://data.epo.org/linked-data/def/patent/>
PREFIX vcard: <http://www.w3.org/2006/vcard/ns#>
SELECT ?pub ?fn ?date ?title WHERE {
  VALUES ?fn { ${names.map(lit).join(" ")} }
  ?vc vcard:fn ?fn . ?pub pat:applicantVC ?vc .
  OPTIONAL { ?pub pat:publicationDate ?date }
  OPTIONAL { ?pub pat:titleOfInvention ?title FILTER(LANG(?title) = "en") }
}`;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(`${ENDPOINT}?${new URLSearchParams({ query: q })}`, {
        headers: { Accept: "application/sparql-results+json", "User-Agent": UA },
      });
      if (res.ok) return (await res.json()).results.bindings;
      if (res.status < 500 && res.status !== 429) throw new Error(`EPO ${res.status}`);
    } catch (err) {
      if (attempt === 3) throw err;
    }
    await sleep(2000 * 2 ** attempt);
  }
  return [];
}

export async function patentSignals(startups, index) {
  // One query per batch of names: limited to companies from the core scrapers, not the wider coverage step.
  const names = [...new Set(startups.filter((s) => !s.via).flatMap(variantsFor))];
  const rows = [];
  let failed = 0, batches = 0;
  for (const batch of chunk(names, 250)) {
    batches++;
    try { rows.push(...(await query(batch))); } catch (err) { failed++; console.warn(`  ! EPO batch failed: ${err.message}`); }
    await sleep(400);
  }
  // Every batch failed (EPO down or blocking us): throw so the previous run's patents are kept.
  if (batches && failed === batches) throw new Error(`all ${batches} EPO batches failed`);
  const byId = new Map(startups.map((s) => [s.id, s]));
  const perStartup = new Map();
  for (const r of rows) {
    const date = r.date?.value?.slice(0, 10);
    if (!date || date < SINCE) continue;
    const startupId = index.legal(r.fn.value);
    if (!startupId) continue;
    // ".../publication/EP/4261721/A1/-" -> EP4261721A1
    const [, , num, kind] = r.pub.value.match(/publication\/(EP)\/(\d+)\/(\w+)/) ?? [];
    if (!num) continue;
    const list = perStartup.get(startupId) ?? [];
    if (list.some((x) => x.num === num && x.kind === kind)) continue;
    list.push({ num, kind, date, title: r.title?.value ?? null, applicant: r.fn.value });
    perStartup.set(startupId, list);
  }
  const out = [];
  for (const [startupId, list] of perStartup) {
    const s = byId.get(startupId);
    list.sort((a, b) => b.date.localeCompare(a.date));
    for (const p of list.slice(0, PER_STARTUP)) {
      const granted = /^B/.test(p.kind);
      const title = p.title ? p.title[0] + p.title.slice(1).toLowerCase() : "Untitled invention";
      out.push({
        id: `epo-EP${p.num}${p.kind}`,
        category: "patent",
        type: granted ? "Patent granted" : "Patent application published",
        title: `${s.name}: ${title}`,
        summary: `EP${p.num} ${p.kind} — applicant ${p.applicant}.`,
        date: p.date,
        url: `https://data.epo.org/publication-server/document?pn=${p.num}&ki=${p.kind}&cc=EP`,
        source: "European Patent Office",
        lat: s.lat, lon: s.lon,
        place: [s.hqCity, s.country].filter(Boolean).join(", "),
        countryCode: s.countryCode,
        org: s.name,
        startupIds: [startupId],
      });
    }
  }
  return out;
}
