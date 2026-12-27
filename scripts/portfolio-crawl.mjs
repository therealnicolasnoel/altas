#!/usr/bin/env node
/**
 * Portfolio crawler: finds each investor's portfolio page and reads which companies are on it, then looks up where the
 * companies that are not on the map yet are based. Results: scripts/data/portfolios.json and portfolio-companies.json;
 * scripts/portfolios.mjs links and adds them.
 *
 *   npm run portfolio-crawl        continue where the last run stopped (investors every 60 days, companies every 180)
 *   CRAWL_DAYS=7                   read the oldest seventh of the portfolio pages again (daily update)
 *   CRAWL_MINUTES=30               stop after this long
 *   CRAWL_STEP=investors|offices|companies   only one of the steps
 *   CRAWL_SAMPLE=60                only this many investors / companies, spread over the list
 *
 * robots.txt is followed, at most two pages at a time per site with a pause in between.
 */
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { ROOT, nameKey, registrable } from "./enrich/lib.mjs";
import { short } from "./expand/lib.mjs";
import { NOT_SITE, entries, mergeRead, trusted } from "./lib/portfolio-rules.mjs";
import { ISO_TO_COUNTRY, UA } from "./lib/util.mjs";
import { page, pool, read, robots, sleep, traffic } from "./lib/web.mjs";
import { gazetteer, locate, visible } from "./lib/locate.mjs";

