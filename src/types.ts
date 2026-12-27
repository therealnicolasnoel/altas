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

export type SignalCategory = "pre-inception" | "research" | "grant" | "funding" | "patent" | "contract";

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

/** Keyless enrichment summary (scripts/enrich.mjs); always loaded. */
export interface Traction {
  webRank?: number; // Tranco top-1M rank (lower = more traffic)
  webSince?: string; // first Wayback Machine capture
  openRoles?: number; // open roles on a public job board
  registered?: string; // incorporation / creation date in the national register
  regStatus?: string;
  headcount?: string; // register headcount band (France)
  papers?: number; // OpenAlex research works
  grants?: number; // UK public R&D grants (UKRI)
}
/** Full enrichment detail; loaded when a company is opened. */
export interface TractionDetail {
  web: { rank: number; domain: string } | null;
  seen: { firstSeen: string } | null;
  jobs: { provider: string; board: string; open: number; jobs: { title: string; location: string | null; url: string; updated: string | null }[] } | null;
  register: { register: string; id: string; url: string; legalName: string; created: string | null; status: string | null; activity: string | null; headcount?: string | null; category?: string | null; town?: string | null;
    officers?: { name: string; role: string | null }[]; financials?: { year: string; revenue: number | null; netResult: number | null; currency: string } | null; ambiguous?: boolean } | null;
  research: { id: string; url: string; works: number; citations: number; worksLast3y: number; topics: string[] } | null;
  grants: { org: string; orgId: string; count: number; projects: { title: string; funder: string | null; start: string | null; category: string | null; url: string }[] } | null;
}

/** Rules: scripts/lib/relevance.mjs. "other" is removed from the dataset on every scrape. */
export type StartupGroup = "startup" | "registered" | "other";

export interface Startup {
  group?: StartupGroup;
  score?: number; // 0-100, how much public evidence there is
  groupWhy?: string[]; // points and reasons behind the score (loaded with the company panel)
  groupKind?: string; // why it is not counted as a startup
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
  traction?: Traction;
  src?: string[]; // ontology discovery-source groups (scripts/slim-data.mjs)
  tractionDetail?: TractionDetail | null;
  /** Where gap-filled values came from (scripts/fill.mjs), e.g. { founded: "Companies House" }. */
  filled?: Record<string, string>;
  /** Comparable description (scripts/describe.mjs): same parts for every company. */
  product?: string;
  customer?: string;
  similar?: [id: string, name: string][]; // closest by meaning (scripts/vectors.mjs)
  profile?: { product?: string; customer?: string; problem?: string; how?: string; url?: string | null; at?: string; raised?: { v: string; url: string } };
}

export interface Dataset {
  generatedAt: string;
  sources: { name: string; count: number; revid?: number }[];
  count: number;
  startups: Startup[];
}
