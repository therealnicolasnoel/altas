import { useMemo, useRef, type ReactNode } from "react";
import type { Signal, Startup } from "../types";
import type { Investor } from "../investors";
import { flag, fmtUsdB } from "../format";
import { GROUPS, groupOf } from "../groups";
import { roundColor } from "../buckets";
import { sectorOf } from "../sectors";
import { CLUSTER_COLORS, vectorColor, vectorOf, type Answer, type Semantic } from "../semantic";
import DataTable, { type Column } from "./DataTable";

export type TableTab = "startups" | "investors";
const host = (u: string) => u.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
const Site = ({ url, text }: { url: string; text?: string }) => <a href={/^https?:\/\//i.test(url) ? url : `https://${url}`} target="_blank" rel="noreferrer">{text ?? host(url)}</a>;
const usdM = (m: number) => fmtUsdB(m / 1000);
const total = (s: Startup) => { const n = s.rounds.reduce((a, r) => a + (r.amountUsdM ?? 0), 0); return n ? Math.round(n * 10) / 10 : null; };
const countryName = (() => { const names = new Intl.DisplayNames(["en"], { type: "region" }); return (cc?: string) => { try { return cc ? names.of(cc) ?? cc : null; } catch { return cc ?? null; } }; })();
/** The most common values, most common first. */
const most = (l: (string | null | undefined)[], n: number) => { const m = new Map<string, number>(); for (const k of l) if (k) m.set(k, (m.get(k) ?? 0) + 1); return [...m].sort((a, b) => b[1] - a[1]).slice(0, n).map((x) => x[0]).join(", "); };

const STRIP = 32;
/** The first numbers of a vector as coloured bars. */
const Strip = ({ sem, id }: { sem: Semantic; id: string }) => <><span className="vstrip">{Array.from(vectorOf(sem, id, STRIP)!, (x, i) => <i key={i} style={{ background: vectorColor(x) }} />)}</span><span className="dim">{sem.dim}-d</span></>;

interface InvestorRow { v: Investor; companies: number; countries: number; where: string; sectors: string; top: string; together: string }

/** Every startup and investor as a table: the same companies, search and filters as the map. */
export default function TableView({ semantic: sem, answer, byMeaning, asking, onByMeaning, tab, onTab, startups, title, search, signalsByStartup, investors, held, query, selectedId, investorId, onOpenStartup, onOpenInvestor }: {
  semantic: Semantic | null; answer: Answer | null; byMeaning: boolean; asking: boolean; onByMeaning: (v: boolean) => void;
  tab: TableTab; onTab: (t: TableTab) => void; startups: Startup[]; title: string; search: ReactNode; signalsByStartup: Map<string, Signal[]>;
  investors: Investor[]; held: Map<string, Startup[]>; query: string; selectedId: string | null; investorId: string | null; onOpenStartup: (id: string) => void; onOpenInvestor: (id: string) => void;
}) {
  const open = useRef(onOpenStartup); open.current = onOpenStartup; // the columns stay the same between renders
  const startupColumns = useMemo<Column<Startup>[]>(() => [
    { key: "name", label: "Name", icon: "office", width: 210, value: (s) => s.name, cell: (s) => <><i className="sector-dot" style={{ background: sectorOf(s.industry).color }} />{s.name}</> },
    ...(answer ? [{ key: "match", label: "Match", icon: "star", width: 112, num: true, help: "How close it is in meaning to your search: 1 is the same, 0 is unrelated", value: (s) => { const c = answer.scores.get(s.id); return c == null ? null : +c.toFixed(2); }, cell: (s) => answer.scores.get(s.id)!.toFixed(2) } satisfies Column<Startup>] : []),
    { key: "product", label: "Product", icon: "layers", width: 260, help: "What it makes, read by AI from the company's website", value: (s) => s.product },
    { key: "customer", label: "Customer", icon: "people", width: 200, help: "Who it is for, read by AI from the company's website", value: (s) => s.customer },
    ...(sem ? [
      { key: "vector", label: "Vector", icon: "bars", width: 186, help: `What it does as numbers, made by a free AI model from its description and website. Shows the first ${STRIP} of the ${sem.small} numbers the ${sem.dim} are compressed to. Orange is positive, blue is negative. Startups with similar patterns do similar things.`, value: (s) => (sem.row.has(s.id) ? `${sem.dim}-d` : null), cell: (s) => <Strip sem={sem} id={s.id} /> },
      { key: "cluster", label: "Topic cluster", icon: "network", width: 230, pick: true, help: "Startups that do similar things, grouped by their vectors and named after the words that set the group apart", value: (s) => { const i = sem.row.get(s.id); return i == null ? null : sem.clusters[sem.cl[i]].label; }, cell: (s) => { const c = sem.cl[sem.row.get(s.id)!]; return <><i className="sector-dot" style={{ background: CLUSTER_COLORS[c % CLUSTER_COLORS.length] }} />{sem.clusters[c].label}</>; } },
    ] satisfies Column<Startup>[] : []),
    { key: "similar", label: "Similar startups", icon: "trends", width: 340, help: "The startups whose product and website text are closest in meaning, closest first. Compared by a free AI model; only among startups it has read so far.", value: (s) => s.similar?.map((x) => x[1]).join(", "),
      cell: (s) => <>{s.similar!.map(([id, name], i) => <span key={id}>{i > 0 && ", "}<button className="dt-link" onClick={(e) => { e.stopPropagation(); open.current(id); }}>{name}</button></span>)}</> },
    { key: "summary", label: "Description", icon: "text", width: 320, value: (s) => s.summary },
    { key: "industry", label: "Industry", icon: "tag", width: 180, pick: true, value: (s) => s.industry },
    { key: "country", label: "Country", icon: "globe", width: 150, pick: true, value: (s) => s.country, cell: (s) => <>{flag(s.countryCode)} {s.country}</> },
    { key: "city", label: "City", icon: "pin", width: 130, pick: true, value: (s) => s.hqCity },
    { key: "founded", label: "Founded", icon: "calendar", width: 104, num: true, value: (s) => s.founded, cell: (s) => s.founded },
    { key: "stage", label: "Latest round", icon: "layers", width: 130, pick: true, value: (s) => s.latestRound?.stage, cell: (s) => <span className="badge" style={{ background: `${roundColor(s)}22`, color: `color-mix(in srgb, ${roundColor(s)} 70%, #1b1a18)` }}>{s.latestRound!.stage}</span> },
    { key: "amount", label: "Round size", icon: "money", width: 118, num: true, unit: "$M", help: "Size of the latest round, in million US dollars", value: (s) => s.latestRound?.amountUsdM, cell: (s) => usdM(s.latestRound!.amountUsdM!) },
    { key: "date", label: "Round date", icon: "calendar", width: 118, value: (s) => s.latestRound?.date },
    { key: "raised", label: "Known funding", icon: "money", width: 138, num: true, unit: "$M", help: "Sum of the rounds with a known size, in million US dollars. The real total can be higher.", value: total, cell: (s) => usdM(total(s)!) },
    { key: "valuation", label: "Valuation", icon: "bars", width: 116, num: true, unit: "$B", help: "In billion US dollars, where public", value: (s) => s.valuationUsdB, cell: (s) => fmtUsdB(s.valuationUsdB) },
    { key: "investorCount", label: "Investors", icon: "people", width: 110, num: true, value: (s) => new Set(s.investors.map((i) => i.id)).size || null },
    { key: "investors", label: "Investor names", icon: "people", width: 260, value: (s) => [...new Set(s.investors.map((i) => i.name))].join(", ") },
    { key: "founders", label: "Founders", icon: "person", width: 210, value: (s) => s.founders.join(", ") },
    { key: "employees", label: "Employees", icon: "people", width: 118, num: true, value: (s) => s.employees },
    { key: "score", label: "Evidence", icon: "star", width: 108, num: true, help: "How much public evidence there is, 0 to 100", value: (s) => s.score },
    { key: "signals", label: "Signals", icon: "signals", width: 100, num: true, value: (s) => signalsByStartup.get(s.id)?.length },
    { key: "roles", label: "Open roles", icon: "bag", width: 114, num: true, value: (s) => s.traction?.openRoles },
    { key: "web", label: "Web rank", icon: "trends", width: 112, num: true, help: "Worldwide website rank; lower means more visitors", value: (s) => s.traction?.webRank },
    { key: "papers", label: "Papers", icon: "paper", width: 96, num: true, value: (s) => s.traction?.papers },
    { key: "grants", label: "UK grants", icon: "investors", width: 108, num: true, value: (s) => s.traction?.grants },
    { key: "website", label: "Website", icon: "link", width: 190, value: (s) => s.website, cell: (s) => <Site url={s.website!} /> },
    { key: "group", label: "Type", icon: "sliders", width: 140, value: (s) => GROUPS.find((g) => g.key === groupOf(s))!.one },
  ], [signalsByStartup, sem, answer]);
  const rows = useMemo(() => (answer ? startups.filter((s) => answer.scores.has(s.id)) : startups), [startups, answer]);

  const investorRows = useMemo<InvestorRow[]>(() => {
    if (tab !== "investors") return [];
    const names = new Map(investors.map((v) => [v.id, v.name]));
    return investors.map((v) => {
      const l = held.get(v.id) ?? [], best = [...l].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
      return { v, companies: l.length, countries: new Set(l.map((s) => s.countryCode)).size, where: most(l.map((s) => s.country), 3), sectors: most(l.map((s) => (s.industry ? sectorOf(s.industry).key : null)), 3), top: best.slice(0, 5).map((s) => s.name).join(", "),
        together: most(l.flatMap((s) => [...new Set(s.investors.map((i) => i.id))].filter((id) => id !== v.id).map((id) => names.get(id))), 3) };
    });
  }, [tab, investors, held]);
  const shownInvestors = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? investorRows.filter((r) => [r.v.name, r.v.city, countryName(r.v.cc), r.v.website].some((x) => x?.toLowerCase().includes(q))) : investorRows;
  }, [investorRows, query]);
  const investorColumns = useMemo<Column<InvestorRow>[]>(() => [
    { key: "name", label: "Name", icon: "investors", width: 230, value: (r) => r.v.name },
    { key: "kind", label: "Type", icon: "sliders", width: 170, pick: true, value: (r) => (r.v.kind === "vc" ? "Venture" : r.v.kind === "pe" ? "Private equity or mixed" : null) },
    { key: "country", label: "Country", icon: "globe", width: 160, pick: true, value: (r) => countryName(r.v.cc), cell: (r) => <>{flag(r.v.cc!)} {countryName(r.v.cc)}</> },
    { key: "city", label: "City", icon: "pin", width: 130, pick: true, value: (r) => r.v.city },
    { key: "companies", label: "On the map", icon: "office", width: 136, num: true, help: "Portfolio companies on the map", value: (r) => r.companies },
    { key: "listed", label: "On its page", icon: "text", width: 130, num: true, help: "Companies on its own portfolio page", value: (r) => r.v.listed },
    { key: "countries", label: "Countries", icon: "globe", width: 112, num: true, help: "Countries its companies on the map are in", value: (r) => r.countries || null },
    { key: "where", label: "Invests mostly in", icon: "pin", width: 250, value: (r) => r.where },
    { key: "sectors", label: "Main sectors", icon: "tag", width: 200, value: (r) => r.sectors },
    { key: "top", label: "Best documented companies", icon: "star", width: 320, value: (r) => r.top },
    { key: "together", label: "Often invests with", icon: "people", width: 280, value: (r) => r.together },
    { key: "website", label: "Website", icon: "link", width: 190, value: (r) => r.v.website, cell: (r) => <Site url={r.v.website!} /> },
    { key: "page", label: "Portfolio page", icon: "link", width: 150, value: (r) => r.v.page, cell: (r) => <Site url={r.v.page!} text="Open page" /> },
    { key: "at", label: "Page read", icon: "calendar", width: 112, value: (r) => r.v.at },
    { key: "src", label: "Listed in", icon: "database", width: 260, value: (r) => r.v.src.join(", ") },
  ], []);
  const tabs = (
    <div className="seg" role="tablist" aria-label="Show">
      {(["startups", "investors"] as const).map((t) => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => onTab(t)}>{t === "startups" ? "Startups" : "Investors"}</button>)}
    </div>
  );
  const modeSearch = <div className="mode-search"><div className="seg" role="group" aria-label="Search by">{([["Keyword", false, "Find words in names, products, investors and places"], ["Meaning", true, "Rank startups by how close they are to what you describe"]] as const).map(([label, v, help]) => <button key={label} title={help} aria-pressed={byMeaning === v} className={byMeaning === v ? "on" : ""} onClick={() => { if (byMeaning !== v) onByMeaning(v); }}>{label}</button>)}</div>{search}</div>;
  return (
    <div className="page table-view">
      {tab === "startups"
        ? <DataTable key="startups" id="startups" unit="companies" title={title} tabs={tabs} search={modeSearch} columns={startupColumns} rows={rows} rowId={(s) => s.id} sort={{ key: asking ? "match" : "score", desc: true }} selectedId={selectedId} onOpen={onOpenStartup} />
        : <DataTable key="investors" id="investors" unit="investors" title="Investors" tabs={tabs} search={search} columns={investorColumns} rows={shownInvestors} rowId={(r) => r.v.id} sort={{ key: "companies", desc: true }} selectedId={investorId} onOpen={onOpenInvestor} />}
    </div>
  );
}
