#!/usr/bin/env node
/**
 * Strategic infrastructure for the map (keyless sources):
 *  - PeeringDB: colocation data centres (sized by connected networks) and internet exchanges.
 *  - WRI Global Power Plant Database: power plants of 100 MW or more (fuel, capacity, owner).
 * Writes public/data/infra.json in the same Place format as places.json.
 */
import { writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = resolve(ROOT, "public/data/infra.json");
const UA = { "User-Agent": "atlas-map/1.0 (open-data map)" };

// Europe as covered by the map (ISO 3166-1 alpha-2 → alpha-3 for WRI).
const EU = { AL: "ALB", AD: "AND", AT: "AUT", BA: "BIH", BE: "BEL", BG: "BGR", CH: "CHE", CY: "CYP", CZ: "CZE", DE: "DEU", DK: "DNK", EE: "EST", ES: "ESP", FI: "FIN", FR: "FRA", GB: "GBR", GR: "GRC", HR: "HRV", HU: "HUN", IE: "IRL", IS: "ISL", IT: "ITA", LI: "LIE", LT: "LTU", LU: "LUX", LV: "LVA", MC: "MCO", MD: "MDA", ME: "MNE", MK: "MKD", MT: "MLT", NL: "NLD", NO: "NOR", PL: "POL", PT: "PRT", RO: "ROU", RS: "SRB", SE: "SWE", SI: "SVN", SK: "SVK", SM: "SMR", UA: "UKR", XK: "XKX" };
const ISO2 = Object.fromEntries(Object.entries(EU).map(([a, b]) => [b, a]));

const json = async (url) => {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(url, { headers: UA });
    if (r.ok) return r.json();
    if (r.status === 429) { await new Promise((s) => setTimeout(s, 15000 * (i + 1))); continue; }
    throw new Error(`${r.status} ${url}`);
  }
  throw new Error(`rate limited: ${url}`);
};
const round = (x) => Math.round(x * 1e5) / 1e5;

async function peeringdb() {
  const fac = (await json("https://www.peeringdb.com/api/fac?region_continent=Europe&status=ok")).data;
  const ix = (await json("https://www.peeringdb.com/api/ix?region_continent=Europe&status=ok")).data;
  const ixfac = (await json("https://www.peeringdb.com/api/ixfac?status=ok")).data;
  const facById = new Map(fac.map((f) => [f.id, f]));
  const dcs = fac.filter((f) => EU[f.country] && f.latitude != null && f.longitude != null).map((f) => ({
    c: "dc", n: f.name, lat: round(f.latitude), lon: round(f.longitude), cc: f.country, op: f.org_name || undefined,
    url: f.website || `https://www.peeringdb.com/fac/${f.id}`, nets: f.net_count ?? 0, ixs: f.ix_count ?? 0, city: f.city || undefined,
  }));
  // An exchange sits where its member facilities are: centre of its facilities in Europe.
  const ixs = [];
  for (const x of ix) {
    if (!EU[x.country]) continue;
    const pts = ixfac.filter((l) => l.ix_id === x.id).map((l) => facById.get(l.fac_id)).filter((f) => f?.latitude != null);
    if (!pts.length) continue;
    ixs.push({ c: "ix", n: x.name, lat: round(pts.reduce((a, f) => a + f.latitude, 0) / pts.length), lon: round(pts.reduce((a, f) => a + f.longitude, 0) / pts.length),
      cc: x.country, op: x.name_long || undefined, url: x.website || `https://www.peeringdb.com/ix/${x.id}`, nets: x.net_count ?? 0, facs: pts.length, city: x.city || undefined });
  }
  return [...dcs, ...ixs];
}

// Minimal CSV parser (quoted fields with commas).
const parseCsv = (text) => {
  const rows = []; let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cur); cur = ""; }
    else if (ch === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; }
    else if (ch !== "\r") cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
};

async function powerPlants() {
  const r = await fetch("https://raw.githubusercontent.com/wri/global-power-plant-database/master/output_database/global_power_plant_database.csv", { headers: UA });
  if (!r.ok) throw new Error(`WRI ${r.status}`);
  const [head, ...rows] = parseCsv(await r.text());
  const k = Object.fromEntries(head.map((h, i) => [h, i]));
  return rows.filter((x) => ISO2[x[k.country]] && Number(x[k.capacity_mw]) >= 100).map((x) => ({
    c: "plant", n: x[k.name], lat: round(Number(x[k.latitude])), lon: round(Number(x[k.longitude])), cc: ISO2[x[k.country]],
    src: x[k.primary_fuel], mwN: Math.round(Number(x[k.capacity_mw])), op: x[k.owner] || undefined,
    year: x[k.commissioning_year] ? Math.round(Number(x[k.commissioning_year])) : undefined, url: x[k.url] || undefined,
  }));
}

const places = [];
for (const [name, fn] of [["PeeringDB", peeringdb], ["WRI power plants", powerPlants]]) {
  try { const p = await fn(); places.push(...p); console.log(`✓ ${name}: ${p.length}`); }
  catch (e) { console.error(`✗ ${name}: ${e.message}`); }
}
const counts = {};
for (const p of places) counts[p.c] = (counts[p.c] ?? 0) + 1;
await writeFile(OUT, JSON.stringify({ at: new Date().toISOString(), counts, places }));
console.log("✓ wrote", OUT, counts);
