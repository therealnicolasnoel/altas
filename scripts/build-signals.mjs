#!/usr/bin/env node
/**
 * ATLAS signal scraper — builds public/data/signals.json (run after `npm run scrape`).
 *
 *   pre-inception  ERC Proof of Concept grants (research testing commercial potential)   CORDIS
 *   research       EIC Pathfinder / Transition (deep tech moving to market)               CORDIS
 *   grant          EIC Accelerator awards (startup grant + equity)                        CORDIS
 *   funding        Share issues registered in national trade registers (Finland: PRH)   startups.json rounds
 *   patent         European patent publications by tracked startups                       EPO Linked Data
 *   contract       EU public-contract awards won by tracked startups                      TED
 *   news           Startup, funding and VC-fund news                                      RSS + Google News
 *
 * Every signal carries `startupIds` linking it to companies in startups.json (may be empty).
 * Non-news signals carry coordinates and are drawn on the map.
 */
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { jitter } from "./lib/util.mjs";
import { buildIndex } from "./lib/match.mjs";
import { cordisSignals } from "./signals/cordis.mjs";
import { patentSignals } from "./signals/patents.mjs";
import { contractSignals } from "./signals/contracts.mjs";
import { newsSignals } from "./signals/news.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const STARTUPS = resolve(ROOT, "public/data/startups.json");
const OUT = resolve(ROOT, "public/data/signals.json");

// SIGNALS_ONLY=cordis,news reruns only those steps and keeps the rest from the previous run.
const ONLY = process.env.SIGNALS_ONLY ? new Set(process.env.SIGNALS_ONLY.split(",")) : null;

async function step(label, fn, key) {
  if (ONLY && !ONLY.has(key)) { console.log(`› ${label}: skipped (SIGNALS_ONLY)`); return null; }
  console.log(`› ${label}…`);
  const t = Date.now();
  try {
    const r = await fn();
    console.log(`  ${r.length} signals (${((Date.now() - t) / 1000).toFixed(0)}s)`);
    return r;
  } catch (err) {
    console.warn(`  ! ${label} failed: ${err.message}`);
    return null; // keep going; previous signals of this kind are reused below
  }
}

/** Share issues the Finland scraper stored as rounds (source "PRH trade register"), last 3 years. */
// Trade registers whose filings become funding signals: round source → company page.
const REGISTERS = {
  "PRH trade register": { url: (id) => `https://tietopalvelu.ytj.fi/yritys/${id}`, type: "Share issue registered", verb: "issued new shares" },
  "Brønnøysund register": { url: (id) => `https://virksomhet.brreg.no/nb/oppslag/enheter/${id}`, type: "Share capital change registered", verb: "changed its share capital" },
};

function registerSignals(startups) {
  const since = `${new Date().getFullYear() - 3}`;
  return startups.flatMap((s) => s.rounds
    .filter((r) => REGISTERS[r.source] && r.date >= since)
    .map((r) => {
      const reg = REGISTERS[r.source];
      const day = r.evidence.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? `${r.date}-01`;
      return {
        id: `reg-${s.countryCode.toLowerCase()}-${s.businessId}-${day}`,
        category: "funding",
        type: reg.type,
        title: `${s.name} ${reg.verb}`,
        summary: `${r.evidence}. Trade-register filing; the amount raised and investors are not public.`,
        date: day,
        url: reg.url(s.businessId),
        source: r.source,
        lat: s.lat, lon: s.lon, place: s.hqCity ?? s.country, countryCode: s.countryCode,
        org: s.legalName ?? s.name,
        startupIds: [s.id],
      };
    }));
}

async function main() {
  const { startups } = JSON.parse(await readFile(STARTUPS, "utf8"));
  const index = buildIndex(startups);
  let previous = [];
  try { previous = JSON.parse(await readFile(OUT, "utf8")).signals; } catch { /* first run */ }

  // Individually searched in the news: the most valuable / recently funded companies and the most active investors.
  const companyQueries = [...startups]
    .filter((s) => s.valuationUsdB != null || s.latestRound?.amountUsdM >= 20)
    .sort((a, b) => (b.valuationUsdB ?? 0) - (a.valuationUsdB ?? 0))
    .slice(0, 80).map((s) => s.name);
  const investorFreq = new Map();
  for (const s of startups) for (const i of s.investors) investorFreq.set(i.name, (investorFreq.get(i.name) ?? 0) + 1);
  const fundQueries = [...investorFreq.entries()]
    .filter(([n]) => !/^(Y Combinator|European Innovation Council)$/.test(n))
    .sort((a, b) => b[1] - a[1]).slice(0, 40).map(([n]) => n);

  const parts = {
    cordis: await step("CORDIS grants (ERC PoC, EIC)", () => cordisSignals(index), "cordis"),
    funding: await step("Share issues (trade registers)", async () => registerSignals(startups), "funding"),
    patents: await step("EPO patents", () => patentSignals(startups, index), "patents"),
    contracts: await step("TED public contracts", () => contractSignals(startups, index), "contracts"),
    news: await step(`News (${companyQueries.length} companies, ${fundQueries.length} funds)`, () => newsSignals(index, { companyQueries, fundQueries }), "news"),
  };
  // Reused signals were jittered last run; company-located ones follow their company's current position.
  const byId = new Map(startups.map((s) => [s.id, s]));
  const reused = new Set();
  const prevBy = (pred) => previous.filter(pred).map((s) => {
    reused.add(s);
    const st = (s.category === "patent" || s.category === "contract") && byId.get(s.startupIds[0]);
    if (st) { reused.delete(s); return { ...s, lat: st.lat, lon: st.lon }; }
    return s;
  });
  const all = [
    ...(parts.cordis ?? prevBy((s) => s.source === "CORDIS")),
    ...(parts.funding ?? prevBy((s) => s.category === "funding")),
    ...(parts.patents ?? prevBy((s) => s.category === "patent")),
    ...(parts.contracts ?? prevBy((s) => s.category === "contract")),
    ...(parts.news ?? prevBy((s) => s.category === "news")),
  ];

  const seen = new Set();
  const signals = all.filter((s) => !seen.has(s.id) && seen.add(s.id));

  // Spread map markers so signals at the same spot (a company's own dot) stay visible.
  for (const s of signals) {
    if (s.lat == null || reused.has(s)) continue;
    const [dy, dx] = jitter(s.id, 0.06);
    s.lat = +(s.lat + dy).toFixed(5);
    s.lon = +(s.lon + dx).toFixed(5);
  }
  signals.sort((a, b) => b.date.localeCompare(a.date));

  const counts = {};
  for (const s of signals) counts[s.category] = (counts[s.category] ?? 0) + 1;
  await writeFile(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), counts, signals }));
  const linked = signals.filter((s) => s.startupIds.length).length;
  console.log(`✓ Wrote ${signals.length} signals → ${OUT}`);
  console.log(`  ${JSON.stringify(counts)} · ${linked} linked to tracked startups`);
}

main().catch((err) => { console.error("✗ Signals failed:", err); process.exit(1); });
