#!/usr/bin/env node
/**
 * Startup filter: removes companies that are not startups from the dataset. Part of every scrape, before the website
 * finder. Rules in scripts/lib/relevance.mjs; the startup / registered split is computed by scripts/slim-data.mjs.
 * Every removal is listed with its reason in scripts/data/not-startups.json. Nothing is blocked for good: a company that
 * later raises money or wins an award passes the rules at the next scrape and is back.
 *
 *   npm run relevance        refresh EU award dates from CORDIS, then remove what is not a startup
 *   RELEVANCE_DRY=1          print only, remove nothing
 *   RELEVANCE_OFFLINE=1      skip the refresh
 *   RELEVANCE_TEST=1         also test the rules: investor-backed companies with that evidence hidden, and random picks
 */
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { download, CACHE } from "./lib/bulk.mjs";
import { ROOT } from "./enrich/lib.mjs";
import { csv, zipText } from "./expand/lib.mjs";
import { relevanceOf } from "./lib/relevance-data.mjs";
import { classify, GROUPS } from "./lib/relevance.mjs";

const OUT = resolve(ROOT, "public/data/startups.json"), LOG = resolve(ROOT, "scripts/data/not-startups.json");
const data = JSON.parse(await readFile(OUT, "utf8")), S = data.startups;
const FILE = resolve(ROOT, "scripts/data/cordis-activity.json");

// Year of each company's last EU project, and of its competitive awards (EIC Accelerator, SME Instrument).
if (!process.env.RELEVANCE_OFFLINE) try {
  const orgs = new Set(S.map((s) => String(s.cordisOrgId ?? "")).filter(Boolean)), out = {};
  for (const [url, name] of [["https://cordis.europa.eu/data/cordis-HORIZONprojects-csv.zip", "cordis-horizon.zip"], ["https://cordis.europa.eu/data/cordis-h2020projects-csv.zip", "expand/h2020.zip"]]) {
    const buf = await readFile(await download(url, name, 60)), projects = new Map();
    for (const p of csv(zipText(buf, /^project\.csv$/), ";")) projects.set(p.id, { y: +(p.startDate || p.ecSignatureDate || "").slice(0, 4) || null, k: `${p.fundingScheme} ${p.topics} ${p.masterCall}` });
    for (const o of csv(zipText(buf, /^organization\.csv$/), ";")) {
      const p = orgs.has(o.organisationID) && projects.get(o.projectID);
      if (!p?.y) continue;
      const e = (out[o.organisationID] ??= {});
      e.last = Math.max(e.last ?? 0, p.y);
      if (/SME-2|EIC-ACC|ACCELERATOR/i.test(p.k) && o.role === "coordinator") e.acc = Math.max(e.acc ?? 0, p.y);
      else if (/SME-1/.test(p.k)) e.sme1 = Math.max(e.sme1 ?? 0, p.y);
    }
  }
  if (Object.keys(out).length < 1000) throw new Error("too few companies matched");
  await writeFile(FILE, JSON.stringify(out));
  console.log(`  CORDIS: dates for ${Object.keys(out).length} companies, ${Object.values(out).filter((e) => e.acc).length} EIC Accelerator / SME phase 2`);
} catch (e) { console.warn(`  ! CORDIS dates kept from the last run (${e.message})`); }

const ctx = await relevanceOf(ROOT), res = new Map(S.map((s) => [s, classify(s, ctx(s))]));
const n = Object.fromEntries(GROUPS.map((g) => [g, 0])), kinds = {};
for (const r of res.values()) { n[r.group]++; if (r.kind) { const k = r.kind.replace(/,? (founded )?\d+.*/, ""); kinds[k] = (kinds[k] ?? 0) + 1; } }
console.log("  groups", n, "\n  other:", kinds);

