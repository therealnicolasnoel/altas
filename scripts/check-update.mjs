#!/usr/bin/env node
/**
 * Safety check after an update: compares the new files with the last commit and writes what changed to
 * public/data/updates.json (the site shows it). If far too much disappeared, a source was probably down: the
 * published files go back to the last commit and the script ends with an error, so nothing bad reaches the site.
 *
 *   node scripts/check-update.mjs daily|weekly
 */
import { spawnSync } from "node:child_process";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT } from "./lib/steps.mjs";

const kind = process.argv[2] ?? "daily", FILES = ["startups", "investors", "signals"].map((n) => `public/data/${n}.json`), LOG = resolve(ROOT, "public/data/updates.json");
const git = (...a) => spawnSync("git", a, { cwd: ROOT, encoding: "utf8", maxBuffer: 5e8 });
const parse = (t, d) => { try { return JSON.parse(t); } catch { return d; } };
const read = (f) => parse(readFileSync(resolve(ROOT, f), "utf8"), null), old = (f) => parse(git("show", `HEAD:${f}`).stdout, null);
const [s0, i0, g0] = FILES.map(old), [s1, i1, g1] = FILES.map(read);
const by = (l, f) => { const m = {}; for (const x of l) { const k = f(x) ?? "?"; m[k] = (m[k] ?? 0) + 1; } return m; };

const problems = [];
if (!s1?.startups || !i1?.investors || !g1?.signals) problems.push("a file cannot be read");
else if (s0 && i0 && g0) {
  const drop = (what, a, b, share, min = 0) => { if (a >= min && b < a * (1 - share)) problems.push(`${what}: ${a} → ${b}`); };
  drop("companies", s0.startups.length, s1.startups.length, 0.05);
  drop("investors", i0.investors.length, i1.investors.length, 0.08);
  drop("investor links", s0.startups.reduce((n, s) => n + s.investors.length, 0), s1.startups.reduce((n, s) => n + s.investors.length, 0), 0.08);
  drop("funding rounds", s0.startups.reduce((n, s) => n + s.rounds.length, 0), s1.startups.reduce((n, s) => n + s.rounds.length, 0), 0.1);
  drop("websites", s0.startups.filter((s) => s.website).length, s1.startups.filter((s) => s.website).length, 0.08);
  drop("companies with founders", s0.startups.filter((s) => s.founders?.length).length, s1.startups.filter((s) => s.founders?.length).length, 0.1, 100);
  const c0 = by(s0.startups, (s) => s.countryCode), c1 = by(s1.startups, (s) => s.countryCode); for (const k in c0) drop(`companies in ${k}`, c0[k], c1[k] ?? 0, 0.2, 100);
  const k0 = by(g0.signals, (s) => s.category), k1 = by(g1.signals, (s) => s.category); for (const k in k0) drop(`${k} signals`, k0[k], k1[k] ?? 0, 0.2, 50);
  if (new Set(s1.startups.map((s) => s.id)).size !== s1.startups.length) problems.push("two companies share an id");
}
for (const f of FILES) if (statSync(resolve(ROOT, f)).size > 95e6) problems.push(`${f} is close to GitHub's 100 MB limit`);
const steps = parse((() => { try { return readFileSync(resolve(ROOT, ".scrape-cache/steps.json"), "utf8"); } catch { return ""; } })(), []);
const log = parse((() => { try { return readFileSync(LOG, "utf8"); } catch { return ""; } })(), { runs: [] }), at = new Date().toISOString();

if (problems.length) {
  console.error(`✗ Update held back:\n  ${problems.join("\n  ")}`);
  git("checkout", "HEAD", "--", ...FILES);
  log.runs = [{ at, kind, heldBack: problems.slice(0, 10), steps }, ...log.runs].slice(0, 60);
  writeFileSync(LOG, JSON.stringify(log, null, 1));
  process.exit(1);
}
const had = new Map(s0.startups.map((s) => [s.id, s])), has = new Set(s1.startups.map((s) => s.id)), hadInv = new Set(i0.investors.map((v) => v.id));
const added = s1.startups.filter((s) => !had.has(s.id)), links = s1.startups.reduce((n, s) => n + (had.has(s.id) ? s.investors.filter((i) => !had.get(s.id).investors.some((j) => j.id === i.id)).length : 0), 0);
const newInv = i1.investors.filter((v) => !hadInv.has(v.id));
const run = { at, kind, companies: s1.startups.length, investors: i1.investors.length, added: added.length, removed: s0.startups.filter((s) => !has.has(s.id)).length, newInvestors: newInv.length, newLinks: links, names: added.slice(0, 40).map((s) => s.name), steps };
writeFileSync(LOG, JSON.stringify({ at, runs: [run, ...log.runs].slice(0, 60) }, null, 1));
console.log(`✓ ${kind} update: +${run.added} −${run.removed} companies, +${run.newInvestors} investors, ${links} new links to companies already on the map`);
