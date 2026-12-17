// More national registers, all keyless:
//  - Norway: Brønnøysund Enhetsregisteret (org. number, founding date, employees, NACE, status).
//  - Finland: PRH / YTJ open data v3 (business ID, registration, main business line, status).
//  - Czechia: ARES (IČO, founding date, legal form, status).
//  - Estonia: e-Business Register open-data bulk file (registry code, registration date, status).
//  - Everywhere else (and as a fallback): GLEIF LEI records (LEI, legal name, registration authority id, status).
// Matching is strict: an exact normalised name (or a known register id), and the same city when several share a name.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { cache, get, nameKey, pool, ROOT, sleep } from "./lib.mjs";
import { UA } from "../lib/util.mjs";

const fold = (s) => (s ?? "").toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const sameTown = (a, b) => a && b && fold(a).split(/[ ,-]/)[0] === fold(b).split(/[ ,-]/)[0];
const idFromSources = (s, re) => { for (const x of s.sources ?? []) { const m = (x.url ?? "").match(re); if (m) return m[1]; } return null; };
const pick = (s, list, nameOf, townOf) => {
  const keys = new Set([s.name, s.legalName].filter(Boolean).map(nameKey).filter((k) => k.length >= 3));
  const exact = list.filter((x) => [].concat(nameOf(x)).some((n) => keys.has(nameKey(n ?? ""))));
  return exact.length === 1 ? exact[0] : exact.find((x) => sameTown(townOf(x), s.hqCity)) ?? null;
};

export async function norway(startups) {
  const c = await cache("no-register");
  const list = startups.filter((s) => s.countryCode === "NO" && !c.fresh(s.id, 60));
  console.log(`  ${list.length} Norwegian companies to look up`);
  await pool(list, 4, async (s) => {
    const org = idFromSources(s, /(?:brreg\.no|proff\.no)\D*(\d{9})/);
    const r = org ? await get(`https://data.brreg.no/enhetsregisteret/api/enheter/${org}`)
      : await get(`https://data.brreg.no/enhetsregisteret/api/enheter?navn=${encodeURIComponent((s.legalName ?? s.name).slice(0, 80))}&size=20`);
    if (!r?.body) return c.set(s.id, { none: true });
    const best = org ? r.body : pick(s, r.body._embedded?.enheter ?? [], (x) => x.navn, (x) => x.forretningsadresse?.poststed);
    if (!best?.organisasjonsnummer) return c.set(s.id, { none: true });
    await c.set(s.id, {
      register: "Brønnøysund", id: best.organisasjonsnummer, url: `https://virksomhet.brreg.no/oppslag/enheter/${best.organisasjonsnummer}`,
      legalName: best.navn, created: best.stiftelsesdato ?? best.registreringsdatoEnhetsregisteret ?? null,
      status: best.konkurs ? "bankrupt" : best.underAvvikling ? "dissolving" : best.slettedato ? "deleted" : "active",
      activity: best.naeringskode1?.beskrivelse ?? null, headcount: best.harRegistrertAntallAnsatte ? String(best.antallAnsatte) : null,
      town: best.forretningsadresse?.poststed ?? null, category: best.organisasjonsform?.beskrivelse ?? null,
    });
  }, "norway");
  await c.save();
  return new Map(Object.entries(c.data).filter(([, v]) => !v.none));
}

export async function finland(startups) {
  const c = await cache("fi-register");
  const list = startups.filter((s) => s.countryCode === "FI" && !c.fresh(s.id, 60));
  console.log(`  ${list.length} Finnish companies to look up`);
  await pool(list, 3, async (s) => {
    const y = idFromSources(s, /ytj\.fi\/(?:yritys\/)?(\d{7}-\d)/);
    const r = await get(y ? `https://avoindata.prh.fi/opendata-ytj-api/v3/companies?businessId=${y}`
      : `https://avoindata.prh.fi/opendata-ytj-api/v3/companies?name=${encodeURIComponent((s.legalName ?? s.name).slice(0, 80))}`);
    const cos = r?.body?.companies ?? [];
    const best = y ? cos[0] : pick(s, cos, (x) => (x.names ?? []).map((n) => n.name), (x) => x.addresses?.[0]?.postOffices?.[0]?.city);
    if (!best) return c.set(s.id, { none: true });
    const name = (best.names ?? []).find((n) => n.type === "1" && !n.endDate)?.name ?? best.names?.[0]?.name;
    const line = best.mainBusinessLine?.descriptions?.find((d) => d.languageCode === "3")?.description ?? null;
    await c.set(s.id, {
      register: "PRH / YTJ", id: best.businessId?.value, url: `https://tietopalvelu.ytj.fi/yritys/${best.businessId?.value}`,
      legalName: name, created: best.registrationDate ?? best.businessId?.registrationDate ?? null,
      status: best.endDate ? "ended" : best.status === "2" || !best.status ? "active" : `status ${best.status}`,
      activity: line, town: best.addresses?.[0]?.postOffices?.find((p) => p.languageCode === "1")?.city ?? null,
    });
    await sleep(200);
  }, "finland");
  await c.save();
  return new Map(Object.entries(c.data).filter(([, v]) => !v.none));
}

