/**
 * Per-country coverage. "scraped" (default): only the generic Europe-wide sources.
 * "active": the country gets dedicated work — its own scrapers, AI analysis, manual curation.
 * Edited in #/admin → Coverage, published to public/data/coverage.json.
 */
export type CoverageStatus = "active" | "scraped";
export interface CountryCoverage { status: CoverageStatus; note: string; since: string | null; }
export interface Coverage { updatedAt: string; countries: Record<string, CountryCoverage>; } // keyed by ISO2 (GB, FI, …)

export const COVERAGE_PATH = "public/data/coverage.json";
export const emptyCoverage = (): Coverage => ({ updatedAt: "", countries: {} });
export const activeIsos = (c: Coverage) => Object.entries(c.countries).filter(([, v]) => v.status === "active").map(([iso]) => iso);

export const COVERAGE_COLOR = "#2EE6D6";
export const COVERAGE_LABEL: Record<CoverageStatus, string> = { active: "Actively covered", scraped: "Scraped" };
export const COVERAGE_HELP: Record<CoverageStatus, string> =
  { active: "Dedicated scrapers and analysis for this country, beyond the Europe-wide sources.", scraped: "Europe-wide sources only." };
