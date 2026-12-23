#!/usr/bin/env node
/**
 * Closed-company step: removes companies that an official register says are dissolved, bankrupt or in liquidation.
 *
 *   npm run closed                        check every register, then remove
 *   CLOSED_ONLY=uk,sweden npm run closed  check only these, then remove using every saved verdict
 *   CLOSED_APPLY=1 npm run closed         no checks: remove using the saved verdicts
 *   CLOSED_DRY=1                          report, change nothing in startups.json
 *
 * Verdicts are saved per register in scripts/data/closed/<register>.json, so a register that is down keeps its last answer.
 * Matching: by register number where we have one. By name only when every company of that name in the register is
 * closed, and then only with a second sign (same town, or the website is gone). Not closed: administration,
 * restructuring, strike-off proposals (these companies can still be trading), and mergers where the register says so.
 */
import { promises as dns } from "node:dns";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { nameKey, ROOT, registrable, sleep } from "./enrich/lib.mjs";
import { FILES, cells, download, lines, ukNumber } from "./lib/bulk.mjs";
import { sirene } from "./lib/sirene.mjs";
import { UA } from "./lib/util.mjs";

const OUT = resolve(ROOT, "public/data/startups.json");
const SAVED = resolve(ROOT, "scripts/data/closed");
const fold = (s) => (s ?? "").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
const sameTown = (a, b) => !!fold(a) && !!fold(b) && fold(a).split(/[ ,-]/)[0] === fold(b).split(/[ ,-]/)[0];

/** The full name without its legal form: "Bluebook" is not "Bluebook Technology AB". */
const FORM = /\b(AB|AS|ASA|OY|OYJ|LTD|LIMITED|PLC|LLP|DAC|SIA|OU|GMBH|MBH|UG|AG|KG|CO|SA|SAS|SARL|SRL|SPA|SL|SLU|BV|NV|SP|Z|O|KFT|ZRT|SRO|DOO|LDA|APS|AE|IKE)\b/g;
const strict = (n) => { const all = fold(n).replace(/\./g, "").replace(/Ü/g, "U").replace(/[^A-Z0-9]+/g, " ").trim(); return all.replace(FORM, "").replace(/ /g, "") || all; };

/** A number that was itself found by name (scripts/fill.mjs) proves no more than the name does. */
const sure = (s) => !!s.businessId && !/name match/.test(s.filled?.businessId ?? "");

/** Collects register rows for our companies, by number and by exact normalised name. */
function matcher(list, normId = (x) => String(x)) {
  const ids = new Map(), names = new Map(), rows = new Map();
  for (const s of list) {
    if (sure(s)) ids.set(normId(s.businessId), s);
    else for (const n of new Set([s.name, s.legalName].filter(Boolean).map(nameKey))) if (n.length >= 4) names.set(n, [...(names.get(n) ?? []), s]);
  }
  return {
    ids, hasId: (id) => ids.has(id), hasName: (n) => names.has(nameKey(n)),
    /** row: { id, name, dead: null | "dissolved" | "bankrupt" | "liquidation", date, town, url } */
    add(row) {
      const s = ids.get(row.id);
      if (s) rows.set(s.id, [...(rows.get(s.id) ?? []), { ...row, match: "id" }]);
      for (const t of names.get(nameKey(row.name)) ?? []) rows.set(t.id, [...(rows.get(t.id) ?? []), { ...row, match: "name" }]);
    },
    verdicts(register) {
      const out = {};
      for (const s of list) {
        const all = rows.get(s.id) ?? [];
        if (!all.length || all.some((r) => !r.dead)) continue; // a live company with this name or number
        const same = (x) => [s.name, s.legalName].some((n) => n && strict(n) === strict(x.name));
        const r = all.sort((a, b) => same(b) - same(a) || (b.date ?? "").localeCompare(a.date ?? ""))[0];
        out[s.id] = { name: s.name, state: r.dead, date: r.date || null, register, regId: r.id, regName: r.name, match: r.match, town: r.town ?? null, url: r.url };
      }
      return { out, seen: rows };
    },
  };
}
const only = (S, iso) => S.filter((s) => s.countryCode === iso);

