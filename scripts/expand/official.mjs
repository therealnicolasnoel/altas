// Official startup lists and public innovation programmes: Italy, France, Portugal, UK, EU GovTech.
import { europeanCountry, prettyCompanyName } from "../lib/util.mjs";
import { get, pool } from "../enrich/lib.mjs";
import { NOT_STARTUP, csv, download, short, site, xlsxRows, year } from "./lib.mjs";

const MESR = (d) => `https://data.enseignementsup-recherche.gouv.fr/api/explore/v2.1/catalog/datasets/${d}/exports/json`;
const MESR_PAGE = (d) => `https://data.enseignementsup-recherche.gouv.fr/explore/dataset/${d}/`;
// Region → main city, for i-Lab winners whose town is not published (plotted as approximate).
const FR_REGION = { "Île-de-France": [48.857, 2.352], "Auvergne-Rhône-Alpes": [45.764, 4.836], "Occitanie": [43.605, 1.444], "Nouvelle-Aquitaine": [44.838, -0.579], "Provence-Alpes-Côte d'Azur": [43.296, 5.37], "Hauts-de-France": [50.629, 3.057], "Grand Est": [48.573, 7.752], "Bretagne": [48.117, -1.678], "Pays de la Loire": [47.218, -1.554], "Normandie": [49.443, 1.099], "Bourgogne-Franche-Comté": [47.322, 5.041], "Centre-Val de Loire": [47.903, 1.909], "Corse": [41.919, 8.738] };

/** France: startups from public research and incubators, i-Lab and i-Nov winners (Ministry of Higher Education and Research). */
export async function france() {
  const json = async (d) => JSON.parse(await download(MESR(d), `${d}.json`));
  const [esr, ilab, inov, communes] = await Promise.all([json("fr-esr-startup-esr-france"), json("fr-esr-laureats-concours-national-i-lab"), json("fr-esr-laureats-concours-i-nov"),
    download("https://geo.api.gouv.fr/communes?fields=centre&format=json", "fr-communes.json", { days: 200 }).then(JSON.parse)]);
  const byCode = new Map(communes.map((c) => [c.code, c.centre?.coordinates]));
  // Paris, Lyon and Marseille districts have their own codes; use the city.
  const centre = { get: (c) => byCode.get(/^751/.test(c) ? "75056" : /^6938/.test(c) ? "69123" : /^132/.test(c) ? "13055" : c) };
  const out = [];
  const base = (name, siren, label, url) => ({ name: prettyCompanyName(name), legalName: name, country: "France", businessId: siren || null, tier: "confirmed", sources: [{ name: label, url }] });
  const closed = new Set(esr.filter((r) => /cess|ferm/i.test(r.statut_startup ?? "")).map((r) => r.siren_startup));
  for (const r of esr) {
    if (!r.raison_sociale_startup || closed.has(r.siren_startup)) continue;
    const c = centre.get(r.commune_code);
    const inc = [r.incubateur_public_lib].flat().filter(Boolean)[0];
    out.push({ ...base(r.raison_sociale_startup, r.siren_startup, "French research startups (MESR open data)", MESR_PAGE("fr-esr-startup-esr-france")),
      founded: year(r.date_creation_startup), website: site(r.url_startup), hqCity: r.commune_startup, lat: c?.[1], lon: c?.[0], geoPrecision: c ? "city" : null,
      tags: ["Research startup"], evidence: [`Listed by the French research ministry${r.structures_liees ? `, linked to ${r.structures_liees.split("|").slice(0, 2).join(", ")}` : ""}${inc ? ` (${inc})` : ""}`] });
  }
  for (const r of ilab) {
    if (!r.libelle_entreprise || +r.annee_de_concours < 2012 || closed.has(r.ndeg_siren)) continue;
    const c = FR_REGION[r.region];
    out.push({ ...base(r.libelle_entreprise, r.ndeg_siren, "i-Lab competition (MESR open data)", MESR_PAGE("fr-esr-laureats-concours-national-i-lab")),
      summary: short(r.moto ?? r.resume), industry: r.domaine_technologique, website: site(r.site_web_entreprise), lat: c?.[0], lon: c?.[1], geoPrecision: c ? "country" : null,
      tags: ["i-Lab"], evidence: [`i-Lab ${r.annee_de_concours} winner`] });
  }
  for (const r of inov) {
    if (!r.entreprise || closed.has(r.siren)) continue;
    const c = centre.get(r.cityid);
    out.push({ ...base(r.entreprise, r.siren, "i-Nov competition (MESR open data)", MESR_PAGE("fr-esr-laureats-concours-i-nov")), tier: "candidate",
      summary: short(r.entrepriseresume ?? r.moto), industry: r.thematique, hqCity: r.com_nom, lat: c?.[1], lon: c?.[0], geoPrecision: c ? "city" : null,
      tags: ["i-Nov"], evidence: [`i-Nov winner ${year(r.datepublication) ?? ""}: ${r.projet}${r.subvention ? `, €${Math.round(r.subvention / 1e3)}K grant` : ""}`] });
  }
  return out;
}

