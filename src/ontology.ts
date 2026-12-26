/**
 * Ontology layer: the object types the map knows about, their properties, and the data sources
 * behind every property. The user's "view" (which sources are trusted, which properties and map
 * layers are shown) is applied on top of the raw data everywhere in the app.
 */
import type { Signal, Startup, Traction } from "./types";

export type SourceKind = "discovery" | "enrichment" | "signal" | "world";
export interface DataSource {
  id: string;
  label: string;
  kind: SourceKind;
  publisher: string;
  url: string;
  cadence: string;
  help: string;
}

export const SOURCES: DataSource[] = [
  // Where companies come from
  { id: "registers", label: "National trade registers", kind: "discovery", publisher: "PRH · Bolagsverket · Brønnøysund · CVR", url: "https://www.ytj.fi", cadence: "weekly",
    help: "Young tech and R&D companies found directly in the Finnish, Swedish, Norwegian and Danish company registers." },
  { id: "cordis", label: "CORDIS (EU research funding)", kind: "discovery", publisher: "European Commission", url: "https://cordis.europa.eu", cadence: "weekly",
    help: "Horizon Europe and Horizon 2020 SMEs, SME Instrument and EIC Accelerator winners." },
  { id: "startup-lists", label: "Official startup lists", kind: "discovery", publisher: "France · Italy · Portugal · European Commission", url: "https://data.enseignementsup-recherche.gouv.fr", cadence: "weekly",
    help: "Government lists: French research startups, i-Lab and i-Nov winners, Italian innovative-startup registers (some provinces), Portuguese certified startups, EU GovTech catalogue." },
  { id: "innovate-uk", label: "Innovate UK", kind: "discovery", publisher: "UK Research and Innovation", url: "https://www.ukri.org/publications/innovate-uk-funded-projects-since-2004/", cadence: "weekly", help: "Micro and small UK companies in Innovate UK funded projects since 2016/17." },
  { id: "htgf", label: "HTGF portfolio", kind: "discovery", publisher: "High-Tech Gründerfonds", url: "https://www.htgf.de/en/portfolio/", cadence: "weekly", help: "Portfolio of Germany's largest seed investor." },
  { id: "investors", label: "Investor portfolios", kind: "discovery", publisher: "Investors' own websites", url: "https://registers.esma.europa.eu", cadence: "weekly (each investor every two months)",
    help: "Companies on the portfolio pages of venture investors. Investors come from the EU venture fund register, Wikidata, national venture capital associations and funding rounds; company locations come from the companies' own websites." },
  { id: "ror", label: "ROR", kind: "discovery", publisher: "Research Organization Registry", url: "https://ror.org", cadence: "monthly", help: "Research-active companies founded since 2008." },
  { id: "web-research", label: "Web research", kind: "discovery", publisher: "Accelerators, VCs, ecosystem sites", url: "https://funding.tech.eu", cadence: "weekly",
    help: "Companies listed on portfolio pages, ecosystem directories and funding trackers." },
  { id: "yc", label: "Y Combinator directory", kind: "discovery", publisher: "yc-oss", url: "https://github.com/yc-oss/api", cadence: "weekly", help: "European YC companies." },
  { id: "wikipedia", label: "Wikipedia", kind: "discovery", publisher: "Wikimedia", url: "https://en.wikipedia.org/wiki/List_of_unicorn_startup_companies", cadence: "weekly", help: "Unicorn list and valuations." },
  { id: "wikidata", label: "Wikidata", kind: "discovery", publisher: "Wikimedia", url: "https://www.wikidata.org", cadence: "weekly", help: "Entities typed as startup companies." },
  { id: "curated", label: "Curated / other", kind: "discovery", publisher: "Manual edits and smaller sources", url: "", cadence: "on edit", help: "Hand-entered or corrected data and small one-off sources." },
  // What is added to companies
  { id: "tranco", label: "Tranco web ranking", kind: "enrichment", publisher: "Tranco (KU Leuven et al.)", url: "https://tranco-list.eu", cadence: "weekly", help: "Popularity rank of the company domain among the top 1M sites." },
  { id: "wayback", label: "Internet Archive", kind: "enrichment", publisher: "Wayback Machine", url: "https://web.archive.org", cadence: "weekly (incremental)", help: "First archived capture of the company website." },
  { id: "jobs", label: "Public job boards", kind: "enrichment", publisher: "Greenhouse · Lever · Ashby · Workable · Recruitee", url: "", cadence: "weekly", help: "Open roles published on the company's applicant-tracking board." },
  { id: "companies-house", label: "Companies House", kind: "enrichment", publisher: "UK government", url: "https://download.companieshouse.gov.uk/en_output.html", cadence: "monthly", help: "UK company number, incorporation date, status and SIC activity." },
  { id: "sirene", label: "SIRENE / RNE", kind: "enrichment", publisher: "INSEE · INPI (France)", url: "https://recherche-entreprises.api.gouv.fr", cadence: "weekly", help: "French SIREN, creation date, headcount band, officers and published accounts." },
  { id: "openalex", label: "OpenAlex", kind: "enrichment", publisher: "OurResearch", url: "https://openalex.org", cadence: "weekly", help: "Research papers, citations and topics by company." },
  { id: "ukri", label: "UKRI Gateway to Research", kind: "enrichment", publisher: "UK Research and Innovation", url: "https://gtr.ukri.org", cadence: "weekly", help: "UK public R&D grants (Innovate UK, research councils)." },
  // Events
  { id: "sig-cordis", label: "CORDIS grants", kind: "signal", publisher: "European Commission", url: "https://cordis.europa.eu", cadence: "weekly", help: "ERC Proof of Concept, EIC Transition/Pathfinder and EIC Accelerator wins." },
  { id: "sig-registers", label: "Register share issues", kind: "signal", publisher: "PRH · Brønnøysund", url: "", cadence: "weekly", help: "New shares registered in the trade register." },
  { id: "sig-epo", label: "European Patent Office", kind: "signal", publisher: "EPO", url: "https://www.epo.org", cadence: "weekly", help: "Patent applications and grants." },
  // Physical world
  { id: "osm", label: "OpenStreetMap (Overpass)", kind: "world", publisher: "OpenStreetMap contributors (ODbL)", url: "https://www.openstreetmap.org", cadence: "monthly",
    help: "Universities, research institutes, coworking, incubators, data centres, cable landings, factories, power plants, ports, airports, rail stations, public webcams." },
  { id: "peeringdb", label: "PeeringDB", kind: "world", publisher: "PeeringDB (community-maintained, CC0-like terms)", url: "https://www.peeringdb.com", cadence: "on rebuild", help: "Colocation data centres and internet exchanges, with operators and connected-network counts." },
  { id: "wri", label: "Global Power Plant Database", kind: "world", publisher: "World Resources Institute (CC BY 4.0)", url: "https://datasets.wri.org/dataset/globalpowerplantdatabase", cadence: "static (2021)", help: "Power plants of 100 MW or more: fuel, capacity, owner and commissioning year." },
  { id: "openinframap", label: "OpenInfraMap", kind: "world", publisher: "OpenInfraMap (OSM data)", url: "https://openinframap.org", cadence: "live tiles", help: "Power grid and telecom / submarine cable lines." },
  { id: "eurostat", label: "Eurostat regional statistics", kind: "world", publisher: "Eurostat · GISCO", url: "https://ec.europa.eu/eurostat", cadence: "yearly", help: "GDP per inhabitant, R&D spend and high-tech employment by NUTS 2 region." },
  { id: "terrain", label: "Terrain & 3D buildings", kind: "world", publisher: "AWS Terrain Tiles · OpenFreeMap", url: "https://openfreemap.org", cadence: "live tiles", help: "Elevation for the dark terrain basemap (relief and 3D) and building heights for 3D buildings." },
  { id: "sig-ted", label: "TED public contracts", kind: "signal", publisher: "EU Publications Office", url: "https://ted.europa.eu", cadence: "weekly", help: "Public-procurement contract awards." },
];
export const sourceOf = (id: string) => SOURCES.find((s) => s.id === id);

