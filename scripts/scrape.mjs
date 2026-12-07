#!/usr/bin/env node
/**
 * ATLAS scraper — builds public/data/startups.json
 *
 * Sources (all free, no API keys)
 *   - Wikipedia "List of unicorn startup companies" (European HQs)      scripts/sources/unicorns.mjs
 *   - Y Combinator directory via the open yc-oss dataset (active, EU)   scripts/sources/yc.mjs
 *   - Wikidata items that are instances of "startup company" (EU)       scripts/sources/wikidata.mjs
 *   - EIC Accelerator beneficiaries from CORDIS (EU grant + equity)     scripts/sources/eic.mjs
 *
 * Pipeline
 *   1. Collect records from every source.
 *   2. Link records to Wikidata/Wikipedia (validated by country or website) and enrich:
 *      HQ + coordinates, website, founded, headcount, industry.
 *   3. Merge duplicates across sources (same website domain, or same name + country).
 *   4. Read full Wikipedia articles and extract funding rounds, lead investors and valuations.
 *   5. Geocode: Wikidata coordinates > HQ city (hub table / Open-Meteo) > city in text > capital.
 *   6. Score data completeness; drop records that are little more than a name.
 */
import { writeFile, mkdir, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { domainOf, europeanCountry, EUROPE, inEurope, jitter, nameKey, sleep, slug } from "./lib/util.mjs";
import { articleText, enrichFromWikidata, resolveTitles } from "./lib/wikidata.mjs";
import { extractFunding } from "./lib/rounds.mjs";
import { geocodeCity, HUB_NAMES, HUBS, saveGeoCache } from "./lib/geo.mjs";
import { fromUnicornList } from "./sources/unicorns.mjs";
import { fromYC } from "./sources/yc.mjs";
import { fromWikidataStartups } from "./sources/wikidata.mjs";
import { fromEIC } from "./sources/eic.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = resolve(ROOT, "public/data/startups.json");

const empty = (v) => v == null || v === "" || (Array.isArray(v) && v.length === 0);

/** Fill a's missing fields from b; union list fields. */
function mergeInto(a, b) {
  for (const [k, v] of Object.entries(b)) {
    if (k === "sources") a.sources = [...a.sources, ...v.filter((s) => !a.sources.some((x) => x.url === s.url))];
    else if (k === "tags") a.tags = [...new Set([...(a.tags ?? []), ...v])];
    else if (empty(a[k]) && !empty(v)) a[k] = v;
  }
}

/** Apply Wikidata facts to a record without overwriting what a source already gave. */
function applyWikidata(r, w) {
  if (!w) return;
  r.website ??= w.website;
  r.founded ??= w.founded;
  r.employees ??= w.employees;
  r.industry ??= w.industry;
  r.wikiTitle ??= w.enwiki;
  r.summary ??= w.description ? w.description[0].toUpperCase() + w.description.slice(1) + "." : null;
  if (r.lat == null && w.lat != null) { r.lat = w.lat; r.lon = w.lon; r.geoPrecision = w.geoPrecision; r.hqCity ??= w.hqCity; }
  r.hqCity ??= w.hqCity;
}

const hubFromText = (() => {
  const names = HUB_NAMES.join("|");
  const hq = new RegExp(`(?:headquartered|headquarters|based|located)[^.]{0,40}?\\b(${names})\\b`);
  const any = new RegExp(`\\b(${names})\\b`);
  return (text) => (text ? (text.match(hq) ?? text.match(any))?.[1] ?? null : null);
})();

function completeness(s) {
  const checks = {
    "HQ location": s.geoPrecision !== "country",
    Website: !empty(s.website),
    Description: !empty(s.summary),
    Founded: s.founded != null,
    Industry: !empty(s.industry),
    "Latest round": s.latestRound != null,
    Valuation: s.valuationUsdB != null,
    "Team size": s.employees != null,
    Founders: !empty(s.founders),
  };
  const missing = Object.keys(checks).filter((k) => !checks[k]);
  const have = Object.keys(checks).length - missing.length;
  const score = +(have / Object.keys(checks).length).toFixed(2);
  // complete: ≥7/9 fields; sparse (hidden by default in the UI): ≤3/9 and no valuation.
  // A known valuation (curated list or article) is enough to never count as "sparse".
  const quality = have >= 7 ? "complete" : have >= 4 || checks.Valuation ? "partial" : "sparse";
  return { score, quality, missing };
}

async function main() {
  console.log("› Wikipedia unicorn list…");
  const uni = await fromUnicornList();
  console.log(`  ${uni.records.length} European unicorns`);

  console.log("› Y Combinator directory…");
  const yc = await fromYC();
  console.log(`  ${yc.records.length} active YC companies with a European HQ`);

  console.log("› Wikidata startup companies…");
  const wd = await fromWikidataStartups();
  console.log(`  ${wd.records.length} labelled European startups`);

  console.log("› EIC Accelerator beneficiaries (CORDIS)…");
  const eic = await fromEIC();
  console.log(`  ${eic.records.length} companies`);

  // Try to link YC companies to Wikipedia by name; accept only if the website domain or
  // name + country agree with the Wikidata item (avoids namesakes).
  console.log("› Linking YC companies to Wikipedia…");
  const { qid: ycQid } = await resolveTitles(yc.records.map((r) => r.name));
  const ycInfo = await enrichFromWikidata(Object.values(ycQid));
  let ycLinked = 0;
  for (const r of yc.records) {
    const q = ycQid[r.name];
    const w = q && ycInfo[q];
    if (!w) continue;
    const domainMatch = domainOf(w.website) && domainOf(w.website) === domainOf(r.website);
    const countryMatch = europeanCountry(w.countryLabel ?? "") === r.country && nameKey(w.label ?? "") === nameKey(r.name);
    if (domainMatch || countryMatch) { r.qid = q; ycLinked++; }
  }
  console.log(`  ${ycLinked} linked`);

  console.log("› Enriching from Wikidata…");
  const info = { ...uni.wikidataInfo, ...ycInfo, ...(await enrichFromWikidata(wd.records.map((r) => r.qid))) };
  for (const r of [...uni.records, ...wd.records, ...yc.records]) applyWikidata(r, r.qid && info[r.qid]);

  // Merge: unicorn list first (best curated), then Wikidata, EIC, then YC.
  console.log("› Merging duplicates…");
  const merged = [], byDomain = new Map(), byName = new Map();
  for (const r of [...uni.records, ...wd.records, ...eic.records, ...yc.records]) {
    const d = domainOf(r.website), n = `${nameKey(r.name)}|${r.country}`;
    const hit = (d && byDomain.get(d)) || byName.get(n) || (r.qid && merged.find((m) => m.qid === r.qid));
    if (hit) mergeInto(hit, r);
    else merged.push(r);
    const target = hit ?? r;
    if (d) byDomain.set(d, target);
    byName.set(n, target);
  }
  console.log(`  ${merged.length} unique companies`);

  // Funding rounds + valuations from full article text.
  const withArticle = merged.filter((r) => r.wikiTitle);
  console.log(`› Reading ${withArticle.length} Wikipedia articles for funding rounds…`);
  for (const r of withArticle) {
    try {
      const text = await articleText(r.wikiTitle);
      const f = extractFunding(text);
      r.articleRounds = f.rounds;
      if (r.valuationUsdB == null && f.valuation) {
        r.valuationUsdB = f.valuation.usdB;
        r.valuationDate = f.valuation.date;
        r.valuationSource = "Wikipedia article";
      }
      if (!r.summary && text) r.summary = text.split(/(?<=\.)\s+/).slice(0, 2).join(" ");
    } catch (err) {
      console.warn(`  ! ${r.name}: ${err.message}`);
    }
    await sleep(250);
  }

  console.log("› Geocoding…");
  const startups = [];
  const seen = new Set();
  let dropped = 0, outside = 0;
  for (const r of merged) {
    const [iso, capLat, capLon] = EUROPE[r.country];
    let { lat, lon, geoPrecision, hqCity } = r;
    if (lat == null && hqCity) {
      const g = await geocodeCity(hqCity, iso);
      if (g) [lat, lon, geoPrecision] = [g[0], g[1], "city"];
    }
    if (lat == null) {
      const hub = hubFromText(r.summary);
      if (hub) { [lat, lon] = HUBS[hub]; geoPrecision = "city"; hqCity = hub; }
    }
    if (lat == null) [lat, lon, geoPrecision] = [capLat, capLon, "country"];
    if (!inEurope(lat, lon)) { outside++; console.log(`  – ${r.name}: HQ ${hqCity ?? "?"} is outside Europe`); continue; }
    const [dy, dx] = jitter(r.name, geoPrecision === "country" ? 0.35 : 0.03);

    const rounds = [...(r.articleRounds ?? []).map((x) => ({ ...x, source: "Wikipedia article" })), ...(r.eicRounds ?? []), ...(r.ycRound ? [r.ycRound] : [])]
      .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
    const investorNames = [...new Set(rounds.flatMap((x) => x.leadInvestors ?? []))];

    let id = slug(r.name) || slug(r.qid ?? "x");
    while (seen.has(id)) id += "-2";
    seen.add(id);

    const s = {
      id,
      name: r.name,
      legalName: r.legalName ?? null,
      cordisOrgId: r.cordisOrgId ?? null,
      summary: r.summary ?? null,
      industry: r.industry ?? null,
      tags: r.tags ?? [],
      country: r.country,
      countryCode: iso,
      hqCity: hqCity ?? null,
      lat: +(lat + dy).toFixed(5),
      lon: +(lon + dx).toFixed(5),
      geoPrecision,
      valuationUsdB: r.valuationUsdB ?? null,
      valuationDate: r.valuationDate ?? null,
      valuationSource: r.valuationUsdB != null ? r.valuationSource ?? null : null,
      latestRound: rounds[0] ?? null,
      rounds: rounds.slice(0, 8),
      founded: r.founded ?? null,
      employees: r.employees ?? null,
      website: r.website ?? null,
      founders: r.founders ?? [],
      yc: r.yc ?? null,
      wikidata: r.qid ?? null,
      wikipedia: r.wikiTitle ? `https://en.wikipedia.org/wiki/${encodeURIComponent(r.wikiTitle.replace(/ /g, "_"))}` : null,
      sources: r.sources,
      signals: [],
      memos: [],
      investors: investorNames.map((name) => {
        const round = rounds.find((x) => x.leadInvestors?.includes(name));
        return { id: slug(name), name, type: "Lead investor", round: `${round.stage} · ${round.date}` };
      }),
    };
    s.completeness = completeness(s);
    // Only a name and a country: not worth plotting.
    if (s.completeness.score < 0.2) { dropped++; continue; }
    startups.push(s);
  }
  await saveGeoCache();
  startups.sort((a, b) => (b.valuationUsdB ?? -1) - (a.valuationUsdB ?? -1) || b.completeness.score - a.completeness.score);

  const bySource = (name) => startups.filter((s) => s.sources.some((x) => x.name.startsWith(name))).length;
  const payload = {
    generatedAt: new Date().toISOString(),
    sources: [
      { name: "Wikipedia unicorn list", revid: uni.revid, count: bySource("Wikipedia — List") },
      { name: "Y Combinator (yc-oss)", count: bySource("Y Combinator") },
      { name: "Wikidata startups", count: bySource("Wikidata") },
      { name: "EIC Accelerator", count: bySource("CORDIS") },
    ],
    count: startups.length,
    startups,
  };
  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(payload));

  const q = (k) => startups.filter((s) => s.completeness.quality === k).length;
  console.log(`✓ Wrote ${startups.length} startups → ${OUT}`);
  console.log(`  quality: ${q("complete")} complete, ${q("partial")} partial, ${q("sparse")} sparse · dropped ${dropped} empty, ${outside} outside Europe`);
  console.log(`  with latest round: ${startups.filter((s) => s.latestRound).length} · with valuation: ${startups.filter((s) => s.valuationUsdB != null).length}`);
}

main().catch(async (err) => {
  console.error("✗ Scrape failed:", err);
  // Keep the previous dataset if one exists so deploys don't ship an empty map.
  try { await readFile(OUT); console.error("  Keeping existing data file."); process.exit(0); }
  catch { process.exit(1); }
});
