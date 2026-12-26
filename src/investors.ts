import type { Startup } from "./types";

/** One investor from public/data/investors.json (built by scripts/investors.mjs and scripts/portfolios.mjs). */
export interface Investor {
  id: string; name: string; website?: string; cc?: string; city?: string; lat?: number; lon?: number;
  kind?: "vc" | "pe"; listed?: number; page?: string; at?: string; // companies on its own portfolio page, the page, when it was read
  src: string[];
}
export interface InvestorData { at: string; investors: Investor[] }
export const C_INVESTOR = "#7C87E2";

/** Companies per investor id. */
export function portfolios(list: Startup[]): Map<string, Startup[]> {
  const m = new Map<string, Startup[]>();
  for (const s of list) for (const id of new Set(s.investors.map((i) => i.id))) { const l = m.get(id); if (l) l.push(s); else m.set(id, [s]); }
  return m;
}
