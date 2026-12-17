#!/usr/bin/env node
/**
 * Physical-world layers, keyless:
 *   public/data/places.json   OpenStreetMap (Overpass), one query per European country, cached per country:
 *                             webcams, universities, research institutes, coworking spaces, incubators and
 *                             science parks, data centres, cable landing stations, battery / hydrogen /
 *                             semiconductor works, power plants, ports, airports, main rail stations,
 *                             plus tech-event venues (geocoded with Nominatim).
 *   public/data/regions.json  Eurostat by NUTS 2 region: GDP per inhabitant (PPS), R&D spend (% GDP),
 *                             high-tech employment (% of employment); boundaries from GISCO.
 *
 *   npm run places              all countries (cached ones are skipped for 30 days)
 *   npm run places -- FI SE     selected countries
 *   PLACES_ONLY=regions npm run places
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { COUNTRIES, pickCountries } from "./countries.mjs";
import { sleep } from "./lib/util.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = resolve(ROOT, "scripts/data/places");
const UA = "european-startup-map/1.0 (open-data research; github.com/therealnicolasnoel/altas)";
const SERVERS = (process.env.OVERPASS_URL ?? "https://overpass-api.de/api/interpreter").split(",");
const only = process.env.PLACES_ONLY?.split(",");

// category → Overpass selectors (run inside the country area `.a`)
const CATS = {
  webcam: ['nwr["contact:webcam"](area.a)', 'nwr["webcam"](area.a)', 'nwr["surveillance:type"="webcam"](area.a)'],
  university: ['nwr["amenity"="university"]["name"](area.a)'],
  research: ['nwr["research_institute"](area.a)', 'nwr["amenity"="research_institute"](area.a)', 'nwr["office"="research"]["name"](area.a)'],
  coworking: ['nwr["amenity"="coworking_space"](area.a)', 'nwr["office"="coworking"](area.a)'],
  incubator: ['nwr["office"]["name"~"incubat|accelerat|startup ?hub|innovation ?hub|venture ?lab",i](area.a)',
    'nwr["landuse"]["name"~"science ?park|technology ?park|tech ?park|technopark|innovation park|research park",i](area.a)'],
  datacenter: ['nwr["telecom"="data_center"](area.a)', 'nwr["building"="data_center"](area.a)'],
  cable: ['nwr["telecom"="landing_station"](area.a)', 'nwr["telecom"="cable_landing_station"](area.a)', 'nwr["submarine"]["telecom"](area.a)'],
  industry: ['nwr["man_made"="works"]["name"~"gigafactor|battery|batter|cell factory|hydrogen|electroly|semiconductor|wafer|chip|fab ",i](area.a)',
    'nwr["man_made"="works"]["product"~"batter|hydrogen|semiconductor|chip|wafer|solar|electrolys",i](area.a)'],
  power: ['nwr["power"="plant"]["name"](area.a)'],
  port: ['nwr["landuse"="port"]["name"](area.a)', 'nwr["industrial"="port"]["name"](area.a)'],
  airport: ['nwr["aeroway"="aerodrome"]["iata"](area.a)'],
  rail: ['node["railway"="station"]["train"="yes"]["name"]["uic_ref"](area.a)'],
};

const RX = {
  incubator: /incubat|accelerat|startup ?hub|innovation ?hub|venture ?lab/i,
  park: /science ?park|technology ?park|tech ?park|technopark|innovation park|research park/i,
  industryName: /gigafactor|battery|batter|cell factory|hydrogen|electroly|semiconductor|wafer|chip|fab /i,
  industryProduct: /batter|hydrogen|semiconductor|chip|wafer|solar|electrolys/i,
};
/** Same rules as CATS, in priority order. */
function classify(t) {
  if (t["contact:webcam"] || t.webcam || t["surveillance:type"] === "webcam") return "webcam";
  if (t.telecom === "data_center" || t.building === "data_center") return "datacenter";
  if (t.telecom === "landing_station" || t.telecom === "cable_landing_station" || (t.submarine && t.telecom)) return "cable";
  if (t.man_made === "works" && ((t.name && RX.industryName.test(t.name)) || (t.product && RX.industryProduct.test(t.product)))) return "industry";
  if (t.power === "plant" && t.name) return "power";
  if (t.aeroway === "aerodrome" && t.iata) return "airport";
  if ((t.landuse === "port" || t.industrial === "port") && t.name) return "port";
  if (t.railway === "station" && t.train === "yes") return "rail";
  if (t.amenity === "coworking_space" || t.office === "coworking") return "coworking";
  if ((t.office && t.name && RX.incubator.test(t.name)) || (t.landuse && t.name && RX.park.test(t.name))) return "incubator";
  if (t.amenity === "university" && t.name) return "university";
  if (t.research_institute || t.amenity === "research_institute" || (t.office === "research" && t.name)) return "research";
  return null;
}

