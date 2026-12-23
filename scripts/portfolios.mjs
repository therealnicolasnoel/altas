#!/usr/bin/env node
/**
 * Investor portfolio pages: which companies on the map a European investor lists as its own.
 *
 *   npm run portfolios          crawl (each investor at most every 30 days), then link
 *   PORTFOLIO_APPLY=1           link only, from scripts/data/portfolios.json
 *
 * Follows robots.txt, two requests at a time per site; investors whose site refuses automated visits are left out.
 * A company is linked when its website matches, or when its name is exact and unique and it is in the investor's home
 * region. Portfolio companies that are not on the map are kept in the file, not added: the pages rarely say where they are.
 */
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { load } from "cheerio";
import { ROOT, nameKey, registrable, sleep } from "./enrich/lib.mjs";
import { UA, slug } from "./lib/util.mjs";

const OUT = resolve(ROOT, "public/data/startups.json"), FILE = resolve(ROOT, "scripts/data/portfolios.json");
const NORDIC = "FI SE NO DK IS", BALTIC = "EE LV LT", DACH = "DE AT CH", BENELUX = "BE NL LU", CEE = "PL CZ SK HU RO BG";
// name, page, home region, detail path ("" = the page links straight to the companies)
const INVESTORS = [
  ["Seedcamp", "https://seedcamp.com/our-companies/", "GB", ""], ["Northzone", "https://northzone.com/portfolio", NORDIC, "portfolio"], ["Index Ventures", "https://www.indexventures.com/companies/", "", "companies"], ["Accel", "https://www.accel.com/companies", "", "companies"],
  ["HV Capital", "https://www.hvcapital.com/portfolio", DACH, "portfolio"], ["Speedinvest", "https://www.speedinvest.com/portfolio", DACH, "portfolio"], ["Partech", "https://partechpartners.com/companies", "FR", "companies"], ["Kima Ventures", "https://www.kimaventures.com/portfolio", "FR", ""],
  ["Elaia", "https://elaia.com/portfolio", "FR", "portfolio"], ["Alven", "https://alven.co/portfolio", "FR", "portfolio"], ["Inventure", "https://www.inventure.vc/portfolio", `${NORDIC} ${BALTIC}`, "venture"], ["Lifeline Ventures", "https://www.lifelineventures.com/companies/", "FI", ""],
  ["Icebreaker.vc", "https://www.icebreaker.vc/portfolio", "FI SE EE", ""], ["byFounders", "https://byfounders.vc/portfolio", `${NORDIC} ${BALTIC}`, ""], ["Octopus Ventures", "https://octopusventures.com/portfolio/", "GB", ""], ["MMC Ventures", "https://mmc.vc/portfolio/", "GB", "portfolio"],
  ["Hoxton Ventures", "https://hoxtonventures.com/portfolio/", "GB", "portfolio"], ["Notion Capital", "https://www.notioncapital.com/portfolio", "GB", "portfolio"], ["Oxford Science Enterprises", "https://www.oxfordscienceenterprises.com/portfolio", "GB", "portfolio"], ["Parkwalk", "https://parkwalk.vc/portfolio/", "GB", ""],
  ["Northern Gritstone", "https://www.northern-gritstone.com/portfolio", "GB", ""], ["Kibo Ventures", "https://www.kiboventures.com/portfolio", "ES", ""], ["P101", "https://p101.it/portfolio/", "IT", "azienda"], ["United Ventures", "https://unitedventures.com/portfolio/", "IT", "portfolio"],
  ["Inovo", "https://inovo.vc/portfolio", CEE, ""], ["OTB Ventures", "https://otb.vc/portfolio/", CEE, ""], ["Karma Ventures", "https://www.karma.vc/portfolio", `${NORDIC} ${BALTIC}`, ""], ["Change Ventures", "https://www.changeventures.com/portfolio", BALTIC, ""],
  ["Marathon Venture Capital", "https://marathon.vc/portfolio", "GR", "portfolio"], ["VentureFriends", "https://www.venturefriends.vc/portfolio", "GR", "portfolio-companies"], ["Innovation Industries", "https://www.innovationindustries.com/portfolio", BENELUX, "portfolio"], ["INKEF", "https://www.inkef.com/", BENELUX, ""],
  ["Newion", "https://www.newion.com/portfolio", BENELUX, ""], ["b2venture", "https://www.b2venture.vc/portfolio", DACH, ""], ["Redalpine", "https://www.redalpine.com/portfolio", DACH, "portfolio"], ["Sofinnova Partners", "https://sofinnovapartners.com/portfolio", "FR", "portfolio"],
  ["Project A", "https://www.project-a.vc/companies", DACH, ""], ["World Fund", "https://www.worldfund.vc/portfolio", DACH, "portfolio"], ["Antler", "https://www.antler.co/portfolio", "", ""], ["Industrifonden", "https://industrifonden.com/portfolio", "SE", ""],
  ["Investinor", "https://investinor.no/en/portfolio/", "NO", ""], ["Voima Ventures", "https://voimaventures.com/portfolio/", "FI SE", "portfolio-items"], ["NordicNinja", "https://nordicninja.com/portfolio/", `${NORDIC} ${BALTIC}`, "portfolio"], ["Sunstone", "https://sunstone.eu/portfolio/", NORDIC, "portfolio"],
  ["SFC Capital", "https://portal.sfccapital.com/portfolio", "GB", ""], ["Atlantic Bridge", "https://www.abven.com/portfolio/", "IE", ""], ["QBIC", "https://www.qbic.be/portfolio", BENELUX, "portfolio"], ["Matterwave Ventures", "https://www.matterwave.vc/portfolio", DACH, ""],
];
const NOT_CO = /linkedin|twitter|^x\.com|facebook|instagram|youtu|google|medium\.com|vimeo|cookie|spotify|apple\.com|github|webflow|wordpress|w3\.org|cloudflare|typeform|hubspot|tiktok|crunchbase|gstatic|jsdelivr|unpkg|schema\.org|hsforms|substack|notion\.s|getro|vercel|usercentrics|privacy|techcrunch|sifted|forbes|bloomberg|reuters|airtable|calendly|mailchi|squarespace|wixsite|bit\.ly|goo\.gl|whatsapp|pitchbook|dealroom|eu-startups|businesswire|prnewswire|euronext|nasdaq|consilium|europa\.eu|\.gov/i;

