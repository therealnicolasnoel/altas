#!/usr/bin/env node
/**
 * ATLAS Finland scraper — run after `npm run scrape`; rewrites public/data/startups.json
 * with every Finnish startup it can find (aim: full coverage, cleaned up in the admin).
 *
 * Backbone: the PRH trade register (every active Finnish limited company, CC BY 4.0) gives the
 * official name, business ID, address, website, business line and registration date.
 *
 * Discovery (each record keeps its evidence):
 *   confirmed  already tracked by the main scraper (unicorn list, YC, Wikidata, EIC)
 *              · AI research list (scripts/data/finland/research.json — every entry has a source URL)
 *   candidate  Horizon Europe SME participants (CORDIS) registered since 2008
 *              · register-only: young company in a tech/R&D business line with a website or an
 *                English trade name ("… Ltd"), a typical sign of an international startup
 * Enrichment: share issues from PRH registered notices (time-boxed; PRH throttles hard) become
 *             "Share issue" rounds, which build-signals turns into funding signals.
 *
 * Env: FI_NOTICES_MINUTES (default 15, 0 = skip the notices API and use only the cache).
 */
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import AdmZip from "adm-zip";
import { parse } from "csv-parse/sync";
import { domainOf, jitter, nameKey, prettyCompanyName, slug } from "../lib/util.mjs";
import { geocodeCity, saveGeoCache } from "../lib/geo.mjs";
import { completeness } from "../lib/quality.mjs";
import { loadNotices, loadPrhBase, shareIssues } from "./prh.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = resolve(ROOT, "public/data/startups.json");
const RESEARCH = resolve(ROOT, "scripts/data/finland/research.json");
const CORDIS_ZIP = resolve(ROOT, ".scrape-cache/cordis-horizon.zip");
const PRH_URL = (bid) => `https://tietopalvelu.ytj.fi/yritys/${bid}`;
const HELSINKI = [60.17, 24.94];

// TOL 2025 business lines. Strong: product/R&D activity. Weak: also full of consultancies,
// so they need a second sign (website + English trade name).
const STRONG = /^(5821|5829|6310|7210|26|2110|2120|3250[02]|2711|2720|3030)/;
const WEAK = /^(6210|6220|6290|6391|6392|7220|2790|2899|7112|7120)/;
const NOT_STARTUP = /\b(holding|konsult\w*|consulting|kiinteist\w*|tilitoimisto|hammas\w*|rakennus\w*|sijoitus\w*|invest(ments?)?|capital|management|asianajo\w*|isännöinti)\b/i;
const ENGLISH = /\b(ltd|limited|inc|technologies|labs?)\b\.?/i;

function industryOf(tol, desc) {
  if (!tol) return null;
  if (/^(5821)/.test(tol)) return "Gaming";
  if (/^(5829|62|631|639)/.test(tol)) return "Software";
  if (/^721/.test(tol)) return "Deep tech / R&D";
  if (/^26/.test(tol)) return "Electronics & hardware";
  if (/^21/.test(tol)) return "Pharma & biotech";
  if (/^325/.test(tol)) return "Medtech";
  if (/^27/.test(tol)) return "Energy & electrical";
  if (/^303/.test(tol)) return "Space & aerospace";
  return desc ?? null;
}
const titleCity = (c) => (!c || /TUNTEMATON/.test(c) ? null : c.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()));
const url = (w) => (!w ? null : /^https?:\/\//i.test(w) ? w : `https://${w.replace(/^\/+/, "")}`);
const matchKey = (s) => nameKey(s).replace(/(finland|suomi|ltd)$/, "");

function parseAmount(text) {
  const m = String(text ?? "").replace(/,/g, ".").match(/([€$£])?\s*(\d+(?:\.\d+)?)\s*(bn|b|billion|m|mn|million|k)?/i);
  if (!m) return null;
  const mult = /^b/i.test(m[3] ?? "") ? 1000 : /^k/i.test(m[3] ?? "") ? 0.001 : 1;
  const fx = m[1] === "$" ? 1 : m[1] === "£" ? 1.27 : 1.08;
  return +(parseFloat(m[2]) * mult * fx).toFixed(2);
}

/** PRH register indexed for matching: business id, website domain, names (current, parallel, former). */
function indexRegister(base) {
  const byBid = new Map(), byDomain = new Map(), byName = new Map();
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
      // Name first: a website can be shared by franchisees or resellers (e.g. wolt.com).
      const hits = byName.get(matchKey(name ?? "")) ?? [];
      const d = domainOf(website);
      if (hits.length === 1) return hits[0];
      if (hits.length > 1) {
        const lower = (name ?? "").toLowerCase();
        return hits.find((h) => d && domainOf(url(h.web)) === d)
          ?? hits.find((h) => h.name.toLowerCase().startsWith(lower) && (STRONG.test(h.tol ?? "") || WEAK.test(h.tol ?? "")))
          ?? hits.find((h) => h.web) ?? hits.find((h) => STRONG.test(h.tol ?? "") || WEAK.test(h.tol ?? ""))
          ?? hits.find((h) => h.name.toLowerCase().startsWith(lower)) ?? null;
      }
      return (d && byDomain.get(d)) ?? null;
    },
  };
}