const F = (n) => resolve(ROOT, "scripts/data", n), json = (f, d) => readFile(f, "utf8").then(JSON.parse).catch(() => d);
const start = Date.now(), until = start + +(process.env.CRAWL_MINUTES ?? 60) * 60e3, SAMPLE = +(process.env.CRAWL_SAMPLE ?? 0), only = process.env.CRAWL_STEP;
const spread = (l) => (SAMPLE && l.length > SAMPLE ? l.filter((_, i) => i % Math.floor(l.length / SAMPLE) === 0).slice(0, SAMPLE) : l);
const NOT_CO = /linkedin|twitter|^x\.com|facebook|instagram|youtu|google|medium\.com|vimeo|cookie|spotify|apple\.com|github|webflow|wordpress|w3\.org|cloudflare|typeform|hubspot|tiktok|crunchbase|gstatic|jsdelivr|unpkg|schema\.org|hsforms|substack|notion\.|getro|vercel|usercentrics|privacy|techcrunch|sifted|forbes|bloomberg|reuters|airtable|calendly|mailchi|squarespace|wix|bit\.ly|goo\.gl|whatsapp|pitchbook|dealroom|eu-startups|businesswire|prnewswire|euronext|nasdaq|consilium|europa\.eu|\.gov|elementor|framer|unpri|investeurope|consent|onetrust|iubenda|trustarc|addtoany|gravatar|wikipedia|greenhouse\.io|lever\.co|ashbyhq|workable|teamtailor|personio|wired\.|ft\.com|cnbc|tech\.eu|globenewswire|cdn|fonts|typekit|jquery|amazonaws|eif\.org|vcwiz|beehiiv|luma\.|lu\.ma|telegram|t\.me|threads|bsky|glassdoor|polyfill|recaptcha|yoast|gmpg|ogp\.me|datatracker|adobe|microsoft|sentry|segment|digify|intralinks|efront|dynamosoftware|allvue|anduin|carta\./i;
const PORT = /portfol|compan|invest(ment|issement)s?$|our-invest|start-?ups|ventures$|family|beteiligung|unternehmen|participa|cartera|partecipa|societes|participations|empresas|founders-we|our-founders|spolk|spółki|bolag|selskaper|yritykset|investeringer|sijoitu/i;
const squash = (s) => (s ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");
const EU_TLD = /\.(uk|de|fr|at|ch|nl|be|es|it|pt|se|no|dk|fi|pl|cz|ie|ee|lt|lv|ro|hu|sk|si|hr|bg|gr|ua|tr|is|lu|rs|eu|earth|green|cat|berlin|paris|london)$/;
const abs = (h, base) => { try { const u = new URL(h, base); return /^https?:$/.test(u.protocol) ? u : null; } catch { return null; } };

function readList(p, own, investors) {
  const { $ } = p; $("header, nav, footer, script, style, [class*=cookie], [id*=cookie]").remove();
  const out = new Map(), groups = new Map(), label = (a) => [$(a).attr("aria-label"), $(a).attr("title"), $(a).find("h1,h2,h3,h4").first().text(), $(a).text(), $(a).find("img[alt]").attr("alt")].map((t) => (t ?? "").replace(/\s+/g, " ").replace(/\s*[-–(]?\s*opens in (a )?new (window|tab)\)?.*$/i, "").replace(/^\d{4}\s*(acquired|exit|ipo|merged).*$/i, "").replace(/\b(logo|website|visit|homepage)\b/gi, "").replace(/[\s/|–-]+$/, "").trim()).find((t) => t.length > 1 && t.length < 40 && !/^(company|companies|portfolio|link to|learn|read|view|see|more|http|www|link|opens|go to|image|find out|discover)/i.test(t));
  for (const a of $("a[href]").get()) {
    const u = abs($(a).attr("href"), p.url); if (!u) continue;
    const d = registrable(u.href);
    if (d && d !== own) { if (!NOT_CO.test(d) && !investors.has(d) && !out.has(d)) out.set(d, { name: label(a) ?? d.split(".")[0].replace(/-/g, " ").replace(/^\w/, (c) => c.toUpperCase()), website: `https://${d}` }); continue; }
    const seg = u.pathname.split("/").filter(Boolean); if (seg.length < 1 || u.origin !== new URL(p.url).origin) continue;
    const parent = seg.slice(0, -1).join("/"); if (/blog|news|team|people|event|insight|article|press|career|jobs|legal|privacy|tag|category|author|stories|podcast|page/i.test(parent)) continue;
    const g = groups.get(parent) ?? new Map(); if (!g.has(u.pathname)) g.set(u.pathname, { url: u.origin + u.pathname, name: label(a) ?? decodeURIComponent(seg.at(-1)).replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) }); groups.set(parent, g);
  }
  const here = new URL(p.url).pathname.split("/").filter(Boolean).join("/");
  const best = [...groups].filter(([k, g]) => g.size >= 6 && k && (PORT.test(k) || k === here)).sort((a, b) => b[1].size - a[1].size)[0];
  // Some sites keep the list in a script instead of links.
  if (out.size < 5 && !best) for (const m of p.html.matchAll(/\\?"(?:website|websiteUrl|website_url|companyUrl|company_url|externalUrl|site)\\?":\s*\\?"(https?:(?:\\*\/){2}[^"\\ ]+)/gi)) { const d = registrable(m[1].replace(/\\/g, "")); if (d && d !== own && !NOT_CO.test(d) && !investors.has(d) && !out.has(d)) out.set(d, { name: d.split(".")[0].replace(/^\w/, (c) => c.toUpperCase()), website: `https://${d}` }); }
  return { ext: [...out.values()], details: best ? [...best[1].values()] : [], next: $("a[rel=next], a.next, .next a").first().attr("href") };
}

