// Shared helpers for the keyless enrichment sources (scripts/enrich.mjs).
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { UA, domainOf, nameKey, sleep } from "../lib/util.mjs";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const CACHE = (n) => resolve(ROOT, `scripts/data/enrich/${n}.json`);
export { domainOf, nameKey, sleep };

/** Per-source cache keyed by company id: { id: { at, ...data } | { at, none: true } }. */
export async function cache(name) {
  let data = {};
  try { data = JSON.parse(await readFile(CACHE(name), "utf8")); } catch { /* first run */ }
  let dirty = 0;
  const save = async () => {
    await mkdir(dirname(CACHE(name)), { recursive: true });
    await writeFile(CACHE(name) + ".tmp", JSON.stringify(data));
    await rename(CACHE(name) + ".tmp", CACHE(name));
    dirty = 0;
  };
  return {
    data,
    fresh: (id, days) => data[id] && Date.now() - new Date(data[id].at).getTime() < days * 864e5,
    set: async (id, v) => { data[id] = { at: new Date().toISOString(), ...v }; if (++dirty >= 50) await save(); },
    save,
  };
}

/** fetch with timeout + retries on 429/5xx. Returns { status, json|text } or null on network failure. */
export async function get(url, { json = true, timeout = 20000, tries = 4, headers = {} } = {}) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": UA, Accept: json ? "application/json" : "*/*", ...headers }, signal: AbortSignal.timeout(timeout), redirect: "follow" });
      if (r.status === 429 || r.status >= 500) { await sleep((Number(r.headers.get("retry-after")) || 2 ** i * 2) * 1000); continue; }
      if (!r.ok) return { status: r.status };
      return { status: r.status, body: json ? await r.json().catch(() => null) : await r.text() };
    } catch { await sleep(1000 * 2 ** i); }
  }
  return null;
}

/** Run fn over items with limited concurrency; logs progress. ENRICH_MINUTES time-boxes each call: caches resume next run. */
export async function pool(items, n, fn, label = "") {
  let i = 0, done = 0;
  const t0 = Date.now(), limit = (Number(process.env.ENRICH_MINUTES) || Infinity) * 60000;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length && Date.now() - t0 < limit) {
      const it = items[i++];
      try { await fn(it); } catch (e) { /* one bad item never stops the run */ }
      if (++done % 250 === 0) console.log(`  ${label} ${done}/${items.length} (${Math.round((Date.now() - t0) / 1000)}s)`);
    }
  }));
  if (i < items.length) console.log(`  ${label} time box reached: ${items.length - i} left for the next run`);
}

// Platforms and hosts that are not a company's own domain.
const SHARED = /^(linkedin|twitter|x|facebook|instagram|youtube|github|gitlab|medium|google|gmail|outlook|hotmail|yahoo|wix|wixsite|squarespace|wordpress|webflow|notion|carrd|weebly|jimdo|shopify|myshopify|blogspot|tumblr|substack|linktr|bit|t|crunchbase|angel|wellfound|apple|play|europa|cordis|biomedcentral|researchgate|academia|ac|edu|gov|herokuapp|vercel|netlify|pages|github\.io|sites|about|tiktok)$/;

/** "www.foo.co.uk/x" → "foo.co.uk"; "app.foo.com" → "foo.com". Null for e-mails and shared platforms. */
export function registrable(url) {
  if (!url || /@/.test(url)) return null;
  const h = domainOf(url);
  if (!h) return null;
  const p = h.split(".");
  const two = /^(co|com|org|net|ac|gov|ltd|plc)$/.test(p.at(-2) ?? "") && p.length > 2;
  const d = p.slice(two ? -3 : -2).join(".");
  return SHARED.test(d.split(".")[0]) ? null : d;
}

/** Loose name match: equal keys, or one contains the other with at least 5 chars. */
export function sameName(a, b) {
  const x = nameKey(a ?? ""), y = nameKey(b ?? "");
  if (!x || !y) return false;
  return x === y || (Math.min(x.length, y.length) >= 5 && (x.includes(y) || y.includes(x)));
}
