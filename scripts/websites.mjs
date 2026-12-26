#!/usr/bin/env node
/**
 * Website finder: the official website of companies that have none on record.
 *
 *   npm run websites                 look up companies not tried in the last 180 days, then apply
 *   WEBSITES_MINUTES=40              stop after this long (progress is saved; the next run continues)
 *   WEBSITES_SAMPLE=400              trial on a spread-out sample, nothing saved or applied
 *   WEBSITES_SAMPLE=150 WEBSITES_KNOWN=1   (2: without listing pages) accuracy test: companies whose website is known, found vs. real
 *   WEBSITES_GROUP=startup           only companies in the startup group
 *   WEBSITES_APPLY=1                 only apply what scripts/data/websites.json already holds
 *
 * Likely addresses are built from the company name (name.com, name.<country>, …). One is accepted only when the site
 * itself shows whose it is: the company or VAT number, the company name together with its town, or the name together with
 * the rare words of the company's description. Links on the incubator or investor page that lists the company count too. The home page and up
 * to three contact / legal / about pages are read. robots.txt is followed. No match means the field stays empty.
 */
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { ROOT, registrable } from "./enrich/lib.mjs";
import { short } from "./expand/lib.mjs";
import { classify } from "./lib/relevance.mjs";
import { relevanceOf } from "./lib/relevance-data.mjs";
import { UA } from "./lib/util.mjs";

const OUT = resolve(ROOT, "public/data/startups.json"), FILE = resolve(ROOT, "scripts/data/websites.json");
const SAMPLE = +(process.env.WEBSITES_SAMPLE ?? 0), WORKERS = 48, RETRY_DAYS = 180;
const deadline = Date.now() + +(process.env.WEBSITES_MINUTES ?? 600) * 60e3;

const fold = (s) => (s ?? "").toLowerCase().replace(/ß/g, "ss").replace(/ø/g, "o").replace(/æ/g, "ae").replace(/ł/g, "l").replace(/đ/g, "d").normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
const FORMS = new Set("ltd limited plc llp llc inc cic gmbh mbh ug ag kg co ab as asa aps oy oyj sa sas sasu sarl srl srls spa sl slu bv nv bvba sprl vof sro doo dd ood eood uab sia ou kft zrt nyrt lda ehf hf ike epe ae spzoo sp zoo z o publ haftungsbeschrankt the und and et i e".split(" "));
const GENERIC = new Set("technologies technology tech solutions solution systems system group holding holdings uk international europe services service software labs lab limited company deutschland france italia espana nederland sweden norway global".split(" "));
const TLDS = { GB: ["co.uk", "com", "uk", "io", "ai", "tech"], FR: ["fr", "com", "eu", "io", "ai"], AT: ["at", "com", "eu", "io"], DE: ["de", "com", "eu", "io", "ai"], TR: ["com.tr", "com"], UA: ["com.ua", "ua", "com"], GR: ["gr", "com", "eu"], EE: ["ee", "com", "eu", "io"] };
const TOWNS = { munich: "munchen", cologne: "koln", vienna: "wien", copenhagen: "kobenhavn", gothenburg: "goteborg", milan: "milano", rome: "roma", turin: "torino", florence: "firenze", naples: "napoli", venice: "venezia", genoa: "genova", lisbon: "lisboa", warsaw: "warszawa", krakow: "krakow", prague: "praha", brussels: "bruxelles", antwerp: "antwerpen", ghent: "gent", "the hague": "den haag", athens: "athina", zurich: "zurich", geneva: "geneve", seville: "sevilla", nuremberg: "nurnberg", bucharest: "bucuresti", belgrade: "beograd", helsinki: "helsingfors" };

