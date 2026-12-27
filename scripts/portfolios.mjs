#!/usr/bin/env node
/**
 * Links investors to the companies in their portfolios and adds the companies the map does not have yet.
 * No requests: works from what scripts/investors.mjs and scripts/portfolio-crawl.mjs saved in scripts/data.
 *
 *   npm run portfolios
 *   PORTFOLIO_DRY=1    report only
 *
 * Linking: the company's website matches, or its name is exact and unique in the investor's own country and fits the
 * link. Adding: only from venture portfolios, only when the company's own site says it is based in Europe; the rest stays
 * in the files. Everything written here is marked (via "portfolio", round "Portfolio page") and rebuilt on every run.
 * Also writes public/data/investors.json, the investor list the site shows.
 */
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { ROOT, nameKey, registrable } from "./enrich/lib.mjs";
import { NOT_SITE, entries, trusted } from "./lib/portfolio-rules.mjs";
import { completeness } from "./lib/quality.mjs";
import { EUROPE, ISO_TO_COUNTRY, inEurope, jitter, prettyCompanyName, slug } from "./lib/util.mjs";

const OUT = resolve(ROOT, "public/data/startups.json"), json = async (f, d) => JSON.parse(await readFile(resolve(ROOT, f), "utf8").catch(() => JSON.stringify(d)));
const data = await json("public/data/startups.json"), INV0 = (await json("scripts/data/investors.json", { list: [] })).list, P = await json("scripts/data/portfolios.json", {}), C = await json("scripts/data/portfolio-companies.json", {});
// Directories often give only a web address: take the spelling from the investor's own page title.
for (const v of INV0) { const stem = (registrable(v.website) ?? "").split(".")[0].replace(/-/g, ""), sq = (s) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, ""); if (stem && (sq(v.name) === stem || v.name === v.name.toLowerCase())) { const t = (P[v.id]?.title ?? "").split(/\s+[|–—\-·•]\s+|[|:–—]\s/).map((x) => x.trim()).find((x) => x.length < 45 && x.length > 1 && (sq(x) === stem || sq(x) === sq(v.name) || (stem.length > 3 && sq(x).startsWith(stem) && x.split(" ").length <= 4))); v.name = t ?? (v.name === v.name.toLowerCase() ? v.name.replace(/\b\w/g, (c) => c.toUpperCase()) : v.name); } }
const offices = await json("scripts/data/investor-offices.json", {});
for (const v of INV0) { const o = offices[v.id]; if (o?.cc) { v.cc ??= o.cc; if (v.lat == null && o.lat != null && o.cc === v.cc) Object.assign(v, { city: o.city, lat: o.lat, lon: o.lon }); } }
const squash = (s) => (s ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");
// Checked by hand: their websites or registers point to another office.
const OFFICE = { "Lifeline Ventures": { cc: "FI", city: "Helsinki", lat: 60.1699, lon: 24.9384 }, "Axon Partners Group": { cc: "ES", city: "Madrid", lat: 40.4168, lon: -3.7038 } };
for (const v of INV0) Object.assign(v, OFFICE[v.name]);
if (!INV0.length || !Object.values(P).some((v) => v.name)) { console.warn("  ! no investor list or portfolios: nothing changed"); process.exit(0); }

// ---------- start from the data without earlier portfolio links ----------
// A company keeps the id and name it was published with, however an investor's page spells it at the next read.
const published = new Map(data.startups.filter((s) => s.via === "portfolio" && s.website).map((s) => [registrable(s.website), { id: s.id, name: s.name }]));
const S = data.startups.filter((s) => s.via !== "portfolio"), was = new Map(); // was: websites found through a portfolio in an earlier run
for (const s of S) {
  s.investors = (s.investors ?? []).filter((i) => i.round !== "Portfolio page" && !i.id?.startsWith("portfolio-"));
  if (s.filled?.website === "Investor portfolio") { was.set(registrable(s.website), s); s.website = null; delete s.filled.website; }
  if (s.filled?.tier) { s.tier = "candidate"; delete s.filled.tier; }
  if (s.evidence) s.evidence = s.evidence.filter((e) => !e.startsWith("Portfolio of "));
  s.sources = s.sources.filter((x) => !x.name.startsWith("Portfolio page: "));
}

// ---------- one identity per investor ----------
// The same investor is written in several ways in funding news; only spellings that cannot be another firm are joined.
const SAME = { "danish export and investment fund": "EIFO", "export and investment fund of denmark": "EIFO", "the export and investment fund of denmark": "EIFO", "high-tech gründerfonds": "High-Tech Gründerfonds", htgf: "High-Tech Gründerfonds", a16z: "Andreessen Horowitz", "european innovation council": "European Innovation Council", eic: "European Innovation Council", "founderful": "Wingman Ventures", "new enterprise associates": "NEA", "google ventures": "GV" };
const plain = (n) => n.replace(/\s*\([^)]*\)/g, "").replace(/^the\s+/i, "").trim(), keyOf = (n) => { const p = plain(n), a = SAME[p.toLowerCase()] ?? p; return nameKey(a).replace(/vc$/, ""); };
// Join duplicates: the same full name, the same portfolio page, or a register entry ("X Management") of a firm with that name in the same country.
const listedNow = new Set((await json("public/data/investors.json", { investors: [] })).investors.map((v) => v.id)); // keeps the id an investor is published with
const INV = (() => {
  const n = (v) => P[v.id]?.companies?.length ?? 0, rank = [...INV0].sort((a, b) => listedNow.has(b.id) - listedNow.has(a.id) || n(b) - n(a) || !!b.website - !!a.website || !!b.cc - !!a.cc), out = [], by = new Map(), owner = new Map();
  const bare = (x) => keyOf(x.replace(/\b(nordic\s+)?(fund\s*\w*\s*)?(management|manager|services|partners|ventures|capital|iii?|iv|v)\b/gi, " ").trim());
  for (const v of rank) {
    if (v.name === v.name.toUpperCase() && v.name.length > 6 && /\s/.test(v.name)) v.name = prettyCompanyName(v.name);
    const k = [`n:${keyOf(v.name)}`, ...(n(v) ? [`p:${P[v.id].url}`] : [])], b = bare(v.name), reg = v.cc && b.length >= 4 ? `b:${b}|${v.cc}` : null;
    const into = k.map((x) => by.get(x)).find(Boolean) ?? (!v.website && reg ? by.get(reg) : null);
    if (into) { into.sources = [...new Set([...into.sources, ...v.sources])]; for (const f of ["website", "cc", "lat", "lon", "city"]) into[f] ??= v[f]; k.push(`n:${keyOf(v.name)}`); }
    else out.push(v);
    for (const x of [...k, ...(reg && v.website ? [reg] : [])]) if (!by.has(x)) by.set(x, into ?? v);
    owner.set(v.id, into ?? v);
  }
  INV0.alias = by; INV0.owner = owner; return out;
})();
const byKey = { get: (k) => INV0.alias.get(`n:${k}`) };
for (const s of S) { const seen = new Map(); for (const i of s.investors) { const v = byKey.get(keyOf(i.name)), id = v?.id ?? i.id, x = { ...i, id, ...(v ? { name: v.name } : {}) }; if (!seen.has(id) || (!seen.get(id).round && x.round)) seen.set(id, x); } s.investors = [...seen.values()]; }

