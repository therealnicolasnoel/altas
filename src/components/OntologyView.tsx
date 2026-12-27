import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Switch, type IconName } from "@blueprintjs/core";
import type { Signal, Startup } from "../types";
import type { TrendData } from "../trends";
import { PRESETS, PROPERTIES, SOURCES, TRACTION_SOURCE, signalSourceOf, sourceOf, type OntologyView as View, type Property } from "../ontology";
import { LAYERS, ORDER, createStack, isLayer, sourceSpot, type LayerKey, type Part } from "../ontologyStack";
import { vectorColor, vectorOf, type Semantic } from "../semantic";

const has: Record<string, (s: Startup) => boolean> = {
  round: (s) => !!s.latestRound, valuation: (s) => s.valuationUsdB != null, fundingHistory: (s) => s.rounds.length > 0,
  sector: (s) => !!s.industry, industry: (s) => !!s.industry, tags: (s) => s.tags.length > 0, website: (s) => !!s.website,
  yc: (s) => !!s.yc, businessId: (s) => !!s.businessId, evidence: () => true, hq: (s) => !!s.hqCity, coords: (s) => s.geoPrecision !== "country",
  founded: (s) => s.founded != null, employees: (s) => s.employees != null, founders: (s) => s.founders.length > 0,
  webRank: (s) => s.traction?.webRank != null, webSince: (s) => !!s.traction?.webSince, openRoles: (s) => s.traction?.openRoles != null,
  registered: (s) => !!s.traction?.registered, headcount: (s) => !!s.traction?.headcount, papers: (s) => s.traction?.papers != null,
  grants: (s) => s.traction?.grants != null, objectId: () => true, provenance: () => true,
};
const fmt = (n?: number | null) => (n == null ? "–" : n.toLocaleString("en-US"));
const pct = (n: number, d: number) => (d ? `${n >= d ? 100 : Math.round((n / d) * 1000) / 10}%` : "–");
const list = (x: string[]) => (x.length < 2 ? x.join("") : `${x.slice(0, -1).join(", ")} and ${x[x.length - 1]}`);

/** A map layer in the user's view: what it is, whether it is on the map, its controls and the sources that feed it. */
export interface OntLayer {
  key: string; label: string; icon: IconName; color: string; group: "Map layers" | "Model";
  count?: number | null; unit?: string; on?: boolean; onToggle?: (v: boolean) => void;
  sources?: string[]; // ontology source ids feeding this layer
  body?: ReactNode;
}
export type OntPage = "map" | "table" | "trends" | "investors" | "semantic" | "signals" | "card";

interface Doc { t: string; pts?: string[]; f?: string[]; go?: OntPage }
const LAYER_DOC: Record<LayerKey, Doc> = {
  sources: { t: "Everything on the map comes from open, public sources. None of them needs an account or a key. Switch one off and what only it knows disappears from the whole site.", pts: ["Licensed databases are left out on purpose, so everything here can be shown publicly.", "Sites that ask automated visitors to stay away are not read."] },
  collect: { t: "The scrapers. They read each source at the pace it allows, turn every answer into the same kind of record and fill in what is missing.", pts: ["Every day: investor portfolios, new companies, open jobs, contracts and share issues.", "Every Sunday: a full rebuild from every source and register."], f: ["scripts/update.mjs", "scripts/scrape-europe.mjs"] },
  store: { t: "There is no server. The data is a set of files that are published together with the site, and your browser reads them directly.", f: ["public/data/"] },
  learn: { t: "Turns raw records into something you can compare: which companies are startups, how much evidence there is, what each one does and which ones are alike.", pts: ["Most of it is counting and geometry. One part uses a language model, and it only restates what the company says about itself."] },
  view: { t: "Your control room. What you choose here is applied to the data before any page shows it: which sources count, which properties are visible and what is drawn on the map.", pts: ["Sources and properties are remembered in this browser. Nothing is sent anywhere and nobody else sees your choices."], f: ["src/ontology.ts"] },
  graph: { t: "The heart of the system. Behind every page is the same set of connected things: companies, the people and investors behind them, their rounds and signals, and where they are. Each page is a different way of asking this a question." },
  apps: { t: "The pages of the site. They hold no data of their own. Each one reads the connected objects below it, through your view." },
};
const COLLECTOR: Record<string, string> = { investors: "crawler", osm: "places", peeringdb: "places", wri: "places", eurostat: "places", openinframap: "l:infra", terrain: "l:terrain" };
const readBy = (id: string, kind: string) => COLLECTOR[id] ?? (kind === "discovery" ? "scrapers" : kind === "enrichment" ? "enrich" : "events");

