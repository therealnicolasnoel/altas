export type GeoPrecision = "address" | "city" | "country";

/** Placeholder shapes for upcoming modules — extend as pipelines land. */
export interface Signal { id: string; type: string; title: string; date: string; source?: string; url?: string; }
export interface Memo { id: string; title: string; author?: string; date: string; body: string; }
export interface InvestorRef { id: string; name: string; type?: string; round?: string; }

export interface Startup {
  id: string;
  name: string;
  summary: string | null;
  industry: string;
  country: string;
  countryCode: string;
  hqCity: string | null;
  lat: number;
  lon: number;
  geoPrecision: GeoPrecision;
  valuationUsdB: number | null;
  valuationDate: string | null;
  founded: number | null;
  employees: number | null;
  website: string | null;
  founders: string[];
  wikidata: string | null;
  wikipedia: string | null;
  sources: { name: string; url: string }[];
  signals: Signal[];
  memos: Memo[];
  investors: InvestorRef[];
}

export interface Dataset {
  generatedAt: string;
  source: { page: string; revid: number };
  count: number;
  startups: Startup[];
}
