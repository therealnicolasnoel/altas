// Where is a company based? Read from its own website: structured address, company-register wording, postal address.
import { page, sleep } from "./web.mjs";
import { ISO_TO_COUNTRY } from "./util.mjs";

const fold = (s) => (s ?? "").toLowerCase().replace(/ß/g, "ss").replace(/ø/g, "o").replace(/æ/g, "ae").replace(/ł/g, "l").normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
export const visible = (html) => html.replace(/<(script|style|svg|noscript)\b[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/&amp;/g, "&").replace(/&#(\d+);/g, (_, n) => (+n < 65536 ? String.fromCharCode(+n) : " ")).replace(/\s+/g, " ");
const ALIAS = { munchen: "munich", koln: "cologne", wien: "vienna", kobenhavn: "copenhagen", goteborg: "gothenburg", milano: "milan", roma: "rome", torino: "turin", lisboa: "lisbon", warszawa: "warsaw", praha: "prague", bruxelles: "brussels", brussel: "brussels", geneve: "geneva", bucuresti: "bucharest", beograd: "belgrade", athina: "athens", "den haag": "the hague", sevilla: "seville", antwerpen: "antwerp", gent: "ghent", firenze: "florence", napoli: "naples", genf: "geneva", nurnberg: "nuremberg", krakow: "krakow", luxemburg: "luxembourg" };
const NAMES = { uk: "GB", "u.k.": "GB", england: "GB", scotland: "GB", wales: "GB", "great britain": "GB", deutschland: "DE", france: "FR", espana: "ES", italia: "IT", nederland: "NL", "the netherlands": "NL", schweiz: "CH", suisse: "CH", osterreich: "AT", sverige: "SE", norge: "NO", danmark: "DK", suomi: "FI", polska: "PL", czechia: "CZ", ceska: "CZ", turkiye: "TR", belgie: "BE", belgique: "BE", eesti: "EE", ...Object.fromEntries(Object.entries(ISO_TO_COUNTRY).map(([cc, n]) => [fold(n), cc])) };
const OUTSIDE = /united states|\busa\b|u\.s\.a|\bcanada\b|\bisrael\b|singapore|\bindia\b|australia|\bchina\b|\bjapan\b|\bbrazil\b|\bnigeria\b|\bkenya\b|\bmexico\b|\bdubai\b|emirates|indonesia|hong kong|south korea|\bcolombia\b|\begypt\b/;

/** Cities of the companies already on the map: name + country → coordinates (median). */
export function gazetteer(startups) {
  const m = new Map();
  for (const s of startups) if (s.hqCity && s.geoPrecision !== "country" && s.via !== "portfolio") { const k = fold(s.hqCity).trim(); if (k.length < 3) continue; const id = `${s.countryCode}|${k}`; (m.get(id) ?? m.set(id, []).get(id)).push(s); }
  const med = (a) => a.sort((x, y) => x - y)[a.length >> 1], city = new Map(), byName = new Map();
  for (const [id, l] of m) { const [cc, k] = id.split("|"), v = { cc, city: l.map((s) => s.hqCity).sort((a, b) => l.filter((s) => s.hqCity === b).length - l.filter((s) => s.hqCity === a).length)[0], lat: med(l.map((s) => s.lat)), lon: med(l.map((s) => s.lon)), n: l.length }; city.set(id, v); byName.set(k, [...(byName.get(k) ?? []), v]); }
  const find = (name, cc) => { const k = fold(name).replace(/\s+/g, " ").trim(); return city.get(`${cc}|${k}`) ?? city.get(`${cc}|${ALIAS[k]}`) ?? city.get(`${cc}|${Object.keys(ALIAS).find((x) => ALIAS[x] === k)}`) ?? null; };
  /** "Berlin, Germany" → place. Needs the country, or a city that is clearly one place. */
  const place = (text) => {
    const t = fold(text).replace(/[|·•/]/g, ","), parts = t.split(/,|\(|\)|\s-\s|\s{2,}/).map((x) => x.trim()).filter(Boolean).slice(0, 4);
    if (OUTSIDE.test(t)) return null;
    const cc = parts.map((p) => NAMES[p] ?? NAMES[p.split(" ").slice(0, 2).join(" ")] ?? NAMES[p.split(" ")[0]]).find(Boolean), name = parts.map((p) => (p.split(" ").length > 3 ? p.split(" ").slice(0, 2).join(" ") : p));
    if (cc) { const c = name.map((p) => find(p, cc)).find(Boolean); return c ? { cc, city: c.city } : { cc }; }
    for (const p of name.flatMap((x) => [x, x.split(" ")[0]])) { const l = [...(byName.get(p) ?? []), ...(ALIAS[p] ? byName.get(ALIAS[p]) ?? [] : [])].sort((a, b) => b.n - a.n); if (l[0]?.n >= 25 && l[0].n > 10 * (l[1]?.n ?? 0)) return { cc: l[0].cc, city: l[0].city }; }
    return null;
  };
  return { find, place };
}

// Wording that only appears in the legal details of a company registered in that country.
const LEGAL = [
  ["GB", /registered in (england|scotland|wales|northern ireland)|company (number|no\.?|registration)[^a-z]{0,12}(\d{8}|sc\d{6}|ni\d{6})|companies house/], ["DE", /\bhr ?b[\s:.-]{0,4}\d{2,6}|amtsgericht|handelsregister(?!.{0,20}(zurich|bern|basel))|ust-?id[^a-z]{0,20}de ?\d{9}|\bde ?\d{9}\b/],
  ["FR", /\br\.?c\.?s\.? [a-z -]{3,25}|\bsiren\b|\bsiret\b|capital (social )?de [\d .,]+ ?(€|euros|eur)|\bfr ?\d{2} ?\d{3} ?\d{3} ?\d{3}\b/], ["AT", /\bfn ?\d{5,6} ?[a-z]\b|firmenbuch|\batu ?\d{8}\b/], ["CH", /\bche-?\d{3}\.?\d{3}\.?\d{3}/],
  ["NL", /\bkvk\b[^a-z]{0,20}\d{8}|kamer van koophandel|\bnl ?\d{9} ?b ?\d{2}\b/], ["BE", /\bbe ?0\d{3}[. ]?\d{3}[. ]?\d{3}\b/], ["ES", /registro mercantil de|\b(c\.?i\.?f|n\.?i\.?f)\.?[^a-z]{0,6}[ab]-?\d{8}\b/], ["IT", /p(artita)?\.? ?iva[^a-z]{0,10}(it)? ?\d{11}|codice fiscale|cap(itale)?\.? soc/],
  ["PT", /\bnipc\b|\bnif\b[^a-z]{0,6}5\d{8}|\bpt ?5\d{8}\b/], ["SE", /org(anisations)?\.?-? ?(nr|nummer|no|number)[^a-z]{0,6}55\d{4}-?\d{4}|\bse ?55\d{8}01\b/], ["NO", /org(anisasjons)?\.?-? ?(nr|nummer|no)[^a-z]{0,8}[89]\d{2} ?\d{3} ?\d{3}/], ["DK", /\bcvr\b[^a-z]{0,20}\d{2} ?\d{2} ?\d{2} ?\d{2}|\bdk-?\d{8}\b/],
  ["FI", /y-tunnus|business id[^a-z]{0,6}\d{7}-\d|\bfi ?\d{8}\b/], ["PL", /\bkrs\b[^a-z]{0,10}\d{10}|\bnip\b[^a-z]{0,10}\d{3}/], ["CZ", /\bi[cč]o?\b[^a-z]{0,6}\d{8}|\bcz ?\d{8,10}\b/], ["IE", /registered in ireland|registered in dublin/], ["EE", /registrikood|registry code[^a-z]{0,5}1\d{7}|\bee ?1\d{8}\b/], ["LT", /\bimones kodas\b|company code[^a-z]{0,5}30\d{7}/], ["LV", /reg\.? ?(nr|no)[^a-z]{0,5}4\d{10}|\blv ?4\d{10}\b/], ["RO", /\bcui\b[^a-z]{0,8}\d{6}|\bro ?\d{7,8}\b/], ["HU", /adoszam|cegjegyzek/], ["LU", /rcs luxembourg/],
];
const TLD = { uk: "GB", de: "DE", fr: "FR", at: "AT", ch: "CH", nl: "NL", be: "BE", es: "ES", it: "IT", pt: "PT", se: "SE", no: "NO", dk: "DK", fi: "FI", pl: "PL", cz: "CZ", ie: "IE", ee: "EE", lt: "LT", lv: "LV", ro: "RO", hu: "HU", sk: "SK", si: "SI", hr: "HR", bg: "BG", gr: "GR", ua: "UA", tr: "TR", is: "IS", lu: "LU", rs: "RS" };
const LINKS = /contact|kontakt|contatt|impressum|imprint|legal|mentions|aviso|privacy|datenschutz|terms|about|uber-uns|ueber-uns|a-propos|chi-siamo|om-oss|company/i;
const DEAD = /domain (is |name is |may be )?(for sale|parked)|buy this domain|hugedomains|sedoparking|parkingcrew|afternic|account suspended/i;

export async function locate(url, hint, gaz) {
  const home = await page(url, { max: 6e5 }); if (home.html.length < 300 || DEAD.test(home.html.slice(0, 60e3))) return { no: "site gone" };
  const host = new URL(home.url).host, asked = new URL(url).host.replace(/^www\./, ""), stem = asked.split(".")[0].replace(/^(get|try|join|use|go)(?=.{4})/, "");
  // Bought companies often forward to the buyer's site: that address is the buyer's.
  if (!host.includes(asked) && !host.replace(/-/g, "").includes(stem.replace(/-/g, "").slice(0, 6))) return { no: "forwards to another company" };
  const tld = TLD[host.split(".").at(-1)], meta = home.$('meta[name="description"], meta[property="og:description"]').first().attr("content")?.replace(/\s+/g, " ").trim();
  const base = { title: home.$("title").first().text().replace(/\s+/g, " ").trim().slice(0, 100), og: home.$('meta[property="og:site_name"]').attr("content")?.trim().slice(0, 60), site: `https://${host}`, ...(meta?.length >= 40 ? { desc: meta } : {}) }, votes = {}, cities = {};
  const vote = (cc, n, how) => { if (ISO_TO_COUNTRY[cc]) { votes[cc] ??= { n: 0, how: [] }; votes[cc].n += n; if (!votes[cc].how.includes(how)) votes[cc].how.push(how); } };
  const city = (cc, c, n) => { if (c) { const k = `${cc}|${c.city}`; cities[k] = (cities[k] ?? 0) + n; } };
  let us = 0, found = null;
  const look = (p) => {
    for (const el of p.$('script[type="application/ld+json"]').get()) try {
      const walk = (o) => { if (!o || typeof o !== "object") return; if (o.addressCountry || o.addressLocality) { const c = fold(typeof o.addressCountry === "object" ? o.addressCountry.name : o.addressCountry), cc = c.length === 2 ? (c === "uk" ? "GB" : c.toUpperCase()) : NAMES[c]; if (cc && ISO_TO_COUNTRY[cc]) { vote(cc, 3, "address data"); city(cc, gaz.find(o.addressLocality ?? "", cc), 4); } else if (c) us += 3; } Object.values(o).forEach(walk); }; walk(JSON.parse(p.$(el).text()));
    } catch { /* invalid JSON */ }
    const t = fold(visible(p.html));
    for (const [cc, re] of LEGAL) if (re.test(t)) vote(cc, 3, "company registration details");
    if (/\bdelaware\b|, ?(ca|ny|ma|tx|wa) \d{5}\b/.test(t)) us += 2;
    // "10115 Berlin", "London EC1V 2NX": a postcode next to a city we know.
    for (const m of t.matchAll(/(?<!\d)(?:[a-z]{1,2}-)?(\d{4,5}|\d{3} ?\d{2}|\d{2}-\d{3}|\d{4} ?[a-z]{2}|\d{4}-\d{3})[ ,]+([a-z][a-z.' -]{2,30})/g)) { const w = m[2].split(/[ ,]+/); for (const cc of new Set([...Object.keys(votes), tld].filter(Boolean))) if (cc !== "GB") for (const n of [3, 2, 1]) { const c = gaz.find(w.slice(0, n).join(" "), cc); if (c) { vote(cc, 2, "postal address"); city(cc, c, 2); break; } } }
    for (const m of t.matchAll(/([a-z][a-z.' -]{2,40})[ ,]+(?:[a-z]{1,2}\d[a-z\d]? ?\d[a-z]{2})\b/g)) { const w = m[1].trim().split(/[ ,]+/); for (const n of [3, 2, 1]) { const c = gaz.find(w.slice(-n).join(" "), "GB"); if (c) { vote("GB", 2, "postal address"); city("GB", c, 2); break; } } }
    for (const m of t.matchAll(/(?:headquartered in|headquarters?:?|based in|hq:?|offices? in) ([a-z][a-z ,.'-]{2,40})/g)) { const c = gaz.place(m[1]); if (c) { vote(c.cc, 2, "stated location"); if (c.city) city(c.cc, gaz.find(c.city, c.cc), 2); } else if (OUTSIDE.test(m[1]) || /san francisco|new york|boston|palo alto|tel aviv|los angeles|austin/.test(m[1])) us += 2; }
  };
  const decide = () => { const l = Object.entries(votes).sort((a, b) => b[1].n - a[1].n); return l[0] && l[0][1].n >= 3 && l[0][1].n > (l[1]?.[1].n ?? 0) && l[0][1].n > us ? l[0] : null; };
  if (hint?.at?.cc) { vote(hint.at.cc, 4, "investor's page"); if (hint.at.city) city(hint.at.cc, gaz.find(hint.at.city, hint.at.cc), 3); }
  if (tld) vote(tld, 1, "national web address");
  look(home); found = decide();
  if (!(found && Object.keys(cities).some((k) => k.startsWith(`${found[0]}|`)))) {
    const links = [...new Set(home.$("a[href]").map((_, a) => { try { const u = new URL(home.$(a).attr("href"), home.url); return u.host === host && LINKS.test(u.pathname) && u.pathname.split("/").filter(Boolean).length <= 3 && !/\.(pdf|jpe?g|png)$/i.test(u.pathname) ? u.origin + u.pathname : null; } catch { return null; } }).get())]
      .sort((a, b) => rank(a) - rank(b)).slice(0, 3);
    for (const l of links) { await sleep(150); const p = await page(l, { max: 6e5 }).catch(() => null); if (!p) continue; look(p); found = decide(); if (found && Object.keys(cities).some((k) => k.startsWith(`${found[0]}|`))) break; }
  }
  if (!found) return { ...base, no: us > 1 ? "outside Europe" : "no clear address" };
  const [cc, v] = found, top = Object.entries(cities).filter(([k]) => k.startsWith(`${cc}|`)).sort((a, b) => b[1] - a[1])[0], c = top ? gaz.find(top[0].split("|")[1], cc) : null;
  return { ...base, cc, how: v.how.join(", "), ...(c ? { city: c.city, lat: c.lat, lon: c.lon } : {}) };
}
const rank = (u) => (/impressum|imprint|mentions|legal|aviso/i.test(u) ? 0 : /contact|kontakt|contatt|yhteys/i.test(u) ? 1 : /privacy|datenschutz|terms/i.test(u) ? 2 : 3);