const DOC: Record<string, Doc> = {
  scrapers: { t: "Every country runs the same steps, and Finland, Sweden, Norway and Denmark also have a reader of their own for the national company register. Official startup lists and EU grant files add companies everywhere else.", pts: ["The same company often arrives from several sources. It is joined into one record that remembers each of them."], f: ["scripts/scrape.mjs", "scripts/expand.mjs", "scripts/countries.mjs"] },
  crawler: { t: "Finds the portfolio page of each investor and reads which companies are on it. Companies that are not on the map yet are looked up on their own website and added when they say they are based in Europe.", pts: ["Every portfolio page is read again within about a week.", "A company is linked when its website matches, or its name is exact and unique."], f: ["scripts/investors.mjs", "scripts/portfolio-crawl.mjs", "scripts/portfolios.mjs"] },
  enrich: { t: "Looks each company up in registers, grant files, job boards, web rankings and research indexes to fill the gaps. Empty fields are filled, known values are never overwritten.", pts: ["A filled value remembers where it came from."], f: ["scripts/enrich.mjs", "scripts/fill.mjs"] },
  events: { t: "Collects dated events: research grants, share issues, patents and public contracts. Each is placed on the map and linked to the company it is about.", pts: ["Linked records for the trends, such as clinical studies, open AI models and satellites, are gathered the same way."], f: ["scripts/build-signals.mjs", "scripts/trends.mjs"] },
  websites: { t: "Finds the official website of companies that have none on record. A site is only accepted when its own text confirms that it belongs to the company.", f: ["scripts/websites.mjs"] },
  reader: { t: "Reads company websites for founders, product, customers and figures. The text is used to describe and compare startups.", pts: ["A founder is only shown with a link to the page that names them.", "The full page texts stay on the computer that runs the reader. They are not published."], f: ["scripts/profiles.mjs", "scripts/founders.mjs"] },
  dataset: { t: "One record per company, however many sources it came from, with its rounds, investors, founders and activity. The site loads a lighter copy and fetches the rest when you open a company.", f: ["public/data/startups.json", "scripts/slim-data.mjs"] },
  check: { t: "Every update is compared with the version before it. If far too much has disappeared, a source was probably down: the old files stay, and nothing broken reaches the site.", f: ["scripts/check-update.mjs"] },
  places: { t: "Universities, data centres, power plants, ports and other places, plus figures for Europe’s regions. They change slowly, so they are kept as files of their own.", f: ["scripts/places.mjs", "scripts/infra.mjs"] },
  vecstore: { t: "The numbers that stand for what each startup does, and a list of words that lets your browser search by meaning on its own.", pts: ["Each startup’s 768 numbers are compressed to 128 for the site."], f: ["public/data/semantic.json", "public/data/semantic-words.json"] },
  filter: { t: "Decides which companies are startups. Companies that an official register lists as closed are removed, and so are service firms, trades and property businesses. The rest are split into startups and registered entities.", pts: ["Nothing is blocked for good. A company that raises money or wins an award later comes back at the next rebuild."], f: ["scripts/relevance.mjs", "scripts/closed.mjs"] },
  score: { t: "A number from 0 to 100 for how much public, dated evidence there is about a company: funding, awards, investors, patents, hiring.", pts: ["It says how much there is to see, not how good an investment is."], f: ["scripts/lib/relevance.mjs"] },
  describe: { t: "Startups describe themselves in very different ways. A small, free AI model reads each one and answers the same four questions: what the product is, who it is for, which problem it solves and how it works.", pts: ["The model is Llama 3.2. It runs on an ordinary computer, not on an AI company’s servers.", "The best-documented startups are read first. Not all have been read yet."], f: ["scripts/describe.mjs"] },
  vectors: { t: "A second model turns those four answers and the company’s website text into numbers that stand for their meaning. Startups that do similar things get similar numbers, even when they use different words.", pts: ["The model is nomic-embed-text, which is free and open.", "Company and investor names are taken out first, so nothing matches on a name.", "Country, stage and funding are not included. Those are filters."], f: ["scripts/vectors.mjs"] },
  clusters: { t: "Startups with similar vectors are grouped into topics. Nobody decides the topics beforehand. Each is named after the words that set it apart from the others.", pts: ["The method is k-means. The layout of the semantic map comes from UMAP, which keeps close meanings close together."], f: ["scripts/vectors.mjs"] },
  trends: { t: "Ten themes, such as compute and power, defence or robotics. Each gathers the companies that match it and counts what the open data shows about them.", pts: ["Linked records: EU contracts, clinical studies, open models on Hugging Face and satellites in the public catalogue.", "It describes. It does not give advice."], f: ["src/trends.ts", "scripts/trends.mjs"] },
  presets: { t: "Ready-made views over the same data. Picking one sets the source and property switches for you." },
  properties: { t: "What is shown about a company. Switch a property off and it disappears from the company card. The percentage is how many of the companies you see now have it." },
  company: { t: "The centre of everything. One record per company, with where it came from, what it does and everything linked to it. Each also points to the startups most like it.", go: "table" },
  investor: { t: "Funds, accelerators and other investors that back European companies, linked to their portfolios.", go: "investors" },
  round: { t: "Money raised: stage, date, amount and who led it, when an open source says so.", pts: ["Most rounds are never published in an open source, so a company without rounds here may well have raised."] },
  founder: { t: "People named as founders by the company itself, its investor’s page about it, or Wikipedia.", pts: ["Only names, job titles and the page that names them are kept."] },
  signal: { t: "A dated event with a public record behind it: a research grant, share issue, patent or public contract.", go: "signals" },
  topic: { t: "A group of startups that do similar things, found from their vectors.", go: "semantic" },
  country: { t: "Where a company is based. Coordinates come from its address when it is known, otherwise from its city.", go: "map" },
  place: { t: "Something physical near the companies: a university, data centre, power plant, port or cable landing.", go: "map" },
  map: { t: "Europe as a globe or a flat map, with companies, signals and places drawn where they are.", go: "map" },
  table: { t: "Every startup and investor in rows you can sort, filter and export. Switch the search to Meaning to describe what you are looking for.", go: "table" },
  trendpage: { t: "The ten themes with their figures, the research behind them and their companies on the map.", go: "trends" },
  investorpage: { t: "Pick an investor to see its portfolio on the map and in a list.", go: "investors" },
  semantic: { t: "Startups placed by what they do instead of where they are. Close together means alike. Describe an idea to see the closest ones.", go: "semantic" },
  signalpage: { t: "Recent events by type, on the map and in a list, for the period you choose.", go: "signals" },
  card: { t: "Everything known about one company: rounds, investors, founders, signals, similar startups and the link behind each fact.", go: "card" },
};
const MAP_LAYER_DOC: Record<string, string> = {
  companies: "Filter which companies are on the map and in the table, by round, valuation, country and signal.",
  signals: "Events drawn on the map. Choose the period and which types to show.",
  traction: "Signs of activity drawn at a company’s position: hiring, web traffic, research and more.",
  network: "Lines from a selected company to others with the same investors.",
  infra: "The physical world around the companies: places, power grid and cables.",
  regions: "Colours the regions of Europe by an economic figure.",
  terrain: "The shape of the land and 3D buildings under the map.",
};
const MAP_LAYER_SHAPE: Record<string, string> = { companies: "office", signals: "pulse", traction: "chart", network: "web", infra: "rack", regions: "grid", terrain: "hills" };
const MAP_LAYER_TO: Record<string, string[]> = { companies: ["company"], signals: ["signal", "events"], traction: ["enrich"], network: ["investor", "company"], infra: ["place", "places"], regions: ["places"], terrain: ["map"] };

