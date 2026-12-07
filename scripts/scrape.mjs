#!/usr/bin/env node
/**
 * ATLAS scraper — builds public/data/startups.json
 *
 * Pipeline
 *   1. Scrape Wikipedia's "List of unicorn startup companies" (current unicorns table).
 *   2. Keep companies whose primary country is European.
 *   3. Resolve each company article -> Wikidata item.
 *   4. Enrich from Wikidata: HQ city + coordinates (P159/P625), website (P856),
 *      founded (P571), employees (P1128).
 *   5. Pull a two-sentence summary from the Wikipedia article intro.
 *   6. Fall back to the country capital (flagged as approximate) if no HQ coords.
 *
 * Output keeps empty `signals`, `memos`, `investors` arrays per company so later
 * pipelines can fill them without changing the schema.
 */
import { load } from "cheerio";
import { writeFile, mkdir, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = resolve(ROOT, "public/data/startups.json");
const UA = "atlas-startup-map/0.1 (open-source research tool)";
const WIKI = "https://en.wikipedia.org/w/api.php";
const WIKIDATA = "https://www.wikidata.org/w/api.php";
const SOURCE_PAGE = "List_of_unicorn_startup_companies";

// Country -> [ISO2, capital lat, capital lon]
const EUROPE = {
  "Albania": ["AL", 41.33, 19.82], "Austria": ["AT", 48.21, 16.37], "Belgium": ["BE", 50.85, 4.35],
  "Bulgaria": ["BG", 42.70, 23.32], "Croatia": ["HR", 45.81, 15.98], "Cyprus": ["CY", 35.17, 33.36],
  "Czech Republic": ["CZ", 50.08, 14.44], "Czechia": ["CZ", 50.08, 14.44], "Denmark": ["DK", 55.68, 12.57],
  "Estonia": ["EE", 59.44, 24.75], "Finland": ["FI", 60.17, 24.94], "France": ["FR", 48.86, 2.35],
  "Georgia": ["GE", 41.72, 44.79], "Germany": ["DE", 52.52, 13.40], "Greece": ["GR", 37.98, 23.73],
  "Hungary": ["HU", 47.50, 19.04], "Iceland": ["IS", 64.15, -21.94], "Ireland": ["IE", 53.35, -6.26],
  "Italy": ["IT", 41.90, 12.50], "Latvia": ["LV", 56.95, 24.11], "Lithuania": ["LT", 54.69, 25.28],
  "Luxembourg": ["LU", 49.61, 6.13], "Malta": ["MT", 35.90, 14.51], "Netherlands": ["NL", 52.37, 4.90],
  "Norway": ["NO", 59.91, 10.75], "Poland": ["PL", 52.23, 21.01], "Portugal": ["PT", 38.72, -9.14],
  "Romania": ["RO", 44.43, 26.10], "Serbia": ["RS", 44.79, 20.45], "Slovakia": ["SK", 48.15, 17.11],
  "Slovenia": ["SI", 46.06, 14.51], "Spain": ["ES", 40.42, -3.70], "Sweden": ["SE", 59.33, 18.07],
  "Switzerland": ["CH", 46.95, 7.45], "Ukraine": ["UA", 50.45, 30.52], "United Kingdom": ["GB", 51.51, -0.13],
  "Turkey": ["TR", 41.01, 28.98], "Belarus": ["BY", 53.90, 27.57],
};

// Major European startup hubs, used to geocode HQ cities mentioned in article text.
const HUBS = {
  London: [51.507, -0.128], Cambridge: [52.205, 0.119], Oxford: [51.752, -1.258], Manchester: [53.481, -2.243],
  Edinburgh: [55.953, -3.188], Bristol: [51.455, -2.588], Leeds: [53.801, -1.549], Belfast: [54.597, -5.930],
  Paris: [48.857, 2.352], Lyon: [45.764, 4.836], Nantes: [47.218, -1.554], Montpellier: [43.611, 3.877],
  Toulouse: [43.605, 1.444], Lille: [50.629, 3.057], Grenoble: [45.188, 5.724], Marseille: [43.296, 5.370],
  Berlin: [52.520, 13.405], Munich: [48.137, 11.576], Hamburg: [53.551, 9.994], Cologne: [50.938, 6.960],
  Frankfurt: [50.110, 8.682], Stuttgart: [48.776, 9.183], Düsseldorf: [51.228, 6.774], Heidelberg: [49.399, 8.672],
  Karlsruhe: [49.007, 8.404], Amsterdam: [52.370, 4.895], Rotterdam: [51.924, 4.478], Utrecht: [52.091, 5.122],
  Eindhoven: [51.441, 5.470], Delft: [52.012, 4.357], Brussels: [50.850, 4.352], Antwerp: [51.219, 4.402], Ghent: [51.054, 3.717],
  Luxembourg: [49.611, 6.130], Zurich: [47.377, 8.541], Geneva: [46.204, 6.143], Lausanne: [46.520, 6.633], Basel: [47.560, 7.589],
  Zug: [47.166, 8.516], Vienna: [48.208, 16.373], Graz: [47.071, 15.439], Linz: [48.306, 14.286], Stockholm: [59.329, 18.069],
  Gothenburg: [57.709, 11.975], Malmö: [55.605, 13.004], Oslo: [59.914, 10.752], Copenhagen: [55.676, 12.568], Aarhus: [56.163, 10.204],
  Helsinki: [60.170, 24.938], Espoo: [60.205, 24.656], Oulu: [65.012, 25.465], Tampere: [61.498, 23.761], Tallinn: [59.437, 24.754],
  Tartu: [58.378, 26.729], Riga: [56.950, 24.106], Vilnius: [54.687, 25.280], Kaunas: [54.898, 23.904], Warsaw: [52.230, 21.012],
  Kraków: [50.065, 19.945], Krakow: [50.065, 19.945], Wrocław: [51.108, 17.039], Prague: [50.076, 14.438], Brno: [49.195, 16.607],
  Bratislava: [48.149, 17.107], Budapest: [47.498, 19.040], Bucharest: [44.427, 26.103], Cluj: [46.770, 23.590], Sofia: [42.698, 23.322],
  Zagreb: [45.815, 15.982], Ljubljana: [46.057, 14.506], Belgrade: [44.787, 20.457], Athens: [37.984, 23.728], Istanbul: [41.008, 28.978],
  Ankara: [39.934, 32.860], Madrid: [40.417, -3.704], Barcelona: [41.385, 2.173], Valencia: [39.470, -0.376], Málaga: [36.721, -4.421],
  Lisbon: [38.722, -9.139], Porto: [41.158, -8.629], Coimbra: [40.203, -8.410], Braga: [41.545, -8.426], Milan: [45.464, 9.190], Rome: [41.903, 12.496],
  Turin: [45.070, 7.687], Dublin: [53.350, -6.260], Cork: [51.899, -8.476], Kyiv: [50.450, 30.523], Kiev: [50.450, 30.523], Lviv: [49.839, 24.030],
  Tbilisi: [41.716, 44.783], Minsk: [53.900, 27.567], Reykjavík: [64.147, -21.942], Nicosia: [35.186, 33.382], Limassol: [34.707, 33.022],
  Valletta: [35.899, 14.514], Tirana: [41.328, 19.818],
};
const HUB_RE = new RegExp(`\\b(${Object.keys(HUBS).join("|")})\\b`);
const HQ_RE = new RegExp(`(?:headquartered|headquarters|based|located|founded)[^.]{0,40}?\\b(${Object.keys(HUBS).join("|")})\\b`);

/** Find an HQ hub in free text: prefer "headquartered/based in X", else first hub mentioned. */
function hubFromText(text) {
  if (!text) return null;
  const m = text.match(HQ_RE) ?? text.match(HUB_RE);
  return m ? m[1] : null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chunk = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

async function api(base, params, attempt = 0) {
  const url = `${base}?${new URLSearchParams({ format: "json", formatversion: "2", origin: "*", ...params })}`;
  let res;
  try {
    res = await fetch(url, { headers: { "User-Agent": UA, "Api-User-Agent": UA } });
    if (res.ok) return await res.json();
  } catch (err) {
    // Network-level failure (reset/terminated): retry with backoff.
    if (attempt > 4) throw err;
    await sleep(1000 * 2 ** attempt);
    return api(base, params, attempt + 1);
  }
  if (res.status === 429 || res.status >= 500) {
    if (attempt > 6) throw new Error(`${res.status} from ${base}`);
    const retryAfter = Number(res.headers.get("retry-after"));
    await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 2000 * 2 ** attempt);
    return api(base, params, attempt + 1);
  }
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} — ${url}`);
  return res.json();
}

const clean = (s) => s.replace(/\[\d+\]/g, "").replace(/ /g, " ").replace(/\s+/g, " ").trim();
const slug = (s) => s.toLowerCase().normalize("NFKD").replace(/[^\w]+/g, "-").replace(/^-|-$/g, "");

/** Step 1+2: scrape the unicorn table and keep European companies. */
async function scrapeUnicorns() {
  const { parse } = await api(WIKI, { action: "parse", page: SOURCE_PAGE, prop: "text|revid" });
  const $ = load(parse.text);
  const table = $("table.wikitable")
    .filter((_, t) => {
      const head = $(t).find("tr").first().text();
      return /Company/.test(head) && /Industry/.test(head) && !/Exit/.test(head);
    })
    .first();
  if (!table.length) throw new Error("Unicorn table not found — Wikipedia layout changed?");

  const out = [];
  table.find("tr").slice(1).each((_, tr) => {
    const cells = $(tr).find("td, th");
    if (cells.length < 5) return;
    const nameCell = $(cells[0]);
    const name = clean(nameCell.text());
    const link = nameCell.find("a").first().attr("href");
    const countryText = clean($(cells[4]).text());
    // Primary country = first recognised country name in the cell (e.g. "Germany / Russia" -> Germany).
    // Skip rows where a non-European country is listed first ("United States (formerly Finland)").
    const first = countryText.split(/\/|,| and |\(/)[0].trim();
    if (!EUROPE[first]) return;
    const linked = Boolean(link?.startsWith("/wiki/"));
    const valuation = parseFloat(clean($(cells[1]).text()).replace(/,/g, ""));
    out.push({
      name,
      // Unlinked rows: try the company name as an article title (redirects resolve most of them).
      wikiTitle: linked ? decodeURIComponent(link.slice(6)).replace(/_/g, " ") : name,
      linked,
      valuationUsdB: Number.isFinite(valuation) ? valuation : null,
      valuationDate: clean($(cells[2]).text()).replace(/\s*\(.*$/, "") || null,
      industry: clean($(cells[3]).text()) || "Other",
      country: first,
      countryRaw: countryText,
      founders: (cells.length > 5 ? clean($(cells[5]).text()) : "").split(/,\s*|\s+and\s+/).filter(Boolean),
    });
  });
  return { rows: out, revid: parse.revid };
}

/** Step 3: Wikipedia title -> Wikidata QID (+ short summary). */
async function resolveWiki(rows) {
  const titles = [...new Set(rows.map((r) => r.wikiTitle).filter(Boolean))];
  const qid = {}, summary = {};
  for (const batch of chunk(titles, 20)) {
    const data = await api(WIKI, {
      action: "query", prop: "pageprops|extracts", ppprop: "wikibase_item",
      exintro: "1", explaintext: "1", exsentences: "2", exlimit: "20",
      redirects: "1", titles: batch.join("|"),
    });
    const alias = {};
    for (const n of data.query.normalized ?? []) alias[n.to] = n.from;
    for (const r of data.query.redirects ?? []) alias[r.to] = alias[r.from] ?? r.from;
    for (const p of data.query.pages ?? []) {
      const original = alias[p.title] ?? p.title;
      if (p.pageprops?.wikibase_item) qid[original] = p.pageprops.wikibase_item;
      if (p.extract) summary[original] = p.extract.trim();
    }
    await sleep(400);
  }
  return { qid, summary };
}

async function getEntities(ids, props = "claims|labels") {
  const out = {};
  for (const batch of chunk(ids, 50)) {
    const data = await api(WIKIDATA, { action: "wbgetentities", ids: batch.join("|"), props, languages: "en" });
    Object.assign(out, data.entities);
    await sleep(400);
  }
  return out;
}

const claim = (e, p) => e?.claims?.[p]?.find((c) => c.rank === "preferred") ?? e?.claims?.[p]?.[0];
const coord = (c) => c?.mainsnak?.datavalue?.value;

/** Step 4: enrich from Wikidata. */
async function enrich(ids) {
  const entities = await getEntities([...new Set(ids)]);
  const refIds = new Set();
  for (const e of Object.values(entities)) {
    for (const p of ["P159", "P17"]) {
      const ref = claim(e, p)?.mainsnak?.datavalue?.value?.id;
      if (ref) refIds.add(ref);
    }
  }
  const hqs = await getEntities([...refIds]);
  const info = {};
  for (const [id, e] of Object.entries(entities)) {
    const hqClaim = claim(e, "P159");
    const hqId = hqClaim?.mainsnak?.datavalue?.value?.id;
    const hq = hqs[hqId];
    // Prefer coordinates qualified on the HQ statement, then the HQ city's own coordinates.
    const qualCoord = hqClaim?.qualifiers?.P625?.[0]?.datavalue?.value;
    const cityCoord = coord(claim(hq, "P625"));
    const c = qualCoord ?? cityCoord;
    const inception = claim(e, "P571")?.mainsnak?.datavalue?.value?.time;
    const employees = claim(e, "P1128")?.mainsnak?.datavalue?.value?.amount;
    info[id] = {
      hqCity: hq?.labels?.en?.value ?? null,
      countryLabel: hqs[claim(e, "P17")?.mainsnak?.datavalue?.value?.id]?.labels?.en?.value ?? null,
      lat: c?.latitude ?? null,
      lon: c?.longitude ?? null,
      geoPrecision: qualCoord ? "address" : cityCoord ? "city" : null,
      website: claim(e, "P856")?.mainsnak?.datavalue?.value ?? null,
      founded: inception ? parseInt(inception.slice(1, 5), 10) : null,
      employees: employees ? Math.round(parseFloat(employees)) : null,
    };
  }
  return info;
}

// Deterministic small offset so companies sharing a city don't stack exactly.
function jitter(seed, scale) {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) | 0;
  const a = ((h & 0xffff) / 0xffff) * Math.PI * 2;
  const r = (((h >>> 16) & 0xffff) / 0xffff) * scale;
  return [Math.sin(a) * r, Math.cos(a) * r];
}

async function main() {
  console.log("› Scraping Wikipedia unicorn list…");
  const { rows, revid } = await scrapeUnicorns();
  console.log(`  ${rows.length} European unicorns`);

  console.log("› Resolving Wikipedia → Wikidata…");
  const { qid, summary } = await resolveWiki(rows);
  console.log(`  ${Object.keys(qid).length} linked to Wikidata`);

  console.log("› Enriching from Wikidata…");
  const info = await enrich(Object.values(qid));

  // Name-guessed titles can hit the wrong article (disambiguation pages, unrelated
  // namesakes). Keep a guess only if its Wikidata country matches the listed country.
  const countryOk = (w, country) => w?.countryLabel === country || (country === "Czech Republic" && w?.countryLabel === "Czechia");
  const resolved = new Map(); // row name -> { qid, summary }
  for (const r of rows) {
    const q = qid[r.wikiTitle];
    const text = summary[r.wikiTitle];
    if (r.linked || (q && countryOk(info[q], r.country) && !/may refer to/.test(text ?? ""))) {
      resolved.set(r.name, { qid: q ?? null, summary: text ?? null, title: r.wikiTitle });
    }
  }

  // Fallback: search Wikidata by name for companies with no (valid) English article.
  const pending = rows.filter((r) => !resolved.get(r.name)?.qid);
  console.log(`› Searching Wikidata for ${pending.length} unresolved companies…`);
  const candidates = {};
  for (const r of pending) {
    const res = await api(WIKIDATA, { action: "wbsearchentities", search: r.name, language: "en", type: "item", limit: "5" });
    candidates[r.name] = (res.search ?? []).map((x) => x.id);
    await sleep(350);
  }
  Object.assign(info, await enrich(Object.values(candidates).flat()));
  for (const r of pending) {
    const hit = candidates[r.name].find((id) => countryOk(info[id], r.country) && (info[id].lat != null || info[id].website));
    const prev = resolved.get(r.name);
    if (hit) resolved.set(r.name, { qid: hit, summary: prev?.summary ?? null, title: prev?.title ?? null });
  }
  console.log(`  ${[...resolved.values()].filter((x) => x.qid).length}/${rows.length} resolved to Wikidata`);

  const seen = new Set();
  const startups = rows.map((r) => {
    const res = resolved.get(r.name) ?? { qid: null, summary: null, title: null };
    const q = res.qid;
    const w = (q && info[q]) || {};
    const [iso, capLat, capLon] = EUROPE[r.country];
    let { lat, lon, geoPrecision } = w;
    let hqCity = w.hqCity ?? null;
    if (lat == null) {
      // Fallback 1: Wikidata HQ city we know by name; fallback 2: city named in the article intro.
      const hub = (hqCity && HUBS[hqCity] ? hqCity : null) ?? hubFromText(res.summary);
      if (hub) { [lat, lon] = HUBS[hub]; geoPrecision = "city"; hqCity = hub; }
    }
    if (lat == null) [lat, lon, geoPrecision] = [capLat, capLon, "country"];
    const [dy, dx] = jitter(r.name, geoPrecision === "country" ? 0.35 : 0.04);
    let id = slug(r.name);
    while (seen.has(id)) id += "-x";
    seen.add(id);
    return {
      id,
      name: r.name,
      summary: res.summary,
      industry: r.industry,
      country: r.country,
      countryCode: iso,
      hqCity,
      lat: +(lat + dy).toFixed(5),
      lon: +(lon + dx).toFixed(5),
      geoPrecision,
      valuationUsdB: r.valuationUsdB,
      valuationDate: r.valuationDate,
      founded: w.founded ?? null,
      employees: w.employees ?? null,
      website: w.website ?? null,
      founders: r.founders,
      wikidata: q,
      wikipedia: res.title ? `https://en.wikipedia.org/wiki/${encodeURIComponent(res.title.replace(/ /g, "_"))}` : null,
      sources: [{ name: "Wikipedia — List of unicorn startup companies", url: `https://en.wikipedia.org/wiki/${SOURCE_PAGE}?oldid=${revid}` }],
      // Reserved for upcoming modules
      signals: [],
      memos: [],
      investors: [],
    };
  });
  // Some "European" rows are headquartered elsewhere (e.g. Ukraine-founded, San Francisco HQ). Map by HQ.
  const inEurope = (s) => s.lat > 34 && s.lat < 72 && s.lon > -25 && s.lon < 45;
  for (const s of startups.filter((x) => !inEurope(x))) console.log(`  – dropping ${s.name}: HQ ${s.hqCity ?? "?"} is outside Europe`);
  startups.splice(0, startups.length, ...startups.filter(inEurope));
  startups.sort((a, b) => (b.valuationUsdB ?? 0) - (a.valuationUsdB ?? 0));

  const payload = {
    generatedAt: new Date().toISOString(),
    source: { page: SOURCE_PAGE, revid },
    count: startups.length,
    startups,
  };
  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(payload, null, 2));
  const located = startups.filter((s) => s.geoPrecision !== "country").length;
  console.log(`✓ Wrote ${startups.length} startups (${located} with HQ coordinates) → ${OUT}`);
}

main().catch(async (err) => {
  console.error("✗ Scrape failed:", err.message);
  // Keep the previous dataset if one exists so deploys don't ship an empty map.
  try { await readFile(OUT); console.error("  Keeping existing data file."); process.exit(0); }
  catch { process.exit(1); }
});
