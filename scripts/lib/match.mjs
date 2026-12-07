// Index of startups.json for linking signals (orgs, patent applicants, contract winners,
// news headlines) back to companies.
import { domainOf, legalVariants, nameKey } from "./util.mjs";

// Startup names that are also everyday words: never matched in free text (headlines).
const COMMON = new Set([
  "remote", "bolt", "wise", "flow", "pitch", "matter", "shift", "form", "grip", "nest", "hive", "pulse", "spark",
  "wave", "scale", "atlas", "orbit", "nova", "arc", "base", "core", "edge", "loop", "mesh", "beam", "back market",
  "tier", "bird", "lime", "cars", "raft", "ivy", "notion", "voi", "dott", "plum", "zest", "bloom", "seed", "vital",
  "sense", "quantum", "unity", "fusion", "vision", "signal", "mind", "lens", "echo", "pilot", "harbor", "anchor",
]);

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function buildIndex(startups) {
  const byDomain = new Map(), byName = new Map(), byCordis = new Map(), byVariant = new Map();
  for (const s of startups) {
    const d = domainOf(s.website);
    if (d) byDomain.set(d, s.id);
    byName.set(`${nameKey(s.name)}|${s.countryCode}`, s.id);
    if (s.legalName) byName.set(`${nameKey(s.legalName)}|${s.countryCode}`, s.id);
    if (s.cordisOrgId) byCordis.set(s.cordisOrgId, s.id);
    for (const v of variantsFor(s)) byVariant.set(v.toUpperCase(), s.id);
  }
  // Headline matcher: case-sensitive whole-word names, longest first, skipping generic words.
  const textNames = startups
    .filter((s) => s.name.length >= 4 && !COMMON.has(s.name.toLowerCase()) && /[A-Z0-9]/.test(s.name[0]))
    .sort((a, b) => b.name.length - a.name.length);
  const textRe = textNames.length
    ? new RegExp(`(?<![\\w-])(${textNames.map((s) => escapeRe(s.name)).join("|")})(?![\\w-])`, "g") : null;
  const byExactName = new Map(textNames.map((s) => [s.name, s.id]));

  return {
    /** Match an organisation record (CORDIS org, etc.). */
    org({ cordisId, url, name, iso }) {
      return (cordisId && byCordis.get(cordisId)) || (domainOf(url) && byDomain.get(domainOf(url)))
        || byName.get(`${nameKey(name ?? "")}|${iso === "UK" ? "GB" : iso === "EL" ? "GR" : iso}`) || null;
    },
    /** Exact legal-name match (patent applicants, procurement winners). */
    legal(name) { return byVariant.get(String(name).trim().toUpperCase()) ?? null; },
    /** Startup ids mentioned in a headline. */
    text(t) {
      if (!textRe || !t) return [];
      return [...new Set([...t.matchAll(textRe)].map((m) => byExactName.get(m[1])).filter(Boolean))];
    },
  };
}

/** Exact-name forms worth looking up for a startup; generic one-word names are skipped. */
export function variantsFor(s) {
  if (s.name.length < 4 || COMMON.has(s.name.toLowerCase())) return s.legalName ? [s.legalName] : [];
  const v = new Set(legalVariants(s.name, s.countryCode));
  if (s.legalName) for (const x of legalVariants(s.legalName, s.countryCode)) v.add(x);
  return [...v];
}