const SHORT: Record<string, string> = { registers: "Trade registers", cordis: "CORDIS", "startup-lists": "Startup lists", yc: "Y Combinator", curated: "Curated", tranco: "Tranco", jobs: "Job boards", sirene: "SIRENE", ukri: "UKRI", "sig-registers": "Share issues", "sig-epo": "Patent Office", "sig-ted": "TED contracts", osm: "OpenStreetMap", wri: "Power plants", eurostat: "Eurostat", terrain: "Terrain" };
const nth: Record<string, number> = {};
const SOURCE_PARTS: Part[] = SOURCES.map((s) => { const i = nth[s.kind] = (nth[s.kind] ?? -1) + 1, [x, y] = sourceSpot(s.kind, i); return { k: `s:${s.id}`, layer: "sources", name: SHORT[s.id] ?? s.label, shape: "cube", x, y, group: s.kind, to: [readBy(s.id, s.kind)], live: s.id === "openinframap" || s.id === "terrain" }; });
const P = (layer: LayerKey, rows: [string, string, string, number, number, string[]][]): Part[] => rows.map(([k, name, shape, x, y, to]) => ({ k, layer, name, shape, x, y, to }));
const FIXED: Part[] = [
  ...P("collect", [
    ["scrapers", "Country scrapers", "rack", -8.4, 8.6, ["dataset", "filter"]], ["crawler", "Investor crawler", "fork", -5.3, 8.6, ["investor", "dataset"]], ["events", "Event readers", "queue", -2.2, 8.6, ["signal", "trends"]],
    ["enrich", "Enrichment", "plus", -8.4, 5, ["dataset", "score"]], ["websites", "Website finder", "pin", -5.3, 5, ["reader", "dataset"]], ["reader", "Website reader", "paper", -2.2, 5, ["founder", "describe", "vectors"]]]),
  ...P("store", [["dataset", "Company data", "db", 8.6, -8.4, ["company", "check"]], ["check", "Safety check", "lock", 5, -8.4, ["dataset"]], ["places", "Places and regions", "stack", 8.6, -4.8, ["place"]], ["vecstore", "Vectors", "grid", 5, -4.8, ["vectors", "semantic"]]]),
  ...P("learn", [["describe", "AI descriptions", "paper", 9.4, 3.4, ["reader", "vectors"]], ["vectors", "Vectorising", "grid", 9.4, 6.4, ["describe", "vecstore", "clusters"]], ["clusters", "Topic clusters", "cluster", 9.4, 9.4, ["topic", "vectors", "semantic"]], ["trends", "Trends", "chart", 6.4, 9.4, ["trendpage", "events", "company"]], ["score", "Evidence score", "bars", 3.4, 9.4, ["filter", "company"]], ["filter", "Startup filter", "fork", 6.4, 6.4, ["scrapers", "score", "company"]]]),
  ...P("view", [["presets", "Ready-made views", "queue", -4.6, 4.6, ["properties"]], ["properties", "Properties", "sliders", 0, 4.6, ["card", "company"]]]),
  ...P("graph", [["company", "Company", "office", 0, 0, ["investor", "round", "founder", "signal", "topic", "country", "l:companies"]], ["investor", "Investor", "bank", -4.8, -3.6, ["company", "round", "crawler"]], ["round", "Funding round", "coins", -4.8, 3.8, ["company", "investor"]], ["founder", "Founder", "person", 0, 5, ["company", "reader"]], ["signal", "Signal", "pulse", 4.6, 4.7, ["company", "events", "l:signals"]], ["topic", "Topic cluster", "cluster", 5, 0, ["company", "clusters"]], ["country", "Country", "flag", 0, -5, ["company", "place"]], ["place", "Place", "pin", 5, -4.8, ["country", "places", "l:infra"]]]),
  ...P("apps", [["map", "Map", "a-map", -15.9, -2.5, ["company", "place", "l:companies"]], ["table", "Table", "a-table", -11.45, -6.9, ["company", "investor", "vecstore"]], ["trendpage", "Trends", "a-line", -6.9, -11.45, ["trends", "signal", "company"]], ["investorpage", "Investors", "a-bars", -2.5, -15.9, ["investor", "round"]], ["semantic", "Semantic map", "a-net", -4.95, -4.95, ["topic", "clusters", "vecstore"]], ["signalpage", "Signals", "a-pulse", -9.9, 0, ["signal", "country"]], ["card", "Company card", "a-card", 0, -9.9, ["company", "founder", "properties"]]]),
];
const VIEW_SPOT: Record<string, [number, number]> = { companies: [4.6, 4.6], signals: [-4.6, 0], traction: [0, 0], network: [4.6, 0], infra: [-4.6, -4.6], regions: [0, -4.6], terrain: [4.6, -4.6] };
const GROUP_LABEL: Record<string, string> = { discovery: "Where companies come from", enrichment: "What is added to them", signal: "Events", world: "Physical world" };
const PROP_GROUPS: Property["group"][] = ["Identity", "Funding", "Location", "Team", "Traction", "Provenance"];