async function crawl(inv, investors, gaz) {
  const own = registrable(inv.website), tried = new Set(); let home = null, pages = inv.portfolio ? [inv.portfolio] : [];
  try { home = await page(inv.website); } catch (e) { if (!pages.length) throw e; }
  const text = home ? visible(home.html).toLowerCase() : "", n = (re) => (text.match(re) ?? []).length;
  if (home) {
    const links = home.$("a[href]").map((_, a) => { const u = abs(home.$(a).attr("href"), home.url); if (!u || registrable(u.href) !== registrable(home.url)) return null; const seg = u.pathname.split("/").filter(Boolean), last = seg.at(-1) ?? "", t = home.$(a).text().trim();
      const hit = PORT.test(last) || (t.length < 28 && PORT.test(t)); return hit && seg.length && seg.length <= 3 && last.split("-").length <= 5 && !/news|blog|career|jobs|team|criteria|strategy|relations|responsib|privacy|for-/i.test(u.pathname) ? { url: u.origin + u.pathname, r: (/portfol/i.test(last + t) ? 0 : /compan|start-?up/i.test(last + t) ? 1 : 2) + seg.length / 10 } : null; }).get();
    pages.push(...[...new Map(links.map((l) => [l.url, l])).values()].sort((a, b) => a.r - b.r).slice(0, 3).map((l) => l.url));
    if (pages.length === 0) pages.push(new URL("/portfolio", home.url).href);
  }
  let best = { ext: [], details: [] }, from = null; const size = (x) => Math.max(x.ext.length, x.details.length);
  for (let u of pages) {
    if (tried.has(u)) continue; tried.add(u);
    const got = { ext: [], details: [] };
    for (let k = 0; k < 8 && u; k++) { const p = await page(u).catch(() => null); if (!p) break; const l = readList(p, own, investors); const before = got.ext.length + got.details.length; for (const key of ["ext", "details"]) for (const c of l[key]) if (!got[key].some((x) => (x.website ?? x.url) === (c.website ?? c.url))) got[key].push(c); const nx = l.next && abs(l.next, p.url); if (got.ext.length + got.details.length === before) break; u = nx && registrable(nx.href) === own ? nx.href : null; await sleep(300); }
    if (size(got) > size(best)) { best = got; from = [...tried].at(-1); }
    if (size(best) >= 12) break;
  }
  if (home && size(best) < 6) { const l = readList(home, own, investors); if (Math.max(l.ext.length, l.details.length) >= 10 && l.ext.length >= l.details.length) { best = l; from = home.url; } }
  // Lists drawn by scripts are often still in the site map.
  if (size(best) < 6) {
    const o = new URL(home?.url ?? inv.website).origin, locs = async (u) => [...(await read(u, { max: 4e6 })).html.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)/g)].map((m) => m[1]);
    try {
      if (!(await robots(o))("/sitemap.xml")) throw 0;
      let l = await locs(`${o}/sitemap.xml`); const sub = l.filter((u) => /\.xml/.test(u)).sort((a, b) => PORT.test(b) - PORT.test(a)).slice(0, 4); for (const u of sub) l = l.concat(await locs(u).catch(() => []));
      const g = new Map(); for (const u of l) { const x = abs(u, o); if (!x || x.origin !== o || /\.xml/.test(u)) continue; const seg = x.pathname.split("/").filter(Boolean), k = seg.slice(0, -1).join("/"); if (seg.length > 1 && /portfol|compan(y|ies)$|investments?$|start-?ups?$|participations?$|beteiligung/i.test(k)) (g.get(k) ?? g.set(k, new Map()).get(k)).set(seg.at(-1), { url: x.href, name: decodeURIComponent(seg.at(-1)).replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) }); }
      const top = [...g].sort((a, b) => b[1].size - a[1].size)[0]; if (top?.[1].size >= 6) { best = { ext: [], details: [...top[1].values()] }; from = `${o}/${top[0]}`; }
    } catch { /* no site map */ }
  }
  if (size(best) < 4) throw new Error("no portfolio list found");
  let list;
  if (best.details.length < 4 || (best.ext.length >= 6 && best.ext.length >= best.details.length * 0.5)) list = best.ext.map((c) => ({ ...c, page: from }));
  else {
    list = best.details.slice(0, 600).map((c) => ({ name: c.name, website: null, page: c.url }));
    // The company's own page usually has its site, and often where and when it was founded.
    await pool(list.slice(0, 160), 2, async (c) => {
      const d = await page(c.page); d.$("header, nav, footer, script, style").remove();
      const h1 = d.$("h1").first().text().replace(/\s+/g, " ").trim(), slugged = c.page.split("/").filter(Boolean).at(-1);
      if (h1 && h1.length < 40 && squash(h1).slice(0, 4) === squash(decodeURIComponent(slugged)).slice(0, 4)) c.name = h1;
      const ls = d.$("a[href^='http']").map((_, a) => ({ d: registrable(d.$(a).attr("href")), t: d.$(a).text() })).get().filter((l) => l.d && l.d !== own && !NOT_CO.test(l.d) && !investors.has(l.d)), key = squash(slugged).slice(0, 5);
      const site = ls.find((l) => squash(l.d).includes(key)) ?? ls.find((l) => /website|visit|www|\.\w{2,3}$/i.test(l.t.trim()));
      if (site) c.website = `https://${site.d}`;
      const t = d.$("body").text().replace(/\s+/g, " "), y = /(?:founded|established|gegründet|création|fondée?|year)\D{0,20}((?:19|20)\d\d)/i.exec(t)?.[1]; if (y && +y <= new Date().getFullYear()) c.founded = +y;
      const place = /(?:headquarters?|HQ|location|based in|located in|standort|sitz|siège|sede)\s*:?\s*(.{3,60})/i.exec(t)?.[1], at = place && gaz.place(place); if (at) c.at = at;
      await sleep(350);
    }, until);
  }
  // Venture investors and private equity both list "portfolio companies"; the wording tells them apart.
  const vc = n(/venture|early[- ]stage|seed\b|start-?ups?|founders?|pre-seed|series a|innovation|deep ?tech/g), pe = n(/buy-?outs?|private equity|mid-?market|mittelstand|real estate|infrastructure|private debt|credit|succession/g);
  return { at: Date.now(), url: from, title: home ? [home.$('meta[property="og:site_name"]').attr("content"), home.$("title").first().text()].map((x) => (x ?? "").replace(/\s+/g, " ").trim().slice(0, 100)).filter(Boolean).join(" | ") : undefined, kind: /well-known|EuVECA|Investor portfolio/.test(inv.sources.join()) || vc >= 2 && vc >= pe * 0.7 || (/ventur|\bvc\b|seed|start/i.test(inv.name) && pe < 6) ? "vc" : vc + pe === 0 ? null : "pe", companies: list };
}

