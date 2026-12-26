import type { Startup } from "./types";

/** Linked trend datasets (scripts/trends.mjs → public/data/trends.json). */
export interface TedAward { id: string; title: string | null; buyer: string | null; buyerCountry: string | null; buyerCity: string | null; value: number | null; cur: string | null; date: string; area: string; url: string }
export interface TrialSite { city: string; country: string; lat: number; lon: number }
export interface Trial { id: string; title: string; phase: string | null; status: string | null; start: string | null; conditions: string[]; sites: TrialSite[]; url: string }
export interface HfOrg { org: string; fullname: string; verified: boolean; models: number; downloads: number; likes: number; followers: number | null; top: { id: string; downloads: number; likes: number }[]; url: string }
export interface Sat { name: string; norad: string; launched: string | null; decayed: string | null; status: string | null; orbit: string | null; url: string }
export interface TrendLinks { ted?: TedAward[]; trials?: Trial[]; hf?: HfOrg; sats?: Sat[] }
export interface TrendData { at: string; counts: Record<string, number>; byCompany: Record<string, TrendLinks> }

export type DatasetKey = "ted" | "trials" | "hf" | "sats" | "rounds" | "research";
export const DATASETS: Record<DatasetKey, { label: string; source: string; url: string }> = {
  ted: { label: "EU public contract awards", source: "TED (Tenders Electronic Daily) API v3", url: "https://ted.europa.eu" },
  trials: { label: "Clinical studies", source: "ClinicalTrials.gov API v2", url: "https://clinicaltrials.gov" },
  hf: { label: "Open models", source: "Hugging Face Hub API", url: "https://huggingface.co" },
  sats: { label: "Satellites in the catalogue", source: "CelesTrak SATCAT", url: "https://celestrak.org/satcat/" },
  rounds: { label: "Funding rounds", source: "Company dataset (Wikipedia, press, registers)", url: "" },
  research: { label: "Research output", source: "OpenAlex · UKRI Gateway to Research", url: "https://openalex.org" },
};

export interface TrendDef {
  key: string;
  label: string;
  short: string;
  color: string;
  /** Matched against name, industry, tags and summary. */
  match: RegExp;
  /** Also include companies with this kind of linked record. */
  include?: (s: Startup, l: TrendLinks | undefined) => boolean;
  datasets: DatasetKey[];
  /** What the trend is and what this view measures. Descriptive, no advice. */
  research: string;
  measures: string[];
}

const ted = (area?: string) => (_: Startup, l?: TrendLinks) => !!l?.ted?.some((t) => !area || t.area === area);

