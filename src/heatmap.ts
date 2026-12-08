import type { Signal, Startup } from "./types";

/**
 * Trend heatmaps for actively covered countries. Each lens turns a company into a weight;
 * the map draws a heatmap of those weights and the panel summarises where they concentrate
 * and how they move over time. Adding a country to active coverage enables it here too.
 */
export interface TrendLens {
  key: string;
  label: string;
  help: string;
  weight: (s: Startup, ctx: Ctx) => number;
  /** Optional time split for a "rising / falling" readout: weight in the recent vs the previous window. */
  split?: (s: Startup, ctx: Ctx) => { recent: number; before: number };
  /** Sector lenses: compare the sector's share of recently founded companies with older ones. */
  sector?: boolean;
}
export interface Ctx { now: number; year: number; }

const text = (s: Startup) => `${s.industry ?? ""} ${s.tags.join(" ")} ${s.summary ?? ""}`;
const sectorLens = (key: string, label: string, re: RegExp, help: string): TrendLens => ({
  key, label, help, sector: true, weight: (s) => (re.test(text(s)) ? 1 : 0),
});
const monthsAgo = (d: string | null, now: number) => (d ? (now - Date.parse(d.length === 4 ? `${d}-07-01` : d.length === 7 ? `${d}-15` : d)) / (30.4 * 864e5) : Infinity);
const roundWeight = (amountUsdM: number | null) => 1 + (amountUsdM ? Math.log10(amountUsdM + 1) : 0);

export const TREND_LENSES: TrendLens[] = [
  { key: "density", label: "Startup density", help: "Where the companies are: one unit per company.", weight: () => 1 },
  {
    key: "momentum", label: "Funding momentum",
    help: "Rounds and registered share issues in the last 24 months, weighted up by round size.",
    weight: (s, c) => s.rounds.filter((r) => monthsAgo(r.date, c.now) <= 24).reduce((a, r) => a + roundWeight(r.amountUsdM), 0),
    split: (s, c) => ({
      recent: s.rounds.filter((r) => monthsAgo(r.date, c.now) <= 12).length,
      before: s.rounds.filter((r) => { const m = monthsAgo(r.date, c.now); return m > 12 && m <= 24; }).length,
    }),
  },
  {
    key: "new", label: "New companies", help: "Companies founded in the last four years.",
    weight: (s, c) => (s.founded != null && s.founded >= c.year - 3 ? 1 : 0),
    split: (s, c) => ({ recent: s.founded != null && s.founded >= c.year - 1 ? 1 : 0, before: s.founded === c.year - 2 || s.founded === c.year - 3 ? 1 : 0 }),
  },
  {
    key: "ip", label: "IP & EU research",
    help: "Patents, EU research grants and EIC awards linked to companies, last three years.",
    weight: () => 0, // computed from linked signals in buildHeat
  },
  sectorLens("deeptech", "Deep tech & R&D", /deep tech|r&d|research|quantum|semiconductor|photonic|space|satellite|laser|materials|robot|sensor|electronics|hardware/i, "Quantum, space, semiconductors, materials, robotics and other R&D-heavy companies."),
  sectorLens("software", "Software & AI", /software|saas|\bai\b|artificial intelligence|machine learning|data|cloud|platform|fintech/i, "Software, SaaS, AI and data companies."),
  sectorLens("games", "Gaming", /gam(e|es|ing)\b/i, "Game studios and gaming technology."),
  sectorLens("health", "Health & life science", /health|medtech|medical|pharma|biotech|diagnos|therap|clinic|wellness/i, "Healthtech, medtech, pharma and biotech."),
  sectorLens("climate", "Climate & energy", /energy|climate|clean|circular|battery|hydrogen|carbon|recycl|sustainab|solar|wind|bio-?based|forest/i, "Energy, climate, circular-economy and bio-based materials."),
];
export const lensOf = (k: string) => TREND_LENSES.find((l) => l.key === k) ?? TREND_LENSES[0];

export interface HeatResult {
  points: GeoJSON.FeatureCollection;
  total: number; // sum of weights
  companies: number; // companies with weight > 0
  cities: { city: string; value: number; share: number; trend: number | null }[];
  trend: { recent: number; before: number } | null; // time lenses
  sectorShift: { recentShare: number; olderShare: number; since: number } | null; // sector lenses
}

const IP_CATS = new Set(["patent", "grant", "research", "pre-inception"]);

export function buildHeat(lens: TrendLens, startups: Startup[], signalsByStartup: Map<string, Signal[]>, now = Date.now()): HeatResult {
  const year = new Date(now).getFullYear();
  const ctx: Ctx = { now, year };
  const weightOf = (s: Startup) => lens.key === "ip"
    ? (signalsByStartup.get(s.id) ?? []).filter((x) => IP_CATS.has(x.category) && monthsAgo(x.date, now) <= 36).length
    : lens.weight(s, ctx);

  // Approximate (country-level) positions would paint a false hotspot on the capital.
  const located = startups.filter((s) => s.geoPrecision !== "country");
  const rows = located.map((s) => ({ s, w: weightOf(s) })).filter((r) => r.w > 0);
  const total = rows.reduce((a, r) => a + r.w, 0);

  // Normalise so one heavy outlier doesn't wash out the ramp: cap at the 95th percentile.
  const sorted = rows.map((r) => r.w).sort((a, b) => a - b);
  const cap = sorted[Math.floor(sorted.length * 0.95)] || 1;
  const points: GeoJSON.FeatureCollection = {
    type: "FeatureCollection",
    features: rows.map(({ s, w }) => ({ type: "Feature", geometry: { type: "Point", coordinates: [s.lon, s.lat] }, properties: { w: Math.min(w / cap, 1.5) } })),
  };

  const byCity = new Map<string, { value: number; recent: number; before: number }>();
  for (const { s, w } of rows) {
    const k = s.hqCity ?? "—";
    const c = byCity.get(k) ?? { value: 0, recent: 0, before: 0 };
    c.value += w;
    if (lens.split) { const p = lens.split(s, ctx); c.recent += p.recent; c.before += p.before; }
    byCity.set(k, c);
  }
  const cities = [...byCity.entries()].sort((a, b) => b[1].value - a[1].value).slice(0, 8).map(([city, c]) => ({
    city, value: c.value, share: total ? c.value / total : 0,
    trend: lens.split && c.before + c.recent >= 4 ? (c.recent - c.before) / Math.max(c.before, 1) : null,
  }));

  let trend: HeatResult["trend"] = null;
  if (lens.split) {
    trend = { recent: 0, before: 0 };
    for (const s of located) { const p = lens.split(s, ctx); trend.recent += p.recent; trend.before += p.before; }
  }
  let sectorShift: HeatResult["sectorShift"] = null;
  if (lens.sector) {
    const since = year - 4;
    const recent = located.filter((s) => s.founded != null && s.founded >= since);
    const older = located.filter((s) => s.founded != null && s.founded < since);
    const share = (l: Startup[]) => (l.length ? l.filter((s) => weightOf(s) > 0).length / l.length : 0);
    sectorShift = { recentShare: share(recent), olderShare: share(older), since };
  }
  return { points, total, companies: rows.length, cities, trend, sectorShift };
}
