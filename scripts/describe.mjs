#!/usr/bin/env node
/**
 * AI scraper: one comparable description per startup, made of the same parts: product, customer, problem, how it works.
 *
 *   npm run describe                      add the saved descriptions (scripts/data/descriptions.json) to the companies
 *   DESCRIBE_RUN=1 npm run describe       read companies with a free AI model on this computer (Ollama)
 *
 *   DESCRIBE_MINUTES=60    stop after this long; the next run goes on where this one stopped
 *   DESCRIBE_MODEL=…       another installed Ollama model
 *   DESCRIBE_MIN_SCORE=20  only startups with at least this much public evidence (0 to 100)
 *   DESCRIBE_PARALLEL=3    read this many companies at once, on a temporary Ollama server of its own (about 40% faster)
 *   DESCRIBE_IDS=a,b       only these companies, printed instead of saved (DESCRIBE_OUT=file keeps them)
 *
 * The page text comes from scripts/profiles.mjs (corpus/raw, not published). The model gets numbered lines of that text and must say which
 * line each answer comes from. Code then checks the answer against the text; what cannot be found there is left out, never guessed.
 */
import { appendFile, readFile, writeFile } from "node:fs/promises";
import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { ROOT, registrable } from "./enrich/lib.mjs";
import { completeness } from "./lib/quality.mjs";
import { INDUSTRIES, PROMPT, SCHEMA, VERSION, check, lines } from "./lib/describe.mjs";
import { facts } from "./lib/facts.mjs";

const OUT = resolve(ROOT, "public/data/startups.json"), FILE = resolve(ROOT, "scripts/data/descriptions.json"), LOG = resolve(ROOT, "corpus/descriptions.jsonl");
const AT_ONCE = +(process.env.DESCRIBE_PARALLEL ?? 1); let HOST = "http://localhost:11434"; const MODEL = process.env.DESCRIBE_MODEL ?? "llama3.2:3b", ids = process.env.DESCRIBE_IDS?.split(",").filter(Boolean);
const readJson = async (f, or) => JSON.parse(await readFile(f, "utf8").catch(() => or));
const data = JSON.parse(await readFile(OUT, "utf8")), S = data.startups;

async function ask(text) {
  const res = await fetch(`${HOST}/api/chat`, { method: "POST", signal: AbortSignal.timeout(180e3), body: JSON.stringify({ model: MODEL, stream: false, format: SCHEMA, keep_alive: "10m",
    options: { temperature: 0, num_ctx: 3072, num_predict: 260 }, messages: [{ role: "system", content: PROMPT }, { role: "user", content: text }] }) });
  if (!res.ok) throw new Error(`Ollama: HTTP ${res.status}`);
  const j = await res.json(); return JSON.parse(j.message.content);
}

