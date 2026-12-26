import type { Startup } from "./types";
import type { Investor } from "./investors";

/** Colours for up to eight investors at once (cycled). */
const PALETTE = ["#7C87E2", "#D9784E", "#A3A14E", "#D77C9C", "#9A6FB0", "#E0AD45", "#8AA05A", "#6B7FD1"];
const PER_INVESTOR = 25; // keep big programmes (EIC, YC) from turning into hairballs
const MAX_INVESTORS = 8;

let index: { pool: Startup[]; byInvestor: Map<string, Startup[]> } | null = null;
const byInvestorOf = (pool: Startup[]) => {
  if (index?.pool === pool) return index.byInvestor;
  const m = new Map<string, Startup[]>();
  for (const s of pool) {
    if (s.lat == null || s.lon == null) continue;
    for (const i of s.investors) { const l = m.get(i.id); if (l) l.push(s); else m.set(i.id, [s]); }
  }
  index = { pool, byInvestor: m };
  return m;
};

/** A curved arc between two points (quadratic Bézier, bulging sideways by distance). */
const arc = (a: [number, number], b: [number, number]): [number, number][] => {
  const [x1, y1] = a, [x2, y2] = b;
  const dx = x2 - x1, dy = y2 - y1, d = Math.hypot(dx, dy);
  const cx = (x1 + x2) / 2 - dy * 0.22, cy = (y1 + y2) / 2 + dx * 0.22;
  const n = Math.max(8, Math.min(48, Math.round(d * 4)));
  const pts: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    pts.push([u * u * x1 + 2 * u * t * cx + t * t * x2, u * u * y1 + 2 * u * t * cy + t * t * y2]);
  }
  return pts;
};

const weight = (s: Startup) => (s.valuationUsdB ?? 0) * 10 + (s.latestRound ? 1 : 0) + (s.latestRound?.date ?? "").localeCompare("2000");

/** Arcs from a company to the rest of each of its investors' portfolios (from our own round data). */
export function investorLinks(id: string, pool: Startup[]): GeoJSON.FeatureCollection | null {
  const self = pool.find((s) => s.id === id);
  if (!self || self.lat == null || self.lon == null || !self.investors.length) return null;
  const byInv = byInvestorOf(pool);
  const from: [number, number] = [self.lon, self.lat];
  const features: GeoJSON.Feature[] = [];
  const invs = [...new Map(self.investors.map((i) => [i.id, i])).values()]
    .map((i) => ({ i, list: (byInv.get(i.id) ?? []).filter((s) => s.id !== id) }))
    .filter((x) => x.list.length)
    .sort((a, b) => a.list.length - b.list.length) // specialists first: their links say more than mega-programmes
    .slice(0, MAX_INVESTORS);
  invs.forEach(({ i, list }, k) => {
    const color = PALETTE[k % PALETTE.length];
    const top = [...list].sort((a, b) => weight(b) - weight(a)).slice(0, PER_INVESTOR);
    for (const s of top) {
      features.push({ type: "Feature", geometry: { type: "LineString", coordinates: arc(from, [s.lon!, s.lat!]) },
        properties: { inv: i.name, color, to: s.name, toId: s.id, total: list.length } });
      features.push({ type: "Feature", geometry: { type: "Point", coordinates: [s.lon!, s.lat!] },
        properties: { inv: i.name, color, to: s.name, toId: s.id, end: 1 } });
    }
  });
  return features.length ? { type: "FeatureCollection", features } : null;
}

/** Arcs from an investor's office city to the companies in its portfolio. */
export function portfolioLinks(v: Investor, companies: Startup[]): GeoJSON.FeatureCollection | null {
  if (v.lat == null || v.lon == null || !companies.length) return null;
  const from: [number, number] = [v.lon, v.lat], color = PALETTE[0];
  const top = [...companies].filter((s) => s.lat != null).sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).slice(0, 150);
  return { type: "FeatureCollection", features: top.map((s) => ({ type: "Feature", geometry: { type: "LineString", coordinates: arc(from, [s.lon!, s.lat!]) },
    properties: { inv: v.name, color, to: s.name, toId: s.id, total: companies.length } })) };
}
