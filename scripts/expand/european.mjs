// Europe-wide sources: Horizon 2020 SMEs, Wikidata companies, ROR research companies, HTGF portfolio.
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parse } from "csv-parse/sync";
import { EUROPE, ISO_TO_COUNTRY, UA, getJson, prettyCompanyName, sleep } from "../lib/util.mjs";
import { enrichFromWikidata } from "../lib/wikidata.mjs";
import { get, pool } from "../enrich/lib.mjs";
import { CACHE_DIR, NOT_STARTUP, csv, download, short, site, year, zipText } from "./lib.mjs";

const title = (s) => (s ? s.toLowerCase().replace(/(^|[\s\-'])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()) : null);
const median = (xs) => xs.sort((a, b) => a - b)[xs.length >> 1];

/** Horizon 2020 (2014–2020): private SMEs in every EU / associated country, incl. SME Instrument and EIC pilot winners. */
export async function h2020() {
  const buf = await download("https://cordis.europa.eu/data/cordis-h2020projects-csv.zip", "h2020.zip", { days: 60 });
  const projects = new Map(csv(zipText(buf, /^project\.csv$/), ";").map((p) => [p.id, { title: p.title, acronym: p.acronym, scheme: p.fundingScheme, start: p.startDate }]));
  const orgs = new Map(), cities = new Map();
  for (const o of csv(zipText(buf, /^organization\.csv$/), ";")) {
    const country = ISO_TO_COUNTRY[o.country], p = projects.get(o.projectID);
    if (o.SME !== "true" || o.activityType !== "PRC" || !country || !p) continue;
    const short_ = o.shortName && o.shortName.length > 2 && !/^\d+$/.test(o.shortName) ? o.shortName : o.name;
    if (NOT_STARTUP.test(o.name) || NOT_STARTUP.test(short_)) continue;
    let r = orgs.get(o.organisationID);
    if (!r) {
      const [lat, lon] = (o.geolocation ?? "").split(",").map(Number);
      r = { id: o.organisationID, name: short_, legal: o.name, country, city: title(o.city), url: o.organizationURL, lat: Number.isFinite(lat) && lat ? lat : null, lon: Number.isFinite(lon) ? lon : null, n: 0, eur: 0, sme: null, top: p };
      orgs.set(r.id, r);
      if (r.city && r.lat) { const k = `${r.city}|${country}`; cities.set(k, [...(cities.get(k) ?? []), r]); }
    }
    r.n++; r.eur += parseFloat(String(o.ecContribution).replace(",", ".")) || 0;
    if (/^(SME-|EIC)/.test(p.scheme) && (!r.sme || p.start > r.sme.start)) { r.sme = p; r.top = p; }
  }
  // CORDIS misplaces ~8% of addresses: a point >60 km from the median of its city moves to that median.
  for (const list of cities.values()) if (list.length >= 3) {
    const la = median(list.map((r) => r.lat)), lo = median(list.map((r) => r.lon));
    for (const r of list) if (Math.hypot((r.lat - la) * 111, (r.lon - lo) * 111 * Math.cos(la * Math.PI / 180)) > 60) { r.lat = la; r.lon = lo; r.fixed = true; }
  }
  return [...orgs.values()].map((r) => ({
    name: prettyCompanyName(r.name), legalName: r.legal, country: r.country, cordisOrgId: r.id, hqCity: r.city, website: site(r.url), lat: r.lat, lon: r.lon, geoPrecision: r.lat ? (r.fixed ? "city" : "address") : null,
    tier: r.sme ? "confirmed" : "candidate", tags: [r.sme ? "SME Instrument / EIC" : "Horizon 2020 SME"],
    summary: short(`${prettyCompanyName(r.name)} took part in ${r.n} Horizon 2020 project${r.n > 1 ? "s" : ""}, e.g. ${r.top.acronym}: “${r.top.title}”`),
    sources: [{ name: "CORDIS — Horizon 2020 SME", url: `https://cordis.europa.eu/search?q=contenttype%3D%27project%27%20AND%20relations%2Fassociations%2FrelatedOrganization%2Fid%3D%27${r.id}%27` }],
    evidence: [`${r.sme ? "SME Instrument / EIC winner" : "Horizon 2020 SME"}: ${r.n} project${r.n > 1 ? "s" : ""}, €${(r.eur / 1e6).toFixed(2)}M EU funding`],
  }));
}

/** ROR: research-active companies founded since 2008, with website and city coordinates. */
export async function ror() {
  const rec = (await getJson("https://zenodo.org/api/records?communities=ror-data&sort=mostrecent&size=1")).hits.hits[0];
  const buf = await download(rec.files.find((f) => f.key.endsWith(".zip")).links.self, "ror.zip", { days: 30 });
  const g = (r, k) => r[`locations.geonames_details.${k}`];
  return csv(zipText(buf, /\.csv$/)).flatMap((r) => {
    const country = ISO_TO_COUNTRY[g(r, "country_code")], founded = year(r.established);
    const name = (r["names.types.ror_display"] ?? "").replace(/^\w\w: /, "").replace(/\s*\([^)]*\)$/, "").trim();
    if (!/company/.test(r.types) || r.status !== "active" || !country || !(founded >= 2008) || !name || NOT_STARTUP.test(name)) return [];
    return [{ name: prettyCompanyName(name), legalName: name, country, founded, website: site((r["links.type.website"] ?? "").split(";")[0]), hqCity: g(r, "name"), lat: +g(r, "lat") || null, lon: +g(r, "lng") || null, geoPrecision: "city",
      tier: "candidate", tags: ["Research-active"], sources: [{ name: "ROR research organisations", url: r.id }], evidence: ["Company in the Research Organization Registry"] }];
  });
}

const WD_TYPES = { Q4830453: "business", Q783794: "company", Q6881511: "enterprise", Q1058914: "software company", Q18388277: "technology company", Q210167: "video game developer" };
const WD_NOT = /airline|railway|railroad|\bbus\b|football|sports? (club|team)|broadcast|television|radio|newspaper|publisher|publishing|record label|\bbank\b|holding|subsidiary|supermarket|restaurant|hotel|brewery|winery|law firm|consult|real estate|state-owned|municipal|public transport|utility|shopping|museum|theatre|film|music|political|cemetery|hospital|insurance|construction|family business|bookshop|bakery|dealership/i;
/** Wikidata: companies founded since 2008 with a website, per country. */
export async function wikidata() {
  const WD_ISO = await wdCountries();
  const jobs = Object.values(EUROPE).flatMap(([iso]) => WD_ISO[iso] ? Object.keys(WD_TYPES).map((t) => [iso, t]) : []);
  const found = new Map();
  let failed = 0;
  // The query service only returns ids (labels make it time out); details come from the batch API.
  await pool(jobs, 3, async ([iso, t]) => {
    const q = `SELECT ?c ?i WHERE { ?c wdt:P31 wd:${t} ; wdt:P17 wd:${WD_ISO[iso]} ; wdt:P571 ?i ; wdt:P856 ?w . FILTER(?i >= "2008-01-01T00:00:00Z"^^xsd:dateTime) FILTER NOT EXISTS { ?c wdt:P576 ?x } }`;
    const r = await get(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(q)}`, { timeout: 65000, tries: 3 });
    if (!r?.body) { failed++; return; }
    for (const b of r.body.results.bindings) { const id = b.c.value.split("/").pop(); if (!found.has(id)) found.set(id, { iso, t, founded: year(b.i.value) }); }
    await sleep(200);
  }, "wikidata");
  if (failed) console.warn(`  ! ${failed} of ${jobs.length} Wikidata queries failed`);
  if (failed > jobs.length / 4) throw new Error("too many Wikidata queries failed");
  console.log(`  wikidata: ${found.size} ids, fetching details`);
  // Saved every 500 companies (Wikidata rate-limits), so an interrupted run resumes. Details are refreshed after 30 days.
  const file = resolve(CACHE_DIR, "wikidata-info.json");
  let info = {};
  try { info = JSON.parse(await readFile(file, "utf8")); } catch { /* first run */ }
  const todo = [...found.keys()].filter((id) => !(Date.now() - (info[id]?.at ?? 0) < 30 * 864e5));
  const t0 = Date.now();
  for (let i = 0; i < todo.length; i += 500) {
    const got = await enrichFromWikidata(todo.slice(i, i + 500));
    for (const [id, w] of Object.entries(got)) info[id] = { ...w, at: Date.now() };
    await writeFile(file, JSON.stringify(info));
    const done = Math.min(i + 500, todo.length), min = (Date.now() - t0) / 60000;
    console.log(`  wikidata details ${done}/${todo.length}, about ${Math.ceil((min / done) * (todo.length - done))} min left`);
  }
  return [...found].flatMap(([id, f]) => {
    const w = info[id], desc = w?.description ?? "";
    if (!w?.label || !w.website || WD_NOT.test(`${desc} ${w.industry ?? ""}`) || NOT_STARTUP.test(w.label)) return [];
    return [{ name: w.label, country: ISO_TO_COUNTRY[f.iso], qid: id, founded: f.founded, website: site(w.website), hqCity: w.hqCity, lat: w.lat, lon: w.lon, geoPrecision: w.geoPrecision, employees: w.employees,
      summary: desc ? desc[0].toUpperCase() + desc.slice(1) + "." : null, industry: w.industry ?? (f.t === "Q1058914" ? "Software" : f.t === "Q210167" ? "Gaming" : null), tier: "candidate", tags: [],
      sources: [{ name: "Wikidata — company founded since 2008", url: `https://www.wikidata.org/wiki/${id}` }], evidence: [`Wikidata: ${WD_TYPES[f.t]} founded ${f.founded}`] }];
  });
}
async function wdCountries() {
  const q = `SELECT ?c ?iso WHERE { VALUES ?iso { ${Object.values(EUROPE).map(([i]) => `"${i}"`).join(" ")} } ?c wdt:P297 ?iso ; wdt:P31 wd:Q3624078 }`;
  const r = await get(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(q)}`, { timeout: 60000 });
  const map = Object.fromEntries((r?.body?.results.bindings ?? []).map((b) => [b.iso.value, b.c.value.split("/").pop()]));
  if (Object.keys(map).length < 30) throw new Error("Wikidata country lookup failed");
  return { ...map, DK: "Q35", NL: "Q55" }; // the states, not the kingdoms
}

/** High-Tech Gründerfonds: portfolio of Germany's largest seed investor (one page per company, cached). */
export async function htgf() {
  const file = resolve(CACHE_DIR, "htgf.json");
  let seen = {};
  try { seen = JSON.parse(await readFile(file, "utf8")); } catch { /* first run */ }
  const items = [];
  for (let p = 1; ; p++) {
    const r = await get(`https://www.htgf.de/wp-json/wp/v2/portfolio?per_page=100&page=${p}&_fields=link,title`, { timeout: 40000 });
    if (!r?.body?.length) break;
    items.push(...r.body.filter((x) => x.link.includes("/en/")));
    if (r.body.length < 100) break;
  }
  if (!items.length) throw new Error("HTGF portfolio unavailable");
  await pool(items.filter((x) => !seen[x.link]), 5, async ({ link }) => {
    const r = await get(link, { json: false, tries: 2 });
    if (!r?.body) return;
    const t = r.body.replace(/<(script|style)[\s\S]*?<\/\1>/g, ""), b = t.slice(t.indexOf("<h1"), t.indexOf("<h1") + 9000);
    const lines = b.replace(/<[^>]+>/g, "\n").replace(/&amp;/g, "&").replace(/&#0?38;/g, "&").replace(/&nbsp;/g, " ").split("\n").map((x) => x.trim()).filter(Boolean);
    const after = (k) => { const i = lines.findIndex((x) => x.toLowerCase().startsWith(k)); return i < 0 ? null : lines[i].slice(k.length).replace(/^[:\s]+/, "") || lines[i + 1]; };
    const about = lines.findIndex((x) => /^About the company/i.test(x));
    seen[link] = { city: after("based in"), since: after("invested since"), sector: lines[1] && lines[1].length < 40 ? lines[1] : null,
      about: about < 0 ? null : short(lines.slice(about + 1, about + 4).join(" ")), web: b.match(/href="(https?:\/\/(?!www\.htgf|htgf|startupjobs)[^"]+)"/)?.[1] ?? null };
  }, "htgf");
  await writeFile(file, JSON.stringify(seen));
  return items.flatMap(({ link, title: t }) => {
    const d = seen[link], name = t.rendered.replace(/&#8211;/g, "–").replace(/&amp;|&#038;/g, "&").replace(/&#8217;/g, "’").replace(/\s*\(Exit\)/i, "").trim();
    if (!d || !name) return [];
    return [{ name, country: null, anyCity: d.city, hqCity: d.city, website: site(d.web), summary: d.about, industry: d.sector, tier: "confirmed", tags: /\(Exit\)/i.test(t.rendered) ? ["HTGF", "Exited"] : ["HTGF"],
      sources: [{ name: "HTGF portfolio", url: link }], evidence: [`High-Tech Gründerfonds portfolio${year(d.since) ? `, invested ${year(d.since)}` : ""}`] }];
  });
}
