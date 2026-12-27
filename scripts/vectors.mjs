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
 * vector: they are filters. The full vectors stay in corpus/vectors (not published); the closest startups go to scripts/data/similar.json,
 * and a compressed copy (128 numbers) with map positions, topic clusters and search words goes to public/data/semantic*.json for the site.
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
  items.push({ id: s.id, topic: `${p.product}. ${p.customer ?? ""}`, words: `${Object.values(p).join(" ")} ${about}`, texts: [clean(`${Object.entries(LABEL).filter(([k]) => p[k]).map(([k, n]) => `${n}: ${p[k]}`).join(". ")}. ${what(about)}`), clean(what(L.map((l) => l.t).join(" ")))] });
}

// Reuse vectors of unchanged text.
const key = (t) => createHash("md5").update(MODEL + t).digest("hex"), unit = (v) => { const n = Math.hypot(...v) || 1; return v.map((x) => x / n); };
async function embed(store, texts, extra = {}) {
  const index = await json(`corpus/vectors/${store}.json`, '{"keys":[]}'), old = await readFile(resolve(DIR, `${store}.f32`)).catch(() => Buffer.alloc(0)), oldV = new Float32Array(old.buffer.slice(old.byteOffset, old.byteOffset + old.length)), at = new Map(index.keys.map((k, i) => [k, i]));
  const keys = texts.map(key), vec = keys.map((k) => (at.has(k) ? oldV.slice(at.get(k) * DIM, (at.get(k) + 1) * DIM) : null)), missing = vec.flatMap((v, i) => (v ? [] : [i]));
  console.log(`  ${store}: ${texts.length} texts · ${missing.length} to turn into vectors`);
  for (let i = 0; i < missing.length; i += 64) {
    const b = missing.slice(i, i + 64), res = await fetch("http://localhost:11434/api/embed", { method: "POST", signal: AbortSignal.timeout(180e3), body: JSON.stringify({ model: MODEL, truncate: true, input: b.map((k) => texts[k]) }) });
    if (!res.ok) throw new Error(`Ollama: HTTP ${res.status}`);
    (await res.json()).embeddings.forEach((v, j) => { vec[b[j]] = Float32Array.from(unit(v)); });
  }
  const all = new Float32Array(vec.length * DIM); vec.forEach((v, i) => all.set(v, i * DIM));
  await writeFile(resolve(DIR, `${store}.f32`), Buffer.from(all.buffer)); await writeFile(resolve(DIR, `${store}.json`), JSON.stringify({ model: MODEL, dim: DIM, ...extra, keys }));
  return vec;
}
const vec = await embed("startups", items.flatMap((x) => x.texts.map((t) => `search_document: ${t}`)), { order: "two per startup: description, website", ids: items.map((x) => x.id) });

// What all startups have in common says nothing about one of them: subtract the average before comparing.
const V = [0, 1].map((w) => { const m = new Float64Array(DIM); items.forEach((_, i) => { for (let d = 0; d < DIM; d++) m[d] += vec[2 * i + w][d] / items.length; }); return items.map((_, i) => unit(Array.from(vec[2 * i + w], (x, d) => x - m[d]))); });
const one = items.map((_, i) => Float32Array.from(unit(V[0][i].map((x, d) => x + V[1][i][d])))), similar = {};
for (let i = 0; i < one.length; i++) {
  const best = []; for (let j = 0; j < one.length; j++) if (j !== i) { let c = 0; for (let d = 0; d < DIM; d++) c += one[i][d] * one[j][d]; if (best.length < NEAR || c > best.at(-1)[0]) { best.push([c, j]); best.sort((a, b) => b[0] - a[0]); if (best.length > NEAR) best.pop(); } }
  similar[items[i].id] = best.filter(([c]) => c >= +(process.env.VECTORS_MIN ?? 0.4)).map(([c, j]) => [items[j].id, +c.toFixed(2)]);
}
await writeFile(resolve(ROOT, "scripts/data/similar.json"), JSON.stringify(similar));

// ---- The semantic map and search on the site (public/data/semantic.json and semantic-words.json)
const n = one.length, random = (() => { let a = 42; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })();
const dot = (a, b) => { let c = 0; for (let d = 0; d < a.length; d++) c += a[d] * b[d]; return c; };

