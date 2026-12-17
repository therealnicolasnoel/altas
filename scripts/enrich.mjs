#!/usr/bin/env node
/**
 * Keyless enrichment: adds investor-relevant data to every company in public/data/startups.json.
 * No API keys or accounts. Each step caches what it fetched (scripts/data/enrich/), so reruns are
 * incremental and a failing source keeps its previous results.
 *
 *   tranco     web popularity rank (Tranco top-1M list)                      all companies with a website
 *   wayback    first archived capture of the website (Internet Archive)      all companies with a website
 *   jobs       open roles on public job boards (Greenhouse, Lever, Ashby, Workable, Recruitee)
 *   uk         Companies House bulk register (number, incorporation, status, SIC)      UK
 *   france     SIRENE / RNE via recherche-entreprises (SIREN, creation, headcount, officers, financials)  France
 *   openalex   research output (papers, citations, topics)                   all companies
 *   norway / finland / czechia / estonia   national registers (Brønnøysund, PRH/YTJ, ARES, e-Business Register)
 *   gleif      LEI records for every other country (GLEIF)
 *   ukri       UK public R&D grants (Innovate UK / UKRI Gateway to Research)  UK
 *
 *   npm run enrich                      all steps
 *   ENRICH_ONLY=tranco,jobs npm run enrich
 */
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { ROOT } from "./enrich/lib.mjs";
import { tranco, wayback } from "./enrich/web.mjs";
import { jobs } from "./enrich/jobs.mjs";
import { france, uk } from "./enrich/registers.mjs";
import { czechia, estonia, finland, gleif, norway } from "./enrich/registers2.mjs";
import { openalex, ukri } from "./enrich/research.mjs";

const OUT = resolve(ROOT, "public/data/startups.json");
const RESULTS = (n) => resolve(ROOT, `scripts/data/enrich/${n}.result.json`);
const STEPS = { tranco, uk, france, norway, finland, czechia, estonia, gleif, openalex, ukri, jobs, wayback };
const only = process.env.ENRICH_ONLY?.split(",").map((s) => s.trim()).filter(Boolean);

const data = JSON.parse(await readFile(OUT, "utf8"));
const startups = data.startups;
const results = {};
for (const [name, fn] of Object.entries(STEPS)) {
  if (only && !only.includes(name)) {
    try { results[name] = new Map(Object.entries(JSON.parse(await readFile(RESULTS(name), "utf8")))); } catch { results[name] = new Map(); }
    continue;
  }
  console.log(`› ${name}`);
  const t = Date.now();
  try {
    results[name] = await fn(startups);
    await writeFile(RESULTS(name), JSON.stringify(Object.fromEntries(results[name])));
    console.log(`  ✓ ${results[name].size} companies (${Math.round((Date.now() - t) / 1000)}s)`);
  } catch (e) {
    console.warn(`  ! ${name} failed (${e.message}); keeping previous results`);
    try { results[name] = new Map(Object.entries(JSON.parse(await readFile(RESULTS(name), "utf8")))); } catch { results[name] = new Map(); }
  }
}

// Merge: a small summary on every company (for list/sort/filter) + the full detail (loaded on open).
const strip = ({ at: _a, none: _n, ...v }) => v;
let n = 0;
for (const s of startups) {
  const g = (k) => { const v = results[k].get(s.id); return v ? strip(v) : null; };
  const web = g("tranco"), seen = g("wayback"), job = g("jobs"), reg = g("uk") ?? g("france") ?? g("norway") ?? g("finland") ?? g("czechia") ?? g("estonia") ?? g("gleif"), oa = g("openalex"), gr = g("ukri");
  const summary = {
    webRank: web?.rank ?? null, webSince: seen?.firstSeen ?? null, openRoles: job?.open ?? null,
    registered: reg?.created ?? null, regStatus: reg?.status ?? null, headcount: reg?.headcount ?? null,
    papers: oa?.works ?? null, grants: gr?.count ?? null,
  };
  if (Object.values(summary).every((v) => v == null)) { delete s.traction; delete s.tractionDetail; continue; }
  for (const k of Object.keys(summary)) if (summary[k] == null) delete summary[k];
  s.traction = summary;
  s.tractionDetail = { web, seen, jobs: job, register: reg, research: oa, grants: gr };
  n++;
}
await writeFile(OUT, JSON.stringify(data));
const has = (k) => startups.filter((s) => s.traction?.[k] != null).length;
console.log(`\n✓ ${n} companies enriched · web rank ${has("webRank")} · web since ${has("webSince")} · hiring ${has("openRoles")} · register ${has("registered")} · research ${has("papers")} · UK grants ${has("grants")}`);
