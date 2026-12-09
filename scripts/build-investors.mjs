#!/usr/bin/env node
/**
 * Investors: the Nordic-focus VC shortlist plus AI research (portfolio, thesis deep-dive, partners).
 *
 *   node scripts/build-investors.mjs
 *
 * Input:  scripts/data/investors/firms.json  (one record per firm; see README "Investors")
 * Output: public/data/investors.json
 *
 * Portfolio companies are matched to tracked startups by website domain, then by name, so a firm's
 * view links to existing company profiles. Firms named in a startup's funding rounds are added too.
 */
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { domainOf, nameKey, slug } from "./lib/util.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const IN = resolve(ROOT, "scripts/data/investors/firms.json");
const STARTUPS = resolve(ROOT, "public/data/startups.json");
const OUT = resolve(ROOT, "public/data/investors.json");

// Generic hosts that would match unrelated companies.
const SHARED_HOSTS = /^(linkedin\.com|facebook\.com|twitter\.com|x\.com|instagram\.com|medium\.com|github\.com|google\.com|apple\.com|crunchbase\.com|wikipedia\.org)$/;

const firms = JSON.parse(await readFile(IN, "utf8"));
const { startups } = JSON.parse(await readFile(STARTUPS, "utf8"));

// Confirmed companies win over register candidates when names collide.
const byDomain = new Map();
const byName = new Map();
const rank = (s) => (s.tier === "candidate" ? 1 : 0);
for (const s of [...startups].sort((a, b) => rank(a) - rank(b))) {
  const d = domainOf(s.website);
  if (d && !SHARED_HOSTS.test(d) && !byDomain.has(d)) byDomain.set(d, s);
  for (const n of [s.name, s.legalName]) {
    const k = n && nameKey(n);
    if (k && k.length > 1 && !byName.has(k)) byName.set(k, s);
  }
}
// A name-only hit on a register candidate also needs the same country: generic names collide.
const match = (name, website, country = null) => {
  const d = domainOf(website);
  const byDom = d && !SHARED_HOSTS.test(d) && byDomain.get(d);
  if (byDom) return byDom;
  const s = byName.get(nameKey(name ?? ""));
  if (!s) return null;
  return s.tier === "candidate" && s.countryCode !== country ? null : s;
};

// Firm aliases as they appear in round data ("Creandum AB", "EQT Ventures Fund III"…).
const firmKey = (n) => nameKey(n).replace(/\b(ventures?|capital|vc|partners|fund|fonden|invest(ment)?s?|management|ab|oy|as|aps|ltd|llp|gmbh)\b/g, "").replace(/\s+/g, " ").trim();

let matched = 0, total = 0, fromRounds = 0;
const out = firms.map((f) => {
  const id = slug(f.name);
  const seen = new Set();
  const portfolio = [];
  for (const p of f.portfolio ?? []) {
    if (!p?.name) continue;
    const s = match(p.name, p.website, p.country);
    const key = s?.id ?? nameKey(p.name);
    if (seen.has(key)) continue;
    seen.add(key);
    total++;
    if (s) matched++;
    portfolio.push({
      name: p.name, website: p.website || s?.website || null, country: p.country || s?.countryCode || null,
      status: p.status === "exited" ? "exited" : "active", partner: p.partner || null,
      startupId: s?.id ?? null, source: p.source || null, via: "portfolio",
    });
  }
  // Companies whose funding rounds name this firm but that the portfolio page did not list.
  const fk = firmKey(f.name);
  if (fk.length > 2) for (const s of startups) {
    if (seen.has(s.id)) continue;
    if (!s.investors.some((i) => firmKey(i.name) === fk)) continue;
    seen.add(s.id);
    fromRounds++;
    portfolio.push({ name: s.name, website: s.website, country: s.countryCode, status: "active", partner: null, startupId: s.id, source: null, via: "rounds" });
  }
  portfolio.sort((a, b) => a.name.localeCompare(b.name));

  // Partner → companies, resolved to profiles where possible; portfolio "partner" fields count too.
  const partners = (f.partners ?? []).map((p) => {
    const names = new Set([...(p.companies ?? []), ...portfolio.filter((c) => c.partner && nameKey(c.partner) === nameKey(p.name)).map((c) => c.name)]);
    return {
      name: p.name, title: p.title || null, focus: p.focus || null, url: p.url || null, source: p.source || null,
      companies: [...names].map((n) => ({ name: n, startupId: match(n, null)?.id ?? portfolio.find((c) => nameKey(c.name) === nameKey(n))?.startupId ?? null })),
    };
  });

  return {
    id, rank: f.rank, name: f.name, website: f.website || null,
    hq: f.hq, hqCity: f.hqCity || f.hq?.split("/")[0].trim(), country: f.country || null, lat: f.lat ?? null, lon: f.lon ?? null,
    group: f.focus, fundStatus: f.fundStatus, currentFund: f.currentFund, thesis: f.thesis, stageTicket: f.stageTicket, notes: f.notes || null,
    summary: f.summary || null, lookingFor: f.lookingFor ?? [], sectors: f.sectors ?? [],
    partners, portfolio, sources: f.sources ?? [], caveats: f.caveats || null,
  };
});

await writeFile(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), source: "Top 50 European VCs – Nordic focus (Dec 2026) + AI research", investors: out }));
console.log(`✓ ${out.length} investors · ${total} portfolio companies (${matched} matched to profiles) · ${fromRounds} more from round data → ${OUT}`);