async function overpass(q) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const url = SERVERS[attempt % SERVERS.length];
    try {
      const r = await fetch(url, { method: "POST", headers: { "User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded" },
        body: "data=" + encodeURIComponent(q), signal: AbortSignal.timeout(660000) });
      const text = await r.text();
      if (r.ok && text.startsWith("{")) { const j = JSON.parse(text); if (!j.remark?.includes("runtime error")) return j.elements; }
    } catch { /* retry */ }
    await sleep(Math.min(240, 15 * 2 ** attempt) * 1000);
  }
  throw new Error("Overpass unavailable");
}

const pick = (t, keys) => { for (const k of keys) if (t[k]) return t[k]; return null; };
function compact(cat, e) {
  const t = e.tags ?? {}, lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon;
  if (lat == null) return null;
  const x = {};
  const url = pick(t, ["contact:webcam", "webcam", "website", "contact:website", "url"]);
  if (url && /^https?:\/\//.test(url)) x.url = url;
  if (t.operator) x.op = t.operator;
  if (cat === "power") { x.src = t["plant:source"] ?? null; x.mw = t["plant:output:electricity"] ?? null; }
  if (cat === "airport") x.iata = t.iata;
  if (cat === "industry" && t.product) x.product = t.product;
  if (t.wikidata) x.wd = t.wikidata;
  return { c: cat, n: t["name:en"] ?? t.name ?? null, lat: +lat.toFixed(5), lon: +lon.toFixed(5), ...x };
}

async function country(iso) {
  const file = resolve(CACHE, `${iso}.json`);
  try {
    const c = JSON.parse(await readFile(file, "utf8"));
    if (Date.now() - new Date(c.at).getTime() < 30 * 864e5) return c.places;
  } catch { /* fetch */ }
  // One query per country (the public server is busy); categories are assigned locally.
  const els = await overpass(`[out:json][timeout:600];area["ISO3166-1"="${iso}"][admin_level=2]->.a;(${Object.values(CATS).flat().join(";")};);out center tags;`);
  const places = [], seen = new Set();
  for (const e of els) {
    const cat = classify(e.tags ?? {});
    const p = cat && compact(cat, e);
    const k = p && `${cat}|${p.n}|${p.lat.toFixed(3)}|${p.lon.toFixed(3)}`;
    if (p && !seen.has(k)) { seen.add(k); places.push({ ...p, cc: iso }); }
  }
  await mkdir(CACHE, { recursive: true });
  await writeFile(file, JSON.stringify({ at: new Date().toISOString(), places }));
  return places;
}

// Tech events: venue + usual month only (dates change every year; check the event site).
const EVENTS = [
  { n: "Slush", venue: "Messukeskus, Helsinki", month: "Nov/Dec", url: "https://slush.org" },
  { n: "VivaTech", venue: "Paris Expo Porte de Versailles", month: "June", url: "https://vivatechnology.com" },
  { n: "Web Summit", venue: "MEO Arena, Lisbon", month: "November", url: "https://websummit.com" },
  { n: "4YFN / Mobile World Congress", venue: "Fira Gran Via, L'Hospitalet de Llobregat", month: "Feb/Mar", url: "https://www.4yfn.com" },
  { n: "London Tech Week", venue: "Olympia London", month: "June", url: "https://londontechweek.com" },
  { n: "TechBBQ", venue: "Lokomotivværkstedet, Copenhagen", month: "September", url: "https://techbbq.dk" },
  { n: "GITEX Europe", venue: "Messe Berlin", month: "May", url: "https://gitex-europe.com" },
  { n: "Bits & Pretzels", venue: "ICM Messe München", month: "Sep/Oct", url: "https://www.bitsandpretzels.com" },
  { n: "Station F (startup campus)", venue: "Station F, Paris", month: "year-round", url: "https://stationf.co" },
];
async function events() {
  const out = [];
  for (const e of EVENTS) {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(e.venue)}`, { headers: { "User-Agent": UA } });
    const hit = r.ok ? (await r.json())[0] : null;
    if (hit) out.push({ c: "event", n: e.n, lat: +(+hit.lat).toFixed(5), lon: +(+hit.lon).toFixed(5), url: e.url, venue: e.venue, month: e.month });
    else console.warn(`  ! venue not found: ${e.venue}`);
    await sleep(1200); // Nominatim policy: max 1 req/s
  }
  return out;
}

// ---- Eurostat regions -------------------------------------------------------------------------
async function eurostat(dataset, params) {
  const r = await fetch(`https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/${dataset}?${params}&lang=EN`);
  const j = await r.json();
  const geo = j.dimension.geo.category.index, time = j.dimension.time.category.index;
  const nT = Object.keys(time).length, years = Object.entries(time).sort((a, b) => a[1] - b[1]).map(([y]) => y);
  const out = new Map();
  // Other dimensions are fixed to one value by params, so index = geoIdx * nT + timeIdx.
  for (const [g, gi] of Object.entries(geo)) {
    for (let ti = nT - 1; ti >= 0; ti--) {
      const v = j.value[gi * nT + ti];
      if (v != null) { out.set(g, { v, year: years[ti] }); break; }
    }
  }
  return out;
}
async function regions() {
  const geo = await (await fetch("https://gisco-services.ec.europa.eu/distribution/v2/nuts/geojson/NUTS_RG_20M_2021_4326_LEVL_2.geojson")).json();
  const [gdp, rd, ht] = await Promise.all([
    eurostat("nama_10r_2gdp", "unit=PPS_EU27_2020_HAB"),
    eurostat("rd_e_gerdreg", "sectperf=TOTAL&unit=PC_GDP"),
    eurostat("htec_emp_reg2", "nace_r2=HTC&unit=PC_EMP&sex=T"),
  ]);
  const round = (c) => (Array.isArray(c[0]) ? c.map(round) : [+c[0].toFixed(3), +c[1].toFixed(3)]);
  for (const f of geo.features) {
    const id = f.properties.NUTS_ID;
    f.geometry.coordinates = round(f.geometry.coordinates);
    f.properties = { id, name: f.properties.NAME_LATN, gdp: gdp.get(id)?.v ?? null, gdpY: gdp.get(id)?.year ?? null,
      rd: rd.get(id)?.v ?? null, rdY: rd.get(id)?.year ?? null, ht: ht.get(id)?.v ?? null, htY: ht.get(id)?.year ?? null };
  }
  return geo;
}

// ---- main -------------------------------------------------------------------------------------
const isos = pickCountries(process.argv.slice(2));
if (!only || only.includes("osm")) {
  const all = [];
  for (const iso of isos) {
    const t = Date.now();
    try { const p = await country(iso); all.push(...p); console.log(`✓ ${iso} ${p.length} places (${Math.round((Date.now() - t) / 1000)}s)`); await sleep(5000); }
    catch (e) { console.warn(`! ${iso}: ${e.message}`); }
  }
  // Partial runs keep the other countries.
  let prev = [];
  try { prev = JSON.parse(await readFile(resolve(ROOT, "public/data/places.json"), "utf8")).places.filter((p) => p.c !== "event" && !isos.includes(p.cc)); } catch { /* first run */ }
  let ev = [];
  try { ev = await events(); } catch (e) { console.warn(`! events: ${e.message}`); }
  const places = [...prev, ...all, ...ev];
  const counts = {};
  for (const p of places) counts[p.c] = (counts[p.c] ?? 0) + 1;
  await writeFile(resolve(ROOT, "public/data/places.json"), JSON.stringify({ generatedAt: new Date().toISOString(), counts, places }));
  console.log("places:", counts);
}
if (!only || only.includes("regions")) {
  const g = await regions();
  await writeFile(resolve(ROOT, "public/data/regions.json"), JSON.stringify(g));
  console.log(`regions: ${g.features.length} NUTS 2 regions`);
}
void COUNTRIES;