const inv = (await json(F("investors.json"), { list: [] })).list.filter((v) => v.website), startups = JSON.parse(await readFile(resolve(ROOT, "public/data/startups.json"), "utf8")).startups;
const gaz = gazetteer(startups), domains = new Set(inv.map((v) => registrable(v.website)));
const P = await json(F("portfolios.json"), {}); // investor id → { name, kind, url, companies }
for (const [k, v] of Object.entries(P)) if (!v.name) { delete P[k]; const i = inv.find((x) => nameKey(x.name) === nameKey(k)); P[i?.id ?? k.toLowerCase().replace(/[^a-z0-9]+/g, "-")] = { name: i?.name ?? k, kind: "vc", ...v }; } // older file: keyed by name
const C = await json(F("portfolio-companies.json"), {});
const save = async () => { await writeFile(F("portfolios.json"), JSON.stringify(P)); await writeFile(F("portfolio-companies.json"), JSON.stringify(C)); };
const timer = setInterval(() => save().catch(() => {}), 60e3);
const eta = (done, total, t0) => `about ${Math.ceil(((Date.now() - t0) / Math.max(1, done)) * (total - done) / 60e3)} min left, ${Math.round(traffic.bytes / 1e6)} MB`;

if (only !== "companies") {
  const byId = (v) => v.id, age = (v) => Date.now() - (P[byId(v)]?.at ?? 0), DAYS = +(process.env.CRAWL_DAYS ?? 0), todo = spread(DAYS ? inv.filter((v) => age(v) > 20 * 36e5).sort((a, b) => age(b) - age(a)).slice(0, Math.ceil(inv.length / DAYS)) : inv.filter((v) => age(v) > 60 * 864e5)), t0 = Date.now(); let done = 0, ok = 0; const why = {};
  console.log(`  ${todo.length} investors to read (${inv.length} with a website)`);
  await pool(todo, 24, async (v) => {
    try { const r = await crawl(v, domains, gaz), had = P[byId(v)]?.companies?.length ?? 0; if (r.companies.length < had / 2) throw new Error("found far fewer than last time"); r.companies = mergeRead(P[byId(v)]?.companies, r.companies); P[byId(v)] = { name: v.name, ...r }; ok++; if (SAMPLE) console.log(`    ${v.name} (${r.kind}): ${r.companies.length}, ${r.companies.filter((c) => c.website).length} sites · ${r.url} · ${r.companies.slice(3, 7).map((c) => c.name).join(", ")}`); }
    catch (e) { const m = e.message.replace(/HTTP \d+/, "HTTP error").slice(0, 40); why[m] = (why[m] ?? 0) + 1; P[byId(v)] = { ...(P[byId(v)]?.companies?.length ? P[byId(v)] : { name: v.name, companies: [] }), at: Date.now(), error: m }; if (SAMPLE) console.log(`    - ${v.name} ${v.website}: ${m}`); }
    if (++done % 100 === 0) console.log(`  ${done}/${todo.length} investors, ${ok} portfolios, ${eta(done, todo.length, t0)}`);
  }, until);
  console.log(`  investors: ${done} read, ${ok} portfolios`, why); await save();
}

