#!/usr/bin/env node
/**
 * Coverage step: adds companies from official startup lists and Europe-wide open datasets to
 * public/data/startups.json, for every country. Runs after scrape.mjs and the register scrapers.
 *
 *   npm run expand                       all sources except Wikidata companies (EXPAND_ONLY=wikidata)
 *   EXPAND_ONLY=h2020,ror npm run expand   refresh only these; the others keep their companies
 *
 * Additive: companies found by the other scrapers keep their data and only get missing fields and
 * extra sources. Companies that exist only because of this step carry `via`, and are rebuilt each run.
 * If a source fails, its companies are kept from the previous dataset.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { EUROPE, getJson, inEurope, jitter, nameKey, prettyCompanyName, slug, sleep } from "./lib/util.mjs";
import { HUBS, HUB_NAMES, geocodeCity, saveGeoCache } from "./lib/geo.mjs";
import { completeness } from "./lib/quality.mjs";
import { registrable } from "./enrich/lib.mjs";
import { CACHE_DIR, ROOT } from "./expand/lib.mjs";
import { france, govtech, innovateUk, italy, portugal } from "./expand/official.mjs";
import { h2020, htgf, ror, wikidata } from "./expand/european.mjs";

const HUB_RE = new RegExp(`(?:based|headquartered|located) in (${HUB_NAMES.join("|")})\\b|\\b(${HUB_NAMES.join("|")})-based`);
const OUT = resolve(ROOT, "public/data/startups.json");
// Best data first: the first source to list a company sets its name and tier.
const SOURCES = { htgf, france, italy, portugal, govtech, h2020, innovateUk, ror, wikidata };
// Slow (rate-limited, 30+ minutes): runs only when named in EXPAND_ONLY.
const OPT_IN = new Set(["wikidata"]);
const only = process.env.EXPAND_ONLY?.split(",").map((s) => s.trim());
const empty = (v) => v == null || v === "" || (Array.isArray(v) && !v.length);

const data = JSON.parse(await readFile(OUT, "utf8"));
let previous = data.startups;
try { previous = [...previous, ...JSON.parse(await readFile(resolve(ROOT, ".scrape-cache/previous.json"), "utf8")).startups]; } catch { /* standalone run */ }

const batches = {};
await mkdir(CACHE_DIR, { recursive: true });
await Promise.all(Object.entries(SOURCES).map(async ([key, fn]) => {
  const t = Date.now();
  try {
    if (only ? !only.includes(key) : OPT_IN.has(key)) throw null;
    batches[key] = await fn();
    if (!batches[key].length) throw new Error("no companies returned");
    console.log(`  ${key}: ${batches[key].length} companies (${Math.round((Date.now() - t) / 1000)}s)`);
  } catch (e) {
    const seen = new Set();
    batches[key] = previous.filter((s) => s.via === key && !seen.has(s.id) && seen.add(s.id)).map((s) => ({ ...s, qid: s.wikidata, kept: true }));
    if (e) console.warn(`  ! ${key} failed (${e.message}); keeping ${batches[key].length} companies from the last run`);
  }
}));

// Index of what the other scrapers found.
const startups = data.startups.filter((s) => !s.via);
const base = startups.length;
const idx = new Map(), ids = new Set(startups.map((s) => s.id));
// Names that normalise to almost nothing (non-Latin scripts, "AS") fall back to the plain name.
const nk = (n) => { const k = nameKey(prettyCompanyName(n)); return k.length >= 3 ? k : n.toLowerCase().trim(); };
const keys = (s, cc) => [registrable(s.website) && `d:${registrable(s.website)}`, (s.wikidata ?? s.qid) && `q:${s.wikidata ?? s.qid}`, s.cordisOrgId && `c:${s.cordisOrgId}`, s.businessId && `b:${cc}:${s.businessId}`,
  ...[s.name, s.legalName].filter(Boolean).map((n) => `n:${cc}:${nk(n)}`)].filter(Boolean);
const index = (s) => { for (const k of keys(s, s.countryCode)) if (!idx.has(k)) idx.set(k, s); };
startups.forEach(index);

