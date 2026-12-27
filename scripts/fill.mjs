#!/usr/bin/env node
/**
 * Gap-filling step: founding year, industry, company number, website and staff from official files.
 *
 *   npm run fill            everything
 *   FILL_FETCH=0            no per-company lookups (France), only the bulk files and what is cached
 *
 * Only empty fields are filled, never overwritten. `filled` on each company says where each value came from, and
 * filled values are cleared and recomputed on every run. "Founded" from a register is the registration year.
 *   - EU grant files (CORDIS): VAT number, website, industry from the project topics. In FR, SE, FI, NO, DK, LV and CZ
 *     the VAT number contains the company number, which opens the national register.
 *   - Companies House, Bolagsverket, Brønnøysund, PRH (bulk files), SIRENE (per company).
 * Also merges records that turn out to be the same legal entity, and flags UK companies filing dormant accounts.
 */
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { ROOT, nameKey, registrable, sameName } from "./enrich/lib.mjs";
import { csv, site, zipText } from "./expand/lib.mjs";
import { FILES, cells, download, lines, ukNumber } from "./lib/bulk.mjs";
import { VAGUE, fromCode, fromStream, fromTopic } from "./lib/industry.mjs";
import { sirene } from "./lib/sirene.mjs";

const OUT = resolve(ROOT, "public/data/startups.json");
const data = JSON.parse(await readFile(OUT, "utf8"));
const S = data.startups;
const count = (k) => S.filter((s) => s[k] != null && s[k] !== "").length;
const FIELDS = ["website", "founded", "industry", "businessId", "employees"];
const before = Object.fromEntries(FIELDS.map((k) => [k, count(k)]));

for (const s of S) { for (const k of Object.keys(s.filled ?? {})) s[k] = k === "tier" ? "candidate" : k === "founders" ? [] : null; delete s.filled; delete s.dormant; delete s.nace; }
const fill = (s, k, v, from) => { if (v == null || v === "" || (s[k] != null && s[k] !== "")) return false; s[k] = v; (s.filled ??= {})[k] = from; return true; };
const yearOf = (d) => { const y = +(String(d ?? "").match(/(18|19|20)\d\d/)?.[0] ?? 0); return y > 1800 && y <= new Date().getFullYear() ? y : null; };

for (const s of S) if (s.tags?.includes("Innovate UK") && (s.via === "innovateUk" || /lvl3|responsive|^(strategy|global|open|connect|society)$/i.test(s.industry ?? ""))) s.industry = fromStream(s.industry);

// ---------- EU grant files ----------
const topicOf = new Map();
const VAT_ID = {
  FR: (v) => v.match(/^FR[0-9A-Z]{2}(\d{9})$/)?.[1], SE: (v) => v.match(/^SE(\d{6})(\d{4})\d\d$/)?.slice(1).join("-"), FI: (v) => v.match(/^FI(\d{7})(\d)$/)?.slice(1).join("-"),
  NO: (v) => v.match(/^(?:NO)?(\d{9})(MVA)?$/)?.[1], DK: (v) => v.match(/^DK(\d{8})$/)?.[1], LV: (v) => v.match(/^LV(\d{11})$/)?.[1], CZ: (v) => v.match(/^CZ(\d{8})$/)?.[1],
};
const byOrg = new Map(S.filter((s) => s.cordisOrgId).map((s) => [String(s.cordisOrgId), s]));
const eu = new Map();
for (const [url, name] of [["https://cordis.europa.eu/data/cordis-HORIZONprojects-csv.zip", "cordis-horizon.zip"], ["https://cordis.europa.eu/data/cordis-h2020projects-csv.zip", "expand/h2020.zip"]]) {
  const buf = await readFile(await download(url, name, 60));
  const topics = new Map();
  for (const t of csv(zipText(buf, /^euroSciVoc\.csv$/), ";")) { const k = fromTopic(t.euroSciVocPath); if (k) topics.set(t.projectID, [...(topics.get(t.projectID) ?? []), k]); }
  for (const o of csv(zipText(buf, /^organization\.csv$/), ";")) {
    const s = byOrg.get(o.organisationID);
    if (!s) continue;
    const e = eu.get(s) ?? { votes: {}, n: 0 };
    const t = topics.get(o.projectID) ?? [];
    for (const k of t) e.votes[k] = (e.votes[k] ?? 0) + 1 / t.length;
    if (t.length) e.n++;
    if (o.vatNumber) e.vat = o.vatNumber.replace(/[^0-9A-Z]/gi, "").toUpperCase();
    if (o.organizationURL) e.url = o.organizationURL;
    eu.set(s, e);
  }
}
for (const [s, e] of eu) {
  if (e.vat) { s.vat = e.vat; fill(s, "businessId", VAT_ID[s.countryCode]?.(e.vat), "VAT number in CORDIS"); }
  if (e.url) fill(s, "website", site(e.url), "CORDIS");
  const top = Object.entries(e.votes).sort((a, b) => b[1] - a[1])[0];
  if (top && top[1] / e.n >= 0.4) topicOf.set(s, top[0]); // most of the company's projects point the same way
}

