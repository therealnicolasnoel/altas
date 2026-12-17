// National registers, keyless:
//  - UK Companies House "Free Company Data Product" (monthly bulk CSV of every live UK company).
//  - France: recherche-entreprises.api.gouv.fr (SIRENE + RNE: SIREN, creation date, NAF, headcount band,
//    directors' names and roles, published revenue / net result).
// Directors' birth dates are deliberately not stored.
import { spawn } from "node:child_process";
import { createReadStream, existsSync } from "node:fs";
import { mkdir, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { parse } from "csv-parse/sync";
import { cache, get, nameKey, pool, ROOT, sameName } from "./lib.mjs";
import { UA } from "../lib/util.mjs";

const EFFECTIF = { "00": "0", "01": "1–2", "02": "3–5", "03": "6–9", "11": "10–19", "12": "20–49", "21": "50–99", "22": "100–199", "31": "200–249", "32": "250–499", "41": "500–999", "42": "1,000–1,999", "51": "2,000–4,999", "52": "5,000–9,999", "53": "10,000+" };

export async function france(startups) {
  const c = await cache("fr-register");
  const fr = startups.filter((s) => s.countryCode === "FR" && !c.fresh(s.id, 30));
  console.log(`  ${fr.length} French companies to look up`);
  await pool(fr, 3, async (s) => {
    const q = (s.legalName ?? s.name).slice(0, 80);
    const r = await get(`https://recherche-entreprises.api.gouv.fr/search?q=${encodeURIComponent(q)}&per_page=10`);
    if (!r) return;
    const city = (s.hqCity ?? "").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const sameCity = (x) => city && (x.siege?.libelle_commune ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").includes(city.split(/[ -]/)[0]);
    const exact = (x) => [x.nom_raison_sociale, x.sigle, x.nom_complet?.replace(/\s*\(.*\)\s*$/, "")].some((n) => n && (nameKey(n) === nameKey(s.name) || (s.legalName && nameKey(n) === nameKey(s.legalName))));
    // Exact name, or a looser name match in the same city. Several exact matches need the city too.
    const results = r.body?.results ?? [];
    const exacts = results.filter(exact);
    const best = exacts.length === 1 ? exacts[0] : exacts.find(sameCity) ??
      results.find((x) => sameCity(x) && (sameName(x.nom_complet, s.name) || sameName(x.nom_raison_sociale, s.name)));
    if (!best) return c.set(s.id, { none: true });
    const fin = best.finances ? Object.entries(best.finances).sort((a, b) => b[0].localeCompare(a[0]))[0] : null;
    await c.set(s.id, {
      register: "SIRENE / RNE", id: best.siren, url: `https://annuaire-entreprises.data.gouv.fr/entreprise/${best.siren}`,
      legalName: best.nom_complet, created: best.date_creation, status: best.etat_administratif === "A" ? "active" : "closed",
      activity: best.activite_principale, headcount: EFFECTIF[best.tranche_effectif_salarie] ?? null, category: best.categorie_entreprise ?? null,
      officers: (best.dirigeants ?? []).filter((d) => d.type_dirigeant === "personne physique").slice(0, 8).map((d) => ({ name: `${d.prenoms ?? ""} ${d.nom ?? ""}`.trim(), role: d.qualite ?? null })),
      financials: fin ? { year: fin[0], revenue: fin[1].ca ?? null, netResult: fin[1].resultat_net ?? null, currency: "EUR" } : null,
    });
    await new Promise((ok) => setTimeout(ok, 350)); // API limit ~7 req/s
  }, "france");
  await c.save();
  return new Map(Object.entries(c.data).filter(([, v]) => !v.none));
}

async function companiesHouseFile() {
  const page = await (await fetch("https://download.companieshouse.gov.uk/en_output.html", { headers: { "User-Agent": UA } })).text();
  const name = page.match(/BasicCompanyDataAsOneFile-[\d-]+\.zip/)?.[0];
  if (!name) throw new Error("Companies House bulk file not found");
  const dir = resolve(ROOT, ".scrape-cache/companies-house");
  const file = resolve(dir, name);
  await mkdir(dir, { recursive: true });
  if (!existsSync(file) || (await stat(file)).size < 1e8) {
    console.log(`  downloading ${name} (~500 MB)…`);
    const code = await new Promise((ok) => spawn("curl", ["-sfL", "-A", UA, "-o", file, `https://download.companieshouse.gov.uk/${name}`], { stdio: "inherit" }).on("close", ok));
    if (code !== 0) throw new Error("download failed");
  }
  return file;
}

export async function uk(startups) {
  const gb = startups.filter((s) => s.countryCode === "GB");
  const want = new Map();
  for (const s of gb) for (const n of [s.name, s.legalName].filter(Boolean)) {
    const k = nameKey(n);
    if (k.length >= 3) want.set(k, [...(want.get(k) ?? []), s]);
  }
  const file = await companiesHouseFile();
  const unzip = spawn("unzip", ["-p", file]);
  const rl = createInterface({ input: unzip.stdout, crlfDelay: Infinity });
  let header = null, rows = 0;
  const cands = new Map(); // startup id -> [row]
  for await (const line of rl) {
    if (!header) { header = parse(line)[0].map((h) => h.trim()); continue; }
    rows++;
    const comma = line.indexOf('",') > 0 ? line.indexOf('",') : line.indexOf(",");
    const k = nameKey(line.slice(0, comma).replace(/^"/, ""));
    if (!want.has(k)) continue;
    let rec;
    try { rec = Object.fromEntries(parse(line, { relax_quotes: true })[0].map((v, i) => [header[i], v.trim()])); } catch { continue; }
    for (const s of want.get(k)) cands.set(s.id, [...(cands.get(s.id) ?? []), rec]);
  }
  console.log(`  scanned ${rows.toLocaleString("en-US")} UK companies`);
  const out = new Map();
  for (const s of gb) {
    const list = cands.get(s.id);
    if (!list) continue;
    const town = (s.hqCity ?? "").toUpperCase();
    // One company with this name: take it. Several: only the one in the same town.
    const pick = list.length === 1 ? list[0] : list.find((r) => town && (r["RegAddress.PostTown"] ?? "").toUpperCase().includes(town.split(" ")[0]));
    if (!pick) continue;
    const [d, m, y] = (pick.IncorporationDate ?? "").split("/");
    out.set(s.id, {
      register: "Companies House", id: pick.CompanyNumber, url: `https://find-and-update.company-information.service.gov.uk/company/${pick.CompanyNumber}`,
      legalName: pick.CompanyName, created: y ? `${y}-${m}-${d}` : null, status: (pick.CompanyStatus ?? "").toLowerCase() || null,
      activity: [1, 2, 3, 4].map((i) => pick[`SICCode.SicText_${i}`]).filter(Boolean).join("; ") || null, town: pick["RegAddress.PostTown"] || null,
      category: pick.CompanyCategory || null, ambiguous: list.length > 1,
    });
  }
  return out;
}