export const signalSourceOf = (s: Signal) =>
  s.source === "CORDIS" ? "sig-cordis" : s.category === "funding" ? "sig-registers" : s.category === "patent" ? "sig-epo" : s.category === "contract" ? "sig-ted" : "sig-cordis";

// Traction properties and the enrichment source each comes from.
export const TRACTION_SOURCE: Record<keyof Traction, string> = {
  webRank: "tranco", webSince: "wayback", openRoles: "jobs", registered: "companies-house", regStatus: "companies-house",
  headcount: "sirene", papers: "openalex", grants: "ukri",
};

/** Company properties: what the Inspector shows, and where each value comes from. */
export interface Property { key: string; label: string; sources: string[]; group: "Identity" | "Funding" | "Location" | "Team" | "Traction" | "Provenance" }
export const PROPERTIES: Property[] = [
  { key: "round", label: "Latest round", group: "Funding", sources: ["wikipedia", "web-research", "cordis", "curated"] },
  { key: "valuation", label: "Valuation", group: "Funding", sources: ["wikipedia", "curated"] },
  { key: "fundingHistory", label: "Funding history", group: "Funding", sources: ["web-research", "cordis", "wikipedia"] },
  { key: "sector", label: "Sector", group: "Identity", sources: ["web-research", "cordis", "registers"] },
  { key: "industry", label: "Industry", group: "Identity", sources: ["web-research", "cordis", "registers"] },
  { key: "tags", label: "Tags", group: "Identity", sources: ["web-research", "yc"] },
  { key: "website", label: "Website", group: "Identity", sources: ["web-research", "registers", "wikidata"] },
  { key: "yc", label: "Y Combinator", group: "Identity", sources: ["yc"] },
  { key: "businessId", label: "Business ID", group: "Identity", sources: ["registers"] },
  { key: "evidence", label: "Why listed", group: "Provenance", sources: ["registers", "cordis", "web-research"] },
  { key: "hq", label: "Headquarters", group: "Location", sources: ["registers", "web-research", "wikidata"] },
  { key: "coords", label: "Coordinates", group: "Location", sources: ["registers", "web-research"] },
  { key: "founded", label: "Founded", group: "Team", sources: ["registers", "wikidata", "web-research"] },
  { key: "employees", label: "Team size", group: "Team", sources: ["wikidata", "web-research"] },
  { key: "founders", label: "Founders", group: "Team", sources: ["web-research", "yc"] },
  { key: "webRank", label: "Web rank", group: "Traction", sources: ["tranco"] },
  { key: "webSince", label: "Website since", group: "Traction", sources: ["wayback"] },
  { key: "openRoles", label: "Open roles", group: "Traction", sources: ["jobs"] },
  { key: "registered", label: "Incorporated (register)", group: "Traction", sources: ["companies-house", "sirene"] },
  { key: "headcount", label: "Headcount band", group: "Traction", sources: ["sirene"] },
  { key: "papers", label: "Research papers", group: "Traction", sources: ["openalex"] },
  { key: "grants", label: "UK R&D grants", group: "Traction", sources: ["ukri"] },
  { key: "objectId", label: "Object ID", group: "Provenance", sources: [] },
  { key: "provenance", label: "Provenance list", group: "Provenance", sources: [] },
];