const REGISTERS = {
  // The Companies House file lists live companies only, so one of our numbers missing from it has been dissolved.
  async uk(S) {
    const m = matcher(only(S, "GB"), ukNumber), file = await FILES.uk();
    const url = (id) => `https://find-and-update.company-information.service.gov.uk/company/${id}`;
    let n = 0;
    for await (const line of lines("unzip", ["-p", file])) {
      n++;
      const cut = line.indexOf('","'), id = line.slice(cut + 3, cut + 11), nm = line.slice(1, cut);
      if (cut < 0 || !(m.hasId(id) || m.hasName(nm))) continue;
      const c = cells(line, ",");
      m.add({ id, name: nm, dead: c[11] === "Liquidation" ? "liquidation" : null, town: c[6], url: url(id) });
    }
    if (n < 5e6) throw new Error(`file looks incomplete (${n} rows)`);
    const { out, seen } = m.verdicts("Companies House");
    for (const [id, s] of m.ids) if (!seen.has(s.id) && /^(\d{8}|SC\d{6}|NI\d{6}|OC\d{6})$/.test(id)) {
      out[s.id] = { name: s.name, state: "dissolved", date: null, register: "Companies House", regId: id, regName: s.legalName ?? s.name, match: "id", town: null, url: url(id) };
    }
    return out;
  },

  async sweden(S) {
    const m = matcher(only(S, "SE"), (x) => String(x).replace(/\D/g, ""));
    const file = await FILES.sweden();
    for await (const line of lines("unzip", ["-p", file])) {
      if (!line.includes('"AB-ORGFO"')) continue;
      const c = cells(line, ";"), id = c[0].split("$")[0], nm = c[3].split("$")[0];
      if (!(m.hasId(id) || m.hasName(nm))) continue;
      const why = c[6] || c[7];
      // KK bankruptcy, LI liquidation, FU merger (not counted as closed)
      const dead = /FUAV|FUOL|FUOT|\|FR-/.test(why) ? null : /KK/.test(why) ? "bankrupt" : c[5] ? "dissolved" : /\|LI-/.test(why) ? "liquidation" : null;
      m.add({ id, name: nm, dead, date: c[5] || why.match(/\d{4}-\d\d-\d\d/)?.[0], town: c[10]?.split("$")[2], url: `https://www.allabolag.se/${id}` });
    }
    return m.verdicts("Bolagsverket").out;
  },

  // Deleted companies are missing from the Norwegian file; the API confirms each one.
  async norway(S) {
    const list = only(S, "NO"), m = matcher(list);
    const file = await FILES.norway();
    const url = (id) => `https://virksomhet.brreg.no/nb/oppslag/enheter/${id}`;
    let h = null;
    for await (const line of lines("gunzip", ["-c", file])) {
      if (!h) { h = Object.fromEntries(cells(line, ",").map((k, i) => [k, i])); continue; }
      const id = line.slice(1, 10), nm = line.slice(13, line.indexOf('"', 13));
      if (!(m.hasId(id) || m.hasName(nm))) continue;
      const c = cells(line, ","), is = (k) => c[h[k]] === "true";
      m.add({ id, name: nm, dead: is("konkurs") ? "bankrupt" : is("underAvvikling") || is("underTvangsavviklingEllerTvangsopplosning") ? "liquidation" : null, date: c[h.konkursdato] || c[h.underAvviklingDato], town: c[h["forretningsadresse.poststed"]], url: url(id) });
    }
    const { out, seen } = m.verdicts("Brønnøysund");
    for (const [id, s] of m.ids) if (!seen.has(s.id)) {
      const r = await fetch(`https://data.brreg.no/enhetsregisteret/api/enheter/${id}`, { headers: { "User-Agent": UA } }).then((x) => x.json()).catch(() => null);
      if (r?.slettedato) out[s.id] = { name: s.name, state: "dissolved", date: r.slettedato, register: "Brønnøysund", regId: id, regName: r.navn, match: "id", town: null, url: url(id) };
      await sleep(150);
    }
    return out;
  },

  async finland(S) {
    const m = matcher(only(S, "FI"));
    const file = await FILES.finland();
    const { objects } = await import("./finland/prh.mjs");
    for await (const text of objects(file)) {
      if (!(text.includes('"type":"16"') || text.includes('"type":"17"'))) continue;
      const id = text.match(/"businessId":\{"value":"([^"]+)"/)?.[1];
      const nm = text.match(/"names":\[\{"name":"([^"]+)"/)?.[1] ?? "";
      if (!(m.hasId(id) || m.hasName(nm))) continue;
      const o = JSON.parse(text), now = (l) => (l ?? []).filter((x) => !x.endDate);
      const name = now(o.names).find((x) => x.type === "1")?.name ?? nm;
      const sit = now(o.companySituations), has = (t) => sit.find((x) => x.type === t);
      const dead = has("SULAU") ? null : has("KONK") ? "bankrupt" : has("SELTILA") || has("PURK") ? "liquidation" : o.endDate || has("LOPPU") || o.tradeRegisterStatus === "4" ? "dissolved" : null;
      const town = o.addresses?.[0]?.postOffices?.find((p) => p.languageCode === "1")?.city;
      m.add({ id, name, dead, date: o.endDate ?? sit[0]?.registrationDate, town, url: `https://tietopalvelu.ytj.fi/yritys/${id}` });
    }
    return m.verdicts("PRH / YTJ").out;
  },

  async ireland(S) {
    const m = matcher(only(S, "IE"));
    const file = await download("https://opendata.cro.ie/dataset/bf6f837d-0946-4c14-9a99-82cd6980c121/resource/3fef41bc-b8f4-4b10-8434-ce51c29b1bba/download/companies.csv.zip", "status/ie.csv.zip");
    for await (const line of lines("unzip", ["-p", file])) {
      const c = cells(line, ",");
      if (!m.hasName(c[1] ?? "")) continue;
      const st = c[3];
      const dead = /merg|conver|conv\.|SE Tr|Divis/i.test(st) ? null : /^Liquidation( \(UK\))?$/.test(st) ? "liquidation" : /^(Dissolved|Struck Off|Ceased|De-Reg)/.test(st) ? "dissolved" : null;
      m.add({ id: c[0], name: c[1], dead, date: c[12] || c[15], town: null, address: c.slice(8, 12).join(" "), url: `https://core.cro.ie/e-commerce/company/${c[0]}` });
    }
    return m.verdicts("CRO Ireland").out;
  },

  async latvia(S) {
    const m = matcher(only(S, "LV"));
    const file = await download("https://data.gov.lv/dati/dataset/4de9697f-850b-45ec-8bba-61fa09ce932f/resource/25e80bf3-f107-4ab4-89ef-251b5b9374e9/download/register.csv", "status/lv.csv");
    for await (const line of lines("cat", [file])) {
      const c = cells(line, ";"), nm = c[4] || c[6] || "";
      if (!(m.hasId(c[0]) || m.hasName(nm))) continue;
      m.add({ id: c[0], name: nm, dead: c[13] === "L" ? "dissolved" : null, date: c[12], town: c[14]?.split(",")[0], url: `https://info.ur.gov.lv/#/legal-entity/${c[0]}` });
    }
    return m.verdicts("Register of Enterprises Latvia").out;
  },

  // Status L = in liquidation, N = bankrupt. Deleted companies are not in the Estonian file.
  async estonia(S) {
    const m = matcher(only(S, "EE"));
    const file = await download("https://avaandmed.ariregister.rik.ee/sites/default/files/avaandmed/ettevotja_rekvisiidid__lihtandmed.csv.zip", "status/ee.csv.zip");
    for await (const line of lines("unzip", ["-p", file])) {
      const c = cells(line, ";");
      if (!m.hasName(c[0] ?? "")) continue;
      m.add({ id: c[1], name: c[0], dead: { L: "liquidation", N: "bankrupt", K: "dissolved" }[c[5]] ?? null, date: null, town: c[11]?.split(",").slice(-2)[0], url: `https://ariregister.rik.ee/eng/company/${c[1]}` });
    }
    return m.verdicts("e-Business Register Estonia").out;
  },

  // BODACC (official gazette): court liquidations, by SIREN. SIRENE: companies that have ceased.
  async france(S) {
    // Numbers from the source, or found earlier by the enrichment step (same name, and same town when ambiguous).
    let known = {}; try { known = JSON.parse(await readFile(resolve(ROOT, "scripts/data/enrich/fr-register.json"), "utf8")); } catch { /* none yet */ }
    const siren = (s) => String(s.businessId ?? known[s.id]?.id ?? "");
    const out = {}, by = new Map(only(S, "FR").filter((s) => /^\d{9}$/.test(siren(s))).map((s) => [siren(s), s]));
    const url = (id) => `https://annuaire-entreprises.data.gouv.fr/entreprise/${id}`;
    const acts = new Map(), ids = [...by.keys()];
    for (let i = 0; i < ids.length; i += 40) {
      for (let offset = 0; ; offset += 100) {
        const q = new URLSearchParams({ where: `familleavis="collective" and registre in (${ids.slice(i, i + 40).map((x) => `"${x}"`).join(",")})`, limit: "100", offset: String(offset), order_by: "dateparution", select: "registre,dateparution,jugement" });
        const r = await fetch(`https://bodacc-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/annonces-commerciales/records?${q}`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(30000) });
        if (!r.ok) throw new Error(`BODACC HTTP ${r.status}`);
        const d = await r.json();
        for (const a of d.results) for (const id of a.registre ?? []) if (by.has(id)) acts.set(id, [...(acts.get(id) ?? []), { date: a.dateparution, nature: JSON.parse(a.jugement ?? "{}").nature ?? "" }]);
        if (offset + 100 >= d.total_count) break;
      }
    }
    for (const [id, l] of acts) {
      const liq = l.filter((a) => /liquidation judiciaire|insuffisance d.actif/i.test(a.nature)).at(-1);
      const undone = liq && l.some((a) => a.date >= liq.date && /infirm|annul|extinction du passif|r[ée]tract|plan de (continuation|redressement)/i.test(a.nature));
      const s = by.get(id);
      if (liq && !undone) out[s.id] = { name: s.name, state: "bankrupt", date: liq.date, register: "BODACC", regId: id, regName: s.legalName ?? s.name, match: "id", town: null, url: url(id) };
    }
    for (const v of Object.values(out)) v.match = sure(by.get(v.regId)) ? "id" : "name";
    console.log(`  france: ${Object.keys(out).length} court liquidations; checking SIRENE`);
    const seen = await sirene(ids);
    for (const id of ids) { const s = by.get(id); if (seen[id]?.state === "C" && !out[s.id]) out[s.id] = { name: s.name, state: "dissolved", date: seen[id].date, register: "SIRENE", regId: id, regName: seen[id].name ?? s.legalName ?? s.name, match: sure(s) ? "id" : "name", town: null, url: url(id) }; }
    for (const v of Object.values(out)) v.regName = seen[v.regId]?.name ?? v.regName;
    return out;
  },

  // Everywhere without an open register: GLEIF legal-entity records marked inactive.
  async gleif(S) {
    const own = new Set(["GB", "FR", "SE", "NO", "FI", "IE", "LV", "EE"]), by = new Map();
    for (const s of S) if (!own.has(s.countryCode)) by.set(s.countryCode, [...(by.get(s.countryCode) ?? []), { ...s, businessId: null }]);
    const ms = new Map([...by].map(([k, l]) => [k, matcher(l)])), any = [...ms.values()];
    const meta = await (await fetch("https://goldencopy.gleif.org/api/v2/golden-copies/publishes/lei2/latest", { headers: { "User-Agent": UA } })).json();
    const file = await download(meta.data.full_file.csv.url, "status/gleif.zip", 20);
    let h = null;
    for await (const line of lines("unzip", ["-p", file])) {
      if (!h) { h = Object.fromEntries(cells(line, ",").map((k, i) => [k, i])); continue; }
      const nm = line.slice(24, line.indexOf('","', 24));
      if (!any.some((m) => m.hasName(nm))) continue;
      const c = cells(line, ","), m = ms.get(c[h["Entity.LegalAddress.Country"]]);
      if (!m) continue;
      const events = [1, 2, 3, 4, 5].map((i) => c[h[`Entity.LegalEntityEvents.LegalEntityEvent.${i}.LegalEntityEventType`]]).join(" ");
      const merged = /MERGER|ABSORPTION|ACQUISITION/.test(events) || c[h["Entity.SuccessorEntity.1.SuccessorLEI"]] || c[h["Entity.SuccessorEntity.1.SuccessorEntityName"]] || c[h["Entity.EntityExpirationReason"]] === "CORPORATE_ACTION";
      const dead = merged ? null : /BANKRUPTCY|INSOLVENCY/.test(events) ? "bankrupt" : /LIQUIDATION/.test(events) ? "liquidation" : c[h["Entity.EntityStatus"]] === "INACTIVE" ? "dissolved" : null;
      m.add({ id: c[0], name: nm, dead, date: c[h["Entity.EntityExpirationDate"]]?.slice(0, 10), town: c[h["Entity.HeadquartersAddress.City"]] || c[h["Entity.LegalAddress.City"]], url: `https://search.gleif.org/#/record/${c[0]}` });
    }
    return Object.assign({}, ...any.map((m) => m.verdicts("GLEIF").out));
  },
};