// ---------- link ----------
const byDomain = new Map(), byName = new Map(), push = (m, k, v) => m.set(k, [...(m.get(k) ?? []), v]);
const index = (s) => { const d = registrable(s.website); if (d) push(byDomain, d, s); for (const n of new Set([s.name, s.legalName].filter(Boolean).map(nameKey))) if (n.length >= 4) push(byName, n, s); };
S.forEach(index);
const PE_NAME = /real estate|infrastruct|buyout|credit|mezzanine/i, invById = new Map(INV.map((v) => [v.id, v])), investorSites = new Set(INV.map((v) => registrable(v.website)).filter(Boolean));
function link(s, v, id, c) {
  const have = s.investors.find((i) => i.id === id);
  if (!have) s.investors.push({ id, name: v.name, round: "Portfolio page" });
  if (!s.sources.some((x) => x.name === `Portfolio page: ${v.name}`)) { s.sources.push({ name: `Portfolio page: ${v.name}`, url: c.page ?? v.url }); (s.evidence ??= []).push(`Portfolio of ${v.name}`); }
  if (s.tier === "candidate" && v.kind !== "pe") { s.tier = "confirmed"; (s.filled ??= {}).tier = "Investor portfolio"; }
  if (!s.website && c.website) { s.website = c.website; (s.filled ??= {}).website = "Investor portfolio"; }
}
const missing = new Map(), stat = { entries: 0, linked: 0, viaName: 0, outside: 0, unplaced: 0, notLooked: 0, noSite: 0, notCompany: 0 }, names = [];
for (const [pid, raw] of Object.entries(P)) if (trusted(INV0.owner.get(pid), raw)) for (const c of entries(raw)) {
  const own = INV0.owner.get(pid), id = own.id, v = { ...raw, name: own.name };
  stat.entries++;
  const d = registrable(c.website), dom = d ? byDomain.get(d) : null, cc = invById.get(id)?.cc;
  let s = dom?.length === 1 ? dom[0] : null;
  if (!s && !dom?.length && d && was.has(d) && nameKey(was.get(d).name) === nameKey(c.name)) s = was.get(d);
  // By name only when the link fits the name too ("Genesis" at genesis-ai.company is another company), and in the investor's country or where the company's own site says it is.
  if (!s && (!d || squash(c.name).includes(squash(d.split(".")[0])))) {
    const home = C[d]?.cc ?? cc, l = (byName.get(nameKey(c.name)) ?? []).filter((x) => x.countryCode === home);
    if (l.length === 1 && !(d && registrable(l[0].website) && registrable(l[0].website) !== d)) { s = l[0]; stat.viaName++; names.push(`${v.name}: ${c.name} = ${s.name} (${s.countryCode})`); }
  }
  if (s) { stat.linked++; link(s, v, id, c); continue; }
  if (dom?.length > 1) continue;
  if (!d || NOT_SITE.test(d)) { stat.noSite++; continue; }
  if (v.kind !== "vc" || PE_NAME.test(v.name)) continue;
  push(missing, d, { v, id, c });
}