if (process.env.RELEVANCE_TEST) {
  // Investor pages were crawled separately from the other sources: hide them and see whether the rest still finds the startup.
  const held = S.filter((s) => s.investors?.some((i) => i.id?.startsWith("portfolio-")));
  const hid = held.map((s) => { const c = structuredClone(s); c.investors = c.investors.filter((i) => !i.id?.startsWith("portfolio-")); c.evidence = c.evidence.filter((e) => !/^Portfolio of/.test(e)); return classify(c, ctx(s)).group; });
  const g = (l) => Object.fromEntries(GROUPS.map((k) => [k, l.filter((x) => x === k).length]));
  console.log(`  ${held.length} investor-backed companies: with that evidence`, g(held.map((s) => res.get(s).group)), "hidden", g(hid));
  console.log("  investor-backed but other:", held.filter((s) => res.get(s).group === "other").slice(0, 12).map((s) => `${s.name}: ${res.get(s).kind}`));
  console.log("  unicorns in other:", S.filter((s) => s.valuationUsdB && res.get(s).group === "other").map((s) => `${s.name}: ${res.get(s).kind}`));
  console.log("  unicorns", g(S.filter((s) => s.valuationUsdB).map((s) => res.get(s).group)));
  for (const k of GROUPS) {
    const l = S.filter((s) => res.get(s).group === k);
    console.log(`\n## ${k} ${l.length}`);
    for (let i = 0; i < 16; i++) { const s = l[Math.floor(((i + 0.37) * l.length) / 16)], r = res.get(s); console.log(`  ${r.score} ${s.name} ${s.countryCode} ${s.founded ?? "?"} | ${r.kind ?? ""} ${r.why.slice(0, 3).join("; ")}`.slice(0, 210)); }
  }
}

// ---------- remove ----------
const drop = S.filter((s) => res.get(s).group === "other");
if (process.env.RELEVANCE_DRY || process.env.RELEVANCE_TEST) console.log(`  dry run: ${drop.length} of ${S.length} would be removed`);
else if (!ctx.complete) console.warn("  ! signals, trends, award dates or overrides are missing: nothing removed");
else if (drop.length > S.length * 0.35) console.warn(`  ! ${drop.length} of ${S.length} would be removed, more than expected: nothing removed, check the rules or sources`);
else {
  const log = JSON.parse(await readFile(LOG, "utf8").catch(() => "{}")), today = new Date().toISOString().slice(0, 10);
  for (const s of S) if (res.get(s).group !== "other") delete log[s.id]; // came back
  for (const s of drop) log[s.id] = { name: s.name, cc: s.countryCode, why: res.get(s).kind, since: log[s.id]?.since ?? today };
  data.startups = S.filter((s) => res.get(s).group !== "other");
  data.count = data.startups.length;
  const here = new Set(data.startups.map((s) => s.id)), n2 = (cc, t) => data.startups.filter((s) => s.countryCode === cc && (!t || (s.tier === "candidate") === (t === "candidate"))).length;
  for (const c of data.countries ?? []) Object.assign(c, { total: n2(c.iso), confirmed: n2(c.iso, "confirmed"), candidates: n2(c.iso, "candidate") });
  await writeFile(OUT, JSON.stringify(data));
  await writeFile(LOG, JSON.stringify(log));
  // Signals and trend records no longer point at removed companies.
  const SIG = resolve(ROOT, "public/data/signals.json"), TR = resolve(ROOT, "public/data/trends.json");
  const sig = JSON.parse(await readFile(SIG, "utf8")), tr = JSON.parse(await readFile(TR, "utf8"));
  for (const x of sig.signals) if (x.startupIds?.some((id) => !here.has(id))) x.startupIds = x.startupIds.filter((id) => here.has(id));
  for (const id of Object.keys(tr.byCompany)) if (!here.has(id)) delete tr.byCompany[id];
  await writeFile(SIG, JSON.stringify(sig));
  await writeFile(TR, JSON.stringify(tr));
  console.log(`✓ ${drop.length} non-startups removed · ${S.length} → ${data.startups.length} companies`);
}
