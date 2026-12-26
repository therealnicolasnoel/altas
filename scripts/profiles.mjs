#!/usr/bin/env node
/**
 * Startup profile crawler: reads each company's own website (and what its investors write about it) and keeps founders,
 * product, customers, growth figures, pricing, news and the page text. Input for scripts/corpus.mjs, which makes the
 * files to vectorise.
 *
 *   npm run profiles                 startups first, most public evidence first; continues where the last run stopped
 *   PROFILE_MINUTES=60               stop after this long
 *   PROFILE_MAX=500                  at most this many companies
 *   PROFILE_GROUPS=startup,registered   which companies (default: startup)
 *   PROFILE_RETRY=1                  also read again sites that did not answer or were too busy
 *   PROFILE_SAMPLE=60                a spread of companies, printed
 *
 * Written to corpus/raw/<id>.json, which stays on this computer: the text belongs to the companies and names people, so it is
 * not committed. robots.txt is followed; one page at a time per site; e-mail addresses and phone numbers are removed and
 * only founders and leadership are kept by name.
 */
import { mkdir, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { ROOT } from "./enrich/lib.mjs";
import { classify } from "./lib/relevance.mjs";
import { relevanceOf } from "./lib/relevance-data.mjs";
import { articles, customers, fold, metrics, organisation, people, pick, sections } from "./lib/profile.mjs";
import { page, pool, sleep, traffic } from "./lib/web.mjs";

const DIR = resolve(ROOT, "corpus/raw"), start = Date.now(), until = start + +(process.env.PROFILE_MINUTES ?? 60) * 60e3;
const groups = (process.env.PROFILE_GROUPS ?? "startup").split(","), SAMPLE = +(process.env.PROFILE_SAMPLE ?? 0), MAX = +(process.env.PROFILE_MAX ?? 1e9), AGE = 90 * 864e5;
await mkdir(DIR, { recursive: true });
const S = JSON.parse(await readFile(resolve(ROOT, "public/data/startups.json"), "utf8")).startups, ctx = await relevanceOf(ROOT);
const P = JSON.parse(await readFile(resolve(ROOT, "scripts/data/portfolios.json"), "utf8").catch(() => "{}")), shared = new Map(Object.values(P).map((v) => [v.url?.replace(/\/$/, ""), v.name]));
const have = new Map(); for (const f of await readdir(DIR)) {
  // PROFILE_RETRY=1 reads sites again that failed for a passing reason (no answer, too busy); refusals are left alone.
  if (process.env.PROFILE_RETRY && /"error":"(fetch failed|HTTP (429|5\d\d)|took too long|The operation was aborted)/.test((await readFile(resolve(DIR, f), "utf8")).slice(0, 300))) continue;
  have.set(f.slice(0, -5), (await stat(resolve(DIR, f))).mtimeMs);
}

const gone = /domain (is |name is |may be )?(for sale|parked)|buy this domain|hugedomains|sedoparking|account suspended/i;
const HOT = /rais|seed|series|funding|invest|launch|partner|customer|milestone|award|acqui|grow|expan|finanzierung|lev[ée]e|ronda/i;
export async function profile(s) {
  let home = await page(s.website, { max: 2e6 }); if (gone.test(home.html.slice(0, 5e4))) return { id: s.id, at: new Date().toISOString(), error: "site gone" };
  const own = new URL(home.url).host.replace(/^www\./, "");
  // A site that forwards to another company (after a takeover) says nothing about this one.
  const base = (h) => h.replace(/^www\./, "").split(".").slice(-2)[0], first = fold(s.name).replace(/[^a-z0-9 ]/g, "").split(" ")[0];
  if (base(own) !== base(new URL(s.website).host) && !fold(`${own} ${home.$("title").first().text()}`).includes(first)) return { id: s.id, at: new Date().toISOString(), error: "forwards to another company", to: own };
  // Read the English version when the site offers one.
  const lang = home.$("html").attr("lang")?.slice(0, 2).toLowerCase() ?? null, en = lang && lang !== "en" ? home.$('link[hreflang^="en"]').first().attr("href") : null;
  if (en) try { const u = new URL(en, home.url); if (u.host.replace(/^www\./, "") === own && u.href !== home.url) home = await page(u.href, { max: 2e6 }); } catch { /* keep the first version */ }
  const out = { id: s.id, name: s.name, at: new Date().toISOString(), site: home.url, lang: home.$("html").attr("lang")?.slice(0, 2).toLowerCase() ?? null, title: home.$("title").first().text().replace(/\s+/g, " ").trim().slice(0, 200), description: home.$('meta[name="description"],meta[property="og:description"]').first().attr("content")?.replace(/\s+/g, " ").trim().slice(0, 500) ?? null, ...organisation(home.$), people: [], metrics: [], customers: [], news: [], pages: [] };
  const lines = new Map(), who = new Map(), nums = new Map(), cust = new Map(), news = new Map();
  const take = (p, kind) => {
    for (const x of people(p.$, p.url, s.name, !/^(home|about|team)$/.test(kind))) { const k = fold(x.name), o = who.get(k); if (!o || (x.founder && !o.founder)) who.set(k, { ...x, on: kind }); }
    for (const c of customers(p.$, p.url, s.name)) if (!cust.has(fold(c.name))) cust.set(fold(c.name), c);
    if (kind === "news" || kind === "home") for (const a of articles(p.$, p.url, own)) if (!news.has(a.url)) news.set(a.url, a);
    const secs = sections(p.$, new Set([...lines].filter(([, n]) => n > 0).map(([k]) => k)));
    for (const x of secs) lines.set(fold(x.t), 1);
    if (kind !== "careers") for (const m of metrics(secs, p.url, kind, s.name)) if (!nums.has(fold(m.value))) nums.set(fold(m.value), m);
    if (secs.length) out.pages.push({ kind, url: p.url, sections: secs.slice(0, 80).map((x) => ({ h: x.h, t: x.t.slice(0, 4000) })) });
  };
  const todo = pick(home, own); take(home, "home");
  for (const t of todo) { if (Date.now() > until + 60e3) break; await sleep(250); const p = await page(t.url).catch(() => null); if (p && new URL(p.url).host.replace(/^www\./, "") === own && p.url !== home.url) take(p, t.kind); }
  // The latest posts on funding, launches and customers are where growth figures usually are.
  const latest = [...news.values()].filter((a) => a.own && HOT.test(a.title)).sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "")).slice(0, 3);
  for (const a of latest) { await sleep(250); const p = await page(a.url).catch(() => null); if (p) { a.date ??= /\d{4}-\d\d-\d\d/.exec(p.$('meta[property="article:published_time"]').attr("content") ?? p.$("time").attr("datetime") ?? "")?.[0] ?? null; const before = nums.size; take(p, "article"); if (nums.size > before && a.date) for (const m of [...nums.values()].slice(before)) m.date = a.date; } }
  // What its investors write about it, when they have a page of its own.
  for (const src of (s.sources ?? []).filter((x) => /^Portfolio page: /.test(x.name) && !shared.has(x.url?.replace(/\/$/, ""))).slice(0, 2)) { const p = await page(src.url).catch(() => null); if (!p) continue; for (const x of people(p.$, p.url, s.name)) if (x.founder && !who.has(fold(x.name)) && p.$("body").text().includes(s.name)) who.set(fold(x.name), x); const secs = sections(p.$); if (secs.length) out.pages.push({ kind: "investor", by: src.name.slice(16), url: p.url, sections: secs.slice(0, 15).map((x) => ({ h: x.h, t: x.t.slice(0, 2500) })) }); }
  // A home page also quotes other companies' founders: when the team or about page names founders, only those count.
  const named = [...who.values()].filter((x) => x.founder && /^(team|about)$/.test(x.on));
  if (named.length) for (const [k, x] of who) if (x.founder && !/^(team|about)$/.test(x.on) && !x.quote) who.delete(k);
  Object.assign(out, { people: [...who.values()].sort((a, b) => b.founder - a.founder).slice(0, 25), metrics: [...nums.values()].slice(0, 60), customers: [...cust.values()], news: [...news.values()].slice(0, 25) });
  return out;
}

