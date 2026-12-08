import type { Round, Startup } from "./types";

/**
 * Manual company edits, kept apart from the scraped data (public/data/overrides.json) so that
 * re-scrapes never overwrite them. Applied in the browser on top of startups.json.
 */
export interface CompanyPatch {
  isNew?: boolean; // company added by hand (not in the scraped data)
  hidden?: boolean; // remove from the atlas
  name?: string;
  summary?: string | null;
  industry?: string | null;
  tags?: string[];
  country?: string;
  countryCode?: string;
  hqCity?: string | null;
  lat?: number;
  lon?: number;
  valuationUsdB?: number | null;
  valuationDate?: string | null;
  founded?: number | null;
  employees?: number | null;
  website?: string | null;
  founders?: string[];
  investors?: string[];
  rounds?: Round[]; // manual rounds, merged with scraped ones
  reviewed?: boolean; // checked in the admin clean-up
  tier?: "confirmed" | "candidate"; // promote a register candidate
  editedAt?: string;
}
/** Patch fields that are review bookkeeping, not data edits. */
const META = new Set(["reviewed", "tier", "editedAt", "hidden"]);
export const isDataEdit = (p: CompanyPatch) => Object.keys(p).some((k) => !META.has(k));
export interface Overrides { updatedAt: string; companies: Record<string, CompanyPatch>; }
export const OVERRIDES_PATH = "public/data/overrides.json";
export const emptyOverrides = (): Overrides => ({ updatedAt: "", companies: {} });

const empty = (v: unknown) => v == null || v === "" || (Array.isArray(v) && v.length === 0);

export function completeness(s: Startup): Startup["completeness"] {
  const checks: Record<string, boolean> = {
    "HQ location": s.geoPrecision !== "country",
    Website: !empty(s.website),
    Description: !empty(s.summary),
    Founded: s.founded != null,
    Industry: !empty(s.industry),
    "Latest round": s.latestRound != null,
    Valuation: s.valuationUsdB != null,
    "Team size": s.employees != null,
    Founders: !empty(s.founders),
  };
  const missing = Object.keys(checks).filter((k) => !checks[k]);
  const have = 9 - missing.length;
  return { score: +(have / 9).toFixed(2), quality: have >= 7 ? "complete" : have >= 4 || checks.Valuation ? "partial" : "sparse", missing };
}

const blank = (id: string, p: CompanyPatch): Startup => ({
  id, name: p.name ?? id, legalName: null, summary: null, industry: null, tags: [], country: p.country ?? "", countryCode: p.countryCode ?? "",
  hqCity: null, lat: p.lat ?? 50, lon: p.lon ?? 10, geoPrecision: "city", valuationUsdB: null, valuationDate: null, valuationSource: null,
  latestRound: null, rounds: [], founded: null, employees: null, website: null, founders: [], yc: null, wikidata: null, wikipedia: null,
  sources: [], completeness: { score: 0, quality: "sparse", missing: [] }, signals: [], memos: [], investors: [],
});

export function applyPatch(base: Startup | undefined, id: string, p: CompanyPatch): Startup | null {
  if (p.hidden) return null;
  if (!base && !p.isNew) return null; // company disappeared from the scrape
  const s: Startup = { ...(base ?? blank(id, p)) };
  const { isNew: _n, hidden: _h, investors, rounds, editedAt: _e, ...fields } = p;
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) (s as unknown as Record<string, unknown>)[k] = v;
  if (p.lat !== undefined || p.hqCity !== undefined) s.geoPrecision = "city";
  if (p.valuationUsdB !== undefined) s.valuationSource = "Manual";
  if (investors) s.investors = investors.map((name) => ({ id: name.toLowerCase().replace(/\W+/g, "-"), name }));
  if (rounds?.length) {
    s.rounds = [...rounds, ...s.rounds].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
    s.latestRound = s.rounds[0];
  }
  if (isDataEdit(p)) {
    s.sources = [...s.sources.filter((x) => x.name !== "Manual edit"), { name: "Manual edit", url: "" }];
    s.manual = true;
  }
  s.completeness = completeness(s);
  return s;
}

export function applyOverrides(startups: Startup[], ov: Overrides): Startup[] {
  const ids = Object.keys(ov.companies);
  if (!ids.length) return startups;
  const byId = new Map(startups.map((s) => [s.id, s]));
  const out = startups.flatMap((s) => {
    const p = ov.companies[s.id];
    if (!p) return [s];
    const r = applyPatch(s, s.id, p);
    return r ? [r] : [];
  });
  for (const id of ids) if (!byId.has(id)) { const r = applyPatch(undefined, id, ov.companies[id]); if (r) out.push(r); }
  return out;
}