// ---------- registers ----------
const byId = (cc, norm = String) => new Map(S.filter((s) => s.countryCode === cc && s.businessId).map((s) => [norm(s.businessId), s]));
const vague = new Map();
const activity = (s, codes, from) => {
  const list = codes.filter(Boolean);
  if (!list.length) return;
  s.nace = String(list[0]).replace(/\s.*$/, "");
  const labels = list.map(fromCode).filter(Boolean), best = labels.find((l) => !VAGUE.has(l));
  if (best) fill(s, "industry", best, from); else if (labels[0]) vague.set(s, [labels[0], from]);
};
const step = async (name, fn) => { const t = Date.now(); try { await fn(); console.log(`  ${name} (${Math.round((Date.now() - t) / 1000)}s)`); } catch (err) { console.warn(`  ! ${name}: ${err.message}`); } };

await step("Companies House", async () => {
  const ids = byId("GB", ukNumber), names = new Map(), hits = new Map();
  for (const s of S) if (s.countryCode === "GB" && !s.businessId) for (const n of new Set([s.name, s.legalName].filter(Boolean).map(nameKey))) if (n.length >= 4) names.set(n, s);
  const take = (s, c) => {
    fill(s, "founded", yearOf(c[14]), "Companies House");
    activity(s, c.slice(26, 30).map((x) => x.match(/^\d{4,5}/)?.[0]?.padStart(5, "0")), "Companies House");
    if (c[19] === "DORMANT") s.dormant = true;
  };
  for await (const line of lines("unzip", ["-p", await FILES.uk()])) {
    const cut = line.indexOf('","'), s = ids.get(line.slice(cut + 3, cut + 11)), nm = s ? null : names.get(nameKey(line.slice(1, cut)));
    if (s) take(s, cells(line, ","));
    else if (nm) hits.set(nm, [...(hits.get(nm) ?? []), cells(line, ",")]);
  }
  // By name: one live company of that name, or the only one in the same town.
  for (const [s, l] of hits) {
    const town = (s.hqCity ?? "").toUpperCase().split(" ")[0], c = l.length === 1 ? l[0] : town && l.filter((x) => x[6].toUpperCase().includes(town)).length === 1 ? l.find((x) => x[6].toUpperCase().includes(town)) : null;
    if (!c || (s.founded && Math.abs(yearOf(c[14]) - s.founded) > 2)) continue;
    fill(s, "businessId", c[1], "Companies House (name match)");
    take(s, c);
  }
});
await step("Bolagsverket", async () => {
  const ids = byId("SE", (x) => x.replace(/\D/g, ""));
  for await (const line of lines("unzip", ["-p", await FILES.sweden()])) {
    const s = ids.get(line.slice(1, 11));
    if (s) fill(s, "founded", yearOf(cells(line, ";")[8]), "Bolagsverket");
  }
});
await step("Brønnøysund", async () => {
  const ids = byId("NO"); let h = null;
  for await (const line of lines("gunzip", ["-c", await FILES.norway()])) {
    if (!h) { h = Object.fromEntries(cells(line, ",").map((k, i) => [k, i])); continue; }
    const s = ids.get(line.slice(1, 10));
    if (!s) continue;
    const c = cells(line, ",");
    fill(s, "founded", yearOf(c[h.stiftelsesdato] || c[h.registreringsdatoenhetsregisteret]), "Brønnøysund");
    fill(s, "website", site(c[h.hjemmeside]), "Brønnøysund");
    if (+c[h.antallAnsatte] > 0) fill(s, "employees", +c[h.antallAnsatte], "Brønnøysund");
    activity(s, [c[h["naeringskode1.kode"]], c[h["naeringskode2.kode"]]], "Brønnøysund");
  }
});
await step("PRH / YTJ", async () => {
  const ids = byId("FI"), { objects } = await import("./finland/prh.mjs");
  for await (const text of objects(await FILES.finland())) {
    const s = ids.get(text.match(/"businessId":\{"value":"([^"]+)"/)?.[1]);
    if (!s) continue;
    const o = JSON.parse(text);
    fill(s, "founded", yearOf(o.businessId?.registrationDate ?? o.registrationDate), "PRH / YTJ");
    fill(s, "website", site(o.website?.url), "PRH / YTJ");
    activity(s, [o.mainBusinessLine?.type], "PRH / YTJ");
  }
});
await step("SIRENE", async () => {
  let known = {}; try { known = JSON.parse(await readFile(resolve(ROOT, "scripts/data/enrich/fr-register.json"), "utf8")); } catch { /* none */ }
  for (const s of S) if (s.countryCode === "FR" && known[s.id]?.id) fill(s, "businessId", known[s.id].id, "SIRENE (name match)");
  const ids = byId("FR"), facts = await sirene([...ids.keys()].filter((x) => /^\d{9}$/.test(x)), { fetchMissing: process.env.FILL_FETCH !== "0" });
  for (const [id, s] of ids) {
    const f = facts[id];
    if (!f || f.none) continue;
    fill(s, "founded", yearOf(f.created), "SIRENE");
    activity(s, [f.naf], "SIRENE");
  }
});

// Topics fill what the registers left empty; vague register labels come last.
for (const [s, t] of topicOf) fill(s, "industry", t, "CORDIS project topics");
for (const [s, [l, from]] of vague) fill(s, "industry", l, from);
for (const s of S) if (!s.founded && s.traction?.registered) fill(s, "founded", yearOf(s.traction.registered), s.tractionDetail?.register?.register ?? "Company register");

// ---------- same legal entity twice ----------
const groups = new Map(), gone = new Map();
for (const s of S) for (const k of new Set([s.businessId && `${s.countryCode}|${s.businessId}`, s.vat && `vat|${s.vat}`].filter(Boolean))) groups.set(k, [...(groups.get(k) ?? []), s]);
const rich = (s) => (s.via ? 0 : 100) + (s.tier !== "candidate" ? 50 : 0) + (s.rounds?.length ?? 0) * 5 + FIELDS.filter((k) => s[k]).length;
for (const l of groups.values()) {
  const live = l.filter((s) => !gone.has(s.id)).sort((a, b) => rich(b) - rich(a));
  for (const x of live.slice(1)) {
    const a = live[0], sites = a.website && x.website && registrable(a.website) === registrable(x.website);
    if (!(sites || sameName(a.name, x.name) || sameName(a.legalName ?? a.name, x.legalName ?? x.name))) continue;
    for (const k of ["legalName", "summary", "industry", "hqCity", "founded", "employees", "website", "wikidata", "wikipedia", "businessId", "cordisOrgId", "vat", "latestRound", "valuationUsdB"]) if (a[k] == null && x[k] != null) a[k] = x[k];
    const urls = new Set(a.sources.map((y) => y.url));
    a.sources.push(...x.sources.filter((y) => !urls.has(y.url)));
    for (const k of ["tags", "evidence", "founders"]) a[k] = [...new Set([...(a[k] ?? []), ...(x[k] ?? [])])];
    if (!a.rounds?.length) a.rounds = x.rounds ?? [];
    if (!a.investors?.length) a.investors = x.investors ?? [];
    if (x.tier !== "candidate") a.tier = x.tier;
    gone.set(x.id, a.id);
  }
}
data.startups = S.filter((s) => !gone.has(s.id));
data.count = data.startups.length;
if (process.env.FILL_DEBUG) console.log([...gone].slice(0, 25).join(" · "));

const pc = (n, d = S.length) => `${n} (${Math.round((100 * n) / d)}%)`;
console.table(Object.fromEntries(FIELDS.map((k) => [k, { before: pc(before[k]), after: pc(data.startups.filter((s) => s[k] != null && s[k] !== "").length, data.count) }])));
console.log(`✓ ${gone.size} duplicates merged · ${S.filter((s) => s.dormant).length} dormant · ${data.count} companies`);
if (!process.env.FILL_DRY) {
  await writeFile(OUT, JSON.stringify(data));
  // Signals and trend records follow a merged company to the record that was kept.
  if (gone.size) {
    const SIG = resolve(ROOT, "public/data/signals.json"), TR = resolve(ROOT, "public/data/trends.json");
    const sig = JSON.parse(await readFile(SIG, "utf8")), tr = JSON.parse(await readFile(TR, "utf8"));
    for (const x of sig.signals) if (x.startupIds?.some((id) => gone.has(id))) x.startupIds = [...new Set(x.startupIds.map((id) => gone.get(id) ?? id))];
    for (const [id, to] of gone) if (tr.byCompany[id]) { tr.byCompany[to] ??= tr.byCompany[id]; delete tr.byCompany[id]; }
    await writeFile(SIG, JSON.stringify(sig));
    await writeFile(TR, JSON.stringify(tr));
  }
}
