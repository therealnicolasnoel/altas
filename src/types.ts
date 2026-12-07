export type GeoPrecision = "address" | "city" | "country";
export type Quality = "complete" | "partial" | "sparse";

export interface Round {
  stage: string; // "Seed", "Series B", "Growth", "Undisclosed", "Debt", …
  date: string | null; // "2025-06" or "2025"
  amountText: string | null; // "€600M"
  amountUsdM: number | null;
  leadInvestors: string[];
  source: string;
  evidence: string; // sentence the round was extracted from
}

/** Placeholder shapes for upcoming modules — extend as pipelines land. */
export interface Signal { id: string; type: string; title: string; date: string; source?: string; url?: string; }
export interface Memo { id: string; title: string; author?: string; date: string; body: string; }
export interface InvestorRef { id: string; name: string; type?: string; round?: string; }

export interface Startup {
  id: string;
  name: string;
  summary: string | null;
  industry: string | null;
  tags: string[];
  country: string;
  countryCode: string;
  hqCity: string | null;
  lat: number;
  lon: number;
  geoPrecision: GeoPrecision;
  valuationUsdB: number | null;
  valuationDate: string | null;
  valuationSource: string | null;
  latestRound: Round | null;
  rounds: Round[];
  founded: number | null;
  employees: number | null;
  website: string | null;
  founders: string[];
  yc: { batch: string; stage: string | null; url: string } | null;
  wikidata: string | null;
  wikipedia: string | null;
  sources: { name: string; url: string }[];
  completeness: { score: number; quality: Quality; missing: string[] };
  signals: Signal[];
  memos: Memo[];
  investors: InvestorRef[];
}

export interface Dataset {
  generatedAt: string;
  sources: { name: string; count: number; revid?: number }[];
  count: number;
  startups: Startup[];
}