/** Portugal: companies with the legal "startup" status (Startup Portugal, dados.gov.pt). */
export async function portugal() {
  const d = JSON.parse(await download("https://dados.gov.pt/api/1/datasets/r/cf9d6ff4-ef5b-4ba2-b31d-9f85455c38b4", "pt-startups.json"));
  const rows = Array.isArray(d) ? d : Object.values(d).find(Array.isArray);
  return rows.filter((r) => r.titularFirma).map((r) => ({
    name: prettyCompanyName(r.titularFirma), legalName: r.titularFirma, country: "Portugal", businessId: String(r.titularNipc), tier: "confirmed", tags: ["Certified startup"],
    sources: [{ name: "Startup Portugal certified companies", url: "https://dados.gov.pt/pt/datasets/lista-de-empresas-reconhecidas-com-o-estatuto-de-startup/" }],
    evidence: [`Holds the Portuguese legal status "${r.estatuto}" (${year(r.fileDate) ?? ""})`],
  }));
}

/** Italy: innovative-startup lists that chambers of commerce publish as open data (some provinces), and Puglia's StartupHouse. */
export async function italy() {
  const q = await Promise.all(["startup innovative", "imprese startup", "start up innovative"].map((x) => get(`https://www.dati.gov.it/opendata/api/3/action/package_search?rows=100&q=${encodeURIComponent(x)}`, { timeout: 40000 })));
  const urls = new Map();
  for (const p of q.flatMap((r) => r?.body?.result?.results ?? [])) if (/start.?up/i.test(p.title) && !/20(1\d|2[0-3])\b/.test(p.title))
    for (const r of p.resources) if (/unioncamere\.gov\.it\/download/.test(r.url)) urls.set(r.url, p.title);
  if (!urls.size) throw new Error("no lists found on dati.gov.it");
  const out = [];
  await pool([...urls], 4, async ([url, title]) => {
    const rows = csv((await download(url, `it-${url.split("/").pop()}.csv`, { days: 20, timeout: 30000 })).toString("utf8"), ";");
    for (const raw of rows) {
      const r = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k.toLowerCase().replace(/[^a-z]+/g, " ").trim(), v?.trim()]));
      if (!r.denominazione || /liquidazione|fallimento/i.test(r.denominazione)) continue;
      out.push({ name: prettyCompanyName(r.denominazione), legalName: r.denominazione, country: "Italy", businessId: r["codice fiscale"] || null, tier: "confirmed", tags: ["Certified startup"],
        hqCity: r.comune ? r.comune[0] + r.comune.slice(1).toLowerCase() : null, website: site(r["sito web"] ?? r["sito internet"]), founded: year(r["data iscrizione al registro imprese"] ?? r["data iscrizione registro imprese"]),
        industry: r["attivita descrizione"] ? short(r["attivita descrizione"].replace(/^[A-Z]?\s*[\d.]+\s*/, ""), 60) : null,
        sources: [{ name: "Italian innovative-startup register (chambers of commerce)", url }], evidence: [`In the register of innovative startups: ${title}`] });
    }
  });
  const pug = csv((await download("https://dati.puglia.it/ckan/dataset/972a43ef-a492-45e5-9c0f-203f43cd3509/resource/7e933270-187e-4163-abee-250785943348/download/30092025_puglia-start-up-house_export.csv", "it-puglia.csv", { days: 20 })).toString("latin1"));
  for (const r of pug) {
    const name = r["Ragione Sociale Startup"]?.replace(/\(.*\)/, "").trim(), lat = parseFloat(r.Latitudine), lon = parseFloat(r.Longitudine);
    // Its website column is shifted against the names, so it is not used.
    if (name) out.push({ name: prettyCompanyName(name), legalName: name, country: "Italy", tier: "confirmed", tags: ["Puglia StartupHouse"], hqCity: Object.entries(r).find(([k]) => /^Citt/.test(k))?.[1]?.trim() || null,
      lat: lat || null, lon: lon || null, geoPrecision: lat && lon ? "address" : null, industry: r.Verticale && r.Verticale !== "N/A" ? r.Verticale : null,
      sources: [{ name: "Puglia StartupHouse (regional open data)", url: "https://dati.puglia.it" }], evidence: [`Funded through ${r["Misura/Iniziativa"]?.trim()} (Puglia)`] });
  }
  return out;
}