const words = (n) => fold(n).replace(/\(.*?\)/g, " ").replace(/&/g, " ").replace(/[.'’]/g, "").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter((w) => w && !FORMS.has(w));
function candidates(s) {
  const roots = new Set();
  for (const n of [s.name, s.legalName]) {
    const w = words(n);
    if (!w.length || w.length > 6) continue;
    roots.add(w.join(""));
    if (w.length > 1) roots.add(w.join("-"));
    const core = [...w]; while (core.length > 1 && GENERIC.has(core.at(-1))) core.pop();
    if (core.length < w.length && core.join("").length >= 4) roots.add(core.join(""));
  }
  const tlds = TLDS[s.countryCode] ?? [s.countryCode.toLowerCase(), "com", "eu", "io"];
  const list = [...roots].filter((r) => r.length >= 3 && r.length <= 40).slice(0, 4), out = list.flatMap((r) => tlds.map((t) => `${r}.${t}`));
  if (startups.has(s.id) && list[0]) out.push(...["io", "ai", "eu", "co", "tech", "app", "bio", "health", "energy", "se", "dk"].map((t) => `${list[0]}.${t}`), ...["get", "try", "join"].map((x) => `${x}${list[0]}.com`), `${list[0]}hq.com`);
  return [...new Set([...(hints.get(words(s.name).join("")) ?? []), ...out])];
}

const isPrivate = (ip) => /^(0|10|127|169\.254|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(ip) || ip === "0.0.0.0";
// Lookups go to public servers over HTTPS: small routers and phone hotspots drop plain ones under load, and a lost answer
// must not count as "no such address". At most 24 at once.
const DNS = ["https://cloudflare-dns.com/dns-query", "https://dns.google/resolve"];
let busy = 0; const queue = [];
async function exists(d) {
  if (busy >= 24) await new Promise((ok) => queue.push(ok));
  busy++;
  try {
    for (let t = 0; t < 4; t++) {
      try {
        const r = await fetch(`${DNS[t % 2]}?name=${d}&type=A`, { headers: { Accept: "application/dns-json" }, signal: AbortSignal.timeout(4000) });
        if (!r.ok) { r.body?.cancel().catch(() => {}); continue; }
        const j = await r.json(); return (j.Answer ?? []).some((x) => x.type === 1 && !isPrivate(x.data));
      } catch { /* the other server */ }
    }
    throw new Error("dns");
  } finally { busy--; queue.shift()?.(); }
}

let bytes = 0; // approximate transfer size (pages arrive compressed)
// A limit on open connections: phone hotspots and small routers silently drop the rest, and good sites then look dead.
const OPEN = +(process.env.WEBSITES_OPEN ?? 60); let open = 0; const line = [];
async function read(url, timeout) {
  if (open >= OPEN) await new Promise((ok) => line.push(ok));
  open++;
  try { return await get(url, timeout); } finally { open--; line.shift()?.(); }
}
async function get(url, timeout = 9000) {
  const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html,*/*;q=0.5" }, redirect: "follow", signal: AbortSignal.timeout(timeout) });
  if (!r.ok || !/html|plain/.test(r.headers.get("content-type") ?? "html")) { r.body?.cancel().catch(() => {}); return null; }
  let html = "", dec = new TextDecoder();
  for await (const c of r.body) { html += dec.decode(c, { stream: true }); if (html.length > 400e3) break; }
  bytes += +(r.headers.get("content-length") ?? 0) || html.length / 4.5;
  return { html, url: r.url };
}
const ENT = { amp: "&", nbsp: " ", quot: '"', apos: "'", lt: "<", gt: ">", eacute: "é", uuml: "ü", ouml: "ö", auml: "ä", szlig: "ß" };
const decode = (t) => t.replace(/&#(\d+);/g, (_, n) => (+n < 1114112 ? String.fromCodePoint(+n) : " ")).replace(/&#x([0-9a-f]+);/gi, (_, n) => (parseInt(n, 16) < 1114112 ? String.fromCodePoint(parseInt(n, 16)) : " ")).replace(/&(\w+);/g, (m, k) => ENT[k] ?? " ");
const textOf = (html) => fold(decode(html.replace(/<(script|style|svg|noscript)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " "))).replace(/\s+/g, " ");
const PARKED = /aftermarket\.com|great idea deserves a great domain|elite-level \.com domain|domain registration and domain parking|domain (is |name is |may be )?(for sale|parked)|buy this domain|this domain (is|has|name)|hugedomains|sedoparking|domain-?parking|parkingcrew|dan\.com|afternic|website coming soon|account suspended|future home of|index of \//i;

/** Rare words of the description that also appear on the site: a sum of how unusual each shared word is. */
const terms = (t) => new Set(fold(t).match(/[a-z]{5,}/g) ?? []);
function described(s, text) {
  const own = new Set(words(s.name)), page = terms(text); let n = 0, score = 0;
  for (const w of terms(s.summary)) if (!own.has(w) && page.has(w)) { n++; score += Math.log(docs / (seen.get(w) ?? 1)); }
  return { n, score };
}
/** Name in the page title, and a description that fits. */
function fits(s, html, text) {
  if (!s.summary || s.filled?.summary === "Company website") return null;
  const title = fold(decode(/<title[^>]*>([^<]*)/i.exec(html)?.[1] ?? "")).replace(/[^a-z0-9]/g, ""), key = words(s.name).join("");
  if (key.length < 4 || !title.includes(key)) return null;
  const { n, score } = described(s, text);
  const need = MIN_SCORE * (words(s.name).length === 1 && key.length < 8 ? 1.6 : 1); // short everyday names need more
  return n >= 4 && score >= need ? "name and description" : null;
}

const LAND = { GB: "united kingdom|england|scotland|wales|london|uk", FR: "france|french|francais\\w*|paris", DE: "germany|german|deutsch\\w*|berlin", SE: "sweden|swedish|sverige|svensk\\w*|stockholm", NO: "norway|norwegian|norge|norsk\\w*|oslo", DK: "denmark|danish|danmark|dansk\\w*|copenhagen|kobenhavn", FI: "finland|finnish|suom\\w*|helsinki", NL: "netherlands|dutch|nederland\\w*|amsterdam", BE: "belgium|belgian|belgi\\w*|brussels", ES: "spain|spanish|espan\\w*|madrid|barcelona", PT: "portugal|portuguese|portugues\\w*|lisbo\\w*", IT: "italy|italian\\w*|italia|milan\\w*", IE: "ireland|irish|dublin", CH: "switzerland|swiss|schweiz\\w*|suisse|zurich", AT: "austria|austrian|osterreich\\w*|vienna|wien", PL: "poland|polish|polsk\\w*|warsaw|warszawa", CZ: "czech\\w*|cesk\\w*|prague|praha", EE: "estonia\\w*|eesti|tallinn", LT: "lithuania\\w*|lietuv\\w*|vilnius", LV: "latvia\\w*|latvij\\w*|riga", GR: "greece|greek|hellenic|athens", HU: "hungary|hungarian|magyar\\w*|budapest", RO: "romania\\w*|bucharest|bucuresti", BG: "bulgaria\\w*|sofia", SI: "slovenia\\w*|slovenij\\w*|ljubljana", SK: "slovakia|slovak|slovensk\\w*|bratislava", HR: "croatia\\w*|hrvatsk\\w*|zagreb", LU: "luxembourg\\w*", IS: "iceland\\w*|reykjavik", CY: "cyprus|nicosia|limassol", MT: "malta|maltese", TR: "turkey|turkish|turkiye|istanbul", UA: "ukrain\\w*|kyiv", RS: "serbia\\w*|belgrade" };
/** The address is exactly the company name, the title says it, and the site places itself in the company's country. */
function sameName(s, home, text) {
  const w = words(s.name), key = w.join(""), own = registrable(home.url), title = fold(decode(/<title[^>]*>([^<]*)/i.exec(home.html)?.[1] ?? "")).replace(/[^a-z0-9]/g, "");
  if (own.split(".")[0].replace(/-/g, "") !== key && own.replace(/[^a-z0-9]/g, "") !== key || !title.includes(key) || w.every((x) => GENERIC.has(x))) return null;
  if (key.length >= 5 && LAND[s.countryCode] && new RegExp(`(?<![a-z])(?:${LAND[s.countryCode]})(?![a-z])`).test(text)) return "same name and country";
  return w.length > 1 && key.length >= 11 ? "same full name" : null;
}

/** What on this page proves that the site belongs to the company? */
function proof(s, text) {
  for (const [kind, raw] of [["company number", /name match/.test(s.filled?.businessId ?? "") ? null : s.businessId], ["VAT number", s.vat]]) {
    const v = String(raw ?? "").replace(/[^0-9a-z]/gi, "").replace(/^[a-z]{2}(?=\d{7})/i, ""), d = v.replace(/\D/g, "");
    if (d.length < 7 || d.length !== v.length && d.length < 6) continue;
    const spaced = [...d].join("[ .\\-/]?");
    if (d.length >= 8 && !/^0/.test(d) && new RegExp(`(?<!\\d)${spaced}(?!\\d)`).test(text)) return kind;
    // Leading zeros are often dropped, and short numbers could be anything: the words around must say what it is.
    const m = new RegExp(`(?<!\\d)0*${[...d.replace(/^0+/, "")].join("[ .\\-/]?")}(?!\\d)`).exec(text);
    if (m && /compan|regist|number|\bno\b|nr|vat|org|crn|siren|cvr|kvk/.test(text.slice(Math.max(0, m.index - 70), m.index))) return kind;
  }
  const town = fold(s.hqCity).replace(/[^a-z ]/g, " ").trim(), names = [s.legalName, s.name].map(words).filter((w) => w.length);
  if (town.length < 3 || s.geoPrecision === "country") return null;
  const hasTown = [town, TOWNS[town]].filter(Boolean).some((t) => new RegExp(`(?<![a-z])${t}(?![a-z])`).test(text));
  if (!hasTown) return null;
  for (const w of names) {
    if (w.join("").length < 4) continue;
    const named = new RegExp(`(?<![a-z0-9])${w.join("[ .&,'’-]*(?:and |und |et )?")}(?![a-z0-9])`);
    const legal = new RegExp(`${named.source}[ ,.&-]*(?:ltd|limited|plc|llp|gmbh|ug|ag|ab|as|aps|oy|oyj|sas?|sarl|s\\.a\\.|s\\.r\\.l|srl|spa|s\\.p\\.a|s\\.l|sl|slu|b\\.v|bv|nv|n\\.v|sp\\.? ?z|s\\.r\\.o|d\\.o\\.o|kft|lda|uab|sia|ou)(?![a-z])`);
    if (legal.test(text)) return "legal name and town";
    // Without the legal form the name has to be distinctive.
    if ((w.length > 1 && w.join("").length >= 9 || w.join("").length >= 8) && !w.every((x) => GENERIC.has(x)) && named.test(text)) return "name and town";
  }
  return null;
}

async function robots(origin) {
  const p = await read(`${origin}/robots.txt`, 5000).catch(() => null), out = [];
  let mine = false, prev = false;
  for (const line of (p && !/<html/i.test(p.html) ? p.html : "").split("\n")) {
    const i = line.indexOf(":"), k = line.slice(0, i).trim().toLowerCase(), v = line.slice(i + 1).replace(/#.*/, "").trim();
    if (i < 0) continue;
    if (k === "user-agent") { mine = (prev && mine) || v === "*"; prev = true; continue; }
    prev = false;
    if (mine && k === "disallow" && v) out.push(v.replace(/[*$].*$/, "") || (v.startsWith("*") ? null : "/"));
  }
  return (path) => !out.some((x) => x && path.startsWith(x));
}
const PAGES = /contact|kontakt|contatt|impressum|imprint|legal|mentions|aviso|privacy|datenschutz|terms|about|uber-uns|ueber-uns|a-propos|chi-siamo|om-oss|yhteys/i;

async function check(s, domain) {
  let home = null;
  for (const u of [`https://${domain}/`, `https://www.${domain}/`, `http://${domain}/`]) {
    try { home = await read(u, 7000); } catch (e) { if (/abort|timeout/i.test(`${e.name} ${e.cause?.code ?? ""}`)) break; } // nobody answers: the other forms will not either
    if (home) break;
  }
  if (!home || home.html.length < 300) return null;
  const at = new URL(home.url), own = registrable(home.url);
  if (!own || PARKED.test(home.html.slice(0, 60e3)) || /sedo|hugedomains|godaddy|afternic|dan\.com|facebook|linkedin|google|wikipedia/.test(own)) return null;
  const allowed = await robots(at.origin);
  if (!allowed(at.pathname)) return null;
  const text = textOf(home.html), key = words(s.name).join("");
  let how = proof(s, text) ?? fits(s, home.html, text) ?? sameName(s, home, text), page = home.url;
  if (!how) {
    // Other pages are only worth reading when the home page mentions the name at all.
    if (!text.replace(/[^a-z0-9]/g, "").includes(key.slice(0, 12)) && !fold(home.html.slice(0, 5000)).includes(key)) return null;
    const links = [...new Set([...home.html.matchAll(/href=["']([^"'#]+)/gi)].flatMap((m) => { try { const u = new URL(decode(m[1]), home.url); return u.host === at.host && PAGES.test(u.pathname) && !/\.(pdf|jpg|png|css|js|xml)$/i.test(u.pathname) && allowed(u.pathname) ? [u.origin + u.pathname] : []; } catch { return []; } }))]
      .sort((a, b) => /impressum|imprint|legal|mentions|contact|kontakt/i.test(b) - /impressum|imprint|legal|mentions|contact|kontakt/i.test(a)).slice(0, 3);
    for (const l of links) { const p = await read(l).catch(() => null); how = p && (proof(s, textOf(p.html)) ?? fits(s, home.html, `${text} ${textOf(p.html)}`) ?? sameName(s, home, textOf(p.html))); if (how) { page = l; break; } }
  }
  if (!how) return null;
  const meta = home.html.match(/<meta[^>]+(?:name|property)=["'](?:og:)?description["'][^>]*>/i)?.[0].match(/content=("([^"]*)"|'([^']*)')/i);
  const desc = decode(meta?.[2] ?? meta?.[3] ?? "").replace(/\s+/g, " ").trim();
  return { url: `${at.protocol}//${at.host}`, how, page, ...(desc.length >= 40 ? { desc: short(desc) } : {}) };
}

/** The incubator, accelerator or investor page that lists the company often links to its site. */
const DATABASES = /cordis\.europa|enseignementsup|allabolag|ukri\.org|brreg|ytj\.fi|wikipedia|dados\.gov/;
const SOCIAL = /linkedin|facebook|twitter|instagram|youtube|google|apple\.com|crunchbase|x\.com|medium|vimeo|tiktok|spotify|github/;
const NO_LISTING = SAMPLE && process.env.WEBSITES_KNOWN === "2"; // stricter test: without the pages the known websites came from
const listings = new Map(), rules = new Map();
async function linksOn(url) {
  const at = new URL(url); if (!rules.has(at.origin)) rules.set(at.origin, robots(at.origin));
  if (!(await rules.get(at.origin))(at.pathname)) return [];
  const p = await read(url, 8000).catch(() => null), home = registrable(url);
  return [...(p?.html ?? "").matchAll(/href=["'](https?:[^"'#]+)/gi)].map((m) => decode(m[1])).filter((u) => { const d = registrable(u); return d && d !== home && !SOCIAL.test(d); });
}
async function listed(s) {
  const key = words(s.name).join(""); if (key.length < 4 || NO_LISTING) return null;
  for (const url of new Set(s.sources.map((x) => x.url).filter((u) => /^https?:/.test(u ?? "") && !DATABASES.test(u)))) {
    if (!listings.has(url)) listings.set(url, linksOn(url).catch(() => []));
    const exact = (u) => registrable(u).split(".")[0].replace(/-/g, "") === key;
    for (const u of [...await listings.get(url)].sort((a, b) => exact(b) - exact(a))) {
      const d = registrable(u), root = d.split(".")[0].replace(/-/g, "");
      if (root !== key && !(key.length >= 6 && root.startsWith(key)) && !(root.length >= 6 && key.startsWith(root))) continue;
      const home = await read(`https://${/^(app|portal|login|dashboard|my|docs|help)\./.test(new URL(u).host) ? d : new URL(u).host}/`).catch(() => null);
      if (home && registrable(home.url) === d && !PARKED.test(home.html.slice(0, 60e3))) return { url: new URL(home.url).origin, how: "linked from its listing", page: url };
    }
  }
  return null;
}

const data = JSON.parse(await readFile(OUT, "utf8")), S = data.startups, MIN_SCORE = +(process.env.WEBSITES_SCORE ?? 18);
const ctx = await relevanceOf(ROOT), startups = new Set(S.filter((s) => classify(s, ctx(s)).group === "startup").map((s) => s.id));
const seen = new Map(); let docs = 0; for (const s of S) if (s.summary) { docs++; for (const w of terms(s.summary)) seen.set(w, (seen.get(w) ?? 0) + 1); }
// Websites given on investors' portfolio pages, by company name. Names are not unique, so these are only tried first.
const hints = new Map();
if (!NO_LISTING) try { for (const v of Object.values(JSON.parse(await readFile(resolve(ROOT, "scripts/data/portfolios.json"), "utf8")))) for (const c of v.companies ?? []) { const d = registrable(c.website), k = words(c.name).join(""); if (d && k) hints.set(k, [...new Set([...(hints.get(k) ?? []), d])].slice(0, 3)); } } catch { /* no portfolios yet */ }
const RANK = ["linked from its listing", "company number", "VAT number", "legal name and town", "name and town", "name and description", "same name and country", "same full name"]; // strongest proof first
let saved = {}; try { saved = JSON.parse(await readFile(FILE, "utf8")); } catch { /* first run */ }

if (!process.env.WEBSITES_APPLY) {
  const KNOWN = SAMPLE && process.env.WEBSITES_KNOWN;
  let todo = S.filter((s) => KNOWN ? registrable(s.website) && s.filled?.website !== "Website finder" : !s.website && s.name && !(Date.now() - (saved[s.id]?.at ?? 0) < RETRY_DAYS * 864e5 && !(startups.has(s.id) && (saved[s.id].v ?? 0) < 3 && !saved[s.id].url)));
  if (process.env.WEBSITES_GROUP) todo = todo.filter((s) => startups.has(s.id));
  // Most promising first: confirmed startups, then the youngest.
  todo.sort((a, b) => (a.tier === "candidate") - (b.tier === "candidate") || (b.founded ?? 0) - (a.founded ?? 0));
  if (SAMPLE) todo = todo.filter((_, i) => i % Math.max(1, Math.floor(todo.length / SAMPLE)) === 0);
  const total = todo.length, t0 = Date.now(), how = {};
  let done = 0, found = 0, i = 0, lost = 0; const spent = { addresses: 0, listings: 0, sites: 0 };
  console.log(`  ${total} companies without a website to look up`);
  const save = () => (SAMPLE ? null : writeFile(FILE, JSON.stringify(saved)));
  const find = async (s) => {
    let t = Date.now(); const lap = (k) => { spent[k] += Date.now() - t; t = Date.now(); };
    const c = candidates(s), live = (await Promise.all(c.map(async (d) => ((await exists(d)) ? d : null)))).filter(Boolean);
    lap("addresses"); let hit = startups.has(s.id) ? await listed(s) : null; lap("listings");
    for (let k = 0; !hit && k < live.length; k += 4) hit = (await Promise.all(live.slice(k, k + 4).map((d) => check(s, d).catch(() => null)))).filter(Boolean).sort((a, b) => RANK.indexOf(a.how) - RANK.indexOf(b.how))[0] ?? null;
    lap("sites");
    return hit;
  };
  await Promise.all(Array.from({ length: WORKERS }, async () => {
    while (i < todo.length && Date.now() < deadline) {
      const s = todo[i++]; let hit = null, failed = false;
      let limit;
      try {
        // A site that never answers must not hold up the run, or the results are never applied.
        hit = await Promise.race([find(s), new Promise((_, no) => { limit = setTimeout(() => no(new Error("took too long")), 90e3); })]);
      } catch { failed = true; lost++; } finally { clearTimeout(limit); }
      const no = saved[s.id]?.no; // sites checked by hand and found to be another company of the same name
      if (hit && no?.includes(registrable(hit.url))) hit = null;
      if (!failed) saved[s.id] = hit ? { at: Date.now(), v: 3, ...(no && { no }), name: s.name, ...hit } : { at: Date.now(), v: 3, ...(no && { no }) };
      if (hit) { found++; how[hit.how] = (how[hit.how] ?? 0) + 1; }
      if (++done % (SAMPLE ? 200 : process.env.WEBSITES_GROUP ? 250 : 1000) === 0) { await save(); console.log(`  ${done}/${total}, ${found} found (${Math.round((100 * found) / done)}%), about ${Math.ceil(((Date.now() - t0) / done) * (total - done) / 60000)} min left`); }
    }
  }));
  await save();
  if (SAMPLE) console.log("  seconds per company:", Object.fromEntries(Object.entries(spent).map(([k, v]) => [k, Math.round(v / done / 100) / 10])));
  console.log(`  looked up ${done}: ${found} websites`, how, `${Math.round((Date.now() - t0) / 1000)}s, ${Math.round(bytes / 1e6)} MB, ${lost} lookups failed (tried again next run)`);
  if (KNOWN) {
    const tried = todo.filter((s) => saved[s.id]), hits = tried.filter((s) => saved[s.id].url);
    const wrong = hits.filter((s) => registrable(saved[s.id].url) !== registrable(s.website));
    console.log(`  accuracy test: ${tried.length} tried, ${hits.length} found, ${hits.length - wrong.length} same site as on record, ${wrong.length} different:`);
    for (const s of wrong) console.log(`  ${s.countryCode} | ${s.name} | ${s.hqCity} | record ${s.website} | found ${saved[s.id].url} | ${saved[s.id].how}`);
    process.exit(0);
  }
  if (SAMPLE) {
    for (const s of todo) if (saved[s.id]?.url) console.log(`${s.countryCode} | ${s.name} | ${s.hqCity} | ${saved[s.id].url} | ${saved[s.id].how} | ${(saved[s.id].desc ?? "").slice(0, 90)}`);
    process.exit(0);
  }
}

// ---------- apply ----------
const taken = new Map(S.filter((s) => s.website && s.filled?.website !== "Website finder").map((s) => [registrable(s.website), s.id]));
let n = 0, descs = 0, shared = 0;
for (const s of S) {
  if (s.filled?.website === "Website finder") { s.website = null; delete s.filled.website; }
  if (s.filled?.summary === "Company website") { s.summary = null; delete s.filled.summary; }
  const w = saved[s.id];
  if (!w?.url || w.name !== s.name || s.website) continue;
  const d = registrable(w.url);
  if (taken.has(d)) { shared++; continue; } // another company on the map already has this site
  taken.set(d, s.id);
  s.website = w.url; (s.filled ??= {}).website = "Website finder"; n++;
  if (!s.summary && w.desc) { s.summary = w.desc; s.filled.summary = "Company website"; descs++; }
}
await writeFile(OUT, JSON.stringify(data));
console.log(`✓ ${n} websites and ${descs} descriptions added (${shared} skipped: site already on another company) · ${S.filter((s) => s.website).length} of ${S.length} companies have a website`);
