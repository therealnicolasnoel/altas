// CORDIS (EU research & innovation funding) — Horizon Europe open dataset.
// https://data.europa.eu/data/datasets/cordis-eu-research-projects-under-horizon-europe-2021-2027
// The zip (~40 MB) is cached in .scrape-cache/ for 5 days.
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import AdmZip from "adm-zip";
import { parse } from "csv-parse/sync";
import { UA } from "./util.mjs";

const CACHE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../.scrape-cache");
const ZIP = resolve(CACHE_DIR, "cordis-horizon.zip");
const URL_ZIP = "https://cordis.europa.eu/data/cordis-HORIZONprojects-csv.zip";
const MAX_AGE_MS = 5 * 24 * 3600 * 1000;

// Funding schemes that signal research commercialisation or early-stage success.
export const SCHEMES = {
  "HORIZON-ERC-POC": "ERC Proof of Concept",
  "HORIZON-EIC": "EIC Pathfinder / Transition",
  "HORIZON-EIC-ACC": "EIC Accelerator",
  "HORIZON-EIC-ACC-BF": "EIC Accelerator (blended finance)",
};

let memo = null;

async function zipBuffer() {
  try {
    const s = await stat(ZIP);
    if (Date.now() - s.mtimeMs < MAX_AGE_MS) return readFile(ZIP);
  } catch { /* not cached */ }
  const res = await fetch(URL_ZIP, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`CORDIS download failed: ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(ZIP, buf);
  return buf;
}

const csv = (zip, name) =>
  parse(zip.readAsText(name, "utf8"), { delimiter: ";", columns: true, relax_quotes: true, relax_column_count: true, skip_empty_lines: true });

const num = (s) => (s ? parseFloat(String(s).replace(",", ".")) || null : null);

/** Returns { projects: Map<id, project>, orgsByProject: Map<id, org[]> } limited to SCHEMES. */
export async function loadCordis() {
  if (memo) return memo;
  const zip = new AdmZip(await zipBuffer());
  const projects = new Map();
  for (const p of csv(zip, "project.csv")) {
    if (!SCHEMES[p.fundingScheme]) continue;
    projects.set(p.id, {
      id: p.id,
      acronym: p.acronym,
      title: p.title,
      scheme: p.fundingScheme,
      schemeLabel: SCHEMES[p.fundingScheme],
      signed: p.ecSignatureDate || p.startDate || null,
      start: p.startDate || null,
      ecContribution: num(p.ecMaxContribution),
      objective: (p.objective ?? "").replace(/\s+/g, " ").trim(),
      keywords: p.keywords || null,
      url: `https://cordis.europa.eu/project/id/${p.id}`,
    });
  }
  const orgsByProject = new Map();
  for (const o of csv(zip, "organization.csv")) {
    if (!projects.has(o.projectID)) continue;
    const [lat, lon] = (o.geolocation ?? "").split(",").map(Number);
    const org = {
      id: o.organisationID,
      name: o.name,
      shortName: o.shortName || null,
      sme: o.SME === "true",
      activity: o.activityType, // PRC private company, HES higher education, REC research org, PUB, OTH
      city: o.city ? o.city[0] + o.city.slice(1).toLowerCase() : null,
      country: o.country,
      lat: Number.isFinite(lat) ? lat : null,
      lon: Number.isFinite(lon) ? lon : null,
      url: o.organizationURL || null,
      role: o.role,
      ecContribution: num(o.ecContribution),
    };
    if (!orgsByProject.has(o.projectID)) orgsByProject.set(o.projectID, []);
    orgsByProject.get(o.projectID).push(org);
  }
  memo = { projects, orgsByProject };
  return memo;
}