/** Traction overlay: one map layer per raw data feed, drawn at the company's position. */
export interface TractionLayer { key: string; label: string; color: string; source: string; value: (t: Traction) => number | null; unit: (t: Traction) => string; shape: "square" | "diamond" }
export const TRACTION_LAYERS: TractionLayer[] = [
  { key: "hiring", label: "Hiring", color: "#32A467", source: "jobs", shape: "square",
    value: (t) => t.openRoles ?? null, unit: (t) => `${t.openRoles} open roles` },
  { key: "web", label: "Web traffic", color: "#4C90F0", source: "tranco", shape: "square",
    // Rank 1 → 6, rank 1M → 0: log scale so the top sites stand out.
    value: (t) => (t.webRank ? Math.max(0.3, 6 - Math.log10(t.webRank)) : null), unit: (t) => `Tranco #${t.webRank?.toLocaleString("en-US")}` },
  { key: "research", label: "Research output", color: "#9D3F9D", source: "openalex", shape: "diamond",
    value: (t) => t.papers ?? null, unit: (t) => `${t.papers} papers` },
  { key: "grants", label: "UK R&D grants", color: "#D1980B", source: "ukri", shape: "diamond",
    value: (t) => t.grants ?? null, unit: (t) => `${t.grants} UKRI grants` },
  { key: "registered", label: "Register record", color: "#B6D94C", source: "companies-house", shape: "square",
    value: (t) => (t.registered ? 1 : null), unit: (t) => `Incorporated ${t.registered}${t.regStatus ? ` · ${t.regStatus}` : ""}${t.headcount ? ` · ${t.headcount} staff` : ""}` },
  { key: "web-age", label: "Website age", color: "#2EE6D6", source: "wayback", shape: "diamond",
    value: (t) => (t.webSince ? Math.max(0.3, new Date().getFullYear() - Number(t.webSince.slice(0, 4))) : null), unit: (t) => `Online since ${t.webSince}` },
];