export async function czechia(startups) {
  const c = await cache("cz-register");
  const list = startups.filter((s) => s.countryCode === "CZ" && !c.fresh(s.id, 60));
  console.log(`  ${list.length} Czech companies to look up`);
  await pool(list, 2, async (s) => {
    const r = await fetch("https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty/vyhledat", {
      method: "POST", headers: { "User-Agent": UA, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ obchodniJmeno: (s.legalName ?? s.name).slice(0, 80), pocet: 20 }), signal: AbortSignal.timeout(20000),
    }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
    const best = pick(s, r?.ekonomickeSubjekty ?? [], (x) => x.obchodniJmeno?.replace(/,?\s*(s\.r\.o\.|a\.s\.|spol\. s r\.o\.)$/i, ""), (x) => x.sidlo?.nazevObce);
    if (!best) return c.set(s.id, { none: true });
    await c.set(s.id, {
      register: "ARES", id: best.ico, url: `https://ares.gov.cz/ekonomicke-subjekty?ico=${best.ico}`,
      legalName: best.obchodniJmeno, created: best.datumVzniku ?? null, status: best.datumZaniku ? "ended" : "active",
      town: best.sidlo?.nazevObce ?? null,
    });
    await sleep(300);
  }, "czechia");
  await c.save();
  return new Map(Object.entries(c.data).filter(([, v]) => !v.none));
}

export async function estonia(startups) {
  const ee = startups.filter((s) => s.countryCode === "EE");
  const dir = resolve(ROOT, ".scrape-cache/ee-register");
  const file = resolve(dir, "ettevotja_rekvisiidid.csv.zip");
  await mkdir(dir, { recursive: true });
  if (!existsSync(file) || Date.now() - (await stat(file)).mtimeMs > 30 * 864e5) {
    const code = await new Promise((ok) => spawn("curl", ["-sfL", "-A", UA, "-o", file,
      "https://avaandmed.ariregister.rik.ee/sites/default/files/avaandmed/ettevotja_rekvisiidid__lihtandmed.csv.zip"], { stdio: "inherit" }).on("close", ok));
    if (code !== 0) throw new Error("download failed");
  }
  const want = new Map();
  for (const s of ee) for (const n of [s.name, s.legalName].filter(Boolean)) { const k = nameKey(n); if (k.length >= 3) want.set(k, [...(want.get(k) ?? []), s]); }
  const rl = createInterface({ input: spawn("unzip", ["-p", file]).stdout, crlfDelay: Infinity });
  let head = null; const cands = new Map();
  for await (const line of rl) {
    const cols = line.split(";").map((x) => x.replace(/^"|"$/g, ""));
    if (!head) { head = cols; continue; }
    const rec = Object.fromEntries(head.map((h, i) => [h, cols[i]]));
    const k = nameKey(rec.nimi ?? "");
    if (!want.has(k)) continue;
    for (const s of want.get(k)) cands.set(s.id, [...(cands.get(s.id) ?? []), rec]);
  }
  const out = new Map();
  for (const s of ee) {
    const list = cands.get(s.id) ?? [];
    const best = list.length === 1 ? list[0] : list.find((r) => sameTown(r.asukoht_ettevotja_aadressis ?? r.asukoha_ehak_tekstina, s.hqCity));
    if (!best) continue;
    const d = best.ettevotja_esmakande_kpv ?? "";
    out.set(s.id, {
      register: "e-Business Register", id: best.ariregistri_kood, url: `https://ariregister.rik.ee/eng/company/${best.ariregistri_kood}`,
      legalName: best.nimi, created: /^\d{2}\.\d{2}\.\d{4}$/.test(d) ? d.split(".").reverse().join("-") : d || null,
      status: (best.ettevotja_staatus_tekstina ?? best.ettevotja_staatus ?? "").toLowerCase() || null, category: best.ettevotja_oiguslik_vorm ?? null,
    });
  }
  console.log(`  matched ${out.size}/${ee.length} Estonian companies`);
  return out;
}

// Countries already covered by a national register above (or in registers.mjs).
const NATIONAL = new Set(["GB", "FR", "NO", "FI", "CZ", "EE"]);
export async function gleif(startups) {
  const c = await cache("gleif");
  const list = startups.filter((s) => !NATIONAL.has(s.countryCode) && s.countryCode && !c.fresh(s.id, 90));
  console.log(`  ${list.length} companies to look up in GLEIF`);
  await pool(list, 3, async (s) => {
    const q = (s.legalName ?? s.name).slice(0, 80);
    const r = await get(`https://api.gleif.org/api/v1/lei-records?filter%5Bfulltext%5D=${encodeURIComponent(q)}&filter%5Bentity.legalAddress.country%5D=${s.countryCode}&page%5Bsize%5D=20`);
    const recs = (r?.body?.data ?? []).map((x) => x.attributes);
    const best = pick(s, recs, (x) => [x.entity?.legalName?.name, ...(x.entity?.otherNames ?? []).map((o) => o.name)], (x) => x.entity?.headquartersAddress?.city ?? x.entity?.legalAddress?.city);
    if (!best) return c.set(s.id, { none: true });
    const e = best.entity;
    await c.set(s.id, {
      register: `GLEIF${e.registeredAt?.id ? ` · ${e.registeredAt.id}` : ""}`, id: e.registeredAs ?? best.lei, lei: best.lei,
      url: `https://search.gleif.org/#/record/${best.lei}`, legalName: e.legalName?.name, created: e.creationDate?.slice(0, 10) ?? null,
      status: (e.status ?? "").toLowerCase() || null, category: e.legalForm?.other ?? e.legalForm?.id ?? null,
      town: e.headquartersAddress?.city ?? e.legalAddress?.city ?? null,
    });
    await sleep(250);
  }, "gleif");
  await c.save();
  return new Map(Object.entries(c.data).filter(([, v]) => !v.none));
}