// 1. Compress 768 numbers to the 128 directions in which startups differ most (principal components, by repeated multiplication).
const SMALL = Math.min(128, n - 1);
let basis = Array.from({ length: SMALL }, () => Float64Array.from({ length: DIM }, () => random() - 0.5));
const straighten = (B) => { for (let i = 0; i < B.length; i++) { for (let j = 0; j < i; j++) { const c = dot(B[i], B[j]); for (let d = 0; d < DIM; d++) B[i][d] -= c * B[j][d]; } const l = Math.hypot(...B[i]); for (let d = 0; d < DIM; d++) B[i][d] /= l; } return B; };
straighten(basis);
for (let it = 0; it < 12; it++) basis = straighten(basis.map((b) => { const o = new Float64Array(DIM); for (const v of one) { const c = dot(v, b); for (let d = 0; d < DIM; d++) o[d] += c * v[d]; } return o; }));
const shrink = (v) => basis.map((b) => dot(v, b)), small = one.map((v) => unit(shrink(v)));
const pack = (rows) => { const out = Buffer.alloc(rows.length * SMALL), scale = []; rows.forEach((v, i) => { const m = Math.max(...v.map(Math.abs)) || 1; scale.push(+m.toFixed(4)); v.forEach((x, d) => out.writeInt8(Math.round((x / m) * 127), i * SMALL + d)); }); return { data: out.toString("base64"), scale }; };

// 2. Topic clusters: k-means, best of 8 starts, then numbered biggest first.
const K = Math.max(3, Math.min(16, Math.round(Math.sqrt(n / 2)))); // 16 = colours on the map
let best = null;
for (let run = 0; run < 8; run++) {
  const C = [small[Math.floor(random() * n)]]; // start far apart (k-means++)
  while (C.length < K) { const w = small.map((v) => Math.min(...C.map((c) => 1 - dot(v, c))) ** 2), sum = w.reduce((a, b) => a + b, 0); let r = random() * sum, i = 0; while (i < n - 1 && (r -= w[i]) > 0) i++; C.push(small[i]); }
  let a = [], fit = 0;
  for (let it = 0; it < 40; it++) {
    fit = 0; const next = small.map((v) => { let m = -2, k = 0; C.forEach((c, i) => { const x = dot(v, c); if (x > m) { m = x; k = i; } }); fit += m; return k; });
    if (next.every((k, i) => k === a[i])) break; a = next;
    for (let k = 0; k < K; k++) { const m = new Array(SMALL).fill(0); let l = 0; small.forEach((v, i) => { if (a[i] === k) { l++; for (let d = 0; d < SMALL; d++) m[d] += v[d]; } }); if (l) C[k] = unit(m); }
  }
  if (!best || fit > best.fit) best = { fit, a };
}
const size = Array(K).fill(0); best.a.forEach((k) => size[k]++);
const order = [...size.keys()].filter((k) => size[k]).sort((a, b) => size[b] - size[a]), cl = best.a.map((k) => order.indexOf(k));

// 3. Name each cluster by the words that set its products apart from those of the other clusters.
const DULL = new Set("the and for with that from into its their this are was has have can not all any our who using use used based company companies platform platforms software solution solutions service services system systems technology technologies product products provider tool tools powered business businesses customers customer users user organizations organisations people teams team industry industries enterprise enterprises operators other such like including new high large small various different professional professionals smart digital products more makers advanced native driven global manufacturers developers individuals ai-powered ai-native ai-based non real time firms buyers of to in on at by as is or an it we app apps model industrial".split(" "));
const wordsOf = (t) => (t.toLowerCase().match(/[\p{L}][\p{L}\p{N}-]+/gu) ?? []).filter((w) => !DULL.has(w)), stem = (w) => w.replace(/ies$/, "y").replace(/s$/, "");
const count = order.map(() => new Map()), shape = new Map();
items.forEach((x, i) => { const w = wordsOf(x.topic); for (const g of new Set([...w, ...w.slice(1).map((b, j) => `${w[j]} ${b}`)].filter((g) => x.topic.toLowerCase().includes(g)))) { const s = g.split(" ").map(stem).join(" "), f = shape.get(s) ?? new Map(); f.set(g, (f.get(g) ?? 0) + 1); shape.set(s, f); count[cl[i]].set(s, (count[cl[i]].get(s) ?? 0) + 1); } });
const clusters = count.map((m, k) => {
  const l = [...m].filter(([, c]) => c >= Math.max(3, size[order[k]] * 0.06)).map(([g, c]) => { const all = count.reduce((x, o) => x + (o.get(g) ?? 0), 0), here = c / size[order[k]], there = (all - c) / (n - size[order[k]]); return [g, here * Math.log((here + 0.002) / (there + 0.002)) * (g.includes(" ") ? 2.2 : 1)]; }).sort((a, b) => b[1] - a[1]);
  const words = [], seen = new Set(); for (const [g] of l) { if (g.split(" ").some((w) => seen.has(w))) continue; g.split(" ").forEach((w) => seen.add(w)); words.push([...shape.get(g)].sort((a, b) => b[1] - a[1])[0][0].replace(/\b(ai|ev|hr|crm|b2b|iot|dna|rna|3d)\b/g, (x) => x.toUpperCase())); if (words.length === 3) break; }
  const t = words.join(" · "); return { label: t[0].toUpperCase() + t.slice(1), size: size[order[k]] };
});