// ---------- run ----------
const data = JSON.parse(await readFile(OUT, "utf8"));
await mkdir(SAVED, { recursive: true });
if (!process.env.CLOSED_APPLY) {
  const pick = process.env.CLOSED_ONLY?.split(",");
  for (const [key, fn] of Object.entries(REGISTERS)) {
    if (pick && !pick.includes(key)) continue;
    const t = Date.now(), file = resolve(SAVED, `${key}.json`);
    try {
      const got = await fn(data.startups);
      // Companies removed earlier are no longer in the list we checked: keep their verdicts.
      let old = {}; try { old = JSON.parse(await readFile(file, "utf8")); } catch { /* first run */ }
      const here = new Set(data.startups.map((s) => s.id));
      for (const [id, v] of Object.entries(old)) if (!here.has(id)) got[id] ??= v;
      await writeFile(file, JSON.stringify(got, null, 1));
      console.log(`  ${key}: ${Object.keys(got).length} closed (${Math.round((Date.now() - t) / 1000)}s)`);
    } catch (err) { console.warn(`  ! ${key}: ${err.message}; keeping the last answer`); }
  }
}
if (process.env.CLOSED_CHECK_ONLY) process.exit(0);

const verdicts = {};
for (const f of (await readdir(SAVED)).filter((x) => x.endsWith(".json"))) Object.assign(verdicts, JSON.parse(await readFile(resolve(SAVED, f), "utf8")));
const siteGone = async (s) => {
  const d = registrable(s.website);
  if (!d) return false;
  for (const host of [d, `www.${d}`]) { try { await dns.lookup(host); return false; } catch (e) { if (e.code !== "ENOTFOUND") return false; } }
  return true;
};
const removed = [], kept = [];
for (const s of data.startups) {
  const v = verdicts[s.id];
  if (!v || v.name !== s.name || v.regId && s.businessId && v.match === "id" && v.regId.replace(/\D/g, "").replace(/^0+/, "") !== String(s.businessId).replace(/\D/g, "").replace(/^0+/, "")) continue;
  // Money raised after the closing date means the business carried on in another legal entity.
  const lastRound = [s.latestRound?.date, ...(s.rounds ?? []).map((r) => r.date)].filter(Boolean).sort().at(-1);
  const recent = new Date(Date.now() - 540 * 864e5).toISOString().slice(0, 10);
  let why = null;
  if (lastRound && lastRound > (v.date ?? recent)) why = `raised money ${lastRound}`;
  else if (s.valuationUsdB && v.state !== "bankrupt") why = "has a valuation";
  // Dissolved without insolvency but still on an investor's portfolio page: often moved to a parent abroad.
  else if (v.state === "dissolved" && s.evidence?.some((e) => e.startsWith("Portfolio of "))) why = "still in a portfolio";
  else if (v.match === "name") {
    if (v.date && s.founded && +v.date.slice(0, 4) < s.founded) why = "closed before this company was founded";
    else if (![s.name, s.legalName].some((n) => n && strict(n) === strict(v.regName))) why = "name differs";
    // GLEIF "inactive" gives no reason (it can be a merger), so a working website outweighs it.
    else if (v.register === "GLEIF" && v.state === "dissolved" && s.website && !(await siteGone(s))) why = "website still up";
    else if (!(sameTown(v.town, s.hqCity) || await siteGone(s))) why = "name only, no second sign";
  }
  (why ? kept : removed).push({ ...v, id: s.id, cc: s.countryCode, why });
}
const tally = (l, k) => l.reduce((a, x) => ((a[x[k]] = (a[x[k]] ?? 0) + 1), a), {});
console.log("  removed by register", tally(removed, "register"), "\n  by state", tally(removed, "state"), "\n  kept despite a match", kept.length);
if (process.env.CLOSED_REPORT) await writeFile(process.env.CLOSED_REPORT, JSON.stringify({ removed, kept }, null, 1));
if (!process.env.CLOSED_DRY) {
  const gone = new Set(removed.map((r) => r.id)), before = data.startups.length;
  data.startups = data.startups.filter((s) => !gone.has(s.id));
  data.count = data.startups.length;
  await writeFile(OUT, JSON.stringify(data));
  // Signals and trend data stay, without the link to a removed company.
  const SIG = resolve(ROOT, "public/data/signals.json"), TR = resolve(ROOT, "public/data/trends.json");
  const sig = JSON.parse(await readFile(SIG, "utf8")), tr = JSON.parse(await readFile(TR, "utf8"));
  const here = new Set(data.startups.map((s) => s.id));
  for (const x of sig.signals) if (x.startupIds?.some((id) => !here.has(id))) x.startupIds = x.startupIds.filter((id) => here.has(id));
  for (const id of Object.keys(tr.byCompany)) if (!here.has(id)) delete tr.byCompany[id];
  await writeFile(SIG, JSON.stringify(sig));
  await writeFile(TR, JSON.stringify(tr));
  console.log(`✓ ${before} → ${data.count} companies`);
}
