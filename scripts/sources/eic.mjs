// Source: EIC Accelerator beneficiaries from CORDIS — startups/SMEs selected by the European
// Innovation Council for grant (+ equity) funding. Every one is a startup by definition.
import { ISO_TO_COUNTRY, prettyCompanyName } from "../lib/util.mjs";
import { loadCordis } from "../lib/cordis.mjs";
import { verifiedCoords } from "../lib/geo.mjs";

const fmtEur = (v) => (v >= 1e6 ? `€${+(v / 1e6).toFixed(1)}M` : `€${Math.round(v / 1e3)}K`);
const firstSentences = (t, n = 2) => (t ? t.split(/(?<=\.)\s+/).slice(0, n).join(" ") : null);

export async function fromEIC() {
  const { projects, orgsByProject } = await loadCordis();
  const byOrg = new Map();
  for (const p of projects.values()) {
    if (!p.scheme.startsWith("HORIZON-EIC-ACC")) continue;
    for (const o of orgsByProject.get(p.id) ?? []) {
      if (o.activity !== "PRC") continue;
      const country = ISO_TO_COUNTRY[o.country];
      if (!country) continue;
      const round = {
        stage: "EIC Accelerator", date: p.signed?.slice(0, 7) ?? null,
        amountText: o.ecContribution ? fmtEur(o.ecContribution) : null,
        amountUsdM: o.ecContribution ? Math.round((o.ecContribution * 1.08) / 1e6) : null,
        leadInvestors: ["European Innovation Council"], source: "CORDIS",
        evidence: `${p.schemeLabel} grant for project ${p.acronym} — “${p.title}” (signed ${p.signed}).`,
      };
      const prev = byOrg.get(o.id);
      if (prev) { prev.eicRounds.push(round); continue; }
      byOrg.set(o.id, {
        name: o.shortName && o.shortName.length > 2 && !/^\d+$/.test(o.shortName) ? prettyCompanyName(o.shortName) : prettyCompanyName(o.name),
        legalName: o.name,
        country,
        hqCity: o.city,
        lat: o.lat, lon: o.lon, geoPrecision: o.lat != null ? "address" : null, _iso: o.country,
        website: o.url,
        summary: firstSentences(p.objective),
        tags: ["EIC Accelerator"],
        cordisOrgId: o.id,
        eicRounds: [round],
        sources: [{ name: "CORDIS — EIC Accelerator", url: p.url }],
      });
    }
  }
  const records = [...byOrg.values()];
  for (const r of records) {
    const v = await verifiedCoords(r.lat, r.lon, r.hqCity, r._iso);
    delete r._iso;
    if (v) [r.lat, r.lon, r.geoPrecision] = [v.lat, v.lon, v.precision];
  }
  return { records };
}