// ---- The user's view ---------------------------------------------------------------------------

export interface OntologyView {
  off: string[]; // disabled source ids
  hidden: string[]; // hidden property keys
}
export const DEFAULT_VIEW: OntologyView = { off: [], hidden: [] };
const KEY = "ontology.view";
export const loadView = (): OntologyView => {
  try { return { ...DEFAULT_VIEW, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { return DEFAULT_VIEW; }
};
export const saveView = (v: OntologyView) => localStorage.setItem(KEY, JSON.stringify(v));

/** Built-in views ("lenses" over the same data). */
export const PRESETS: { key: string; label: string; help: string; view: OntologyView }[] = [
  { key: "all", label: "Everything", help: "All sources and properties.", view: DEFAULT_VIEW },
  { key: "official", label: "Official records only", help: "Only government registers and EU data; no web research, Wikipedia or job boards.",
    view: { off: ["web-research", "yc", "wikipedia", "wikidata", "curated", "tranco", "wayback", "jobs", "openalex"], hidden: [] } },
  { key: "traction", label: "Traction scout", help: "Everything, with the list focused on funding and traction properties.",
    view: { off: [], hidden: ["sector", "tags", "coords", "businessId", "evidence", "objectId", "provenance"] } },
  { key: "deeptech", label: "Deep-tech / research", help: "Research-led sources: registers, CORDIS, OpenAlex, UKRI and patents.",
    view: { off: ["web-research", "yc", "wikipedia", "wikidata", "tranco", "wayback", "jobs", "sig-ted"], hidden: [] } },
];

/** Apply the view to a company: drop it if none of its discovery sources is on; strip traction from disabled sources. */
export function applyView(list: Startup[], view: OntologyView): Startup[] {
  if (!view.off.length) return list;
  const off = new Set(view.off);
  const out: Startup[] = [];
  for (const s of list) {
    const src = s.src?.length ? s.src : ["curated"];
    if (src.every((g) => off.has(g))) continue;
    if (!s.traction) { out.push(s); continue; }
    const t: Traction = {};
    for (const [k, v] of Object.entries(s.traction) as [keyof Traction, never][]) {
      const from = k === "registered" || k === "regStatus" ? (s.countryCode === "FR" ? "sirene" : "companies-house") : TRACTION_SOURCE[k];
      if (!off.has(from)) t[k] = v;
    }
    out.push({ ...s, traction: Object.keys(t).length ? t : undefined });
  }
  return out;
}
