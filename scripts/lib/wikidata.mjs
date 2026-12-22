// Wikipedia/Wikidata lookups shared by sources and enrichment.
import { api, chunk, getJson, sleep, WIKI, WIKIDATA } from "./util.mjs";

export async function getEntities(ids, props = "claims|labels|descriptions|sitelinks") {
  const out = {};
  for (const batch of chunk([...new Set(ids)].filter(Boolean), 50)) {
    const data = await api(WIKIDATA, { action: "wbgetentities", ids: batch.join("|"), props, languages: "en|mul|de|fr|es|it|nl|pl|pt", sitefilter: "enwiki" });
    Object.assign(out, data.entities);
    await sleep(400);
  }
  return out;
}

/** English label, else the language-neutral one, else any. */
const labelOf = (e) => (e?.labels?.en ?? e?.labels?.mul ?? Object.values(e?.labels ?? {})[0])?.value ?? null;
const claim = (e, p) => e?.claims?.[p]?.find((c) => c.rank === "preferred") ?? e?.claims?.[p]?.[0];
const refId = (e, p) => claim(e, p)?.mainsnak?.datavalue?.value?.id;

/** Company facts from Wikidata: HQ + coordinates, website, founding year, headcount, industry, enwiki title. */
export async function enrichFromWikidata(ids) {
  const entities = await getEntities(ids);
  const refs = new Set();
  for (const e of Object.values(entities)) for (const p of ["P159", "P17", "P452"]) refs.add(refId(e, p));
  refs.delete(undefined);
  const linked = await getEntities([...refs], "claims|labels");
  const info = {};
  for (const [id, e] of Object.entries(entities)) {
    if (e.missing !== undefined) continue;
    const hqClaim = claim(e, "P159");
    const hq = linked[refId(e, "P159")];
    const qualCoord = hqClaim?.qualifiers?.P625?.[0]?.datavalue?.value;
    const cityCoord = claim(hq, "P625")?.mainsnak?.datavalue?.value;
    const c = qualCoord ?? cityCoord;
    const inception = claim(e, "P571")?.mainsnak?.datavalue?.value?.time;
    const employees = claim(e, "P1128")?.mainsnak?.datavalue?.value?.amount;
    info[id] = {
      label: labelOf(e),
      description: e.descriptions?.en?.value ?? null,
      enwiki: e.sitelinks?.enwiki?.title ?? null,
      countryLabel: linked[refId(e, "P17")]?.labels?.en?.value ?? null,
      industry: linked[refId(e, "P452")]?.labels?.en?.value ?? null,
      hqCity: labelOf(hq),
      lat: c?.latitude ?? null,
      lon: c?.longitude ?? null,
      geoPrecision: qualCoord ? "address" : cityCoord ? "city" : null,
      website: claim(e, "P856")?.mainsnak?.datavalue?.value ?? null,
      founded: inception ? parseInt(inception.slice(1, 5), 10) || null : null,
      employees: employees ? Math.round(parseFloat(employees)) : null,
    };
  }
  return info;
}

/** Wikipedia titles -> { qid, intro } (follows redirects). */
export async function resolveTitles(titles) {
  const qid = {}, intro = {};
  for (const batch of chunk([...new Set(titles)].filter(Boolean), 20)) {
    const data = await api(WIKI, {
      action: "query", prop: "pageprops|extracts", ppprop: "wikibase_item",
      exintro: "1", explaintext: "1", exsentences: "2", exlimit: "20", redirects: "1", titles: batch.join("|"),
    });
    const alias = {};
    for (const n of data.query.normalized ?? []) alias[n.to] = n.from;
    for (const r of data.query.redirects ?? []) alias[r.to] = alias[r.from] ?? r.from;
    for (const p of data.query.pages ?? []) {
      const original = alias[p.title] ?? p.title;
      if (p.pageprops?.wikibase_item) qid[original] = p.pageprops.wikibase_item;
      if (p.extract) intro[original] = p.extract.trim();
    }
    await sleep(300);
  }
  return { qid, intro };
}

/** Full plaintext of one Wikipedia article (the API returns one full extract per request). */
export async function articleText(title) {
  const data = await api(WIKI, { action: "query", prop: "extracts", explaintext: "1", redirects: "1", titles: title });
  return data.query.pages?.[0]?.extract ?? null;
}

export async function searchEntity(name) {
  const res = await api(WIKIDATA, { action: "wbsearchentities", search: name, language: "en", type: "item", limit: "5" });
  return (res.search ?? []).map((x) => x.id);
}

export async function sparql(query) {
  const url = `https://query.wikidata.org/sparql?${new URLSearchParams({ query, format: "json" })}`;
  return (await getJson(url)).results.bindings;
}