export const TRENDS: TrendDef[] = [
  { key: "compute", label: "Compute & power", short: "Compute", color: "#D9784E",
    match: /data ?cent|semiconductor|\bchips?\b|\bgpus?\b|\bcompute\b|photonic|\bhpc\b|supercomput|liquid cool|\bfpga|\basic\b|inference hardware|quantum comput/i,
    datasets: ["rounds", "ted"],
    research: "Training and serving AI models has made compute capacity, chips and the electricity behind them a capital-intensive layer of the stack. Large funds and model labs have publicly framed compute and power as a constraint on AI adoption. This view collects European companies that build chips, photonics, cooling, high-performance and quantum computing, and places them next to data-centre locations on the map.",
    measures: ["Companies whose description or sector mentions chips, photonics, HPC, data centres or quantum computing", "Their disclosed funding rounds", "EU public contract awards won for IT, instruments and R&D"] },
  { key: "robotics", label: "Physical AI & robotics", short: "Robotics", color: "#4E9C8B",
    match: /robot|humanoid|drones?\b|autonomous|\bautomation\b|cobot|\bmanipulat|warehouse automation|unmanned|\buav\b|\bagv\b/i,
    datasets: ["rounds", "ted", "hf"],
    research: "Foundation models trained on video, simulation and teleoperation data are being applied to robots that move and handle objects. Investors refer to this as physical AI. The view covers European robotics, drone and autonomy companies, their funding, public contracts and any open models they publish.",
    measures: ["Companies in robotics, drones, autonomy and industrial automation", "Disclosed rounds", "EU contract awards", "Models published on Hugging Face"] },
  { key: "defence", label: "Defence & dual-use", short: "Defence", color: "#C4574F",
    match: /defen[cs]e|military|dual[- ]use|armou?r|ballistic|munition|battlefield|\bisr\b|counter[- ]drone|loitering|national security|surveillance/i,
    include: ted("Defence & security"),
    datasets: ["ted", "rounds"],
    research: "European governments have raised defence budgets since 2022, and NATO members have agreed to higher spending targets. Venture funds have opened defence and dual-use strategies alongside. Procurement is a direct, public record of who is selling to governments. This view combines companies described as defence or dual-use with every company in the dataset that won an EU contract award classified as defence and security equipment (CPV 35).",
    measures: ["Companies described as defence, dual-use or security hardware", "Companies with EU defence & security contract awards (CPV 35), buyers and values", "Disclosed rounds"] },
  { key: "bio", label: "AI for science & biotech", short: "Bio", color: "#9A6FB0",
    match: /biotech|pharma|drug discover|protein|genom|\bomics\b|life science|therapeut|antibod|molecul|clinical|\bcell therap|gene therap|diagnost/i,
    include: (_, l) => !!l?.trials?.length,
    datasets: ["trials", "hf", "rounds", "research"],
    research: "Machine learning is used across drug discovery, protein design and lab automation, and several European companies in this space have raised large rounds or signed pharma partnerships. Clinical trials are a public, dated record of how far a programme has progressed. This view plots sponsored trial sites on the map and lists phases, alongside research output and open models.",
    measures: ["Biotech, pharma, diagnostics and AI-for-science companies", "Clinical studies where the company is lead sponsor (phase, status, sites)", "Research works (OpenAlex)", "Models on Hugging Face"] },
  { key: "spinouts", label: "Research spinouts", short: "Spinouts", color: "#3F8F7A",
    match: /spin[- ]?out|spin[- ]?off|university|deep ?tech/i,
    include: (s) => !!(s.traction?.papers || s.traction?.grants),
    datasets: ["research", "rounds", "ted"],
    research: "A large share of Europe's deep-tech companies originate in universities and research institutes, and several countries and universities have reviewed how spinouts are formed and financed. This view gathers companies with published research works, public R&D grants, or a spinout or deep-tech description.",
    measures: ["Companies with research works on OpenAlex or UKRI grants", "Companies described as spinouts or deep tech", "EU R&D service contracts won"] },
  { key: "agents", label: "AI agents & applied AI", short: "Agents", color: "#5B8FB8",
    match: /\bagents?\b|agentic|copilot|\bllms?\b|generative|gen ?ai|large language|chatbot|conversational ai|ai assistant|workflow automation/i,
    datasets: ["hf", "rounds"],
    research: "Software that plans and carries out multi-step tasks on top of large language models has become one of the most funded application categories. This view collects European companies that describe themselves as building agents, copilots or generative AI products, with their rounds and published models.",
    measures: ["Companies describing agents, copilots, LLM or generative AI products", "Disclosed rounds", "Models, downloads and likes on Hugging Face"] },
  { key: "security", label: "Security", short: "Security", color: "#D77C9C",
    match: /cyber|security|identity|fraud|\bprivacy\b|encrypt|zero[- ]trust|threat|\bsoc\b|authenticat|post[- ]quantum/i,
    datasets: ["rounds", "ted"],
    research: "AI adoption and stricter EU rules (NIS2, DORA, the Cyber Resilience Act) widen the surface that companies and governments must secure. This view collects European cybersecurity, identity and fraud companies with their rounds and public-sector contract awards.",
    measures: ["Cybersecurity, identity, fraud and privacy companies", "Disclosed rounds", "EU contract awards (software, IT services)"] },
  { key: "energy", label: "Energy hardware", short: "Energy", color: "#8AA05A",
    match: /batter|hydrogen|electroly|\bsolar\b|photovolt|\bwind\b|\bgrid\b|fusion|nuclear|\bsmr\b|heat pump|energy storage|geotherm|e-fuel|charging/i,
    datasets: ["rounds", "ted"],
    research: "Electricity demand from data centres, electrification and industry has renewed attention on generation, storage and grid hardware, including fusion and small modular reactors. This view collects European energy hardware companies alongside power plants and grid lines on the map.",
    measures: ["Battery, hydrogen, solar, wind, grid, nuclear and fusion companies", "Disclosed rounds", "EU contract awards"] },
  { key: "space", label: "Space", short: "Space", color: "#7C87E2",
    match: /\bspace\b|satellit|orbit|launch vehicle|rocket|earth observation|\bsar\b|geospatial|in-space|spacecraft/i,
    include: (_, l) => !!l?.sats?.length,
    datasets: ["sats", "rounds", "ted"],
    research: "Cheaper launches and small satellites have made Earth observation, connectivity and in-orbit services venture-scale markets, and European governments are buying more sovereign space capacity. Satellites registered in the public catalogue are a dated record of what a company has put in orbit.",
    measures: ["Space, satellite, launch and Earth-observation companies", "Satellites in the CelesTrak catalogue linked by name and owner country", "Disclosed rounds and EU contract awards"] },
  { key: "sovereign", label: "Sovereign AI & model labs", short: "Model labs", color: "#E0AD45",
    match: /foundation model|frontier|large language model|\bllm\b|open[- ]weight|model lab|pre-?train|sovereign ai/i,
    include: (_, l) => (l?.hf?.downloads ?? 0) >= 1000,
    datasets: ["hf", "rounds"],
    research: "European governments and companies have funded domestic model developers and compute so that models are available under European control. Downloads and likes on Hugging Face are a public, comparable measure of how widely a lab's open models are used.",
    measures: ["Companies training or publishing foundation or language models", "Companies with ≥ 1,000 monthly model downloads on Hugging Face", "Disclosed rounds"] },
];

