/** Industry research report (public/data/industries.json, built by scripts/build-industries.mjs). */
export interface Industry {
  id: string;
  name: string;
  companyCount: number;
  primaryCount: number;
  momentum: { recent: number; prior: number; changePct: number };
  takeaways: string[];
  fundingByYear: { year: number; rounds: number; usdM: number }[];
  signalsByQuarter: ({ q: string } & Record<string, number | string>)[];
  emerging: { term: string; recent: number; before: number; lift: number }[];
  countries: { iso: string; n: number }[];
  companyIds: string[];
  topCompanies: { id: string; score: number; recentSignals: number }[];
  recentRounds: { startupId: string; stage: string; date: string; amountText: string | null; amountUsdM: number | null; leadInvestors: string[] }[];
  signalIds: { patent: string[]; news: string[]; grant: string[]; contract: string[]; funding: string[] };
  news: { title: string; url: string; source: string; date: string }[];
  newsQuery: string;
  newsError: string | null;
}
export interface IndustriesFile { generatedAt: string; unclassified: number; industries: Industry[] }