/** UK: micro and small companies funded by Innovate UK since 2016/17. Postcodes located with postcodes.io. */
export async function innovateUk() {
  const PAGE = "https://www.ukri.org/publications/innovate-uk-funded-projects-since-2004/";
  const html = (await download(PAGE, "iuk.html")).toString();
  const url = [...html.matchAll(/https:\/\/[^"]*\.xlsx/g)].map((m) => m[0]).find((u) => /Present/i.test(u));
  if (!url) throw new Error("Innovate UK spreadsheet not found");
  const orgs = new Map();
  for (const r of xlsxRows(await download(url, "iuk.xlsx"))) {
    const name = r["Participant Name"]?.trim();
    if (!name || r["Enterprise Size"] !== "Micro/Small" || r["Participant Withdrawn From Project"] === "Yes" || NOT_STARTUP.test(name)) continue;
    const crn = /^[A-Z0-9]{6,8}$/i.test(r.CRN ?? "") ? r.CRN.toUpperCase().padStart(8, "0") : null;
    const k = crn ?? name.toUpperCase();
    const o = orgs.get(k) ?? { name, crn, n: 0, gbp: 0, postcode: null, city: null, last: "" };
    o.n++; o.gbp += +r["Award Offered (£)"] || 0;
    if (String(r["Competition Year"]) >= o.last) { o.last = String(r["Competition Year"]); o.title = r["Project Title"]; o.desc = r["Public Description"]; o.sector = r.Sector; o.postcode = r.Postcode ?? o.postcode; o.city = r["Address Local Authority"] ?? o.city; }
    orgs.set(k, o);
  }
  const pcs = [...new Set([...orgs.values()].map((o) => o.postcode).filter(Boolean))];
  const at = new Map();
  await pool(Array.from({ length: Math.ceil(pcs.length / 100) }, (_, i) => pcs.slice(i * 100, i * 100 + 100)), 4, async (postcodes) => {
    const r = await fetch("https://api.postcodes.io/postcodes?filter=longitude,latitude", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ postcodes }), signal: AbortSignal.timeout(20000) });
    for (const x of (await r.json()).result ?? []) if (x.result?.latitude) at.set(x.query, x.result);
  });
  return [...orgs.values()].map((o) => {
    const g = at.get(o.postcode);
    return { name: prettyCompanyName(o.name), legalName: o.name, country: "United Kingdom", businessId: o.crn, tier: "candidate", tags: ["Innovate UK"], hqCity: o.city, industry: o.sector && !/^(GFA|n\/?a|)$/i.test(o.sector) ? short(o.sector, 60) : null,
      lat: g?.latitude, lon: g?.longitude, geoPrecision: g ? "address" : null, summary: short(o.title && o.desc && !/^no public description/i.test(o.desc.trim()) ? `${o.title}: ${o.desc}` : o.title),
      sources: [{ name: "Innovate UK funded projects", url: PAGE }], evidence: [`${o.n} Innovate UK project${o.n > 1 ? "s" : ""}, £${Math.round(o.gbp / 1e3).toLocaleString("en-GB")}K offered, latest ${o.last}`] };
  });
}

/** EU: catalogue of GovTech startups (European Commission, Interoperable Europe). */
export async function govtech() {
  const res = await get("https://data.europa.eu/api/hub/search/datasets/b55f2a50-232f-4457-89e8-650b55473cbf");
  const url = res?.body?.result?.distributions?.flatMap((d) => d.access_url ?? []).find((u) => /\.csv$/.test(u));
  if (!url) throw new Error("GovTech catalogue not found");
  return csv((await download(url, "govtech.csv")).toString("utf8")).flatMap((r) => {
    const country = europeanCountry(r["Geographical Coverage - Country 1"]);
    if (!r.Name || !country || /inactive|closed|dissolved|ceased|bankrupt/i.test(r.Status ?? "")) return [];
    return [{ name: r.Name.trim(), country, website: site(r.Website), summary: short(r.Description), industry: "GovTech", founded: year(r["Founding Year"]), tier: "confirmed", tags: ["GovTech"],
      sources: [{ name: "EU GovTech catalogue", url: "https://interoperable-europe.ec.europa.eu" }], evidence: ["In the European Commission's catalogue of GovTech startups"] }];
  });
}
