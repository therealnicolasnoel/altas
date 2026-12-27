#!/usr/bin/env node
/**
 * Vectors: turns what a startup does into numbers, so startups can be compared by meaning. Uses a free model on this computer (Ollama).
 *
 *   npm run vectors
 *
 * Each startup read by the AI scraper (scripts/describe.mjs) gets two vectors, averaged into one:
 *   1. the four parts (product, customer, problem, how it works) and its short description
 *   2. the text of its own website
 * Its own name and investors' names are taken out first, so that nothing matches on a name. Country, stage and funding are not in the
 * vector: they are filters. The vectors stay in corpus/vectors (not published); the closest startups go to scripts/data/similar.json.
 * Pairs less alike than 0.4 (of 1) are left out: below that they are often wrong.
 * Only new or changed startups are sent to the model.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { ROOT } from "./enrich/lib.mjs";
import { check, lines } from "./lib/describe.mjs";

const DIR = resolve(ROOT, "corpus/vectors"), MODEL = "nomic-embed-text", DIM = 768, NEAR = 5;
const json = async (f, or) => JSON.parse(await readFile(resolve(ROOT, f), "utf8").catch((e) => { if (or == null) throw e; return or; }));
await mkdir(DIR, { recursive: true });
const S = new Map((await json("public/data/startups.json")).startups.map((s) => [s.id, s])), startup = new Set((await json("public/data/app/startups.json")).startups.filter((s) => s.group === "startup").map((s) => s.id));
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const investors = new RegExp(`(?<![\\p{L}\\p{N}])(${(await json("public/data/investors.json")).investors.map((v) => v.name).filter((n) => n.length > 5).sort((a, b) => b.length - a.length).map(esc).join("|")})(?![\\p{L}\\p{N}])`, "giu");
// Where and when a company was founded is not what it does. Encyclopedia texts are full of it and would match on nationality.
const places = [...new Set([...S.values()].flatMap((s) => [s.country, s.hqCity]).filter((x) => x && x.length > 3))].map(esc).join("|");
const BOILER = [
  /\([^)]*(formerly|pronounced|stylized|\[|natively|listen)[^)]*\)/gi,
  /,?\s*\b(and )?(was |is |are |were )?(founded|established|headquartered|headquarters|incorporated|based|launched)\b[^.;]{0,30}?\b(in|by|at)\b[^.;]*?(?=[.;]|,? (that|which|and) |$)/gi,
  /\b(Austrian|Belgian|British|Bulgarian|Croatian|Czech|Danish|Dutch|English|Estonian|European|Finnish|French|German|Greek|Hungarian|Icelandic|Irish|Italian|Latvian|Lithuanian|Norwegian|Polish|Portuguese|Romanian|Scottish|Serbian|Slovak|Slovenian|Spanish|Swedish|Swiss|Turkish|Ukrainian|American|multinational)(-\w+)?\b/g,
  new RegExp(`(?<![\\p{L}])(${places})(?![\\p{L}])`, "gu"), /\b(SE|GmbH|AB|AS|Oy|Oyj|Ltd|Limited|Inc|B\.?V|S\.?A\.?S?|AG|plc|publ)\b\.?/g, /\b(19|20)\d\d\b/g,
];
const what = (t) => BOILER.reduce((x, re) => x.replace(re, " "), t).replace(/\s+/g, " ");
const LABEL = { product: "Product", customer: "Customer", problem: "Problem", how: "How it works" };

const answers = new Map(); for (const l of (await readFile(resolve(ROOT, "corpus/descriptions.jsonl"), "utf8")).split("\n")) if (l) { const r = JSON.parse(l); answers.set(r.id, r); }
const items = [];
for (const r of answers.values()) {
  const s = S.get(r.id); if (!s || !startup.has(r.id)) continue;
  const raw = await json(`corpus/raw/${r.id}.json`, "{}"), L = lines(s, raw.pages ? raw : null), p = check(r.answer, L, s).parts; if (!p.product) continue;
  const clean = (t) => t.replace(new RegExp(`(?<![\\p{L}\\p{N}])${esc(s.name)}(?![\\p{L}\\p{N}])`, "giu"), "the company").replace(investors, "").replace(/\s+/g, " ").slice(0, 2000);
  const about = s.summary && !/part in \d+ Horizon/.test(s.summary) ? s.summary.slice(0, 400) : "";
  items.push({ id: s.id, texts: [clean(`${Object.entries(LABEL).filter(([k]) => p[k]).map(([k, n]) => `${n}: ${p[k]}`).join(". ")}. ${what(about)}`), clean(what(L.map((l) => l.t).join(" ")))] });
}

// Reuse vectors of unchanged text.
const index = await json("corpus/vectors/index.json", '{"keys":[]}'), old = await readFile(resolve(DIR, "vectors.f32")).catch(() => Buffer.alloc(0)), oldV = new Float32Array(old.buffer.slice(old.byteOffset, old.byteOffset + old.length)), at = new Map(index.keys.map((k, i) => [k, i]));
const key = (t) => createHash("md5").update(MODEL + t).digest("hex"), unit = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
const texts = items.flatMap((x) => x.texts), keys = texts.map(key), vec = keys.map((k) => (at.has(k) ? oldV.subarray(at.get(k) * DIM, (at.get(k) + 1) * DIM) : null)), missing = vec.flatMap((v, i) => (v ? [] : [i]));
console.log(`  ${items.length} startups · ${missing.length / 2} to turn into vectors`);
for (let i = 0; i < missing.length; i += 64) {
  const b = missing.slice(i, i + 64), res = await fetch("http://localhost:11434/api/embed", { method: "POST", signal: AbortSignal.timeout(180e3), body: JSON.stringify({ model: MODEL, truncate: true, input: b.map((k) => `search_document: ${texts[k]}`) }) });
  if (!res.ok) throw new Error(`Ollama: HTTP ${res.status}`);
  (await res.json()).embeddings.forEach((v, j) => { vec[b[j]] = Float32Array.from(unit(v)); });
}
const all = new Float32Array(vec.length * DIM); vec.forEach((v, i) => all.set(v, i * DIM));
await writeFile(resolve(DIR, "vectors.f32"), Buffer.from(all.buffer)); await writeFile(resolve(DIR, "index.json"), JSON.stringify({ model: MODEL, dim: DIM, order: "two per startup: description, website", ids: items.map((x) => x.id), keys }));

// What all startups have in common says nothing about one of them: subtract the average before comparing.
const V = [0, 1].map((w) => { const m = new Float64Array(DIM); items.forEach((_, i) => { for (let d = 0; d < DIM; d++) m[d] += vec[2 * i + w][d] / items.length; }); return items.map((_, i) => unit(Array.from(vec[2 * i + w], (x, d) => x - m[d]))); });
const one = items.map((_, i) => Float32Array.from(unit(V[0][i].map((x, d) => x + V[1][i][d])))), similar = {};
for (let i = 0; i < one.length; i++) {
  const best = []; for (let j = 0; j < one.length; j++) if (j !== i) { let c = 0; for (let d = 0; d < DIM; d++) c += one[i][d] * one[j][d]; if (best.length < NEAR || c > best.at(-1)[0]) { best.push([c, j]); best.sort((a, b) => b[0] - a[0]); if (best.length > NEAR) best.pop(); } }
  similar[items[i].id] = best.filter(([c]) => c >= +(process.env.VECTORS_MIN ?? 0.4)).map(([c, j]) => [items[j].id, +c.toFixed(2)]);
}
await writeFile(resolve(ROOT, "scripts/data/similar.json"), JSON.stringify(similar));
console.log(`✓ vectors for ${items.length} startups · ${Object.values(similar).filter((x) => x.length).length} with similar startups`);