// ---------- add ----------
byDomain.clear(); byName.clear(); for (const s of S) index(s); // websites filled in by the links above count too
const INDUSTRY = [ // clear wording only; no industry is better than a wrong one
  [/\b(biotech\w*|therapeutics?|drug (discovery|development)|antibod(y|ies)|oncology|gene therap(y|ies)|cell therap(y|ies)|clinical[- ]stage|vaccines?|biopharma\w*|pharmaceuticals?)\b/i, "Pharma & biotech"], [/\b(med-?tech|medical devices?|clinicians?|digital health|health-?tech|telemedicine|telehealth|diagnostics)\b/i, "Healthcare & life sciences"],
  [/\b(quantum (comput\w+|technolog\w+|processors?)|photonics?|semiconductors?|nanotech\w*)\b/i, "Deep tech / R&D"], [/\b(satellites?|spacecraft|launch vehicles?|aerospace|space (company|technology|industry))\b/i, "Aerospace"], [/\b(robots?|robotics?)\b/i, "Robotics"], [/\b(cyber ?-?security|threat detection)\b/i, "Cybersecurity"],
  [/\b(fintech|neobank|insurtech|payments? (platform|infrastructure|solutions?|provider)|lending|cryptocurrenc\w+|blockchain|embedded finance)\b/i, "Fintech"], [/\b(batter(y|ies)|renewables?|renewable energy|solar (energy|panels?|power)|wind (energy|power|turbines?)|green hydrogen|energy storage|heat pumps?|electricity)\b/i, "Clean energy & infrastructure"],
  [/\b(carbon (removal|capture|footprint|accounting)|climate[- ]tech|decarboni[sz]\w+|circular economy)\b/i, "Climate & environment"], [/\b(plant-based|alternative proteins?|food-?tech|agri-?tech|ag-?tech|precision farming|farmers)\b/i, "Agriculture & food"], [/\b(ed-?tech|learning platform|e-?learning)\b/i, "Education"],
  [/\b(game studio|games? (developer|development|studio)|video games?|mobile games?)\b/i, "Gaming"], [/\b(prop-?tech|con-?tech|construction (industry|sites?|projects?|companies))\b/i, "Construction"], [/\b(electric vehicles?|e-?bikes?|micro-?mobility|car sharing|fleet management)\b/i, "Automotive & mobility"],
  [/\b(AI|artificial intelligence|machine learning|LLMs?)\b/, "Artificial intelligence & data"], [/\b(software|SaaS|APIs?|developers?)\b/i, "Software"],
];
const industry = (t) => { const x = t && INDUSTRY.find(([re]) => re.test(t))?.[1]; return x ?? null; };
const NOT_COMPANY = { // what the organisation is, not what it mentions: a spinout names its university, a fintech names banks
  name: /^(universit|.{0,30}\buniversit(y|ät|à|é|et|eit)\b)|chamber of|\b(association|stiftung|business bank|sparebank|policlinico|magazin)\b|\b(foundation|capital partners)$/i,
  text: /\b(is|are|as) (an?|the|a leading) [^.]{0,70}\b(venture capital|private equity|growth equity|investment|vc|law) (firm|fund|company|investor)\b|\b(early-stage )?(venture capital|private equity|growth equity|law) (firm|fund) (focus|invest|based|founded|with|support|back|headquart|special)|^[^.]{0,60}\. (global |leading |early-stage )*(venture capital|private equity) (firm|fund)\b|(tilbyder|offers) .{0,40}uddannelse|industry body|swiss investment fund|private equity (and|&) debt news|zrzesza|\b(is|are) an? [^.]{0,50}(digital|creative|branding|web design|marketing) agency\b|global branding agency|web design,? (agency|print)|recruitment agency|accelerator program(me)? (for|run)|alternative asset manager|schweizer bank/i,
};
const GENERIC = /^(home|homepage|welcome|index|untitled|startseite|accueil|inicio|just a moment|website|app|main|coming soon|new page)$/i;
/** The best spelling of the name: what the investor, the site's own name tag and its title say, whichever is closest to the web address. */
function nameFor(d, c, r) {
  const stem = squash(d.split(".")[0]).replace(/^(get|try|join|use|go)(?=.{4})|(app|hq)$/g, "") || squash(d), parts = (r.title ?? "").split(/\s+[|–—\-·:•]\s+|[|:–—,]\s/);
  const all = [c.name, r.og, ...parts].map((x) => (x ?? "").replace(/&amp;/g, "&").replace(/\s+/g, " ").replace(/\s*[.™®]+$/, "").replace(/\s+(gmbh|ltd\.?|limited|b\.?v\.?|ab|oy|aps|a\/s|as|s\.?a\.?s?|inc\.?|ag|s\.?l\.?|s\.?r\.?l\.?|holding)$/i, "").trim()).filter((x) => x.length > 1 && x.length <= 40 && !GENERIC.test(x) && !/\.(com|io|ai|eu|co|ch|de|fr|vc)$/i.test(x));
  const score = (n) => { const q = squash(n); if (q.length < 2) return 99; const w = n.split(/[\s-]+/); if (w.length >= 3 && w.map((x) => x[0]).join("").toLowerCase() === stem) return -1; const same = q === stem || q === squash(d) || q === squash(d.split(".")[0]); if (same) return (/\s/.test(n) || /[a-z][A-Z]/.test(n) ? 0 : 0.5) + (n === n.toLowerCase() || (n === n.toUpperCase() && n.length > 4) ? 0.3 : 0); if (stem.includes(q) || q.includes(stem) || (q.length > 3 && q.slice(0, 4) === stem.slice(0, 4))) { const x = Math.abs(q.length - stem.length); return x <= 12 ? 1 + x : 99; } return 99; };
  const best = all.map((n) => [score(n), n]).sort((x, y) => x[0] - y[0])[0];
  const out = best && best[0] < 99 ? best[1] : r.og && all.includes(r.og) && r.og.split(" ").length <= 3 ? r.og : d.split(".")[0].replace(/-/g, " ");
  return out === out.toLowerCase() ? out.replace(/(^|\s)([a-zà-ÿ])/g, (_, p, x) => p + x.toUpperCase()) : out;
}
const COUNTRIES = new Set(Object.values(ISO_TO_COUNTRY));
/** Districts become their city ("2nd arrondissement of Paris", "Dublin 2"); a country is not a city. */
function cityOf(r) { const c = r.city?.replace(/^\d+(st|nd|rd|th|er|e) arrondissement (of|de) /i, "").replace(/\s+\d{1,2}$/, "").replace(/ (im|am|an|aan|den|der) (\w)/gi, (_, a, b) => ` ${a.toLowerCase()} ${b.toUpperCase()}`) ?? null; return c && COUNTRIES.has(c) && c !== "Luxembourg" ? { city: null, lat: null, lon: null } : { city: c }; }
const ids = new Set(S.map((s) => s.id)), reserved = new Set([...published.values()].map((x) => x.id)), added = [];
for (const [d, l] of missing) {
  const r = C[d]?.cc ? { ...C[d], ...cityOf(C[d]), cc: { UK: "GB", EL: "GR" }[C[d].cc] ?? C[d].cc } : C[d]; if (!r) { stat.notLooked++; continue; }
  if (!r.cc) { stat[r.no === "outside Europe" ? "outside" : "unplaced"]++; continue; }
  const stem5 = squash(d.split(".")[0]).slice(0, 5), c = l.filter((x) => squash(x.c.name).includes(stem5)).sort((a, b) => a.c.name.length - b.c.name.length)[0]?.c ?? l[0].c, fresh = nameFor(d, c, r), prior = published.get(d)?.name, name = prior && !(squash(prior) === squash(fresh) && !/[\s-]|[a-z][A-Z]/.test(prior) && /\s/.test(fresh)) ? prior : fresh, text = `${name}. ${r.desc ?? r.title ?? ""}`;
  if (/\b(since|seit|depuis|dal|desde|sinds|sedan|founded in|established in|gegründet)\s+(1[89]\d\d|200[0-5])\b|depuis [2-9]\d ans|over [2-9]\d years|[2-9]\d years of experience/i.test(text)) { stat.established = (stat.established ?? 0) + 1; continue; }
  if (/\bnews\b|magazine|newspaper|podcast/i.test(`${name} ${r.title ?? ""}`) || (l.length === 1 && l[0].c.name.split(" ").length > 3 && !squash(l[0].c.name).includes(squash(d.split(".")[0]).slice(0, 5)))) { stat.notCompany++; continue; } // a link to an article
  if (NOT_COMPANY.name.test(name) || NOT_COMPANY.text.test(text) || /\.(ac\.uk|edu)$|^(unisg|unibo|unica|univaq|policlinicogemelli|universeum|universum-bremen)\./.test(d) || investorSites.has(d)) { stat.notCompany++; continue; }
  if (/\b(ventures|venture partners|capital partners|technopark|science park)$/i.test(name)) { stat.notCompany++; continue; }
  // The same site was linked by name in the meantime, or the same name at the same address with another ending (liquidsun.fi and liquidsun.co).
  const near = (byDomain.get(d) ?? []).length ? byDomain.get(d) : (byName.get(nameKey(name)) ?? []).filter((x) => x.countryCode === r.cc && registrable(x.website)?.split(".")[0] === d.split(".")[0]);
  if (near.length) { if (near.length === 1) { for (const x of l) link(near[0], x.v, x.id, x.c); stat.linked += l.length; } continue; }
  // Same name in the same country without a website of its own: that is this company.
  const twin = (byName.get(nameKey(name)) ?? []).filter((x) => x.countryCode === r.cc && x.via !== "portfolio");
  if (twin.length === 1 && !twin[0].website) { for (const x of l) link(twin[0], x.v, x.id, x.c); stat.linked += l.length; continue; }
  const country = ISO_TO_COUNTRY[r.cc], [, capLat, capLon] = EUROPE[country], city = r.lat != null, precision = city ? "city" : "country";
  const [dy, dx] = jitter(name + d, city ? 0.03 : 0.35), lat = (r.lat ?? capLat) + dy, lon = (r.lon ?? capLon) + dx; if (!inEurope(lat, lon)) continue;
  const pub = published.get(d); let id = pub?.id ?? (slug(name) || slug(d)); const free = (x) => !ids.has(x) && (x === pub?.id || !reserved.has(x)); if (!free(id)) id = `${id}-${r.cc.toLowerCase()}`; while (!free(id)) id += "-2"; ids.add(id);
  const founded = l.map((x) => x.c.founded).find(Boolean) ?? null, s = {
    id, name, legalName: null, cordisOrgId: null, summary: r.desc ?? null, industry: industry(r.desc ?? r.title), tags: [], country, countryCode: r.cc, hqCity: r.city ?? null, lat: +lat.toFixed(5), lon: +lon.toFixed(5), geoPrecision: precision,
    valuationUsdB: null, valuationDate: null, valuationSource: null, latestRound: null, rounds: [], founded, employees: null, website: `https://${d}`, founders: [], yc: null, wikidata: null, wikipedia: null,
    sources: [{ name: "Company website", url: r.site }], signals: [], tier: "confirmed", evidence: [r.how === "Wikidata" ? "Location from Wikidata" : `Location from the company's website (${r.how})`], investors: [], via: "portfolio",
  };
  for (const x of l) link(s, x.v, x.id, x.c);
  s.completeness = completeness(s); S.push(s); index(s); added.push(s);
}

