// Signals from CORDIS (Horizon Europe):
//   pre-inception — ERC Proof of Concept: researchers funded to test commercial potential (usually no company yet)
//   research      — EIC Pathfinder / Transition: deep-tech research moving towards market
//   grant         — EIC Accelerator: startups awarded grant (+ equity)
import { loadCordis } from "../lib/cordis.mjs";
import { ISO_TO_COUNTRY } from "../lib/util.mjs";
import { saveGeoCache, verifiedCoords } from "../lib/geo.mjs";

const SINCE = "2023-01-01";
const fmtEur = (v) => (v == null ? null : v >= 1e6 ? `€${+(v / 1e6).toFixed(1)}M` : `€${Math.round(v / 1e3)}K`);
const iso2 = (c) => (c === "UK" ? "GB" : c === "EL" ? "GR" : c);
const brief = (t, n = 2) => (t ? t.split(/(?<=\.)\s+/).slice(0, n).join(" ").slice(0, 420) : null);
const titleCase = (s) => (s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s\-/(])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()) : s);

export async function cordisSignals(index) {
  const { projects, orgsByProject } = await loadCordis();
  const out = [];
  for (const p of projects.values()) {
    if (!p.signed || p.signed < SINCE) continue;
    const orgs = orgsByProject.get(p.id) ?? [];
    const lead = orgs.find((o) => o.role === "coordinator") ?? orgs[0];
    if (!lead || lead.lat == null || !ISO_TO_COUNTRY[lead.country]) continue; // Europe only

    const geo = await verifiedCoords(lead.lat, lead.lon, lead.city, lead.country);
    if (!geo) continue;
    const matched = [...new Set(orgs.map((o) => index.org({ cordisId: o.id, url: o.url, name: o.name, iso: o.country })).filter(Boolean))];
    const category = p.scheme === "HORIZON-ERC-POC" ? "pre-inception" : p.scheme === "HORIZON-EIC" ? "research" : "grant";
    const host = titleCase(lead.name);
    const partners = orgs.filter((o) => o !== lead).map((o) => titleCase(o.name));
    out.push({
      id: `cordis-${p.id}`,
      category,
      type: p.schemeLabel,
      title: category === "grant"
        ? `${host} wins ${p.schemeLabel} for ${p.acronym}`
        : category === "pre-inception"
          ? `Proof of Concept at ${host}: ${p.acronym} — ${p.title}`
          : `${p.acronym}: ${p.title}`,
      summary: brief(p.objective),
      date: p.signed,
      url: p.url,
      source: "CORDIS",
      lat: geo.lat, lon: geo.lon,
      place: [lead.city, ISO_TO_COUNTRY[lead.country]].filter(Boolean).join(", "),
      countryCode: iso2(lead.country),
      org: host,
      orgType: { PRC: "Company", HES: "University", REC: "Research organisation", PUB: "Public body", OTH: "Other" }[lead.activity] ?? null,
      partners: partners.slice(0, 12),
      amountText: fmtEur(category === "grant" ? lead.ecContribution ?? p.ecContribution : p.ecContribution),
      startupIds: matched,
    });
  }
  await saveGeoCache();
  return out;
}
