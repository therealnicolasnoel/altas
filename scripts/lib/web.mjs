// Polite page reading for crawlers that visit many different sites: robots.txt, size limits, one place to count traffic.
import { promises as dns } from "node:dns";
import { load } from "cheerio";
import { UA } from "./util.mjs";
export const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
export const traffic = { bytes: 0, pages: 0 };

// When our own connection is down, every site looks gone. Wait for it to come back instead of recording failures; give up after 10 minutes.
let back = null;
const online = () => (back ??= (async () => {
  for (let k = 0; k < 60; k++) { for (const h of ["wikipedia.org", "github.com"]) if (await Promise.race([dns.resolve4(h).then(() => true, () => false), sleep(5000)])) { if (k) console.log("  connection is back"); return; } if (!k) console.log("  no internet connection: waiting"); await sleep(5000); }
  console.error("  ! still no connection after 10 minutes: stopped, run again to continue"); process.exit(1);
})().finally(() => { back = null; }));

export async function read(url, o) {
  try { return await get(url, o); } catch (e) { if (/^HTTP/.test(e.message)) throw e; const t = Date.now(); await online(); if (Date.now() - t > 4000) return get(url, o); throw e; }
}
async function get(url, { timeout = 12000, max = 1.5e6 } = {}) {
  const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html,*/*;q=0.5" }, redirect: "follow", signal: AbortSignal.timeout(timeout) });
  if (!r.ok || !/html|plain|json/.test(r.headers.get("content-type") ?? "html")) { r.body?.cancel().catch(() => {}); throw new Error(`HTTP ${r.status}`); }
  let html = ""; const dec = new TextDecoder();
  for await (const c of r.body) { html += dec.decode(c, { stream: true }); if (html.length > max) break; }
  traffic.bytes += +(r.headers.get("content-length") ?? 0) || html.length / 5; traffic.pages++;
  return { html, url: r.url };
}
const rules = new Map();
/** May we read this path? (robots.txt, User-agent: *) */
export function robots(origin) {
  if (!rules.has(origin)) rules.set(origin, read(`${origin}/robots.txt`, { timeout: 7000, max: 1e5 }).then((p) => (/<html/i.test(p.html) ? "" : p.html)).catch(() => "").then((t) => {
    const dis = [], ok = []; let mine = false, prev = false;
    for (const line of t.split("\n")) {
      const [k, ...v] = line.replace(/#.*/, "").split(":"), key = k.trim().toLowerCase(), val = v.join(":").trim();
      if (key === "user-agent") { mine = (prev && mine) || val === "*"; prev = true; continue; }
      if (key) prev = false;
      if (mine && val && (key === "disallow" || key === "allow")) (key === "allow" ? ok : dis).push(val);
    }
    const hit = (p, path) => new RegExp("^" + p.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\?\$$/, "$")).test(path);
    const best = (l, path) => Math.max(-1, ...l.filter((p) => { try { return hit(p, path); } catch { return path.startsWith(p); } }).map((p) => p.length));
    return (path) => best(dis, path) <= best(ok, path) || best(dis, path) < 0;
  }));
  return rules.get(origin);
}
export async function page(url, o) {
  const u = new URL(url);
  if (!(await robots(u.origin))(u.pathname + u.search)) throw new Error("robots.txt disallows it");
  const p = await read(url, o);
  return { ...p, $: load(p.html) };
}
/** Run `fn` over `list`, `n` at a time, until `until` (ms timestamp). */
export async function pool(list, n, fn, until = Infinity) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < list.length && Date.now() < until) { const k = i++; try { await fn(list[k], k); } catch { /* one item failed */ } } }));
  return i;
}
