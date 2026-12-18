#!/usr/bin/env node
/**
 * Trend datasets (keyless), linked to companies in public/data/startups.json:
 *   ted      EU public contract awards (TED API v3), defence/security, R&D, IT and software, instruments; winners matched by name + country
 *   trials   clinical studies (ClinicalTrials.gov v2) sponsored by health / bio companies
 *   hf       Hugging Face organisations: models, downloads, likes
 *   sats     satellites (CelesTrak SATCAT) whose object names carry a space company's name
 * Output: public/data/trends.json  { at, byCompany: { id: { ted?, trials?, hf?, sats? } }, counts }
 * Caches: scripts/data/trends/*.json (rerun is incremental).
 *
 *   TRENDS_ONLY=ted,sats node scripts/trends.mjs
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { ROOT, cache, get, nameKey, pool, sleep } from "./enrich/lib.mjs";
import { UA } from "./lib/util.mjs";

const DIR = resolve(ROOT, "scripts/data/trends");
const OUT = resolve(ROOT, "public/data/trends.json");
const only = process.env.TRENDS_ONLY?.split(",").map((s) => s.trim());
await mkdir(DIR, { recursive: true });
const { startups } = JSON.parse(await readFile(resolve(ROOT, "public/data/startups.json"), "utf8"));
const readJson = async (f, d) => { try { return JSON.parse(await readFile(f, "utf8")); } catch { return d; } };

// ISO 3166 alpha-3 (TED) → alpha-2 (our data)
const A3 = { AUT: "AT", BEL: "BE", BGR: "BG", HRV: "HR", CYP: "CY", CZE: "CZ", DNK: "DK", EST: "EE", FIN: "FI", FRA: "FR", DEU: "DE", GRC: "GR", HUN: "HU", IRL: "IE", ITA: "IT", LVA: "LV", LTU: "LT", LUX: "LU", MLT: "MT", NLD: "NL", POL: "PL", PRT: "PT", ROU: "RO", SVK: "SK", SVN: "SI", ESP: "ES", SWE: "SE", NOR: "NO", ISL: "IS", CHE: "CH", GBR: "GB", LIE: "LI", UKR: "UA", SRB: "RS", MKD: "MK", MNE: "ME", ALB: "AL", BIH: "BA", MDA: "MD", TUR: "TR", GEO: "GE" };
const first = (o) => (o && typeof o === "object" ? (o.eng ?? Object.values(o)[0]) : o);

// Company name index (normalised names ≥ 4 chars, both trading and legal names).
const byKey = new Map();
for (const s of startups) for (const n of [s.name, s.legalName].filter(Boolean)) {
  const k = nameKey(n);
  if (k.length >= 4) byKey.set(k, [...(byKey.get(k) ?? []), s]);
}

// ---------------- TED ----------------
const CPV = { "35000000": "Defence & security", "73000000": "R&D services", "72000000": "IT services", "48000000": "Software", "38000000": "Lab & optical instruments" };
async function ted() {
  const notices = await readJson(resolve(DIR, "ted-notices.json"), {});
  const done = await readJson(resolve(DIR, "ted-windows.json"), {});
  const months = [];
  for (let y = 2023; y <= new Date().getFullYear(); y++) for (let m = 1; m <= 12; m++) {
    const from = `${y}${String(m).padStart(2, "0")}01`;
    if (from > new Date().toISOString().slice(0, 10).replace(/-/g, "")) break;
    const to = m === 12 ? `${y + 1}0101` : `${y}${String(m + 1).padStart(2, "0")}01`;
    months.push([from, to]);
  }
  const thisMonth = months.at(-1)[0];
  for (const [cpv, label] of Object.entries(CPV)) for (const [from, to] of months) {
    const key = `${cpv}:${from}`;
    if (done[key] && from !== thisMonth) continue;
    let page = 1, got = 0;
    for (;;) {
      const r = await fetch("https://api.ted.europa.eu/v3/notices/search", {
        method: "POST", headers: { "User-Agent": UA, "Content-Type": "application/json" }, signal: AbortSignal.timeout(60000),
        body: JSON.stringify({
          query: `classification-cpv IN (${cpv}) AND notice-type IN (can-standard can-social can-desg can-tran) AND publication-date>=${from} AND publication-date<${to}`,
          fields: ["publication-number", "notice-title", "buyer-name", "buyer-country", "buyer-city", "winner-name", "winner-country", "total-value", "total-value-cur", "publication-date", "classification-cpv"],
          limit: 250, page,
        }),
      }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
      if (!r?.notices) { await sleep(5000); if (++got > 3) break; continue; }
      for (const n of r.notices) {
        const winners = [...new Set(first(n["winner-name"]) ?? [])];
        if (!winners.length) continue;
        notices[n["publication-number"]] = {
          id: n["publication-number"], title: first(n["notice-title"]) ?? null, buyer: (first(n["buyer-name"]) ?? [])[0] ?? null,
          buyerCountry: A3[n["buyer-country"]?.[0]] ?? n["buyer-country"]?.[0] ?? null, buyerCity: (first(n["buyer-city"]) ?? [])[0] ?? null,
          winners, winnerCountries: (n["winner-country"] ?? []).map((c) => A3[c] ?? c), value: n["total-value"] ?? null, cur: n["total-value-cur"] ?? null,
          date: (n["publication-date"] ?? "").slice(0, 10), area: label,
        };
      }
      if (r.notices.length < 250 || page * 250 >= 15000) break;
      page++;
      await sleep(400);
    }
    done[key] = true;
    await writeFile(resolve(DIR, "ted-notices.json"), JSON.stringify(notices));
    await writeFile(resolve(DIR, "ted-windows.json"), JSON.stringify(done));
    console.log(`  ted ${label} ${from}: ${Object.keys(notices).length} award notices so far`);
  }
  // Link: winner name equals a company name (normalised) and a winner country matches the company's country.
  const out = new Map();
  for (const n of Object.values(notices)) for (const w of n.winners) {
    const wk = nameKey(w);
    // Short single-word names ("Cyber", "Init", "Specs") collide with unrelated contractors; require ≥ 6 characters.
    if (wk.length < 6) continue;
    for (const s of byKey.get(wk) ?? []) {
      if (n.winnerCountries.length && !n.winnerCountries.includes(s.countryCode)) continue;
      const l = out.get(s.id) ?? [];
      if (!l.some((x) => x.id === n.id)) l.push({ id: n.id, title: n.title, buyer: n.buyer, buyerCountry: n.buyerCountry, buyerCity: n.buyerCity, value: n.value, cur: n.cur, date: n.date, area: n.area,
        url: `https://ted.europa.eu/en/notice/-/detail/${n.id}` });
      out.set(s.id, l);
    }
  }
  console.log(`  ted: ${Object.keys(notices).length} award notices, ${out.size} companies linked`);
  return out;
}

// ---------------- Clinical trials ----------------
const HEALTH = /bio|pharm|health|medic|clinic|therap|drug|diagnos|genom|life science|medtech|oncolog|vaccin|neuro|cardio/i;
async function trials() {
  const c = await cache("trials");
  const list = startups.filter((s) => HEALTH.test([s.industry, ...(s.tags ?? []), s.summary].join(" ")) && !c.fresh(s.id, 30));
  console.log(`  ${list.length} health / bio companies to look up`);
  await pool(list, 4, async (s) => {
    const q = (s.legalName ?? s.name).slice(0, 80);
    const r = await get(`https://clinicaltrials.gov/api/v2/studies?query.spons=${encodeURIComponent(q)}&pageSize=100&fields=NCTId,BriefTitle,LeadSponsorName,LeadSponsorClass,Phase,OverallStatus,StartDate,Condition,LocationCity,LocationCountry,LocationGeoPoint`);
    const keys = new Set([s.name, s.legalName].filter(Boolean).map(nameKey));
    const studies = (r?.body?.studies ?? []).map((x) => x.protocolSection).filter((p) => keys.has(nameKey(p?.sponsorCollaboratorsModule?.leadSponsor?.name ?? "")));
    if (!studies.length) return c.set(s.id, { none: true });
    await c.set(s.id, { studies: studies.map((p) => ({
      id: p.identificationModule.nctId, title: p.identificationModule.briefTitle, phase: (p.designModule?.phases ?? []).join("/") || null,
      status: p.statusModule?.overallStatus ?? null, start: p.statusModule?.startDateStruct?.date ?? null, conditions: (p.conditionsModule?.conditions ?? []).slice(0, 4),
      sites: (p.contactsLocationsModule?.locations ?? []).filter((l) => l.geoPoint).slice(0, 40).map((l) => ({ city: l.city, country: l.country, lat: l.geoPoint.lat, lon: l.geoPoint.lon })),
      url: `https://clinicaltrials.gov/study/${p.identificationModule.nctId}`,
    })) });
    await sleep(150);
  }, "trials");
  await c.save();
  return new Map(Object.entries(c.data).filter(([, v]) => !v.none).map(([k, v]) => [k, v.studies]));
}

// ---------------- Hugging Face ----------------
const slugs = (s) => {
  const base = (s.name ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
  const out = new Set([base.replace(/[^a-z0-9]/g, ""), base.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""), base.replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "")]);
  const dom = (s.website ?? "").replace(/^https?:\/\/(www\.)?/, "").split(/[./]/)[0]?.toLowerCase();
  if (dom && dom.length >= 3) { out.add(dom); out.add(`${dom}ai`); }
  return [...out].filter((x) => x.length >= 3);
};
async function hf() {
  const c = await cache("hf");
  // Companies with any data or an AI / software angle; every slug guess is verified against the org's display name or website.
  const AI = /\bai\b|artificial|machine learning|\bml\b|llm|model|data|software|robot|vision|speech|language|agent/i;
  const list = startups.filter((s) => (s.traction || s.latestRound || s.valuationUsdB || AI.test([s.industry, ...(s.tags ?? []), s.summary].join(" "))) && !c.fresh(s.id, 30));
  console.log(`  ${list.length} companies to look up on Hugging Face`);
  await pool(list, 4, async (s) => {
    const keys = new Set([s.name, s.legalName].filter(Boolean).map(nameKey));
    const dom = (s.website ?? "").replace(/^https?:\/\/(www\.)?/, "").split("/")[0].toLowerCase();
    for (const slug of slugs(s)) {
      const r = await get(`https://huggingface.co/api/organizations/${slug}/overview`, { tries: 2 });
      const o = r?.body;
      if (!o?.name) continue;
      const nameOk = keys.has(nameKey(o.fullname ?? "")) || keys.has(nameKey(o.name));
      if (!nameOk) continue;
      const models = await get(`https://huggingface.co/api/models?author=${o.name}&sort=downloads&direction=-1&limit=100`);
      const ms = Array.isArray(models?.body) ? models.body : [];
      return c.set(s.id, { org: o.name, fullname: o.fullname, verified: !!o.isVerified, models: o.numModels ?? ms.length, datasets: o.numDatasets ?? null, spaces: o.numSpaces ?? null,
        followers: o.numFollowers ?? null, downloads: ms.reduce((a, m) => a + (m.downloads ?? 0), 0), likes: ms.reduce((a, m) => a + (m.likes ?? 0), 0),
        top: ms.slice(0, 5).map((m) => ({ id: m.id, downloads: m.downloads ?? 0, likes: m.likes ?? 0 })), url: `https://huggingface.co/${o.name}`, domainHint: dom || null });
    }
    await c.set(s.id, { none: true });
  }, "hf");
  await c.save();
  return new Map(Object.entries(c.data).filter(([, v]) => !v.none).map(([k, { at: _a, ...v }]) => [k, v]));
}

// ---------------- Satellites ----------------
async function sats() {
  const r = await fetch("https://celestrak.org/pub/satcat.csv", { headers: { "User-Agent": UA } });
  if (!r.ok) throw new Error(`SATCAT ${r.status}`);
  const [head, ...rows] = (await r.text()).trim().split("\n").map((l) => l.split(","));
  const k = Object.fromEntries(head.map((h, i) => [h, i]));
  const SPACE = /space|satellit|orbit|earth observation|aerospace|launch|rocket|\bsar\b|geospatial|in-space/i;
  const space = startups.filter((s) => SPACE.test([s.industry, ...(s.tags ?? []), s.summary].join(" ")));
  const want = new Map();
  for (const s of space) for (const n of [s.name, s.legalName].filter(Boolean)) { const key = nameKey(n); if (key.length >= 4) want.set(key, s); }
  // SATCAT owner codes for European countries.
  const OWNER = { FI: ["FIN"], DE: ["GER"], FR: ["FR"], GB: ["UK"], IT: ["IT"], ES: ["SPN"], NL: ["NETH"], BE: ["BEL"], DK: ["DEN"], SE: ["SWED"], NO: ["NOR"], PL: ["POL"], PT: ["POR"],
    LU: ["LUXE"], CH: ["SWTZ"], AT: ["ASRA"], BG: ["BUL"], CZ: ["CZE"], EE: ["EST"], LT: ["LTU"], LV: ["LATV"], GR: ["GREC"], HU: ["HUN"], IE: ["IRL"], SI: ["SVN"], SK: ["SVK"],
    RO: ["ROM"], UA: ["UKR"], TR: ["TURK"], IS: ["ICE"], HR: ["HRV"], CY: ["CYP"], MT: ["MALT"] };
  const out = new Map();
  for (const x of rows) {
    if (x[k.OBJECT_TYPE] !== "PAY") continue;
    const name = x[k.OBJECT_NAME] ?? "";
    // Leading word(s) of the object name, e.g. "ICEYE-X27" → "iceye", "KUVA SPACE 1" → "kuvaspace".
    const words = name.split(/[\s\-_/()]+/).filter(Boolean);
    const cands = [words[0], words.slice(0, 2).join(""), words.slice(0, 3).join("")].map((w) => nameKey(w ?? "").replace(/\d+$/, ""));
    const s = cands.map((c) => want.get(c)).find(Boolean);
    if (!s) continue;
    // Only objects launched after the company was founded (or since 2012 when unknown).
    const launched = x[k.LAUNCH_DATE] || "";
    if (launched < `${Math.max(s.founded ?? 2012, 1990)}`) continue;
    x.owner = x[k.OWNER];
    const l = out.get(s.id) ?? [];
    l.push({ name, norad: x[k.NORAD_CAT_ID], launched: x[k.LAUNCH_DATE] || null, decayed: x[k.DECAY_DATE] || null, status: x[k.OPS_STATUS_CODE] || null, orbit: x[k.ORBIT_TYPE] || null,
      apogee: Number(x[k.APOGEE]) || null, owner: x.owner, url: `https://celestrak.org/satcat/table-satcat.php?CATNR=${x[k.NORAD_CAT_ID]}` });
    out.set(s.id, l);
  }
  // Keep a company only if at least one of its satellites is registered to its own country.
  for (const [id, l] of out) { const s = startups.find((x) => x.id === id); if (!l.some((o) => (OWNER[s.countryCode] ?? []).includes(o.owner))) out.delete(id); }
  console.log(`  sats: ${space.length} space companies, ${out.size} with satellites, ${[...out.values()].reduce((a, l) => a + l.length, 0)} objects`);
  return out;
}

const STEPS = { ted, trials, hf, sats };
const prev = await readJson(OUT, { byCompany: {} });
const results = {};
for (const [name, fn] of Object.entries(STEPS)) {
  const file = resolve(DIR, `${name}.result.json`);
  if (only && !only.includes(name)) { results[name] = new Map(Object.entries(await readJson(file, {}))); continue; }
  console.log(`› ${name}`);
  try { results[name] = await fn(); await writeFile(file, JSON.stringify(Object.fromEntries(results[name]))); }
  catch (e) { console.warn(`  ! ${name} failed: ${e.message}; keeping previous results`); results[name] = new Map(Object.entries(await readJson(file, {}))); }
}
const byCompany = {};
for (const [name, m] of Object.entries(results)) for (const [id, v] of m) (byCompany[id] ??= {})[name] = v;
const counts = Object.fromEntries(Object.entries(results).map(([k, m]) => [k, m.size]));
await writeFile(OUT, JSON.stringify({ at: new Date().toISOString(), counts, byCompany }));
console.log(`✓ trends.json: ${Object.keys(byCompany).length} companies linked`, counts, prev.counts ? `(was ${JSON.stringify(prev.counts)})` : "");