/** Finnish SMEs in Horizon Europe projects (any scheme), keyed by business id (from the VAT number). */
function cordisSmes() {
  let zip;
  try { zip = new AdmZip(CORDIS_ZIP); } catch { console.warn("  ! CORDIS zip not cached (run npm run scrape first)"); return new Map(); }
  const rows = parse(zip.readAsText("organization.csv", "utf8"), { delimiter: ";", columns: true, relax_quotes: true, relax_column_count: true, skip_empty_lines: true });
  const out = new Map();
  for (const r of rows) {
    if (r.country !== "FI" || r.SME !== "true" || r.activityType !== "PRC") continue;
    const v = (r.vatNumber ?? "").replace(/^FI/, "");
    if (!/^\d{8}$/.test(v)) continue;
    const bid = `${v.slice(0, 7)}-${v[7]}`;
    const o = out.get(bid) ?? { bid, projects: new Set(), eur: 0, orgId: r.organisationID, url: r.organizationURL || null };
    o.projects.add(r.projectAcronym || r.projectID);
    o.eur += parseFloat(String(r.netEcContribution || r.ecContribution || 0).replace(",", ".")) || 0;
    out.set(bid, o);
  }
  return out;
}

async function main() {
  const data = JSON.parse(await readFile(OUT, "utf8"));
  const others = data.startups.filter((s) => s.countryCode !== "FI");
  // Re-runnable: strip what a previous Finland run added and keep only the main scraper's companies.
  const FI_SRC = /^(PRH trade register|CORDIS — Horizon Europe participant|AI research)/;
  const existingFi = data.startups
    .filter((s) => s.countryCode === "FI" && s.sources.some((x) => !FI_SRC.test(x.name)))
    .map((s) => ({ ...s, sources: s.sources.filter((x) => !FI_SRC.test(x.name)), rounds: s.rounds.filter((x) => x.source !== "AI research" && x.source !== "PRH trade register") }));

  console.log("› PRH trade register…");
  const base = await loadPrhBase();
  const reg = indexRegister(base);

  let research = [];
  try { research = JSON.parse(await readFile(RESEARCH, "utf8")).companies; } catch { console.warn("  ! no research file"); }
  console.log(`› ${existingFi.length} Finnish companies from the main scraper, ${research.length} from AI research`);

  console.log("› CORDIS Horizon Europe SMEs…");
  const smes = cordisSmes();
  console.log(`  ${smes.size} Finnish SMEs`);

  // Records keyed by business id when known, else by name.
  const recs = new Map();
  const keyOf = (prh, name) => (prh ? prh.bid : `name:${matchKey(name)}`);
  const upsert = (prh, name, fn) => {
    const k = keyOf(prh, name);
    const r = recs.get(k) ?? { prh, evidence: [], tier: "candidate", sources: [], score: 0 };
    fn(r);
    recs.set(k, r);
    return r;
  };

  // 1. Companies the main scraper already tracks.
  for (const s of existingFi) {
    const prh = reg.find({ name: s.legalName ?? s.name, website: s.website });
    upsert(prh, s.name, (r) => { r.existing = s; r.tier = "confirmed"; r.score += 10; r.evidence.push(`Tracked by ${s.sources.map((x) => x.name.split(" — ")[0]).join(", ")}`); });
  }
  // 2. AI research (every entry carries its source URL).
  let rMatched = 0;
  for (const c of research) {
    const prh = reg.find({ name: c.name, website: c.website, bid: c.businessId });
    if (prh) rMatched++;
    upsert(prh, c.name, (r) => {
      r.tier = "confirmed"; r.score += 8;
      (r.research ??= []).push(c);
      r.evidence.push(c.why ?? "AI research");
      for (const u of c.sources ?? []) r.sources.push({ name: `AI research — ${domainOf(u) ?? "web"}`, url: u });
    });
  }
  console.log(`  research matched to the register: ${rMatched}/${research.length}`);
  // 3. Horizon Europe SMEs that are young enough to be startups.
  for (const [bid, o] of smes) {
    const prh = reg.byBid.get(bid);
    if (!prh || NOT_STARTUP.test(prh.name)) continue; // older than 2008, inactive, or not a startup
    upsert(prh, prh.name, (r) => {
      r.score += 4 + Math.min(o.projects.size, 4);
      r.cordis = o;
      r.evidence.push(`Horizon Europe SME: ${o.projects.size} project${o.projects.size > 1 ? "s" : ""}, €${(o.eur / 1e6).toFixed(2)}M EU funding`);
      r.sources.push({ name: "CORDIS — Horizon Europe participant", url: `https://cordis.europa.eu/search?q=contenttype%3D%27project%27%20AND%20relations%2Fassociations%2FrelatedOrganization%2Fid%3D%27${o.orgId}%27` });
    });
  }
  // 4. Register-only candidates.
  let regOnly = 0;
  for (const b of base) {
    if (recs.has(b.bid) || b.reg < "2012" || NOT_STARTUP.test(b.name)) continue;
    const english = b.aux.some((a) => ENGLISH.test(a));
    const strong = STRONG.test(b.tol ?? ""), weak = WEAK.test(b.tol ?? "");
    if (!((strong && (b.web || english)) || (weak && b.web && english))) continue;
    regOnly++;
    upsert(b, b.name, (r) => {
      r.score += (strong ? 2 : 1) + (english ? 1 : 0) + (b.web ? 1 : 0);
      r.evidence.push(`Register: ${b.tolDesc ?? b.tol}${english ? " · English trade name" : ""}`);
    });
  }
  console.log(`  register-only candidates: ${regOnly}`);

  // 5. Share issues from registered notices — confirmed companies first, then strongest candidates.
  const all = [...recs.values()].sort((a, b) => (a.tier === b.tier ? 0 : a.tier === "confirmed" ? -1 : 1) || b.score - a.score);
  const minutes = Number(process.env.FI_NOTICES_MINUTES ?? 15);
  console.log("› PRH share issues…");
  const notices = await loadNotices(all.filter((r) => r.prh).map((r) => r.prh.bid), { minutes });
  let withIssues = 0;
  for (const r of all) {
    const issues = r.prh ? shareIssues(notices[r.prh.bid]) : [];
    r.issues = issues;
    if (!issues.length) continue;
    withIssues++;
    r.score += Math.min(issues.length, 5);
    r.evidence.push(`${issues.length} share issue${issues.length > 1 ? "s" : ""} registered (latest ${issues[0].date})`);
    // Repeated directed share issues are the clearest register-only sign of a venture-backed company.
    if (r.tier === "candidate" && issues.length >= 3) r.evidence.push("Repeated share issues: likely venture-backed");
  }
  console.log(`  ${withIssues} companies with share issues`);

  console.log("› Building records…");
  const out = [];
  const ids = new Set(others.map((s) => s.id));
  for (const r of all) {
    const p = r.prh, ex = r.existing, rs = r.research?.[0];
    const name = ex?.name ?? rs?.name ?? (p ? prettyCompanyName(p.aux.find((a) => ENGLISH.test(a)) ?? p.name).replace(/,?\s+(inc|ltd|limited|oyj?)\.?$/i, "") : "?");
    const city = (ex && ex.geoPrecision !== "country" ? ex.hqCity : null) ?? titleCity(p?.city) ?? rs?.city ?? ex?.hqCity ?? null;
    let lat = ex && ex.geoPrecision !== "country" && ex.hqCity === city ? ex.lat : null, lon = lat != null ? ex.lon : null;
    let geoPrecision = lat != null ? ex.geoPrecision : "city";
    if (lat == null && city) { const g = await geocodeCity(city, "FI"); if (g) { const [dy, dx] = jitter(name, 0.03); [lat, lon] = [g[0] + dy, g[1] + dx]; } }
    if (lat == null) { const [dy, dx] = jitter(name, 0.35); [lat, lon] = [HELSINKI[0] + dy, HELSINKI[1] + dx]; geoPrecision = "country"; }

    const researchRounds = (r.research ?? []).filter((c) => c.round?.stage).map((c) => ({
      stage: c.round.stage, date: c.round.date ?? null, amountText: c.round.amountText ?? null,
      amountUsdM: parseAmount(c.round.amountText), leadInvestors: c.round.leadInvestors ?? [],
      source: "AI research", evidence: `Reported at ${c.round.sourceUrl ?? c.sources?.[0] ?? "source"}`,
    }));
    const issueRounds = r.issues.slice(0, 6).map((i) => ({
      stage: "Share issue", date: i.date.slice(0, 7), amountText: null, amountUsdM: null, leadInvestors: [],
      source: "PRH trade register", evidence: `Share issue registered ${i.date} (record ${i.rec})${i.capital ? " with a share-capital increase" : ""}`,
    }));
    // Real rounds first; share issues only fill in when nothing better is known.
    const named = [...(ex?.rounds ?? []), ...researchRounds].filter((x, i, a) => a.findIndex((y) => y.stage === x.stage && y.date === x.date) === i)
      .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
    const rounds = [...named, ...issueRounds.filter((x) => !named.some((n) => n.date && x.date && n.date.slice(0, 7) === x.date))].slice(0, 10);
    const latestRound = named[0] ?? issueRounds[0] ?? null;

    const investorNames = [...new Set([...(ex?.investors ?? []).map((i) => i.name), ...(r.research ?? []).flatMap((c) => c.investors ?? []), ...rounds.flatMap((x) => x.leadInvestors)])];
    let id = ex?.id ?? slug(name);
    if (!ex) { while (ids.has(id)) id += "-fi"; }
    ids.add(id);

    const s = {
      ...(ex ?? {}),
      id, name,
      legalName: p?.name ?? ex?.legalName ?? null,
      businessId: p?.bid ?? null,
      tier: r.tier,
      evidence: r.evidence,
      summary: ex?.summary ?? rs?.description ?? null,
      industry: ex?.industry ?? rs?.sector ?? industryOf(p?.tol, p?.tolDesc),
      tags: [...new Set([...(ex?.tags ?? []), ...(r.research ?? []).flatMap((c) => c.tags ?? [])])],
      country: "Finland", countryCode: "FI",
      hqCity: city,
      lat: +lat.toFixed(5), lon: +lon.toFixed(5), geoPrecision,
      valuationUsdB: ex?.valuationUsdB ?? null, valuationDate: ex?.valuationDate ?? null, valuationSource: ex?.valuationSource ?? null,
      latestRound, rounds,
      founded: ex?.founded ?? rs?.founded ?? (p ? +p.reg.slice(0, 4) : null),
      employees: ex?.employees ?? null,
      website: ex?.website ?? url(rs?.website) ?? url(p?.web),
      founders: ex?.founders?.length ? ex.founders : rs?.founders ?? [],
      yc: ex?.yc ?? null, wikidata: ex?.wikidata ?? null, wikipedia: ex?.wikipedia ?? null,
      sources: [
        ...(ex?.sources ?? []),
        ...r.sources.filter((x, i, a) => a.findIndex((y) => y.url === x.url) === i),
        ...(p ? [{ name: "PRH trade register (YTJ)", url: PRH_URL(p.bid) }] : []),
      ],
      signals: [], memos: [],
      investors: investorNames.map((n) => ex?.investors?.find((i) => i.name === n) ?? { id: slug(n), name: n, type: "Investor" }),
    };
    s.completeness = completeness(s);
    out.push(s);
  }
  await saveGeoCache();

  const startups = [...others, ...out].sort((a, b) => (b.valuationUsdB ?? -1) - (a.valuationUsdB ?? -1) || b.completeness.score - a.completeness.score);
  const fiSources = { name: "Finland: PRH register + CORDIS + AI research", count: out.length };
  await writeFile(OUT, JSON.stringify({ ...data, generatedAt: new Date().toISOString(), sources: [...data.sources.filter((x) => !x.name.startsWith("Finland")), fiSources], count: startups.length, startups }));
  const t = (k) => out.filter((s) => s.tier === k).length;
  console.log(`✓ Finland: ${out.length} companies (${t("confirmed")} confirmed, ${t("candidate")} candidates) · ${startups.length} total → ${OUT}`);
}

main().catch((err) => { console.error("✗ Finland scrape failed:", err); process.exit(1); });
