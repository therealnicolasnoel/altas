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

export type SignalCategory = "pre-inception" | "research" | "grant" | "funding" | "patent" | "contract" | "news";

export interface Signal {
  id: string;
  category: SignalCategory;
  type: string; // "ERC Proof of Concept", "Patent granted", "Fund news", …
  newsType?: "startup" | "funding" | "fund";
  title: string;
  summary: string | null;
  date: string; // YYYY-MM-DD
  url: string;
  source: string;
  lat?: number;
  lon?: number;
  place?: string;
  countryCode?: string;
  org?: string;
  orgType?: string | null;
  partners?: string[];
  amountText?: string | null;
  amountLabel?: string;
  fund?: string | null;
  startupIds: string[];
}

export interface SignalDataset {
  generatedAt: string;
  counts: Partial<Record<SignalCategory, number>>;
  signals: Signal[];
}

/** Placeholder shapes for upcoming modules — extend as pipelines land. */
export interface Memo { id: string; title: string; author?: string; date: string; body: string; }
export interface InvestorRef { id: string; name: string; type?: string; round?: string; }

export interface Startup {
  id: string;
  name: string;
  legalName: string | null;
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
  manual?: boolean; // has admin edits (overrides.json)
  businessId?: string | null; // national company id (Finland: Y-tunnus)
  tier?: "confirmed" | "candidate"; // candidate = found in a register, not yet confirmed as a startup
  evidence?: string[]; // why a dedicated country scraper included it
  reviewed?: boolean; // checked by an admin
}

export interface Dataset {
  generatedAt: string;
  sources: { name: string; count: number; revid?: number }[];
  count: number;
  startups: Startup[];
}