const stats = {};
for (const via of Object.keys(SOURCES)) {
  const records = batches[via];
  const st = (stats[via] = { listed: records.length, added: 0, merged: 0, skipped: 0 });
  for (const r of records) {
    if (r.anyCity && !r.country) await placeAnywhere(r);
    if (!r.country || !EUROPE[r.country]) { st.skipped++; continue; }
    const [cc, capLat, capLon] = EUROPE[r.country];
    const hit = keys(r, cc).map((k) => idx.get(k)).find(Boolean);
    if (hit) { merge(hit, r); index(hit); st.merged++; continue; }
    if (r.lat == null && !r.hqCity) r.hqCity = hubIn(r.summary);
    if (r.lat == null && r.hqCity) { const g = await geocodeCity(r.hqCity, cc); if (g) [r.lat, r.lon, r.geoPrecision] = [g[0], g[1], "city"]; }
    if (r.lat == null) [r.lat, r.lon, r.geoPrecision] = [capLat, capLon, "country"];
    if (!inEurope(r.lat, r.lon)) { st.skipped++; continue; }
    const [dy, dx] = r.kept || r.geoPrecision === "address" ? [0, 0] : jitter(r.name, r.geoPrecision === "country" ? 0.35 : 0.03);
    let id = slug(r.name) || slug(r.legalName ?? "") || `co-${via}-${st.added}`;
    if (ids.has(id)) id = `${id}-${cc.toLowerCase()}`;
    while (ids.has(id)) id += "-2";
    ids.add(id);
    const rounds = r.rounds ?? [];
    const s = {
      id, name: r.name, legalName: r.legalName ?? null, cordisOrgId: r.cordisOrgId ?? null, summary: r.summary ?? null, industry: r.industry ?? null, tags: r.tags ?? [],
      country: r.country, countryCode: cc, hqCity: r.hqCity ?? null, lat: +(r.lat + dy).toFixed(5), lon: +(r.lon + dx).toFixed(5), geoPrecision: r.geoPrecision,
      valuationUsdB: null, valuationDate: null, valuationSource: null, latestRound: rounds[0] ?? null, rounds, founded: r.founded ?? null, employees: r.employees ?? null, website: r.website ?? null,
      founders: r.founders ?? [], yc: null, wikidata: r.qid ?? null, wikipedia: null, sources: r.sources, signals: [], tier: r.tier, evidence: r.evidence, investors: r.investors ?? [], via,
      ...(r.businessId ? { businessId: r.businessId } : {}),
    };
    s.completeness = completeness(s);
    startups.push(s); index(s); st.added++;
  }
}
await saveGeoCache();

/** "…a Munich-based company…" → Munich (checked against the country when geocoded). */
function hubIn(text) {
  return text?.match(HUB_RE)?.slice(1).find(Boolean) ?? null;
}

/** Fill gaps in an existing company; never overwrite. */
function merge(a, b) {
  for (const k of ["summary", "industry", "founded", "website", "legalName", "cordisOrgId", "businessId", "employees"]) if (empty(a[k]) && !empty(b[k])) a[k] = b[k];
  a.wikidata ??= b.qid ?? null;
  if (a.geoPrecision === "country" && b.lat != null && b.geoPrecision !== "country") { [a.lat, a.lon, a.geoPrecision] = [b.lat, b.lon, b.geoPrecision]; a.hqCity ??= b.hqCity ?? null; }
  a.sources = [...a.sources, ...b.sources.filter((x) => !a.sources.some((y) => y.url === x.url && y.name === x.name))];
  a.tags = [...new Set([...(a.tags ?? []), ...(b.tags ?? [])])];
  a.evidence = [...new Set([...(a.evidence ?? []), ...(b.evidence ?? [])])];
  if (b.tier === "confirmed") a.tier = "confirmed";
  a.completeness = completeness(a);
}

/** HTGF lists a town without a country: Germany first, then the largest European place of that name. */
async function placeAnywhere(r) {
  const city = r.anyCity.replace(/\s*[,(].*$/, "").trim();
  // Hub cities resolve whatever country is asked for, so foreign hubs (London, Paris) go to the open search.
  const g = HUBS[city] ? null : await geocodeCity(city, "DE");
  if (g) { Object.assign(r, { country: "Germany", hqCity: city, lat: g[0], lon: g[1], geoPrecision: "city" }); return; }
  try {
    const d = await getJson(`https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name: city, count: "10", language: "en", format: "json" })}`);
    const byIso = Object.fromEntries(Object.entries(EUROPE).map(([n, [iso]]) => [iso, n]));
    const h = (d.results ?? []).filter((x) => byIso[x.country_code]).sort((a, b) => (b.population ?? 0) - (a.population ?? 0))[0];
    if (h) Object.assign(r, { country: byIso[h.country_code], hqCity: city, lat: h.latitude, lon: h.longitude, geoPrecision: "city" });
    await sleep(120);
  } catch { /* unplaced companies are skipped */ }
}

const LABELS = { htgf: "HTGF portfolio", france: "French state startup lists", italy: "Italian startup registers", portugal: "Startup Portugal", govtech: "EU GovTech", h2020: "Horizon 2020 SMEs", innovateUk: "Innovate UK", ror: "ROR companies", wikidata: "Wikidata companies" };
const names = new Set(Object.values(LABELS));
data.sources = [...data.sources.filter((x) => !names.has(x.name)), ...Object.entries(stats).filter(([, s]) => s.added + s.merged).map(([k, s]) => ({ name: LABELS[k], count: s.added + s.merged }))];
data.startups = startups;
data.count = startups.length;
data.generatedAt = new Date().toISOString();
if (process.env.EXPAND_DRY) console.log("dry run: nothing written"); else await writeFile(OUT, JSON.stringify(data));
console.table(stats);
console.log(`✓ ${base} → ${startups.length} companies`);