// 4. Places on the map: startups alike in meaning end up close together (UMAP, three dimensions, scaled into a ball).
const { UMAP } = await import("umap-js");
let P = await new UMAP({ nComponents: 3, nNeighbors: Math.max(8, Math.min(30, Math.round(n / 50))), minDist: 0.12, random, distanceFn: (a, b) => 1 - dot(a, b) }).fitAsync(small.map((v) => [...v]));
for (let d = 0; d < 3; d++) { const c = P.map((p) => p[d]), mid = [...c].sort((a, b) => a - b)[n >> 1], mean = c.reduce((a, b) => a + b, 0) / n, sd = Math.sqrt(c.reduce((a, b) => a + (b - mean) ** 2, 0) / n); P.forEach((p) => { p[d] = (p[d] - mid) / sd; }); }
const far = P.map((p) => Math.hypot(...p)).sort((a, b) => a - b)[Math.floor(n * 0.98)]; P = P.map((p) => p.map((x) => Math.round((x / far) * 920)));

// 5. The words people may search with. A search on the site adds up the vectors of its words, rare words counting more.
const seenIn = new Map(); for (const x of items) for (const w of new Set(x.words.toLowerCase().match(/[a-z0-9][a-z0-9-]+/g) ?? [])) if (/[a-z]/.test(w)) seenIn.set(w, (seenIn.get(w) ?? 0) + 1);
const STOP = new Set("the and for with that from into its their this are was has have can not all any our who which they them these those of to in on at by as is it be or an we you he she his her will been were than then also more most very such".split(" "));
const vocab = [...seenIn].filter(([w, c]) => c >= 2 && !STOP.has(w) && !w.endsWith("-")).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 4000);
const W = await embed("words", vocab.map(([w]) => `search_query: ${w}`)), mean = new Float64Array(DIM); for (const v of W) for (let d = 0; d < DIM; d++) mean[d] += v[d] / W.length;
const packedWords = pack(W.map((v, i) => { const l = Math.log(n / vocab[i][1]); return shrink(unit(Array.from(v, (x, d) => x - mean[d]))).map((x) => x * l); }));

const rowOf = new Map(items.map((x, i) => [x.id, i])), links = new Set(); items.forEach((x, i) => similar[x.id].forEach(([id]) => { const j = rowOf.get(id); links.add(i < j ? `${i},${j}` : `${j},${i}`); }));
await writeFile(resolve(ROOT, "public/data/semantic.json"), JSON.stringify({ model: MODEL, dim: DIM, small: SMALL, at: new Date().toISOString().slice(0, 10), ids: items.map((x) => x.id), clusters, cl, pos: P.flat(), links: [...links].flatMap((l) => l.split(",").map(Number)), vectors: pack(small).data }));
await writeFile(resolve(ROOT, "public/data/semantic-words.json"), JSON.stringify({ words: vocab.map(([w]) => w), vectors: packedWords.data, scale: packedWords.scale }));
console.log(clusters.map((c) => `    ${String(c.size).padStart(4)}  ${c.label}`).join("\n"));
console.log(`✓ vectors for ${n} startups · ${Object.values(similar).filter((x) => x.length).length} with similar startups · ${clusters.length} clusters · ${links.size} links · ${vocab.length} search words`);
