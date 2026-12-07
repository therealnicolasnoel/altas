// Shared helpers for the ATLAS scraper.
export const UA = "atlas-startup-map/0.2 (open-source research tool)";
export const WIKI = "https://en.wikipedia.org/w/api.php";
export const WIKIDATA = "https://www.wikidata.org/w/api.php";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const chunk = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));
export const clean = (s) => s.replace(/\[\d+\]/g, "").replace(/ /g, " ").replace(/\s+/g, " ").trim();
export const slug = (s) => s.toLowerCase().normalize("NFKD").replace(/[^\w]+/g, "-").replace(/^-|-$/g, "");

/** Name key for de-duplication across sources ("Mistral AI SAS" ~ "Mistral AI"). */
export const nameKey = (s) =>
  s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/\b(sas|sa|ag|gmbh|ltd|limited|inc|plc|bv|ab|oy|as|spa|srl|se|group|technologies|technology|labs?|hq)\b/g, "")
    .replace(/[^a-z0-9]/g, "");

/** Registrable-ish domain for de-duplication ("https://www.revolut.com/en" -> "revolut.com"). */
export function domainOf(url) {
  if (!url) return null;
  try {
    const host = new URL(url.startsWith("http") ? url : `https://${url}`).hostname.toLowerCase().replace(/^www\d?\./, "");
    return host || null;
  } catch { return null; }
}

/** GET a JSON endpoint with retries on network errors, 429 and 5xx (honours Retry-After). */
export async function getJson(url, attempt = 0) {
  let res;
  try {
    res = await fetch(url, { headers: { "User-Agent": UA, "Api-User-Agent": UA, Accept: "application/json" } });
    if (res.ok) return await res.json();
  } catch (err) {
    if (attempt > 5) throw err;
    await sleep(1000 * 2 ** attempt);
    return getJson(url, attempt + 1);
  }
  if (res.status === 429 || res.status >= 500) {
    if (attempt > 6) throw new Error(`${res.status} from ${new URL(url).host}`);
    const retryAfter = Number(res.headers.get("retry-after"));
    await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 2000 * 2 ** attempt);
    return getJson(url, attempt + 1);
  }
  throw new Error(`${res.status} ${res.statusText} — ${url}`);
}

/** MediaWiki / Wikidata action API. */
export const api = (base, params) =>
  getJson(`${base}?${new URLSearchParams({ format: "json", formatversion: "2", origin: "*", ...params })}`);

// Country -> [ISO2, capital lat, capital lon]
export const EUROPE = {
  "Albania": ["AL", 41.33, 19.82], "Austria": ["AT", 48.21, 16.37], "Belgium": ["BE", 50.85, 4.35],
  "Bulgaria": ["BG", 42.70, 23.32], "Croatia": ["HR", 45.81, 15.98], "Cyprus": ["CY", 35.17, 33.36],
  "Czech Republic": ["CZ", 50.08, 14.44], "Denmark": ["DK", 55.68, 12.57],
  "Estonia": ["EE", 59.44, 24.75], "Finland": ["FI", 60.17, 24.94], "France": ["FR", 48.86, 2.35],
  "Georgia": ["GE", 41.72, 44.79], "Germany": ["DE", 52.52, 13.40], "Greece": ["GR", 37.98, 23.73],
  "Hungary": ["HU", 47.50, 19.04], "Iceland": ["IS", 64.15, -21.94], "Ireland": ["IE", 53.35, -6.26],
  "Italy": ["IT", 41.90, 12.50], "Latvia": ["LV", 56.95, 24.11], "Lithuania": ["LT", 54.69, 25.28],
  "Luxembourg": ["LU", 49.61, 6.13], "Malta": ["MT", 35.90, 14.51], "Netherlands": ["NL", 52.37, 4.90],
  "Norway": ["NO", 59.91, 10.75], "Poland": ["PL", 52.23, 21.01], "Portugal": ["PT", 38.72, -9.14],
  "Romania": ["RO", 44.43, 26.10], "Serbia": ["RS", 44.79, 20.45], "Slovakia": ["SK", 48.15, 17.11],
  "Slovenia": ["SI", 46.06, 14.51], "Spain": ["ES", 40.42, -3.70], "Sweden": ["SE", 59.33, 18.07],
  "Switzerland": ["CH", 46.95, 7.45], "Ukraine": ["UA", 50.45, 30.52], "United Kingdom": ["GB", 51.51, -0.13],
  "Turkey": ["TR", 41.01, 28.98], "Belarus": ["BY", 53.90, 27.57], "Monaco": ["MC", 43.73, 7.42],
  "Liechtenstein": ["LI", 47.14, 9.52], "Bosnia and Herzegovina": ["BA", 43.86, 18.41], "Moldova": ["MD", 47.01, 28.86],
  "North Macedonia": ["MK", 41.99, 21.43], "Montenegro": ["ME", 42.44, 19.26], "Armenia": ["AM", 40.18, 44.51],
};

const COUNTRY_ALIASES = {
  "Czechia": "Czech Republic", "UK": "United Kingdom", "England": "United Kingdom", "Scotland": "United Kingdom",
  "Wales": "United Kingdom", "Northern Ireland": "United Kingdom", "Great Britain": "United Kingdom",
  "Türkiye": "Turkey", "Kingdom of the Netherlands": "Netherlands", "The Netherlands": "Netherlands",
  "Republic of Ireland": "Ireland", "Swiss": "Switzerland",
};
/** Canonical European country name, or null if not European. */
export const europeanCountry = (name) => {
  if (!name) return null;
  const n = COUNTRY_ALIASES[name.trim()] ?? name.trim();
  return EUROPE[n] ? n : null;
};

/** Rough Europe bounding box used to drop companies headquartered elsewhere. */
export const inEurope = (lat, lon) => lat > 34 && lat < 72 && lon > -25 && lon < 50;

/** Deterministic small offset so companies sharing a city don't stack exactly. */
export function jitter(seed, scale) {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) | 0;
  const a = ((h & 0xffff) / 0xffff) * Math.PI * 2;
  const r = (((h >>> 16) & 0xffff) / 0xffff) * scale;
  return [Math.sin(a) * r, Math.cos(a) * r];
}
