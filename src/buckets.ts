import type { Startup } from "./types";

// Latest-round buckets: drive map colour, legend and the Round filter.
export const ROUND_BUCKETS = [
  { key: "Pre-seed / Seed", color: "#72CA9B" },
  { key: "Series A", color: "#4C90F0" },
  { key: "Series B", color: "#A984E8" },
  { key: "Series C", color: "#EC9A3C" },
  { key: "Series D+", color: "#E76A6E" },
  { key: "Growth / Late", color: "#F0B726" },
  { key: "EIC / Grant", color: "#2EE6D6" },
  { key: "Undisclosed", color: "#ABB3BF" },
  { key: "No round data", color: "#5F6B7C" },
] as const;
export type RoundBucket = (typeof ROUND_BUCKETS)[number]["key"];

export function roundBucket(s: Startup): RoundBucket {
  const stage = s.latestRound?.stage;
  if (!stage) return "No round data";
  if (/seed/i.test(stage)) return "Pre-seed / Seed";
  const m = stage.match(/^Series ([A-H])/);
  if (m) return m[1] === "A" ? "Series A" : m[1] === "B" ? "Series B" : m[1] === "C" ? "Series C" : "Series D+";
  if (/growth|ipo/i.test(stage)) return "Growth / Late";
  if (/eic|grant/i.test(stage)) return "EIC / Grant";
  return "Undisclosed";
}
export const roundColor = (s: Startup) => ROUND_BUCKETS.find((b) => b.key === roundBucket(s))!.color;

// Valuation buckets for the Valuation filter.
export const VALUATION_BUCKETS = [
  { key: "$10B+", min: 10, max: Infinity },
  { key: "$5–10B", min: 5, max: 10 },
  { key: "$2–5B", min: 2, max: 5 },
  { key: "$1–2B", min: 1, max: 2 },
  { key: "< $1B", min: 0, max: 1 },
  { key: "Unknown", min: NaN, max: NaN },
] as const;
export type ValuationBucket = (typeof VALUATION_BUCKETS)[number]["key"];

export function valuationBucket(s: Startup): ValuationBucket {
  const v = s.valuationUsdB;
  if (v == null) return "Unknown";
  return VALUATION_BUCKETS.find((b) => v >= b.min && v < b.max)?.key ?? "Unknown";
}