const text = (s: Startup) => [s.name, s.industry, ...(s.tags ?? []), s.summary].filter(Boolean).join(" ");

export function trendMembers(def: TrendDef, pool: Startup[], data: TrendData | null): Startup[] {
  return pool.filter((s) => def.match.test(text(s)) || !!def.include?.(s, data?.byCompany[s.id]));
}

const monthsAgo = (d: string | null | undefined) => {
  if (!d) return Infinity;
  const [y, m] = d.split("-").map(Number);
  const now = new Date();
  return (now.getFullYear() - y) * 12 + (now.getMonth() + 1 - (m || 6));
};

export interface TrendSummary {
  n: number;
  countries: [string, number][];
  cities: [string, number][];
  funded24: number;
  raised24: number; // USD M
  rounds24: number;
  topRounds: { s: Startup; amount: number; date: string | null; stage: string }[];
  ted: { companies: number; awards: number; valueEur: number; buyers: [string, number][]; latest: { s: Startup; a: TedAward }[] };
  trials: { companies: number; studies: number; phases: [string, number][]; recruiting: number; latest: { s: Startup; t: Trial }[] };
  hf: { companies: number; models: number; downloads: number; top: { s: Startup; h: HfOrg }[] };
  sats: { companies: number; objects: number; inOrbit: number; list: { s: Startup; n: number; last: string | null }[] };
  research: { companies: number; papers: number; grants: number };
  linked: Set<string>;
}

const tally = <T,>(xs: T[]) => { const m = new Map<T, number>(); for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1); return [...m].sort((a, b) => b[1] - a[1]); };

