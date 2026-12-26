import type { Startup } from "./types";

// Latest-round buckets: drive map colour, legend and the Round filter.
export const ROUND_BUCKETS = [
  { key: "Pre-seed / Seed", color: "#8AA05A" },
  { key: "Series A", color: "#5B8FB8" },
  { key: "Series B", color: "#9A6FB0" },
  { key: "Series C", color: "#D9784E" },
  { key: "Series D+", color: "#C4574F" },
  { key: "Growth / Late", color: "#E0AD45" },
  { key: "EIC / Grant", color: "#4E9C8B" },
  { key: "Undisclosed", color: "#D77C9C" },
  { key: "No round data", color: "#A39D94" },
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
