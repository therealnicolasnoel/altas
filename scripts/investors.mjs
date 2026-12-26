#!/usr/bin/env node
/**
 * Investor list: every venture investor in Europe we can find in open sources, plus investors elsewhere that back
 * European companies. Written to scripts/data/investors.json; scripts/portfolios.mjs then crawls their portfolios.
 *
 *   npm run investors
 *
 * Sources: ESMA register of European venture capital fund managers (EuVECA), Wikidata, member directories of the national
 * venture capital associations, investors named in funding rounds on the map, and scripts/data/investors-seed.json.
 * Investors without a known website are looked up by name and accepted only when the site names them and is an investor's.
 */
import { Resolver } from "node:dns/promises";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { ROOT, nameKey, registrable } from "./enrich/lib.mjs";
import { ISO_TO_COUNTRY, UA, slug } from "./lib/util.mjs";
import { page, pool, read, robots, sleep, traffic } from "./lib/web.mjs";

const FILE = resolve(ROOT, "scripts/data/investors.json"), until = Date.now() + +(process.env.INVESTORS_MINUTES ?? 30) * 60e3;
let saved = { tried: {}, list: [] }; try { saved = JSON.parse(await readFile(FILE, "utf8")); } catch { /* first run */ }
const out = new Map(); // website domain (or name key) → investor
const LEGAL = /\b(gmbh|mbh|ug|ag|kg|co|ltd|limited|llp|llc|plc|sas|sa|s\.a\.?s?\.?|sarl|sgr|s\.p\.a\.?|spa|srl|s\.r\.l\.?|bv|b\.v\.?|nv|n\.v\.?|oy|oyj|ab|as|a\/s|aps|kapitalverwaltungsgesellschaft|gp|dac|s\.? ?à ?r\.? ?l\.?|sgeic|sgiic|scr|s\.c\.r\.?|s\.g\.e\.i\.c\.?|inc|& co\.?|management company|société anonyme)\b\.?/gi;
const clean = (n) => n.replace(/\s+/g, " ").replace(/[,(].*$/, "").replace(LEGAL, "").replace(/[\s,.&-]+$/, "").trim();
const NOT_OWN = /^(bloomberg|wikimedia|wikipedia|utoronto|linkedin|archive|crunchbase)\./;
const SERVICE = /rechtsanw|lawfirm|pplaw|taxand|morganlewis|fieldfisher|b(ö|oe)rse|advoka|abogad|avocat|\blaw\b|legal|attorney|solicitor|\bllp\b|advis|consult|audit|account|\bbank|bank(\.|\b)|insur|assur|revis|recruit|search|interim|communicat|translat|software|datasite|intralinks|deloitte|kpmg|\bpwc\b|\bey\.com|\bbdo\b|grant ?thornton|mazars|moore|lockton|marsh|\baon\b|allen|shearman|linklaters|clifford|baker|airtable|notar|corporate finance|universit|association|ministry|pension/i;
function add(name, site, cc, source, extra = {}) {
  name = clean((name ?? "").replace(/^[^\p{L}\p{N}]+/u, "")); let d = registrable(site); if (d && NOT_OWN.test(d)) d = null; const nk = nameKey(name);
  if (DIRS.some(([l]) => l === source) && SERVICE.test(`${name} ${d}`)) return; // associations also list advisers, banks and law firms
  if (name.length < 2 || name.length > 60 || nk.length < 2) return;
  const key = d ?? [...out].find(([, v]) => nameKey(v.name) === nk)?.[0] ?? `?${nk}`;
  if (d && out.has(`?${nk}`)) { const old = out.get(`?${nk}`); out.delete(`?${nk}`); out.set(d, { ...old, website: `https://${d}` }); }
  const v = out.get(key) ?? { id: slug(name), name, website: d ? `https://${d}` : null, cc: null, sources: [] };
  v.cc ??= cc || null; for (const k in extra) v[k] ??= extra[k];
  if (!v.sources.includes(source)) v.sources.push(source);
  out.set(key, v);
}

// Member directories. `detail`: members have their own page, which holds the link to their site.
const DIRS = [
  ["AIFI (Italy)", "IT", "https://www.aifi.it/en/full-members"], ["Private Capital Belgium", "BE", "https://privatecapital.be/members/", /\/member\/[^/]+\/?$/], ["BVK (Germany)", "DE", "https://www.bvkap.de/der-bvk/mitglieder", /mitglieder-details\/user\//, (n) => (n <= 26 ? `https://www.bvkap.de/der-bvk/mitglieder?filter=${String.fromCharCode(64 + n)}` : null)],
  ["Aktive Ejere (Denmark)", "DK", "https://aktiveejere.dk/alle-medlemmer/", /aktiveejere\.dk\/[a-z0-9-]+\/?$/], ["EstVCA (Estonia)", "EE", "https://estvca.ee/members/"], ["France Invest", "FR", "https://www.franceinvest.eu/annuaire-des-membres/", null, (n) => `https://www.franceinvest.eu/annuaire-des-membres/page/${n}/`],
  ["HVCA (Hungary)", "HU", "https://www.hvca.hu/"], ["IVCA (Ireland)", "IE", "https://www.ivca.ie/about/full-members/"], ["NVCA (Norway)", "NO", "https://www.nvca.no/medlem-medlemmer/vare-medlemmer"],
  ["PSIK (Poland)", "PL", "https://psik.org.pl/en/members/funds", /\/en\/members\/funds\/[^/]+/], ["SECA (Switzerland)", "CH", "https://www.seca.ch/en/find-members/", /\/en\/find-members\/[^/]+\/$/], ["SVCA (Sweden)", "SE", "https://www.svca.se/ordinarie-medlemmar/"], ["Lithuanian VCA", "LT", "https://www.vca.lt/members"],
];

// ---------- registers and lists ----------
const seed = JSON.parse(await readFile(resolve(ROOT, "scripts/data/investors-seed.json"), "utf8")).list;
for (const l of seed) { const [n, d, cc] = l.split("|"); add(n, `https://${d}`, cc, "List of well-known investors"); }
const old = JSON.parse(await readFile(resolve(ROOT, "scripts/data/portfolios.json"), "utf8").catch(() => "{}"));
for (const [n, v] of Object.entries(old)) if (v.companies?.length) add(v.name ?? n, v.url, null, "Investor portfolio page", { portfolio: v.url });

const ISO = Object.fromEntries(Object.entries(ISO_TO_COUNTRY).map(([cc, n]) => [n.toUpperCase(), cc]));
const step = async (label, fn) => { try { await fn(); console.log(`  ${label}: ${[...out.values()].filter((v) => v.sources.includes(label)).length}`); } catch (e) { console.warn(`  ! ${label}: ${e.message}; kept from the last run`); for (const v of saved.list) if (v.sources.includes(label)) add(v.name, v.website, v.cc, label, { lat: v.lat, lon: v.lon, city: v.city }); } };
await step("Wikidata", async () => {
  // Venture capital, private equity and investment firms, accelerators, and anything whose industry is venture capital.
  const q = `SELECT DISTINCT ?i ?iLabel ?site ?cc ?hq ?coord WHERE { { VALUES ?t { wd:Q219409 wd:Q5418962 wd:Q5978114 wd:Q2563546 wd:Q4086495 } ?i wdt:P31 ?t } UNION { ?i wdt:P452 wd:Q219409 } ?i wdt:P856 ?site. OPTIONAL { ?i wdt:P17 ?c. ?c wdt:P297 ?cc } OPTIONAL { ?i wdt:P159 ?h. ?h rdfs:label ?hq. FILTER(LANG(?hq)="en") OPTIONAL { ?h wdt:P625 ?coord } } FILTER NOT EXISTS { ?i wdt:P576 ?end } SERVICE wikibase:label { bd:serviceParam wikibase:language "en,de,fr,es,it,nl,sv". } }`;
  const r = await fetch(`https://query.wikidata.org/sparql?query=${encodeURIComponent(q)}`, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  for (const b of (await r.json()).results.bindings) { if (/^Q\d+$/.test(b.iLabel.value)) continue; const p = /Point\(([-\d.]+) ([-\d.]+)\)/.exec(b.coord?.value ?? ""); add(b.iLabel.value, b.site.value, b.cc?.value, "Wikidata", { wikidata: b.i.value.split("/").at(-1), ...(b.hq ? { city: b.hq.value } : {}), ...(p ? { lon: +p[1], lat: +p[2] } : {}) }); }
});
await step("ESMA EuVECA register", async () => {
  const p = await read("https://registers.esma.europa.eu/solr/esma_registers_upreg/select?q=*:*&fq=ae_entityTypeLabel:evc&rows=2000&wt=json", { timeout: 40000, max: 2e7 });
  for (const d of JSON.parse(p.html).response.docs) if (d.ae_status === "Active") add(d.ae_commercialName || d.ae_entityName, d.ae_website || null, ISO[d.ae_homeMemberState] ?? null, "ESMA EuVECA register");
});

export const NOT_CO = /linkedin|twitter|^x\.com|facebook|instagram|youtu|google|medium\.com|vimeo|cookie|spotify|apple\.com|github|webflow|wordpress|w3\.org|cloudflare|typeform|hubspot|tiktok|crunchbase|wikipedia|elementor|mailchi|consent|onetrust|unpri|investeurope|clausebase|cookiedatabase|fontawesome|gstatic/i;
const FUND = /ventur|capital|invest|partner|fund|equity|growth|angel|\bvc\b|kapital|participa|gestion/i;
await Promise.all(DIRS.map(([label, cc, url, detail, paged]) => step(label, async () => {
  const seen = new Set();
  for (let n = 1; n <= (paged ? 40 : 1); n++) {
    const next = n === 1 ? url : paged(n); if (!next) break;
    const p = await page(next).catch((e) => { if (n === 1) throw e; }); if (!p) break;
    const own = registrable(p.url), before = seen.size; p.$("header, nav, footer").remove();
    if (detail) {
      const links = [...new Map(p.$("a[href]").map((_, a) => { try { const u = new URL(p.$(a).attr("href"), p.$("base").attr("href") ? new URL(p.$("base").attr("href"), p.url) : p.url); return detail.test(u.href) ? [[u.origin + u.pathname, p.$(a).text().trim()]] : []; } catch { return []; } }).get()).entries()];
      if (label.startsWith("SECA")) links.splice(0, links.length, ...links.filter(([u]) => FUND.test(u))); // members include banks and law firms
      await pool(links, 3, async ([u]) => {
        const d = await page(u); d.$("header, nav, footer").remove();
        const site = d.$("a[href^='http']").map((_, a) => registrable(d.$(a).attr("href"))).get().find((x) => x && x !== own && !NOT_CO.test(x));
        if (site) { seen.add(site); add(d.$("h1").first().text().trim() || decodeURIComponent(u.split("/").filter(Boolean).at(-1)).replace(/-/g, " "), `https://${site}`, cc, label); }
        await sleep(250);
      }, until);
    } else for (const a of p.$("a[href^='http']").get()) {
      const h = registrable(p.$(a).attr("href")); if (!h || h === own || NOT_CO.test(h) || seen.has(h)) continue;
      seen.add(h);
      const t = [p.$(a).text(), p.$(a).attr("title"), p.$(a).find("img").attr("alt")].map((x) => (x ?? "").replace(/\s+/g, " ").trim()).find((x) => x.length > 1 && x.length < 50 && !/http|www\.|website|visit|read|logo|→|more|site/i.test(x));
      add(t ?? h.split(".")[0].replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()), `https://${h}`, cc, label);
    }
    if (paged && seen.size === before && !/filter=/.test(next)) break; // by letter: some letters are empty
    await sleep(400);
  }
  if (!seen.size) throw new Error("no members found");
})));

// Investors named in funding rounds, when they back at least two companies on the map or carry a fund-like name.
const S = JSON.parse(await readFile(resolve(ROOT, "public/data/startups.json"), "utf8")).startups, names = new Map();
for (const s of S) for (const i of s.investors ?? []) if (!i.id?.startsWith("portfolio-") && i.name.length < 45 && !/ and | plus |—|:|existing|undisclosed|angel(s| investors)$/i.test(i.name)) { const e = names.get(nameKey(i.name)) ?? { name: i.name, n: 0 }; e.n++; names.set(nameKey(i.name), e); }
await step("Funding rounds on the map", async () => { for (const e of names.values()) if (e.n >= 2 || /ventur|capital|\bvc\b|fund\b|invest/i.test(e.name)) add(e.name.replace(/\s*\(.*\)$/, ""), null, null, "Funding rounds on the map"); });

// ---------- websites by name ----------
const dns = new Resolver({ timeout: 2500, tries: 2 }), fold = (s) => s.toLowerCase().normalize("NFKD").replace(/ø/g, "o").replace(/æ/g, "ae").replace(/ß/g, "ss").replace(/[\u0300-\u036f]/g, "");
for (const [k, t] of Object.entries(saved.tried)) if (t.site && !t.full) delete saved.tried[k];
const lost = [...out].filter(([k, v]) => k[0] === "?" && !(Date.now() - (saved.tried[k]?.at ?? 0) < 180 * 864e5));
for (const [k, v] of [...out]) if (k[0] === "?" && saved.tried[k]?.site) { out.delete(k); add(v.name, saved.tried[k].site, v.cc, v.sources[0]); }
await pool(lost, 12, async ([k, v]) => {
  const w = fold(v.name).replace(/[^a-z0-9.]+/g, " ").trim().split(" "), all = w.join("").replace(/\.(?=vc$|com$)/, ""), core = w.filter((x) => !/^(ventures?|capital|partners?|vc|fund|management|investments?|group|i+|iv|\d)$/.test(x));
  const guess = [...new Set([`${w.join("")}`.includes(".") ? w.join("") : null, `${all}.com`, `${all}.vc`, `${w.join("-")}.com`, core.length && core.length < w.length ? `${core.join("")}.vc` : null, v.cc ? `${all}.${v.cc === "GB" ? "co.uk" : v.cc.toLowerCase()}` : null, `${all}.eu`].filter((x) => x && x.length > 6 && /\.[a-z]{2,}$/.test(x)))];
  let site = null;
  for (const d of guess) {
    if (!(await dns.resolve4(d).catch(() => null))) continue;
    const p = await page(`https://${d}/`).catch(() => null); if (!p) continue;
    p.$("script, style").remove();
    const t = fold(`${p.$("title").text()} ${p.$("body").text()}`).replace(/\s+/g, " ");
    // The full name must be on the page: "Alliance" alone could be anyone. One-word names must be more than a dictionary word away from it.
    const full = w.filter((x) => !/^(management|services|i+|iv|\d)$/.test(x)).join("").replace(/\./g, "");
    if (t.length > 200 && full.length >= 5 && t.replace(/[^a-z0-9]/g, "").includes(full) && (t.match(/portfolio|venture|investor|invest|founders|fund|startups/g) ?? []).length >= 3) { site = `https://${registrable(p.url) ?? d}`; break; }
  }
  saved.tried[k] = { at: Date.now(), ...(site ? { site, full: 1 } : {}) };
  if (site) { out.delete(k); add(v.name, site, v.cc, v.sources[0]); }
}, until);

const ids = new Map(); const list = [...out.values()].map((v) => { const n = ids.get(v.id) ?? 0; ids.set(v.id, n + 1); return n ? { ...v, id: `${v.id}-${n + 1}` } : v; });
await writeFile(FILE, JSON.stringify({ at: new Date().toISOString(), tried: saved.tried, list }, null, 0));
console.log(`✓ ${list.length} investors, ${list.filter((v) => v.website).length} with a website · ${traffic.pages} pages, ${Math.round(traffic.bytes / 1e6)} MB`);