async function page(url) {
  const r = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return { html: await r.text(), url: r.url };
}
/** Disallowed path prefixes for every crawler (User-agent: *). */
async function robots(origin) {
  const t = await fetch(`${origin}/robots.txt`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(10000) }).then((r) => (r.ok ? r.text() : "")).catch(() => "");
  const out = []; let mine = false, prevAgent = false;
  for (const line of t.split("\n")) {
    const [k, ...v] = line.replace(/#.*/, "").split(":"), key = k.trim().toLowerCase(), val = v.join(":").trim();
    if (key === "user-agent") { mine = (prevAgent && mine) || val === "*"; prevAgent = true; continue; }
    if (key) prevAgent = false;
    if (mine && key === "disallow" && val) out.push(val.replace(/\*.*$/, ""));
  }
  return (path) => !out.some((p) => p && path.startsWith(p));
}
const outside = ($, own) => $("a[href^='http']").map((_, a) => {
  const d = registrable($(a).attr("href"));
  return d && d !== own && !NOT_CO.test(d) ? { d, url: $(a).attr("href"), text: ($(a).attr("aria-label") || $(a).attr("title") || $(a).find("img[alt]").attr("alt") || $(a).text()).replace(/\s+/g, " ").trim() } : null;
}).get();
const squash = (s) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");

async function crawl([name, url, , detail]) {
  const origin = new URL(url).origin, allowed = await robots(origin);
  if (!allowed(new URL(url).pathname)) throw new Error("robots.txt disallows it");
  const p = await page(url), $ = load(p.html), own = registrable(p.url), out = new Map();
  if (!detail) {
    for (const l of outside($, own)) if (!out.has(l.d)) out.set(l.d, { name: l.text.length > 1 && l.text.length < 40 && !/visit|website|learn|read|view|http|www|logo/i.test(l.text) ? l.text : l.d.split(".")[0], website: `https://${l.d}`, page: url });
    return [...out.values()];
  }
  const links = [...new Set($("a[href]").map((_, a) => { try { const u = new URL($(a).attr("href"), p.url); return u.pathname.split("/").filter(Boolean).slice(-2)[0] === detail && u.origin === new URL(p.url).origin ? u.origin + u.pathname : null; } catch { return null; } }).get())].filter((u) => allowed(new URL(u).pathname));
  await Promise.all([0, 1].map(async () => {
    while (links.length) {
      const u = links.shift(), slug = decodeURIComponent(u.split("/").filter(Boolean).at(-1));
      try {
        const d = load((await page(u)).html);
        const title = d("h1").first().text().replace(/\s+/g, " ").trim(), nm = title && title.length < 40 && squash(title).includes(squash(slug).slice(0, 4)) ? title : slug.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
        // The company's own site: a link whose domain looks like its name, or one labelled as the website.
        const ls = outside(d, own), key = squash(slug).slice(0, 5), site = ls.find((l) => squash(l.d).includes(key)) ?? ls.find((l) => /website|visit/i.test(l.text));
        out.set(u, { name: nm, website: site ? `https://${site.d}` : null, page: u });
      } catch { /* one page missing */ }
      await sleep(400);
    }
  }));
  return [...out.values()];
}

