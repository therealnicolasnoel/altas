#!/usr/bin/env node
/**
 * Dedicated country scraper (Norway, Sweden, Denmark; same method as scripts/finland/build.mjs).
 * Usage: node scripts/nordics/build.mjs NO SE DK   (run after `npm run scrape`; rewrites startups.json)
 *
 * Backbone: the national company register (see registers/*.mjs) gives official name, org number,
 * address, business line or description and founding date.
 * Discovery (each record keeps its evidence):
 *   confirmed  already tracked by the main scraper · AI research (scripts/data/<country>/research.json)
 *   candidate  Horizon Europe SME participants (CORDIS) · register-only: young company with a
 *              product / R&D business line plus a second sign (website, English name, capital raise)
 * Funding: capital changes visible in the register become "Share issue" rounds → funding signals.
 */
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import AdmZip from "adm-zip";
import { parse } from "csv-parse/sync";
import { domainOf, jitter, nameKey, prettyCompanyName, slug } from "../lib/util.mjs";
import { geocodeCity, saveGeoCache } from "../lib/geo.mjs";
import { completeness } from "../lib/quality.mjs";
import { COUNTRIES, industryOf } from "./countries.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = resolve(ROOT, "public/data/startups.json");
const CORDIS_ZIP = resolve(ROOT, ".scrape-cache/cordis-horizon.zip");
const CORDIS_ORG = (id) => `https://cordis.europa.eu/search?q=contenttype%3D%27project%27%20AND%20relations%2Fassociations%2FrelatedOrganization%2Fid%3D%27${id}%27`;

