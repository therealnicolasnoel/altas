// Source: small companies (SMEs) in Horizon Europe projects, from the CORDIS open dataset.
// Covers every EU member and associated country. These are R&D-active private companies, but not
// all are startups (consultancies, engineering firms…), so they come in as "candidate" tier with
// their EU projects as evidence. Countries with a dedicated register scraper are skipped here.
import AdmZip from "adm-zip";
import { fileURLToPath } from "node:url";
import { parse } from "csv-parse/sync";
import { ISO_TO_COUNTRY, prettyCompanyName } from "../lib/util.mjs";
import { loadCordis } from "../lib/cordis.mjs";

// Not startups: services, associations, public-ish bodies, holdings.
const NOT_STARTUP = /\b(consult\w*|beratung|association|asociaci[oó]n|associa\w+|verein|f[eé]d[eé]ration|foundation|fundaci[oó]n|stiftung|chamber|cluster|institut[eo]?|university|academy|school|hospital|clinic|municipal\w*|holding|law|legal|advoca\w*|avocats?|accounting|audit|insurance|bank|media relations|communication(s)?|events?|travel|translation|training|management|partners|europe\s+office|network|platform\s+association)\b/i;
const CORDIS_ORG = (id) => `https://cordis.europa.eu/search?q=contenttype%3D%27project%27%20AND%20relations%2Fassociations%2FrelatedOrganization%2Fid%3D%27${id}%27`;
const num = (s) => (s ? parseFloat(String(s).replace(",", ".")) || 0 : 0);

export async function fromCordisSmes({ countries, skip }) {
  await loadCordis(); // makes sure the zip is downloaded and cached
  const zip = new AdmZip(fileURLToPath(new URL("../../.scrape-cache/cordis-horizon.zip", import.meta.url)));
  const csv = (n) => parse(zip.readAsText(n, "utf8"), { delimiter: ";", columns: true, relax_quotes: true, relax_column_count: true, skip_empty_lines: true });
  const projects = new Map(csv("project.csv").map((p) => [p.id, p]));
  const want = new Set(countries);
  const byOrg = new Map();
  for (const o of csv("organization.csv")) {
    if (o.SME !== "true" || o.activityType !== "PRC") continue;
    const iso = o.country === "UK" ? "GB" : o.country === "EL" ? "GR" : o.country;
    if (!want.has(iso) || skip.has(iso) || !ISO_TO_COUNTRY[o.country]) continue;
    const p = projects.get(o.projectID);
    if (!p) continue;
    const name = o.shortName && o.shortName.length > 2 && !/^\d+$/.test(o.shortName) ? prettyCompanyName(o.shortName) : prettyCompanyName(o.name);
    if (NOT_STARTUP.test(o.name) || NOT_STARTUP.test(name)) continue;
    let r = byOrg.get(o.organisationID);
    if (!r) {
      const [lat, lon] = (o.geolocation ?? "").split(",").map(Number);
      r = {
        name, legalName: o.name, country: ISO_TO_COUNTRY[o.country],
        hqCity: o.city ? o.city[0] + o.city.slice(1).toLowerCase() : null,
        lat: Number.isFinite(lat) ? lat : null, lon: Number.isFinite(lon) ? lon : null, geoPrecision: Number.isFinite(lat) ? "address" : null,
        website: o.organizationURL || null, cordisOrgId: o.organisationID, tier: "candidate",
        tags: ["Horizon Europe SME"], _projects: [], _eur: 0, summary: null,
        sources: [{ name: "CORDIS — Horizon Europe SME", url: CORDIS_ORG(o.organisationID) }],
      };
      byOrg.set(o.organisationID, r);
    }
    r._projects.push({ acronym: p.acronym, title: p.title, scheme: p.fundingScheme, objective: p.objective });
    r._eur += num(o.ecContribution);
  }
  const records = [...byOrg.values()].map((r) => {
    const top = r._projects[0];
    r.summary = `${r.name} takes part in ${r._projects.length} Horizon Europe project${r._projects.length > 1 ? "s" : ""}${top ? `, e.g. ${top.acronym}: “${top.title}”` : ""}.`;
    r.evidence = [`Horizon Europe SME: ${r._projects.length} project${r._projects.length > 1 ? "s" : ""}, €${(r._eur / 1e6).toFixed(2)}M EU funding`];
    r.keywords = r._projects.map((p) => p.title).join(" ");
    delete r._projects; delete r._eur;
    return r;
  });
  return { records };
}