export default function OntologyView({ all, visible, signals, view, onView, worldCounts, layers, investors, trends, semantic, updated, onGo }: {
  all: Startup[]; visible: Startup[]; signals: Signal[]; view: View; onView: (v: View) => void; worldCounts?: Record<string, number>; layers: OntLayer[];
  investors: number; trends: TrendData | null; semantic: Semantic | null; updated: string; onGo: (page: OntPage, id?: string) => void;
}) {
  const [sel, setSel] = useState<string | null>(null), [step, setStep] = useState(-1);
  const canvas = useRef<HTMLCanvasElement>(null), panel = useRef<HTMLElement>(null), stack = useRef<ReturnType<typeof createStack> | null>(null);
  const off = useMemo(() => new Set(view.off), [view]), hidden = useMemo(() => new Set(view.hidden), [view]);

  // How many companies or events each source contributes, before the view is applied.
  const counts = useMemo(() => {
    const m = new Map<string, number>(), add = (k: string) => m.set(k, (m.get(k) ?? 0) + 1);
    for (const s of all) {
      for (const g of s.src?.length ? s.src : ["curated"]) add(g);
      for (const k of Object.keys(s.traction ?? {}) as (keyof typeof TRACTION_SOURCE)[]) if (k !== "regStatus") add(k === "registered" ? (s.countryCode === "FR" ? "sirene" : "companies-house") : TRACTION_SOURCE[k]);
    }
    for (const sig of signals) add(signalSourceOf(sig));
    for (const [k, v] of Object.entries(worldCounts ?? {})) m.set(k, v);
    return m;
  }, [all, signals, worldCounts]);
  const F = useMemo(() => {
    const n = (f: (s: Startup) => unknown) => all.reduce((a, s) => a + (f(s) ? 1 : 0), 0);
    return { startups: n((s) => s.group === "startup"), registered: n((s) => s.group === "registered"), rounds: all.reduce((a, s) => a + s.rounds.length, 0), withRounds: n((s) => s.rounds.length), founders: all.reduce((a, s) => a + s.founders.length, 0), withFounders: n((s) => s.founders.length),
      backed: n((s) => s.investors.length), websites: n((s) => s.website), described: n((s) => s.product), countries: new Set(all.map((s) => s.countryCode)).size, several: n((s) => (s.src?.length ?? 0) > 1), linkedSignals: signals.filter((s) => s.startupIds.length).length, strong: n((s) => (s.score ?? 0) >= 50) };
  }, [all, signals]);
  const coverage = useMemo(() => new Map(PROPERTIES.map((p) => [p.key, visible.filter(has[p.key] ?? (() => false)).length])), [visible]);
  // A startup to follow through the system: the best-documented one that has been through every step.
  const example = useMemo(() => semantic && all.filter((s) => s.group === "startup" && s.product && s.customer && s.founders.length && s.rounds.length && s.investors.length > 1 && (s.src?.length ?? 0) > 1 && semantic.row.has(s.id)).sort((a, b) => (b.src!.length - a.src!.length) || (b.score ?? 0) - (a.score ?? 0) || a.id.localeCompare(b.id))[0], [all, semantic]);

  const setSource = (ids: string[], on: boolean) => onView({ ...view, off: on ? view.off.filter((x) => !ids.includes(x)) : [...new Set([...view.off, ...ids])] });
  const toggleProp = (k: string) => onView({ ...view, hidden: hidden.has(k) ? view.hidden.filter((x) => x !== k) : [...view.hidden, k] });
  const same = (a: string[], b: string[]) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
  const preset = PRESETS.find((p) => same(p.view.off, view.off) && same(p.view.hidden, view.hidden));

  const parts = useMemo<Part[]>(() => [...SOURCE_PARTS, ...FIXED, ...layers.map((l): Part => ({ k: `l:${l.key}`, layer: "view", name: l.label, shape: MAP_LAYER_SHAPE[l.key], x: VIEW_SPOT[l.key][0], y: VIEW_SPOT[l.key][1], to: MAP_LAYER_TO[l.key] }))], [layers.map((l) => l.key).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const byKey = useMemo(() => new Map(parts.map((p) => [p.k, p])), [parts]);
  const kids = (l: LayerKey) => parts.filter((p) => p.layer === l);
  const open = sel ? (isLayer(sel) ? sel : byKey.get(sel)!.layer) : null;

  const pick = (k: string | null, at = -1) => { setSel(k); setStep(at); panel.current?.scrollTo(0, 0); };
  const pickRef = useRef(pick); pickRef.current = pick;
  useEffect(() => {
    const s = createStack(canvas.current!, parts, (k) => pickRef.current(k));
    stack.current = s; return () => { s.destroy(); stack.current = null; };
  }, [parts]);
  const offKey = [...view.off.map((x) => `s:${x}`), ...layers.filter((l) => l.on === false).map((l) => `l:${l.key}`)].join();
  useEffect(() => {
    stack.current?.set({ sel, off: new Set(offKey.split(",")), notes: { graph: `${fmt(all.length)} companies`, view: view.off.length ? `${view.off.length} source${view.off.length > 1 ? "s" : ""} off` : preset?.label ?? "Your own mix", store: "Files, no server", learn: semantic ? `${fmt(semantic.ids.length)} vectors` : "", collect: "Daily" } });
  }, [sel, offKey, parts, all.length, semantic, preset, view.off.length]);

  /* The guided walk */
  type Walk = [part: string, title: string, text: (e: Startup) => ReactNode];
  const STEPS: Walk[] = [
    ["scrapers", "It is found", (e) => `The scrapers came across it in ${fmt(e.src!.length)} sources: ${list(e.src!.map((id) => SHORT[id] ?? sourceOf(id)?.label ?? id))}.`],
    ["dataset", "Copies are joined", () => "What each source says ends up in one record. Every source adds what the others lack, and the record remembers which ones it came from."],
    ["crawler", "Its investors are linked", (e) => `${fmt(e.investors.length)} investors are linked to it, from portfolio pages and funding rounds: ${list(e.investors.slice(0, 4).map((i) => i.name))}${e.investors.length > 4 ? " among them" : ""}.`],
    ["score", "Its evidence is counted", (e) => `Funding, awards, hiring and other public records add up to an evidence score of ${e.score ?? 0} out of 100. That places it among the startups, not the registered entities.`],
    ["describe", "It is described", (e) => <>The AI reader answers the same questions for every startup. <b>Product:</b> {e.product}. <b>Customer:</b> {e.customer}.</>],
    ["vectors", "It gets a vector", () => "The description and website text become numbers. These are the first 48 of this startup’s: orange is positive, blue is negative."],
    ["clusters", "It joins a topic", (e) => { const c = semantic!.clusters[semantic!.cl[semantic!.row.get(e.id)!]]; return `Its numbers are closest to a group of ${fmt(c.size)} startups named “${c.label}”.${e.similar?.length ? ` The most similar ones are ${list(e.similar.slice(0, 3).map((x) => x[1]))}.` : ""}`; }],
    ["company", "It takes its place", (e) => `It is now connected to its investors, ${fmt(e.rounds.length)} funding round${e.rounds.length > 1 ? "s" : ""}, ${list(e.founders.slice(0, 3))} as founder${e.founders.length > 1 ? "s" : ""}, its topic and ${e.hqCity ?? e.country}.`],
    ["map", "You find it", () => "It appears on the map, in the table and on the semantic map, unless your view leaves it out."],
  ];
  const walk = (i: number) => { if (i < 0 || i >= STEPS.length || !example) pick(null); else pick(STEPS[i][0], i); };
  useEffect(() => { // before the app's own shortcuts
    const key = (e: KeyboardEvent) => {
      if (/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape" && sel) { e.stopPropagation(); pick(null); }
      else if (step >= 0 && (e.key === "ArrowRight" || e.key === "ArrowLeft")) { e.preventDefault(); walk(step + (e.key === "ArrowRight" ? 1 : -1)); }
    };
    window.addEventListener("keydown", key, true); return () => window.removeEventListener("keydown", key, true);
  });

  /* ---------- pieces of the panel */
  const sw = (l: LayerKey) => <i className="sw" style={{ background: LAYERS[l].color }} />;
  const chips = (ks: string[]) => <div className="ox-chips">{ks.map((k) => <button key={k} onClick={() => { pick(k); panel.current?.focus({ preventScroll: true }); }}>{isLayer(k) ? LAYERS[k].name : byKey.get(k)?.name}</button>)}</div>;
  const rows = (r: [string, string][]) => r.length > 0 && <dl>{r.map(([a, b]) => [<dt key={a}>{a}</dt>, <dd key={`${a}-`}>{b}</dd>])}</dl>;
  const sourceRow = (id: string) => { const s = sourceOf(id)!; return (
    <div key={id} className={`ox-row ${off.has(id) ? "off" : ""}`} onPointerEnter={() => stack.current?.hover(`s:${id}`)} onPointerLeave={() => stack.current?.hover(null)}><Switch checked={!off.has(id)} aria-label={s.label} onChange={() => setSource([id], off.has(id))} /><button onClick={() => pick(`s:${id}`)} title={s.help}>{SHORT[id] ?? s.label}</button><span>{counts.has(id) ? fmt(counts.get(id)) : s.kind === "world" ? "live" : "0"}</span></div>); };
  const presetSeg = <div className="ox-presets">{PRESETS.map((p) => <button key={p.key} aria-pressed={preset?.key === p.key} className={preset?.key === p.key ? "on" : ""} onClick={() => onView(p.view)}><b>{p.label}</b><span>{p.help}</span></button>)}</div>;
  const layerRow = (l: OntLayer) => <div key={l.key} className={`ox-row ${l.on === false ? "off" : ""}`}>{l.onToggle && <Switch checked={l.on !== false} aria-label={l.label} onChange={(e) => l.onToggle!(e.currentTarget.checked)} />}<button onClick={() => pick(`l:${l.key}`)}>{l.label}</button><span>{l.on === false ? (l.onToggle ? "" : "Off") : l.count != null ? fmt(l.count) : l.onToggle ? "" : "On"}</span></div>;
  const semNumbers: [string, string][] = semantic ? [["Startups with a vector", fmt(semantic.ids.length)], ["Topics", fmt(semantic.clusters.length)]] : [];
  const figures: Record<string, [string, string][]> = {
    sources: [["Sources", fmt(SOURCES.length)], ["Switched on", fmt(SOURCES.length - view.off.length)]],
    collect: [["Last update", new Date(updated).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })]],
    store: [["Companies", fmt(all.length)], ["Investors", fmt(investors)], ["Signals", fmt(signals.length)]], learn: [["Startups", fmt(F.startups)], ["Registered entities", fmt(F.registered)], ...semNumbers],
    graph: [["Companies", fmt(all.length)], ["Investors", fmt(investors)], ["Signals", fmt(signals.length)], ["Founders named", fmt(F.founders)]], view: [["Companies in your view", fmt(visible.length)]],
    scrapers: [["Companies", fmt(all.length)], ["Found in several sources", fmt(F.several)], ["Countries", fmt(F.countries)]], crawler: [["Investors", fmt(investors)], ["Companies with a known investor", fmt(F.backed)]],
    enrich: SOURCES.filter((s) => s.kind === "enrichment").map((s) => [SHORT[s.id] ?? s.label, fmt(counts.get(s.id) ?? 0)]), events: [["Signals", fmt(signals.length)], ["Linked to a company", fmt(F.linkedSignals)]],
    websites: [["Companies with a website", `${fmt(F.websites)} (${pct(F.websites, all.length)})`]], reader: [["Companies with founders", fmt(F.withFounders)], ["Described", fmt(F.described)]],
    dataset: [["Companies", fmt(all.length)], ["Funding rounds", fmt(F.rounds)]], places: Object.entries(worldCounts ?? {}).map(([k, v]) => [k === "eurostat" ? "Regions" : SHORT[k] ?? sourceOf(k)?.label ?? k, fmt(v)]),
    vecstore: semantic ? [["Startups", fmt(semantic.ids.length)], ["Numbers each", fmt(semantic.small)]] : [], vectors: semNumbers.slice(0, 1), clusters: semNumbers,
    filter: [["Startups", fmt(F.startups)], ["Registered entities", fmt(F.registered)]], score: [["Companies with 50 or more", fmt(F.strong)]], describe: [["Startups described", fmt(F.described)], ["Of all startups", pct(F.described, F.startups)]],
    trends: trends ? [["Companies with linked records", fmt(Object.keys(trends.byCompany).length)]] : [],
    company: [["Startups", fmt(F.startups)], ["Registered entities", fmt(F.registered)], ["Countries", fmt(F.countries)]], investor: [["Investors", fmt(investors)], ["Companies backed", fmt(F.backed)]], round: [["Rounds", fmt(F.rounds)], ["Companies with a round", fmt(F.withRounds)]],
    founder: [["Founders named", fmt(F.founders)], ["At this many companies", fmt(F.withFounders)]], signal: [["Signals", fmt(signals.length)], ["Linked to a company", fmt(F.linkedSignals)]], topic: semNumbers.slice(1), country: [["Countries", fmt(F.countries)]],
    place: worldCounts?.osm != null ? [["Places", fmt((worldCounts.osm ?? 0) + (worldCounts.peeringdb ?? 0) + (worldCounts.wri ?? 0))]] : [],
  };

  const doc = (k: string) => LAYER_DOC[k as LayerKey] ?? DOC[k];
  const controls = (k: string): ReactNode => {
    if (k === "sources") return Object.keys(GROUP_LABEL).map((g) => { const ids = SOURCES.filter((s) => s.kind === g).map((s) => s.id), on = ids.some((id) => !off.has(id)); return <section key={g}><h3>{GROUP_LABEL[g]}<button className="all" onClick={() => setSource(ids, !on)}>{on ? "Switch all off" : "Switch all on"}</button></h3>{ids.map(sourceRow)}</section>; });
    if (k === "view") return <><h3>Ready-made views</h3>{presetSeg}<h3>On the map</h3>{layers.filter((l) => l.onToggle).map(layerRow)}<h3>With settings of their own</h3>{layers.filter((l) => !l.onToggle).map(layerRow)}<h3>Sources and properties</h3>{chips(["sources", "properties"])}</>;
    if (k === "presets") return presetSeg;
    if (k === "properties") return PROP_GROUPS.map((g) => <section key={g}><h3>{g}</h3>{PROPERTIES.filter((p) => p.group === g).map((p) => { const n = coverage.get(p.key) ?? 0; return (
      <label key={p.key} className={`ox-row ${hidden.has(p.key) ? "off" : ""}`} title={p.sources.length ? `From ${list(p.sources.map((id) => sourceOf(id)?.label ?? id))}` : "Made by the system"}><Switch checked={!hidden.has(p.key)} onChange={() => toggleProp(p.key)} /><em>{p.label}</em><span className="cov"><i style={{ width: `${visible.length ? (n / visible.length) * 100 : 0}%` }} /></span><span>{pct(n, visible.length)}</span></label>); })}</section>);
    return null;
  };

  let body: ReactNode;
  if (step >= 0 && example) {
    const [k, title, text] = STEPS[step], vec = k === "vectors" ? vectorOf(semantic!, example.id, 48) : null;
    body = <><div className="k">Following one startup</div><h2>{title}</h2><div className="ox-prog">{STEPS.map((x, i) => <i key={x[0]} className={i <= step ? "on" : ""} />)}</div><p><b>{example.name}</b></p><p>{text(example)}</p>
      {vec && <div className="ox-vec" role="img" aria-label="The first 48 numbers of the vector">{[...vec].map((x, i) => <i key={i} style={{ background: vectorColor(x) }} />)}</div>}
      <div className="ox-go"><button className="chip" onClick={() => walk(step - 1)}>{step ? "Back" : "Close"}</button>{step < STEPS.length - 1 ? <button className="chip dark" onClick={() => walk(step + 1)}>Next</button> : <button className="chip dark" onClick={() => onGo("card", example.id)}>Open {example.name}</button>}<span className="n">{step + 1} of {STEPS.length}</span></div></>;
  } else if (!sel) {
    body = <><h2>How the map is built</h2><p>This is the whole system, from the open sources at the bottom to the pages you use at the top. Click any part to look inside, and use the switches to choose what counts.</p><p>Drag to turn, scroll or pinch to zoom.</p>
      <div className="ox-go">{example && <button className="chip dark" onClick={() => walk(0)}>Follow one startup</button>}<button className="chip" onClick={() => pick("view")}>Change your view</button></div>
      {rows([["Companies", fmt(all.length)], ["Of which startups", fmt(F.startups)], ["Investors", fmt(investors)], ["Signals", fmt(signals.length)], ["Sources switched on", `${SOURCES.length - view.off.length} of ${SOURCES.length}`]])}
      <h3>The layers, bottom to top</h3>{chips([...ORDER].reverse())}
      <h3>Good to know</h3><ul><li><b>It only uses open sources.</b> Every fact leads back to a public page or record.</li><li><b>It describes, it does not advise.</b> Scores say how much evidence there is, not what to invest in.</li><li><b>It sees what is published.</b> Quiet rounds, stealth startups and closed databases are missing.</li></ul></>;
  } else if (sel.startsWith("s:")) {
    const s = sourceOf(sel.slice(2))!, props = PROPERTIES.filter((p) => p.sources.includes(s.id)), feeds = byKey.get(sel)!.to, n = counts.get(s.id);
    body = <>{head("sources", GROUP_LABEL[s.kind])}<h2>{s.label}</h2><Switch className="ox-main" checked={!off.has(s.id)} label={off.has(s.id) ? "Off in your view" : "On in your view"} onChange={() => setSource([s.id], off.has(s.id))} /><p>{s.help}</p>
      {rows([["Publisher", s.publisher], ["Refreshed", s.cadence], ...(n != null ? [[s.kind === "signal" ? "Signals" : s.kind === "world" ? (s.id === "eurostat" ? "Regions" : "Places") : "Companies", fmt(n)] as [string, string]] : [])])}
      {!n && s.kind !== "world" && <p className="ox-link">Nothing from this source is in the data right now.</p>}
      {props.length > 0 && <><h3>Helps fill in</h3><p>{list(props.map((p) => p.label))}.</p></>}
      <h3>{byKey.get(sel)!.live ? "Read live by" : "Read by"}</h3>{chips(feeds)}{s.url && <p className="ox-link"><a href={s.url} target="_blank" rel="noreferrer">Open the source</a></p>}</>;
  } else if (sel.startsWith("l:")) {
    const l = layers.find((x) => x.key === sel.slice(2))!;
    body = <>{head("view", "Your view")}<h2>{l.label}</h2>{l.onToggle && <Switch className="ox-main" checked={!!l.on} label={l.on ? "On the map" : "Not on the map"} onChange={(e) => l.onToggle!(e.currentTarget.checked)} />}<p>{MAP_LAYER_DOC[l.key]}</p>
      {l.count != null && rows([[l.unit === "on map" ? "On the map now" : "Shown", l.unit === "on map" || !l.unit ? fmt(l.count) : `${fmt(l.count)} ${l.unit}`]])}
      {l.body && <div className="ox-body">{l.body}</div>}{l.sources && l.sources.length > 0 && <><h3>Sources behind it</h3>{l.sources.map(sourceRow)}</>}<h3>Works with</h3>{chips(byKey.get(sel)!.to)}</>;
  } else {
    const d = doc(sel), part = byKey.get(sel), layer = isLayer(sel) ? sel : part!.layer, own = controls(sel), inputs = part ? SOURCE_PARTS.filter((s) => s.to.includes(sel)).map((s) => s.k.slice(2)) : [];
    const canOpen = d.go && (d.go !== "card" || example);
    body = <>{head(layer, part ? LAYERS[layer].name : "Layer")}<h2>{part?.name ?? LAYERS[layer].name}</h2><p>{d.t}</p>
      {canOpen && <div className="ox-go first"><button className="chip" onClick={() => onGo(d.go!, d.go === "card" ? example!.id : undefined)}>{sel === "card" ? `Open ${example!.name}` : part?.layer === "apps" ? `Open ${part.name.toLowerCase()}` : "See them"}</button></div>}
      {rows(figures[sel] ?? [])}{own}
      {d.pts && <><h3>Details</h3><ul>{d.pts.map((p) => <li key={p}>{p}</li>)}</ul></>}
      {inputs.length > 0 && <><h3>Reads from</h3>{inputs.map(sourceRow)}</>}
      {part ? <><h3>Works with</h3>{chips(part.to)}</> : sel !== "sources" && <><h3>Inside</h3>{chips(kids(layer).map((p) => p.k))}</>}
      {d.f && <><h3>In the code</h3><p>{d.f.map((f) => <code key={f}>{f}</code>)}</p></>}</>;
  }
  function head(l: LayerKey, label: string) { return <div className="k">{sw(l)}{label}<button className="up" onClick={() => pick(null)}>Overview</button></div>; }

  return (
    <div className="ontology">
      <canvas ref={canvas} aria-label="The system as a stack of layers. The same parts are in the list." />
      <nav className="ox-list" aria-label="Layers" onPointerLeave={() => stack.current?.hover(null)}>
        <button className={`top ${sel ? "" : "on"}`} onClick={() => pick(null)}>How it works</button><hr />
        {ORDER.map((l) => (
          <div key={l}>
            <button className={`top ${sel === l ? "on" : ""}`} aria-expanded={open === l} onPointerEnter={() => stack.current?.hover(l)} onClick={() => pick(l)}>{sw(l)}{LAYERS[l].name}</button>
            {open === l && kids(l).map((p) => <button key={p.k} className={`sub ${sel === p.k ? "on" : ""} ${off.has(p.k.slice(2)) || layers.some((x) => `l:${x.key}` === p.k && x.on === false) ? "off" : ""}`} aria-current={sel === p.k || undefined} onPointerEnter={() => stack.current?.hover(p.k)} onClick={() => pick(p.k)}>{p.name}</button>)}
          </div>
        ))}
      </nav>
      <aside className="ox-panel card" ref={panel} tabIndex={-1} aria-label="Details">{body}</aside>
    </div>
  );
}