let saved = {}; try { saved = JSON.parse(await readFile(FILE, "utf8")); } catch { /* first run */ }
if (!process.env.PORTFOLIO_APPLY) {
  await Promise.all(INVESTORS.map(async (inv) => {
    if (Date.now() - (saved[inv[0]]?.at ?? 0) < 30 * 864e5) return;
    try {
      const list = await crawl(inv);
      if (list.length < 5) throw new Error(`only ${list.length} companies found`);
      saved[inv[0]] = { at: Date.now(), url: inv[1], companies: list };
      console.log(`  ${inv[0]}: ${list.length}, ${list.filter((c) => c.website).length} with a website`);
    } catch (err) { console.warn(`  ! ${inv[0]}: ${err.message}`); }
  }));
  await writeFile(FILE, JSON.stringify(saved, null, 1));
}

const data = JSON.parse(await readFile(OUT, "utf8")), S = data.startups;
const byDomain = new Map(), byName = new Map();
for (const s of S) {
  s.investors = (s.investors ?? []).filter((i) => !i.id?.startsWith("portfolio-")); // rebuilt every run
  if (s.filled?.website === "Investor portfolio") { s.website = null; delete s.filled.website; }
  if (s.filled?.tier) { s.tier = "candidate"; delete s.filled.tier; }
  if (s.evidence) s.evidence = s.evidence.filter((e) => !e.startsWith("Portfolio of "));
  s.sources = s.sources.filter((x) => !x.name.startsWith("Portfolio page: "));
}
for (const s of S) {
  const d = registrable(s.website); if (d) byDomain.set(d, [...(byDomain.get(d) ?? []), s]);
  for (const n of new Set([s.name, s.legalName].filter(Boolean).map(nameKey))) if (n.length >= 4) byName.set(n, [...(byName.get(n) ?? []), s]);
}
let links = 0, total = 0; const hit = new Set(), viaName = [];
for (const [name, , region] of INVESTORS) for (const c of saved[name]?.companies ?? []) {
  total++;
  const d = registrable(c.website), dom = d ? byDomain.get(d) : null;
  let s = dom?.length === 1 ? dom[0] : null;
  // By name only when the investor's link fits the name too: "Genesis" at genesis-ai.company is another company.
  if (!s && (!d || squash(c.name).includes(squash(d.split(".")[0])))) {
    const l = (byName.get(nameKey(c.name)) ?? []).filter((x) => region.split(" ").includes(x.countryCode));
    if (l.length === 1 && !(d && registrable(l[0].website) && registrable(l[0].website) !== d)) { s = l[0]; viaName.push(`${name}: ${c.name} = ${s.name} (${s.countryCode}) ${c.website}`); }
  }
  if (!s) continue;
  links++; hit.add(s.id);
  if (!s.investors.some((i) => nameKey(i.name) === nameKey(name))) s.investors.push({ id: `portfolio-${slug(name)}`, name, round: "Portfolio page" });
  s.sources.push({ name: `Portfolio page: ${name}`, url: c.page });
  (s.evidence ??= []).push(`Portfolio of ${name}`);
  if (s.tier === "candidate") { s.tier = "confirmed"; (s.filled ??= {}).tier = "Investor portfolio"; } // backed by a venture investor
  if (!s.website && c.website) { s.website = c.website; (s.filled ??= {}).website = "Investor portfolio"; }
}
console.log(`✓ ${Object.keys(saved).length} investors, ${total} portfolio entries; ${links} links to ${hit.size} companies on the map (${S.filter((s) => s.filled?.tier).length} were candidates)`);
if (process.env.PORTFOLIO_DEBUG) console.log(viaName.filter((_, i) => i % Math.ceil(viaName.length / 40) === 0).join("\n"));
await writeFile(OUT, JSON.stringify(data));
