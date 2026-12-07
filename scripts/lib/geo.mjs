// City geocoding: built-in hub table first, then Open-Meteo's free geocoder.
// Results are cached in scripts/data/geocache.json (committed) so weekly runs stay light.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getJson, sleep } from "./util.mjs";

const CACHE = resolve(dirname(fileURLToPath(import.meta.url)), "../data/geocache.json");

// Major European startup hubs.
export const HUBS = {
  London: [51.507, -0.128], Cambridge: [52.205, 0.119], Oxford: [51.752, -1.258], Manchester: [53.481, -2.243],
  Edinburgh: [55.953, -3.188], Bristol: [51.455, -2.588], Leeds: [53.801, -1.549], Belfast: [54.597, -5.930],
  Paris: [48.857, 2.352], Lyon: [45.764, 4.836], Nantes: [47.218, -1.554], Montpellier: [43.611, 3.877],
  Toulouse: [43.605, 1.444], Lille: [50.629, 3.057], Grenoble: [45.188, 5.724], Marseille: [43.296, 5.370],
  Berlin: [52.520, 13.405], Munich: [48.137, 11.576], Hamburg: [53.551, 9.994], Cologne: [50.938, 6.960],
  Frankfurt: [50.110, 8.682], Stuttgart: [48.776, 9.183], Düsseldorf: [51.228, 6.774], Heidelberg: [49.399, 8.672],
  Karlsruhe: [49.007, 8.404], Amsterdam: [52.370, 4.895], Rotterdam: [51.924, 4.478], Utrecht: [52.091, 5.122],
  Eindhoven: [51.441, 5.470], Delft: [52.012, 4.357], Brussels: [50.850, 4.352], Antwerp: [51.219, 4.402], Ghent: [51.054, 3.717],
  Luxembourg: [49.611, 6.130], Zurich: [47.377, 8.541], Zürich: [47.377, 8.541], Geneva: [46.204, 6.143], Lausanne: [46.520, 6.633],
  Basel: [47.560, 7.589], Zug: [47.166, 8.516], Vienna: [48.208, 16.373], Graz: [47.071, 15.439], Linz: [48.306, 14.286],
  Stockholm: [59.329, 18.069], Gothenburg: [57.709, 11.975], Malmö: [55.605, 13.004], Oslo: [59.914, 10.752],
  Copenhagen: [55.676, 12.568], Aarhus: [56.163, 10.204], Helsinki: [60.170, 24.938], Espoo: [60.205, 24.656],
  Oulu: [65.012, 25.465], Tampere: [61.498, 23.761], Tallinn: [59.437, 24.754], Tartu: [58.378, 26.729], Riga: [56.950, 24.106],
  Vilnius: [54.687, 25.280], Kaunas: [54.898, 23.904], Warsaw: [52.230, 21.012], Kraków: [50.065, 19.945], Krakow: [50.065, 19.945],
  Wrocław: [51.108, 17.039], Prague: [50.076, 14.438], Brno: [49.195, 16.607], Bratislava: [48.149, 17.107],
  Budapest: [47.498, 19.040], Bucharest: [44.427, 26.103], Cluj: [46.770, 23.590], Sofia: [42.698, 23.322],
  Zagreb: [45.815, 15.982], Ljubljana: [46.057, 14.506], Belgrade: [44.787, 20.457], Athens: [37.984, 23.728],
  Istanbul: [41.008, 28.978], Ankara: [39.934, 32.860], Madrid: [40.417, -3.704], Barcelona: [41.385, 2.173],
  Valencia: [39.470, -0.376], Málaga: [36.721, -4.421], Lisbon: [38.722, -9.139], Porto: [41.158, -8.629],
  Coimbra: [40.203, -8.410], Braga: [41.545, -8.426], Milan: [45.464, 9.190], Rome: [41.903, 12.496], Turin: [45.070, 7.687],
  Dublin: [53.350, -6.260], Cork: [51.899, -8.476], Kyiv: [50.450, 30.523], Kiev: [50.450, 30.523], Lviv: [49.839, 24.030],
  Tbilisi: [41.716, 44.783], Minsk: [53.900, 27.567], Reykjavík: [64.147, -21.942], Nicosia: [35.186, 33.382],
  Limassol: [34.707, 33.022], Valletta: [35.899, 14.514], Tirana: [41.328, 19.818],
};
export const HUB_NAMES = Object.keys(HUBS);

let cache = null;
let dirty = false;

async function loadCache() {
  if (cache) return cache;
  try { cache = JSON.parse(await readFile(CACHE, "utf8")); } catch { cache = {}; }
  return cache;
}

export async function saveGeoCache() {
  if (!dirty) return;
  await mkdir(dirname(CACHE), { recursive: true });
  const sorted = Object.fromEntries(Object.entries(cache).sort(([a], [b]) => a.localeCompare(b)));
  await writeFile(CACHE, JSON.stringify(sorted, null, 1));
}

/** Geocode a city within a country (ISO2). Returns [lat, lon] or null. */
export async function geocodeCity(city, iso) {
  if (!city) return null;
  const name = city.trim();
  if (HUBS[name]) return HUBS[name];
  const c = await loadCache();
  const key = `${name}|${iso}`;
  if (key in c) return c[key];
  const url = `https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name, count: "10", language: "en", format: "json" })}`;
  let hit = null;
  try {
    const data = await getJson(url);
    // Same-name places exist worldwide (Tartu vs Tartus): keep matches in the expected country, largest first.
    const inCountry = (data.results ?? []).filter((r) => r.country_code === iso)
      .sort((a, b) => (b.population ?? 0) - (a.population ?? 0));
    if (inCountry[0]) hit = [+inCountry[0].latitude.toFixed(4), +inCountry[0].longitude.toFixed(4)];
  } catch (err) {
    console.warn(`  ! geocode failed for ${name}: ${err.message}`);
    return null; // don't cache transient failures
  }
  c[key] = hit;
  dirty = true;
  await sleep(120);
  return hit;
}

const distKm = (a, b, c, d) => {
  const r = Math.PI / 180;
  return 6371 * Math.hypot((d - b) * r * Math.cos(((a + c) / 2) * r), (c - a) * r);
};

/**
 * CORDIS geolocations are wrong for ~8% of organisations (e.g. Münster company placed in Berlin).
 * Cross-check against the geocoded city; if they disagree by >60 km trust the city.
 * `iso` is a CORDIS country code (UK/EL are mapped).
 */
export async function verifiedCoords(lat, lon, city, iso) {
  const cc = iso === "UK" ? "GB" : iso === "EL" ? "GR" : iso;
  const g = city ? await geocodeCity(city.replace(/\s*\(.*\)$/, "").replace(/\s+\d.*$/, ""), cc) : null;
  if (lat == null) return g ? { lat: g[0], lon: g[1], precision: "city" } : null;
  if (g && distKm(lat, lon, g[0], g[1]) > 60) return { lat: g[0], lon: g[1], precision: "city" };
  return { lat, lon, precision: "address" };
}
