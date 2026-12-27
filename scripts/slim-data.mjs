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

import { discoveryGroupOf } from "../src/sourceGroups.mjs";
import { classify } from "./lib/relevance.mjs";
import { relevanceOf } from "./lib/relevance-data.mjs";
import { registrable } from "./enrich/lib.mjs";

const t = Date.now();
const data = JSON.parse(await readFile(IN, "utf8"));
const context = await relevanceOf(ROOT); // startup or registered entity, and evidence score of every company
const saved = JSON.parse(await readFile(resolve(ROOT, "scripts/data/descriptions.json"), "utf8").catch(() => "{}")); // scripts/describe.mjs
const similar = JSON.parse(await readFile(resolve(ROOT, "scripts/data/similar.json"), "utf8").catch(() => "{}")), nameOf = new Map(data.startups.map((s) => [s.id, s.name])); // scripts/vectors.mjs
const details = new Map(); // country → { id: { sources, evidence, roundEvidence, traction } }
const startups = data.startups.flatMap((s) => {
  const { sources, evidence, completeness, tractionDetail, filled, vat, ...rest } = s;
  const cc = s.countryCode || "XX", rel = classify(s, context(s));
  if (rel.group === "other" && context.complete) return []; // not a startup; scripts/relevance.mjs removes it at the next scrape
  const d = details.get(cc) ?? {};
  d[s.id] = { sources: sources ?? [], evidence: evidence ?? [], roundEvidence: Object.fromEntries((s.rounds ?? []).filter((r) => r.evidence).map((r) => [roundKey(r), r.evidence])), traction: tractionDetail ?? null, ...(filled && Object.keys(filled).length ? { filled } : {}), ...(rel.why.length ? { why: rel.why } : {}), ...(rel.kind ? { kind: rel.kind } : {}) };
  // The comparable description: product and customer for the table and search, the rest for the panel.
  const p = saved[s.id], ok = p && registrable(s.website) === p.site;
  if (ok && (p.parts || p.raised)) d[s.id].profile = { ...p.parts, ...(p.parts ? { url: p.url, at: p.at } : {}), ...(p.raised ? { raised: p.raised } : {}) };
  details.set(cc, d);
  // latestRound is always rounds[0] and null fields are restored on load (src/dataset.ts).
  const src = [...new Set((sources ?? []).map((x) => discoveryGroupOf(x.name)))];
  const out = { ...rest, group: rel.group, score: rel.score, src, rounds: (s.rounds ?? []).map(({ evidence: _e, ...r }) => r) };
  if (ok && p.parts) { out.product = p.parts.product; out.customer = p.parts.customer; }
  const near = (similar[s.id] ?? []).filter(([id]) => nameOf.has(id)).map(([id]) => [id, nameOf.get(id)]); if (near.length) out.similar = near;
  delete out.latestRound;
  for (const k of Object.keys(out)) if (out[k] == null) delete out[k];
  return [out];
});

await rm(OUT_DIR, { recursive: true, force: true });
await mkdir(resolve(OUT_DIR, "details"), { recursive: true });
const slim = JSON.stringify({ ...data, startups });
await writeFile(resolve(OUT_DIR, "startups.json"), slim);
for (const [cc, d] of details) await writeFile(resolve(OUT_DIR, "details", `${cc}.json`), JSON.stringify(d));
const mb = (n) => (n / 1e6).toFixed(1);
console.log(`✓ app data: ${mb(slim.length)} MB (from ${mb(JSON.stringify(data).length)} MB) + ${details.size} detail files · ${Date.now() - t}ms`);