const titleCity = (c) => (!c ? null : c.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()));
const url = (w) => (!w ? null : /^https?:\/\//i.test(w) ? w : `https://${w.replace(/^\/+/, "")}`);
const LEGAL = /[\s,]+(as|asa|ab|publ|\(publ\)|aps|a\/s|ivs|ltd|limited|inc)\.?$/i;
const VEHICLE = /\b(bidco|holdco|topco|midco|finco|propco|spv|acquisition\w*|newco|invest(co)?)\b|\b\w+ \d{1,3}$|\bholding/i;
const matchKey = (s) => nameKey(String(s ?? "").replace(LEGAL, "").replace(LEGAL, "")).replace(/(norway|norge|sweden|sverige|denmark|danmark|ltd)$/, "");

function parseAmount(text) {
  const t = String(text ?? "").replace(/,/g, ".");
  const m = t.match(/(€|\$|£|EUR|USD|SEK|NOK|DKK|GBP)?\s*(\d+(?:\.\d+)?)\s*(bn|b|billion|m|mn|million|k|mdkr|mkr|msek|mnok|mdkk)?\s*(EUR|USD|SEK|NOK|DKK|GBP|kr)?/i);
  if (!m) return null;
  const unit = (m[3] ?? "").toLowerCase();
  const mult = /^(b|bn|billion|mdkr)$/.test(unit) ? 1000 : unit === "k" ? 0.001 : 1;
  const cur = (m[1] ?? m[4] ?? (/^m(sek|kr)$/.test(unit) ? "SEK" : unit === "mnok" ? "NOK" : unit === "mdkk" ? "DKK" : "")).toUpperCase();
  const fx = { $: 1, USD: 1, "£": 1.27, GBP: 1.27, SEK: 0.095, NOK: 0.093, DKK: 0.145, KR: 0.095 }[cur] ?? 1.08;
  return +(parseFloat(m[2]) * mult * fx).toFixed(2);
}

function indexRegister(base, cfg) {
  const byBid = new Map(), byDomain = new Map(), byName = new Map();
  const tech = (h) => h.strong || h.weak || cfg.strong.test(h.tol ?? "") || cfg.weak.test(h.tol ?? "");
  for (const b of base) {
    byBid.set(b.bid, b);
    const d = domainOf(url(b.web));
    if (d && !byDomain.has(d)) byDomain.set(d, b);
    for (const n of [b.name, ...b.aux, ...b.former].filter(Boolean)) {
      const k = matchKey(n);
      if (k.length < 3) continue;
      (byName.get(k) ?? byName.set(k, []).get(k)).push(b);
    }
  }
  return {
    byBid,
    find({ name, website, bid }) {
      if (bid && byBid.has(bid)) return byBid.get(bid);
      const hits = byName.get(matchKey(name)) ?? [];
      const d = domainOf(website);
      if (hits.length === 1) return hits[0];
      if (hits.length > 1) {
        return hits.find((h) => d && domainOf(url(h.web)) === d) ?? hits.find(tech) ?? hits.find((h) => h.web)
          ?? [...hits].sort((a, b) => b.reg.localeCompare(a.reg))[0];
      }
      return (d && byDomain.get(d)) ?? null;
    },
  };
}

let cordisRows = null;
function cordisSmes(cfg, reg) {
  if (!cordisRows) {
    try {
      const zip = new AdmZip(CORDIS_ZIP);
      cordisRows = parse(zip.readAsText("organization.csv", "utf8"), { delimiter: ";", columns: true, relax_quotes: true, relax_column_count: true, skip_empty_lines: true });
    } catch { console.warn("  ! CORDIS zip not cached (run npm run scrape first)"); cordisRows = []; }
  }
  const out = new Map();
  for (const r of cordisRows) {
    if (r.country !== cfg.code || r.SME !== "true" || r.activityType !== "PRC") continue;
    const bid = reg?.vatToBid(r.vatNumber ?? "") ?? null;
    const k = bid ?? `name:${matchKey(r.name)}`;
    const o = out.get(k) ?? { bid, name: r.name, city: r.city || null, projects: new Set(), eur: 0, orgId: r.organisationID, url: r.organizationURL || null };
    o.projects.add(r.projectAcronym || r.projectID);
    o.eur += parseFloat(String(r.netEcContribution || r.ecContribution || 0).replace(",", ".")) || 0;
    out.set(k, o);
  }
  return out;
}

async function buildCountry(cfg, data) {
  const iso = cfg.code;
  console.log(`\n━━ ${cfg.name} ━━`);
  const SRC = new RegExp(`^(${cfg.roundSource}|${(await cfg.register?.())?.label?.replace(/[()]/g, "\\$&") ?? "—"}|CORDIS — Horizon Europe participant|AI research)`);
  const existing = data.startups
    .filter((s) => s.countryCode === iso && s.sources.some((x) => !SRC.test(x.name)))
    .map((s) => ({ ...s, sources: s.sources.filter((x) => !SRC.test(x.name)), rounds: s.rounds.filter((x) => x.source !== "AI research" && x.source !== cfg.roundSource) }));

  const reg = cfg.register ? await cfg.register() : null;
  let base = null;
  if (reg && (reg.available?.() ?? true)) { console.log(`› ${reg.label}…`); base = await reg.loadBase(); }
  else console.log(`  ! no register access for ${cfg.name}${reg?.available ? " (set CVR_USER / CVR_PASSWORD)" : ""}: research, CORDIS and the main scraper only`);
  const index = base ? indexRegister(base, cfg) : { byBid: new Map(), find: () => null };

  let research = [];
  try { research = JSON.parse(await readFile(resolve(ROOT, `scripts/data/${cfg.name.toLowerCase()}/research.json`), "utf8")).companies; } catch { console.warn("  ! no research file"); }
  console.log(`› ${existing.length} companies from the main scraper, ${research.length} from AI research`);

  const recs = new Map();
  const upsert = (b, name, fn) => {
    const k = b ? b.bid : `name:${matchKey(name)}`;
    const r = recs.get(k) ?? { b, evidence: [], tier: "candidate", sources: [], score: 0 };
    fn(r);
    recs.set(k, r);
    return r;
  };
  for (const s of existing) {
    const b = index.find({ name: s.legalName ?? s.name, website: s.website, bid: s.businessId });
    upsert(b, s.name, (r) => { r.existing = s; r.tier = "confirmed"; r.score += 10; r.evidence.push(`Tracked by ${[...new Set(s.sources.map((x) => x.name.split(" — ")[0]))].join(", ")}`); });
  }
  let matched = 0;
  for (const c of research) {
    const b = index.find({ name: c.name, website: c.website, bid: reg?.fmtBid(c.businessId) });
    if (b) matched++;
    upsert(b, c.name, (r) => {
      r.tier = "confirmed"; r.score += 8;
      (r.research ??= []).push(c);
      r.evidence.push(c.why ?? "AI research");
      for (const u of c.sources ?? []) r.sources.push({ name: `AI research — ${domainOf(u) ?? "web"}`, url: u });
    });
  }
  if (base) console.log(`  research matched to the register: ${matched}/${research.length}`);

  const smes = cordisSmes(cfg, reg);
  let cordisAdded = 0;
  for (const o of smes.values()) {
    const b = o.bid ? index.byBid.get(o.bid) : index.find({ name: o.name, website: o.url });
    // With a register: only companies young enough to be in it. Without: every SME (admin filters).
    if (base && !b) continue;
    if (cfg.notStartup.test(b?.name ?? o.name)) continue;
    cordisAdded++;
    upsert(b, o.name, (r) => {
      r.score += 4 + Math.min(o.projects.size, 4);
      r.cordis = o;
      r.evidence.push(`Horizon Europe SME: ${o.projects.size} project${o.projects.size > 1 ? "s" : ""}, €${(o.eur / 1e6).toFixed(2)}M EU funding`);
      r.sources.push({ name: "CORDIS — Horizon Europe participant", url: CORDIS_ORG(o.orgId) });
    });
  }
  console.log(`  ${cordisAdded} Horizon Europe SMEs`);

  let regOnly = 0;
  for (const b of base ?? []) {
    if (recs.has(b.bid) || b.reg < "2012" || cfg.notStartup.test(b.name) || VEHICLE.test(b.name)) continue;
    if (b.employees > 500) continue; // established employer, not a startup
    const english = cfg.english.test(b.name) || b.aux.some((a) => cfg.english.test(a));
    const strong = b.strong || cfg.strong.test(b.tol ?? ""), weak = b.weak || cfg.weak.test(b.tol ?? "");
    const ev = reg.events(b), raised = ev.some((e) => e.date >= "2021");
    const consult = /konsult|consult|konsulent|rådgiv|bemanning/i.test(`${b.purpose ?? ""} ${b.tolDesc ?? ""}`);
    const ok = !consult && (b.web
      ? (strong && (english || raised || b.web)) || (weak && english && (b.web || raised))
      : (strong && english && (raised || !b.tol)) || (strong && raised && b.tol));
    if (!ok) continue;
    regOnly++;
    upsert(b, b.name, (r) => {
      r.score += (strong ? 2 : 1) + (english ? 1 : 0) + (b.web ? 1 : 0) + (raised ? 2 : 0);
      r.evidence.push(`Register: ${b.tolDesc ?? b.industry ?? "tech business line"}${english ? " · English trade name" : ""}${raised ? " · recent capital raise" : ""}`);
    });
  }
  console.log(`  register-only candidates: ${regOnly}`);

  const all = [...recs.values()].sort((a, b) => (a.tier === b.tier ? 0 : a.tier === "confirmed" ? -1 : 1) || b.score - a.score);
  const out = [];
  const ids = new Set(data.startups.filter((s) => s.countryCode !== iso).map((s) => s.id));
  for (const r of all) {
    const b = r.b, ex = r.existing, rs = r.research?.[0];
    const regName = b ? prettyCompanyName(b.name).replace(/,?\s+(inc|ltd|limited|as|asa|ab|aps|a\/s|\(publ\))\.?$/i, "") : null;
    const name = ex?.name ?? rs?.name ?? regName ?? prettyCompanyName(r.cordis?.name ?? "?");
    const city = (ex && ex.geoPrecision !== "country" ? ex.hqCity : null) ?? titleCity(b?.city) ?? rs?.city ?? titleCity(r.cordis?.city) ?? ex?.hqCity ?? null;
    let lat = ex && ex.geoPrecision !== "country" && ex.hqCity === city ? ex.lat : null, lon = lat != null ? ex.lon : null;
    let geoPrecision = lat != null ? ex.geoPrecision : "city";
    if (lat == null && city) { const g = await geocodeCity(city, iso); if (g) { const [dy, dx] = jitter(name, 0.03); [lat, lon] = [g[0] + dy, g[1] + dx]; } }
    if (lat == null) { const [dy, dx] = jitter(name, 0.35); [lat, lon] = [cfg.capital[0] + dy, cfg.capital[1] + dx]; geoPrecision = "country"; }

    const researchRounds = (r.research ?? []).filter((c) => c.round?.stage).map((c) => ({
      stage: c.round.stage, date: c.round.date ?? null, amountText: c.round.amountText ?? null,
      amountUsdM: parseAmount(c.round.amountText), leadInvestors: c.round.leadInvestors ?? [],
      source: "AI research", evidence: `Reported at ${c.round.sourceUrl ?? c.sources?.[0] ?? "source"}`,
    }));
    const regRounds = (b ? reg.events(b) : []).map((e) => ({
      stage: "Share issue", date: e.date.slice(0, 7), amountText: null, amountUsdM: null, leadInvestors: [],
      source: cfg.roundSource, evidence: e.text,
    }));
    const named = [...(ex?.rounds ?? []), ...researchRounds].filter((x, i, a) => a.findIndex((y) => y.stage === x.stage && y.date === x.date) === i)
      .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
    const rounds = [...named, ...regRounds.filter((x) => !named.some((n) => n.date && n.date.slice(0, 7) === x.date))].slice(0, 10);
    if (regRounds.length && r.tier === "candidate") r.evidence.push(regRounds[0].evidence);

    const investorNames = [...new Set([...(ex?.investors ?? []).map((i) => i.name), ...(r.research ?? []).flatMap((c) => c.investors ?? []), ...rounds.flatMap((x) => x.leadInvestors)])];
    let id = ex?.id ?? slug(name);
    if (!ex) { while (ids.has(id)) id += `-${iso.toLowerCase()}`; }
    ids.add(id);

    const s = {
      ...(ex ?? {}),
      id, name,
      legalName: b?.name ?? ex?.legalName ?? r.cordis?.name ?? null,
      businessId: b?.bid ?? reg?.fmtBid(rs?.businessId) ?? r.cordis?.bid ?? null,
      tier: r.tier,
      evidence: r.evidence,
      summary: ex?.summary ?? rs?.description ?? null,
      industry: ex?.industry ?? rs?.sector ?? b?.industry ?? industryOf(b?.tol, b?.tolDesc),
      tags: [...new Set([...(ex?.tags ?? []), ...(r.research ?? []).flatMap((c) => c.tags ?? [])])],
      country: cfg.name, countryCode: iso,
      hqCity: city,
      lat: +lat.toFixed(5), lon: +lon.toFixed(5), geoPrecision,
      valuationUsdB: ex?.valuationUsdB ?? null, valuationDate: ex?.valuationDate ?? null, valuationSource: ex?.valuationSource ?? null,
      latestRound: named[0] ?? regRounds[0] ?? null, rounds,
      founded: ex?.founded ?? rs?.founded ?? (b ? +b.reg.slice(0, 4) : null),
      employees: ex?.employees ?? b?.employees ?? null,
      website: ex?.website ?? url(rs?.website) ?? url(b?.web) ?? url(r.cordis?.url),
      founders: ex?.founders?.length ? ex.founders : [],
      yc: ex?.yc ?? null, wikidata: ex?.wikidata ?? null, wikipedia: ex?.wikipedia ?? null,
      sources: [
        ...(ex?.sources ?? []),
        ...r.sources.filter((x, i, a) => a.findIndex((y) => y.url === x.url) === i),
        ...(b ? [{ name: reg.label, url: reg.companyUrl(b.bid) }] : []),
      ],
      signals: [], memos: [],
      investors: investorNames.map((n) => ex?.investors?.find((i) => i.name === n) ?? { id: slug(n), name: n, type: "Investor" }),
    };
    s.completeness = completeness(s);
    out.push(s);
  }
  const t = (k) => out.filter((s) => s.tier === k).length;
  console.log(`✓ ${cfg.name}: ${out.length} companies (${t("confirmed")} confirmed, ${t("candidate")} candidates)`);
  return out;
}

async function main() {
  const codes = process.argv.slice(2).map((c) => c.toUpperCase());
  const list = (codes.length ? codes : Object.keys(COUNTRIES)).map((c) => COUNTRIES[c] ?? (() => { throw new Error(`Unknown country ${c}`); })());
  let data = JSON.parse(await readFile(OUT, "utf8"));
  for (const cfg of list) {
    const out = await buildCountry(cfg, data);
    const startups = [...data.startups.filter((s) => s.countryCode !== cfg.code), ...out]
      .sort((a, b) => (b.valuationUsdB ?? -1) - (a.valuationUsdB ?? -1) || b.completeness.score - a.completeness.score);
    const label = `${cfg.name}: national register + CORDIS + AI research`;
    data = { ...data, generatedAt: new Date().toISOString(), sources: [...data.sources.filter((x) => !x.name.startsWith(`${cfg.name}:`)), { name: label, count: out.length }], count: startups.length, startups };
    await saveGeoCache();
    await writeFile(OUT, JSON.stringify(data));
  }
  console.log(`\n✓ ${data.startups.length} companies total → ${OUT}`);
}

main().catch((err) => { console.error("✗ Country scrape failed:", err); process.exit(1); });