// ---------- the investor list for the site ----------
const count = new Map(); for (const s of S) for (const i of s.investors) count.set(i.id, (count.get(i.id) ?? 0) + 1);
const list = INV.flatMap((v) => {
  const p = P[v.id], n = count.get(v.id) ?? 0, eu = !!ISO_TO_COUNTRY[v.cc];
  if (!n && !trusted(v, p)) return []; // an association member that is not shown to be an investor
  // Outside Europe, or unknown: listed only when it demonstrably backs companies here.
  if (eu ? !n && !v.website : n < (v.cc ? 2 : 1)) return [];
  return [{ id: v.id, name: v.name, ...(v.website ? { website: v.website } : {}), ...(v.cc ? { cc: v.cc } : {}), ...(v.city ? { city: v.city } : {}), ...(v.lat != null && v.cc ? { lat: +v.lat.toFixed(4), lon: +v.lon.toFixed(4) } : {}), ...(p?.kind ? { kind: p.kind } : {}), ...(p?.companies?.length ? { listed: p.companies.length, page: p.url, at: new Date(p.at).toISOString().slice(0, 10) } : {}), src: v.sources }];
}).sort((a, b) => (count.get(b.id) ?? 0) - (count.get(a.id) ?? 0));

console.log(`  ${Object.values(P).filter((v) => v.companies?.length).length} portfolios with ${stat.entries} entries:`, stat);
console.log(`✓ ${stat.linked} links to companies on the map, ${added.length} companies added (${added.filter((s) => s.geoPrecision === "city").length} with a city); ${list.length} investors listed, ${list.filter((v) => count.get(v.id)).length} with companies on the map`);
if (process.env.PORTFOLIO_DEBUG) { const some = (l, n) => l.filter((_, i) => i % Math.max(1, Math.floor(l.length / n)) === 0).slice(0, n); console.log("by name:", some(names, 25).join(" | ")); for (const s of some(added, 60)) console.log(`  ${s.name} · ${s.website} · ${s.countryCode} ${s.hqCity ?? "-"} · ${s.industry} · ${s.investors.map((i) => i.name).join(", ").slice(0, 60)} · ${(s.summary ?? "").slice(0, 80)}`); }
if (!process.env.PORTFOLIO_DRY) {
  data.startups = S; data.count = S.length;
  data.sources = [...data.sources.filter((x) => x.name !== "Investor portfolios"), { name: "Investor portfolios", count: S.filter((s) => s.investors.some((i) => i.round === "Portfolio page")).length }];
  await writeFile(OUT, JSON.stringify(data));
  await writeFile(resolve(ROOT, "public/data/investors.json"), JSON.stringify({ at: new Date().toISOString().slice(0, 10), investors: list }));
}
