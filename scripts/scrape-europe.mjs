#!/usr/bin/env node
/**
 * Scrape every European country (or the ones given) end to end:
 *   1. shared pipeline per country            scripts/scrape.mjs
 *   2. dedicated national register scrapers   scripts/finland, scripts/nordics (see scripts/countries.mjs)
 *      + coverage step: official startup lists and Europe-wide datasets   scripts/expand.mjs
 *      + gaps filled from registers and EU grant files, investor portfolios   scripts/fill.mjs, scripts/portfolios.mjs
 *      + closed companies removed, by official register status   scripts/closed.mjs
 *      + companies that are not startups removed   scripts/relevance.mjs
 *      + missing websites found and verified   scripts/websites.mjs
 *   3. per-country report in startups.json
 *   4. signals (patents, contracts, grants, news) linked to the companies
 *
 *   npm run scrape                 all countries
 *   npm run scrape -- PL CZ EE     only these (the rest of the map is kept)
 *   npm run scrape -- --no-signals
 */
import { spawnSync } from "node:child_process";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { COUNTRIES, byIso, pickCountries } from "./countries.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = resolve(ROOT, "public/data/startups.json");
const args = process.argv.slice(2);
const isos = pickCountries(args);

const step = (script, a = []) => {
  console.log(`\n━━ node ${script} ${a.join(" ")}`);
  const r = spawnSync(process.execPath, [resolve(ROOT, script), ...a], { cwd: ROOT, stdio: "inherit" });
  if (r.status !== 0) console.warn(`  ! ${script} exited with ${r.status}; continuing with the data it left`);
  return r.status === 0;
};

// Kept so the coverage step can fall back to the last run when one of its sources is down.
await mkdir(resolve(ROOT, ".scrape-cache"), { recursive: true });
await copyFile(OUT, resolve(ROOT, ".scrape-cache/previous.json")).catch(() => {});

step("scripts/scrape.mjs", isos.length === COUNTRIES.length ? [] : isos);

// Dedicated register scrapers (grouped so the Nordic script runs once).
const groups = new Map();
for (const iso of isos) {
  const d = byIso.get(iso).dedicated;
  if (!d) continue;
  groups.set(d.script, [...(groups.get(d.script) ?? []), ...d.args]);
}
for (const [script, a] of groups) step(script, a);

step("scripts/expand.mjs");
// Fill empty fields from official files, then link investor portfolios.
step("scripts/fill.mjs");
// Investors: refresh the list, read portfolio pages (time-boxed with CRAWL_MINUTES, resumes next time), link and add companies.
if (!args.includes("--no-investors")) { step("scripts/investors.mjs"); step("scripts/portfolio-crawl.mjs"); }
step("scripts/portfolios.mjs");
// Remove companies that official registers list as dissolved, bankrupt or in liquidation.
step("scripts/closed.mjs");
// Remove companies that are not startups: established, consultancies, public bodies, exited, dormant.
step("scripts/relevance.mjs");
// Find missing websites (time-boxed with WEBSITES_MINUTES; continues where the last run stopped).
step("scripts/websites.mjs");

// Per-country report (after the dedicated scrapers changed their countries).
const data = JSON.parse(await readFile(OUT, "utf8"));
data.countries = COUNTRIES.map((c) => {
  const list = data.startups.filter((s) => s.countryCode === c.iso);
  return { iso: c.iso, name: c.name, total: list.length, confirmed: list.filter((s) => s.tier !== "candidate").length, candidates: list.filter((s) => s.tier === "candidate").length, dedicated: c.dedicated?.register ?? null };
});
data.count = data.startups.length;
await writeFile(OUT, JSON.stringify(data));

// Keyless enrichment (cached, incremental): web rank, hiring, registers, research, UK grants.
step("scripts/enrich.mjs");
if (!args.includes("--no-signals")) step("scripts/build-signals.mjs");

console.log("\nCountry            confirmed  candidates  source");
for (const c of data.countries.filter((x) => isos.includes(x.iso))) {
  console.log(`${c.name.padEnd(18)} ${String(c.confirmed).padStart(9)}  ${String(c.candidates).padStart(10)}  ${c.dedicated ? `register: ${c.dedicated}` : "shared pipeline"}`);
}
console.log(`\n✓ ${data.count} companies on the map`);