if (process.argv[1]?.endsWith("profiles.mjs")) {
  let list = S.filter((s) => s.website).map((s) => ({ s, r: classify(s, ctx(s)) })).filter((x) => groups.includes(x.r.group)).sort((a, b) => b.r.score - a.r.score);
  const total = list.length; list = list.filter((x) => Date.now() - (have.get(x.s.id) ?? 0) > AGE);
  if (SAMPLE) list = list.filter((_, i) => i % Math.max(1, Math.floor(list.length / SAMPLE)) === +(process.env.PROFILE_OFFSET ?? 0)).slice(0, SAMPLE); list = list.slice(0, MAX);
  console.log(`  ${list.length} companies to read (${total} with a website in this group, ${total - list.length} done or left out)`);
  let done = 0, ok = 0; const t0 = Date.now(), sum = { founders: 0, metrics: 0, customers: 0, news: 0, chars: 0 }, why = {};
  await pool(list, 24, async ({ s }) => {
    let p; let limit; try { p = await Promise.race([profile(s), new Promise((_, no) => { limit = setTimeout(() => no(new Error("took too long")), 180e3); })]); } catch (e) { p = { id: s.id, at: new Date().toISOString(), error: e.message.slice(0, 60) }; } finally { clearTimeout(limit); }
    if (p.error) why[p.error] = (why[p.error] ?? 0) + 1; else { ok++; sum.founders += p.people.some((x) => x.founder); sum.metrics += p.metrics.some((m) => m.about === "company"); sum.empty = (sum.empty ?? 0) + !p.pages.length; sum.customers += p.customers.length > 0; sum.news += p.news.length > 0; sum.chars += p.pages.reduce((n, x) => n + x.sections.reduce((m, y) => m + y.t.length, 0), 0); }
    await writeFile(resolve(DIR, `${s.id}.json`), JSON.stringify(p));
    if (SAMPLE) console.log(p.error ? `  - ${s.name}: ${p.error}` : `  ${s.name}: ${p.pages.map((x) => x.kind).join(",")} | founders: ${p.people.filter((x) => x.founder).map((x) => x.name).join(", ")} | ${p.metrics.filter((m) => m.about === "company").slice(0, 5).map((m) => `${m.type}: ${m.value}`).join("; ")} | customers: ${p.customers.slice(0, 4).map((c) => c.name).join(", ")}`);
    if (++done % 250 === 0) console.log(`  ${done}/${list.length}, ${ok} read, about ${Math.ceil(((Date.now() - t0) / done) * (list.length - done) / 60e3)} min left, ${Math.round(traffic.bytes / 1e6)} MB`);
  }, until);
  if (sum.empty) why["no readable text"] = sum.empty;
  console.log(`✓ ${ok} of ${done} companies read: founders ${sum.founders}, growth figures ${sum.metrics}, customers ${sum.customers}, news ${sum.news}, ${(sum.chars / 1e6).toFixed(1)}M characters · ${traffic.pages} pages, ${Math.round(traffic.bytes / 1e6)} MB, ${Math.round((Date.now() - start) / 1000)}s`, why);
  process.exit(0);
}