if (process.env.DESCRIBE_RUN || ids) {
  const app = await readJson(resolve(ROOT, "public/data/app/startups.json"), '{"startups":[]}'), group = new Map(app.startups.map((s) => [s.id, s.group])), score = new Map(app.startups.map((s) => [s.id, s.score ?? 0]));
  const done = new Set(); if (existsSync(LOG) && !ids) for (const l of (await readFile(LOG, "utf8")).split("\n")) if (l) { const r = JSON.parse(l); if (r.v === VERSION && Date.now() - new Date(r.at) < 180 * 864e5) done.add(r.id); }
  const MIN = +(process.env.DESCRIBE_MIN_SCORE ?? 0), until = Date.now() + +(process.env.DESCRIBE_MINUTES ?? 60) * 60e3, t0 = Date.now();
  const todo = (ids ? ids.map((i) => S.find((s) => s.id === i)).filter(Boolean) : S.filter((s) => group.get(s.id) === "startup" && score.get(s.id) >= MIN && !done.has(s.id)).sort((a, b) => score.get(b.id) - score.get(a.id)));
  // On a laptop: wait while it runs on battery with less than 30% left.
  const low = () => { try { const t = execFileSync("pmset", ["-g", "batt"], { encoding: "utf8" }); return /Battery Power/.test(t) && +/(\d+)%/.exec(t)[1] < 30; } catch { return false; } };
  if (AT_ONCE > 1) {
    const server = spawn(process.env.OLLAMA ?? "ollama", ["serve"], { stdio: "ignore", env: { ...process.env, OLLAMA_HOST: "127.0.0.1:11500", OLLAMA_NUM_PARALLEL: `${AT_ONCE}` } });
    server.on("error", (e) => { console.log(`  could not start Ollama: ${e.message}`); process.exit(1); });
    process.on("exit", () => server.kill()); for (const x of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(x, () => process.exit(1));
    HOST = "http://127.0.0.1:11500"; for (let i = 0; i < 30 && !(await fetch(HOST).catch(() => null))?.ok; i++) await new Promise((r) => setTimeout(r, 500));
  }
  let n = 0, read = 0, fails = 0; const all = [];
  const queue = todo[Symbol.iterator](), worker = async () => { for (const s of { [Symbol.iterator]: () => ({ next: () => queue.next() }) }) {
    if (Date.now() > until || fails > 4) break;
    if (!ids && n % 20 === 0 && low()) { console.log("  battery low: waiting for the charger"); while (low() && Date.now() < until) await new Promise((r) => setTimeout(r, 60e3)); }
    const raw = await readJson(resolve(ROOT, `corpus/raw/${s.id}.json`), "null"), L = lines(s, raw?.pages ? raw : null); n++;
    if (!L.length) { if (ids) all.push({ id: s.id, name: s.name, none: true }); continue; }
    try {
      const answer = await ask(`Company: ${s.name}\n${L.map((l, i) => `${i + 1}. ${l.t}`).join("\n")}`), r = { v: VERSION, id: s.id, model: MODEL, at: new Date().toISOString().slice(0, 10), site: registrable(s.website), answer };
      read++; fails = 0;
      if (ids) all.push({ name: s.name, lines: L, ...r, ...check(answer, L, s) }); else await appendFile(LOG, JSON.stringify(r) + "\n");
    } catch (e) { console.log(`  ${s.name}: ${e.message}`); if (++fails > 4) { console.log("  the model does not answer: stopping"); break; } }
    if (!ids && read && read % 50 === 0) { const per = (Date.now() - t0) / read; console.log(`  ${read} read · ${(per / 1000).toFixed(1)} s each · ${todo.length - n} to go, about ${((todo.length - n) * per / 36e5).toFixed(1)} h`); }
  } };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  if (ids) { console.log(`${read} read, ${((Date.now() - t0) / 1000 / Math.max(1, read)).toFixed(1)} s each`); if (process.env.DESCRIBE_OUT) await writeFile(process.env.DESCRIBE_OUT, JSON.stringify(all, null, 1)); process.exit(0); }
  // A long run started from an old copy of the companies: only the answers are saved. Run again without DESCRIBE_RUN to add them.
  console.log(`✓ ${read} companies read, answers saved`); process.exit(0);
}

// Publish file: the latest answer per company, plus exact facts read by rule from the same pages (scripts/lib/facts.mjs). No page text.
const RAW = resolve(ROOT, "corpus/raw");
if (existsSync(RAW) && !process.env.DESCRIBE_APPLY) {
  const saved = {}, ai = new Map(); if (existsSync(LOG)) for (const l of (await readFile(LOG, "utf8")).split("\n")) if (l) { const r = JSON.parse(l); ai.set(r.id, r); }
  for (const s of S) {
    const raw = await readJson(resolve(RAW, `${s.id}.json`), "null"), a = ai.get(s.id), site = registrable(s.website), f = raw?.pages && site ? facts(raw, s) : {}, r = {};
    // Answers are checked here, not when they are given, so better rules apply without asking the model again.
    const c = a && a.site === site ? check(a.answer, lines(s, raw?.pages ? raw : null), s) : null;
    if (c?.parts.product) Object.assign(r, { parts: c.parts, url: c.url, at: a.at, ...(c.industry ? { industry: c.industry } : {}) });
    for (const k of ["founded", "employees", "raised"]) if (f[k]) r[k] = { v: f[k].v, url: f[k].url };
    if (Object.keys(r).length) saved[s.id] = { site, ...r };
  }
  await writeFile(FILE, JSON.stringify(saved));
}
const saved = await readJson(FILE, "{}"), n = { descriptions: 0, industry: 0, founded: 0, employees: 0, raised: 0 };
for (const s of S) {
  for (const k of ["industry", "founded", "employees"]) if (s.filled?.[k]?.startsWith("Company website")) { s[k] = null; delete s.filled[k]; }
  const r = saved[s.id]; if (!r || registrable(s.website) !== r.site) continue;
  if (r.parts) n.descriptions++; if (r.raised) n.raised++;
  const fill = (k, v, from) => { if (v && (s[k] == null || s[k] === "")) { s[k] = v; (s.filled ??= {})[k] = from; n[k]++; } };
  fill("industry", INDUSTRIES.includes(r.industry) ? r.industry : null, "Company website, read by AI"); fill("founded", r.founded?.v, "Company website"); fill("employees", r.employees?.v, "Company website");
  s.completeness = completeness(s);
}
await writeFile(OUT, JSON.stringify(data));
console.log(`✓ comparable descriptions: ${n.descriptions} companies · money raised: ${n.raised} · gaps filled: industry ${n.industry}, founded ${n.founded}, team size ${n.employees}`);