export function summarise(members: Startup[], data: TrendData | null): TrendSummary {
  const linked = new Set<string>();
  const rounds = members.flatMap((s) => (s.rounds ?? []).filter((r) => monthsAgo(r.date) <= 24).map((r) => ({ s, r })));
  const tedRows = members.flatMap((s) => (data?.byCompany[s.id]?.ted ?? []).map((a) => ({ s, a })));
  const trialRows = members.flatMap((s) => (data?.byCompany[s.id]?.trials ?? []).map((t) => ({ s, t })));
  const hfRows = members.flatMap((s) => { const h = data?.byCompany[s.id]?.hf; return h && h.models > 0 ? [{ s, h }] : []; });
  const satRows = members.flatMap((s) => { const l = data?.byCompany[s.id]?.sats; return l?.length ? [{ s, l }] : []; });
  for (const x of [...tedRows, ...trialRows, ...hfRows, ...satRows]) linked.add(x.s.id);
  const res = members.filter((s) => s.traction?.papers || s.traction?.grants);
  return {
    n: members.length,
    countries: tally(members.map((s) => s.country)).slice(0, 8),
    cities: tally(members.filter((s) => s.hqCity).map((s) => `${s.hqCity}, ${s.countryCode}`)).slice(0, 6),
    funded24: new Set(rounds.map((x) => x.s.id)).size,
    raised24: rounds.reduce((a, x) => a + (x.r.amountUsdM ?? 0), 0),
    rounds24: rounds.length,
    topRounds: rounds.filter((x) => x.r.amountUsdM).sort((a, b) => b.r.amountUsdM! - a.r.amountUsdM!).slice(0, 6).map((x) => ({ s: x.s, amount: x.r.amountUsdM!, date: x.r.date, stage: x.r.stage })),
    ted: {
      companies: new Set(tedRows.map((x) => x.s.id)).size, awards: tedRows.length,
      valueEur: tedRows.reduce((a, x) => a + (x.a.cur === "EUR" || !x.a.cur ? x.a.value ?? 0 : 0), 0),
      buyers: tally(tedRows.map((x) => x.a.buyerCountry ?? "—")).slice(0, 6),
      latest: [...tedRows].sort((a, b) => b.a.date.localeCompare(a.a.date)).slice(0, 6),
    },
    trials: {
      companies: new Set(trialRows.map((x) => x.s.id)).size, studies: trialRows.length,
      phases: tally(trialRows.map((x) => (x.t.phase ?? "NA").replace(/PHASE/g, "Phase ").replace(/EARLY_/g, "Early ").replace(/NA/, "Not applicable"))),
      recruiting: trialRows.filter((x) => /RECRUITING|NOT_YET/.test(x.t.status ?? "") && x.t.status !== "ACTIVE_NOT_RECRUITING").length,
      latest: [...trialRows].sort((a, b) => (b.t.start ?? "").localeCompare(a.t.start ?? "")).slice(0, 6),
    },
    hf: { companies: hfRows.length, models: hfRows.reduce((a, x) => a + x.h.models, 0), downloads: hfRows.reduce((a, x) => a + x.h.downloads, 0), top: hfRows.sort((a, b) => b.h.downloads - a.h.downloads).slice(0, 6) },
    sats: { companies: satRows.length, objects: satRows.reduce((a, x) => a + x.l.length, 0), inOrbit: satRows.reduce((a, x) => a + x.l.filter((o) => !o.decayed).length, 0),
      list: satRows.map((x) => ({ s: x.s, n: x.l.length, last: x.l.map((o) => o.launched).filter(Boolean).sort().at(-1) ?? null })).sort((a, b) => b.n - a.n) },
    research: { companies: res.length, papers: res.reduce((a, s) => a + (s.traction?.papers ?? 0), 0), grants: res.reduce((a, s) => a + (s.traction?.grants ?? 0), 0) },
    linked,
  };
}