if (!only || only === "offices") {
  // Where the investors themselves are based, from their own sites.
  const O = await json(F("investor-offices.json"), {}), todo = spread(inv.filter((v) => (!v.cc || v.lat == null) && !(Date.now() - (O[v.id]?.t ?? 0) < 180 * 864e5))); let ok = 0;
  console.log(`  ${todo.length} investors without an office city`);
  await pool(todo, 24, async (v) => { try { const r = await locate(v.website, { at: v.cc ? { cc: v.cc } : null }, gaz); O[v.id] = { t: Date.now(), ...(r.cc ? { cc: r.cc, city: r.city, lat: r.lat, lon: r.lon } : { no: r.no }) }; if (r.city) ok++; } catch (e) { O[v.id] = { t: Date.now(), no: e.message.slice(0, 40) }; } }, until);
  await writeFile(F("investor-offices.json"), JSON.stringify(O)); console.log(`  offices: ${ok} found`);
}

if (only !== "investors") {
  // Companies on a venture portfolio that the map does not have: read their own site for the address.
  const known = new Set(startups.filter((s) => s.via !== "portfolio").map((s) => registrable(s.website)).filter(Boolean)), want = new Map();
  const byInv = new Map(inv.map((v) => [v.id, v])), offices = await json(F("investor-offices.json"), {});
  for (const [id, v] of Object.entries(P)) if (v.kind === "vc" && trusted(byInv.get(id), v)) for (const c of entries(v)) { const d = registrable(c.website); if (d && !NOT_SITE.test(d) && !known.has(d) && !domains.has(d)) want.set(d, { ...c, eu: want.get(d)?.eu || !!ISO_TO_COUNTRY[byInv.get(id).cc ?? offices[id]?.cc], n: (want.get(d)?.n ?? 0) + 1, at: c.at ?? want.get(d)?.at }); }
  const todo = spread([...want].filter(([d]) => Date.now() - (C[d]?.t ?? 0) > 180 * 864e5).map(([d, c]) => [d, c, (c.eu ? 4 : 0) + (EU_TLD.test(d) ? 4 : 0) + Math.min(3, c.n)]).filter((x) => x[2] >= +(process.env.CRAWL_MIN ?? 0)).sort((a, b) => b[2] - a[2])) /* most likely European first */, t0 = Date.now(); let done = 0, ok = 0;
  console.log(`  ${todo.length} portfolio companies to locate (${want.size} not on the map)`);
  await pool(todo, 32, async ([d, c]) => {
    try { const r = await locate(`https://${d}`, c, gaz); C[d] = { t: Date.now(), ...r, ...(r.desc ? { desc: short(r.desc) } : {}) }; if (r.cc) ok++; if (SAMPLE) console.log(`    ${c.name} ${d}: ${r.cc ?? "?"} ${r.city ?? ""} (${r.how ?? r.no})`); }
    catch (e) { C[d] = { t: Date.now(), no: e.message.slice(0, 40) }; if (SAMPLE) console.log(`    - ${d}: ${C[d].no}`); }
    if (++done % 500 === 0) console.log(`  ${done}/${todo.length} companies, ${ok} placed, ${eta(done, todo.length, t0)}`);
  }, until);
  console.log(`  companies: ${done} read, ${ok} placed in a country`);
  // No address on the site: Wikidata has the head office of many known companies, found by their official website.
  const ask = [...want].filter(([d]) => C[d] && !C[d].cc && !C[d].wd && !/outside Europe|forwards|gone/.test(C[d].no ?? "")); let wd = 0;
  const batches = Array.from({ length: Math.ceil(ask.length / 70) }, (_, i) => ask.slice(i * 70, i * 70 + 70));
  await pool(batches, 3, async (b) => {
    const urls = b.flatMap(([d]) => [`<https://${d}>`, `<https://${d}/>`, `<https://www.${d}>`, `<https://www.${d}/>`, `<http://${d}/>`, `<http://www.${d}/>`]).join(" ");
    const q = `SELECT ?u ?l ?cc ?cl ?at WHERE { VALUES ?u { ${urls} } ?i wdt:P856 ?u ; wdt:P159 ?c . ?c wdt:P17/wdt:P297 ?cc ; wdt:P625 ?at . OPTIONAL { ?i rdfs:label ?l . FILTER(LANG(?l) = "en") } OPTIONAL { ?c rdfs:label ?cl . FILTER(LANG(?cl) = "en") } }`;
    const r = await fetch("https://query.wikidata.org/sparql", { method: "POST", headers: { "User-Agent": UA, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ query: q }), signal: AbortSignal.timeout(60000) }); if (!r.ok) return;
    const by = new Map(); for (const x of (await r.json()).results.bindings) { const d = registrable(x.u.value); by.set(d, [...(by.get(d) ?? []), x]); }
    for (const [d, c] of b) {
      C[d].wd = 1; const key = (t) => (t ?? "").toLowerCase().replace(/[^a-z0-9]/g, ""), l = (by.get(d) ?? []).filter((x) => x.l && (key(x.l.value).includes(key(d.split(".")[0])) || key(x.l.value).slice(0, 5) === key(c.name).slice(0, 5) || (C[d].og && key(x.l.value) === key(C[d].og))));
      if (!l.length || new Set(l.map((x) => x.cc.value)).size > 1) continue;
      const x = l[0], m = /Point\(([-\d.]+) ([-\d.]+)\)/.exec(x.at.value); if (!ISO_TO_COUNTRY[x.cc.value]) { C[d].no = "outside Europe"; continue; }
      Object.assign(C[d], { cc: x.cc.value, how: "Wikidata", city: x.cl?.value ?? null, lat: +(+m[2]).toFixed(5), lon: +(+m[1]).toFixed(5), site: C[d].site ?? `https://${d}`, title: C[d].title ?? x.l.value }); delete C[d].no; wd++;
    }
  }, until + 120e3);
  console.log(`  Wikidata: ${ask.length} asked, ${wd} placed`);
}
clearInterval(timer); await save();
console.log(`✓ ${Object.values(P).filter((v) => v.companies?.length).length} portfolios, ${Object.keys(C).length} companies looked up · ${traffic.pages} pages, ${Math.round(traffic.bytes / 1e6)} MB, ${Math.round((Date.now() - start) / 1000)}s`);
process.exit(0);
