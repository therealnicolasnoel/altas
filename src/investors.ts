/** Tracked investors (public/data/investors.json, built by scripts/build-investors.mjs). */

export interface PortfolioCompany {
  name: string;
  website: string | null;
  country: string | null;
  status: "active" | "exited";
  partner: string | null;
  startupId: string | null; // matched company profile on the map
  source: string | null;
  via: "portfolio" | "rounds"; // listed on the firm's portfolio page, or named in round data
}

export interface Partner {
  name: string;
  title: string | null;
  focus: string | null;
  url: string | null;
  source: string | null;
  companies: { name: string; startupId: string | null }[];
}

export interface Investor {
  id: string;
  rank: number;
  name: string;
  website: string | null;
  hq: string;
  hqCity: string;
  country: string | null;
  lat: number | null;
  lon: number | null;
  group: string; // Finland | Sweden | Nordics | Pan-European
  fundStatus: string;
  currentFund: string;
  thesis: string;
  stageTicket: string;
  notes: string | null;
  summary: string | null;
  lookingFor: string[];
  sectors: string[];
  partners: Partner[];
  portfolio: PortfolioCompany[];
  sources: string[];
  caveats: string | null;
}

export interface InvestorsFile { generatedAt: string; source: string; investors: Investor[] }

export const FUND_STATUS_INTENT: Record<string, "success" | "primary" | "warning" | "none"> = {
  "New fund (≤12 mo)": "success",
  "Deploying": "primary",
  "Deploying + raising": "primary",
  "Evergreen / balance sheet": "none",
  "Slowing": "warning",
  "Unclear": "warning",
};

/** Firms that list a company, with the partner on it when known. */
export function investorsByStartup(investors: Investor[]) {
  const m = new Map<string, { investor: Investor; company: PortfolioCompany }[]>();
  for (const inv of investors) for (const c of inv.portfolio) {
    if (!c.startupId) continue;
    const partner = c.partner ?? inv.partners.find((p) => p.companies.some((x) => x.startupId === c.startupId))?.name ?? null;
    const list = m.get(c.startupId) ?? [];
    list.push({ investor: inv, company: { ...c, partner } });
    m.set(c.startupId, list);
  }
  return m;
}
