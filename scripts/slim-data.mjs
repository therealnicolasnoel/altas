#!/usr/bin/env node
/**
 * Browser-sized copy of the dataset (runs before `dev` and `build`).
 *
 * public/data/startups.json stays the full canonical file the scrapers read and write. The site
 * loads public/data/app/startups.json instead: the same companies without the fields only the
 * company panel needs (sources, "why listed" evidence, per-round evidence), which move to
 * public/data/app/details/<CC>.json and load when a company from that country is opened.
 * Completeness, latestRound (= rounds[0]) and null fields are rebuilt in the browser (src/dataset.ts).
 */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const IN = resolve(ROOT, "public/data/startups.json");
const OUT_DIR = resolve(ROOT, "public/data/app");

// Same key as roundKey() in src/dataset.ts.
const roundKey = (r) => `${r.date ?? ""}|${r.stage ?? ""}|${r.amountText ?? ""}`;

const t = Date.now();
const data = JSON.parse(await readFile(IN, "utf8"));
const details = new Map(); // country → { id: { sources, evidence, roundEvidence } }
const startups = data.startups.map((s) => {
  const { sources, evidence, completeness, ...rest } = s;
  const cc = s.countryCode || "XX";
  const d = details.get(cc) ?? {};
  d[s.id] = { sources: sources ?? [], evidence: evidence ?? [], roundEvidence: Object.fromEntries((s.rounds ?? []).filter((r) => r.evidence).map((r) => [roundKey(r), r.evidence])) };
  details.set(cc, d);
  // latestRound is always rounds[0] and null fields are restored on load (src/dataset.ts).
  const out = { ...rest, rounds: (s.rounds ?? []).map(({ evidence: _e, ...r }) => r) };
  delete out.latestRound;
  for (const k of Object.keys(out)) if (out[k] == null) delete out[k];
  return out;
});

await rm(OUT_DIR, { recursive: true, force: true });
await mkdir(resolve(OUT_DIR, "details"), { recursive: true });
const slim = JSON.stringify({ ...data, startups });
await writeFile(resolve(OUT_DIR, "startups.json"), slim);
for (const [cc, d] of details) await writeFile(resolve(OUT_DIR, "details", `${cc}.json`), JSON.stringify(d));
const mb = (n) => (n / 1e6).toFixed(1);
console.log(`✓ app data: ${mb(slim.length)} MB (from ${mb(JSON.stringify(data).length)} MB) + ${details.size} detail files · ${Date.now() - t}ms`);
