import { useMemo, useState, type ReactNode } from "react";
import { Spinner, Switch } from "@blueprintjs/core";
import type { Startup } from "../types";
import { DATASETS, TRENDS, summarise, trendMembers, type TrendData, type TrendDef } from "../trends";

const fmtUsd = (m: number) => (m >= 1000 ? `$${(m / 1000).toFixed(1)}B` : `$${Math.round(m)}M`);
const fmtEur = (v: number) => (v >= 1e9 ? `€${(v / 1e9).toFixed(1)}B` : v >= 1e6 ? `€${(v / 1e6).toFixed(0)}M` : `€${Math.round(v / 1e3)}k`);
const fmtN = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : n.toLocaleString("en-US"));

interface Props {
  pool: Startup[];
  data: TrendData | null;
  active: string | null;
  onActive: (k: string | null) => void;
  onMap: boolean;
  onOnMap: (v: boolean) => void;
  onOpen: (id: string) => void;
  groupTabs: ReactNode; // first section: which companies are shown
  signalTabs: ReactNode; // second section, under the trends
  signalDetail: ReactNode | null; // shown instead of a trend when a signal type is picked
}

export default function TrendPanel({ pool, data, active, onActive, onMap, onOnMap, onOpen, groupTabs, signalTabs, signalDetail }: Props) {
  const counts = useMemo(() => new Map(TRENDS.map((t) => [t.key, trendMembers(t, pool, data).length])), [pool, data]);
  const def = TRENDS.find((t) => t.key === active) ?? null;
  return (
    <div className="trend-panel">
      {groupTabs}
      <div className="panel-header"><span>Trends</span><span className="mono dim">{data ? `DATA ${data.at.slice(0, 10)}` : <Spinner size={12} />}</span></div>
      <div className="trend-tabs">
        {TRENDS.map((t) => (
          <button key={t.key} className={`trend-tab ${active === t.key ? "on" : ""}`} onClick={() => onActive(active === t.key ? null : t.key)} style={{ ["--c" as string]: t.color }}>
            <i /><span>{t.label}</span><span className="mono dim">{counts.get(t.key)?.toLocaleString("en-US")}</span>
          </button>
        ))}
      </div>
      {signalTabs}
      {signalDetail ?? (def ? <TrendDetail key={def.key} def={def} pool={pool} data={data} onMap={onMap} onOnMap={onOnMap} onOpen={onOpen} />
        : <div className="trend-empty dim">Pick a trend, signal type or investor to see its data and plot it on the map.</div>)}
    </div>
  );
}

function Bars({ rows, color }: { rows: [string, number][]; color: string }) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return (
    <div className="trend-bars">
      {rows.map(([k, v]) => (
        <div key={k} className="trend-bar"><span>{k}</span><b><i style={{ width: `${(v / max) * 100}%`, background: color }} /></b><span className="mono">{v}</span></div>
      ))}
    </div>
  );
}

function TrendDetail({ def, pool, data, onMap, onOnMap, onOpen }: { def: TrendDef; pool: Startup[]; data: TrendData | null; onMap: boolean; onOnMap: (v: boolean) => void; onOpen: (id: string) => void }) {
  const members = useMemo(() => trendMembers(def, pool, data), [def, pool, data]);
  const s = useMemo(() => summarise(members, data), [members, data]);
  const [tab, setTab] = useState<"insights" | "research" | "companies">("insights");
  const date = data?.at.slice(0, 10) ?? "";
  const Co = ({ c }: { c: Startup }) => <a onClick={() => onOpen(c.id)}>{c.name}</a>;

  // Descriptive statements, each with its source and date. No advice.
  const insights: { text: React.ReactNode; src: string }[] = [];
  if (s.countries.length) insights.push({ text: <>{s.n.toLocaleString("en-US")} companies match this trend; {s.countries.slice(0, 3).map(([c, n]) => `${c} (${n})`).join(", ")} have the most.</>, src: "Company dataset" });
  if (s.rounds24) insights.push({ text: <>{s.funded24} of them disclosed {s.rounds24} rounds in the last 24 months{s.raised24 ? <>, totalling {fmtUsd(s.raised24)} where amounts are public</> : null}.</>, src: DATASETS.rounds.source });
  if (s.topRounds[0]) insights.push({ text: <>Largest disclosed round in that period: <Co c={s.topRounds[0].s} />, {s.topRounds[0].stage}, {fmtUsd(s.topRounds[0].amount)} ({s.topRounds[0].date}).</>, src: DATASETS.rounds.source });
  if (def.datasets.includes("ted") && s.ted.awards) insights.push({ text: <>{s.ted.companies} companies won {s.ted.awards} EU public contract awards since 2023{s.ted.valueEur ? <>, with {fmtEur(s.ted.valueEur)} in published total values</> : null}. Most awarding buyers are in {s.ted.buyers.slice(0, 3).map(([c]) => c).join(", ")}.</>, src: `${DATASETS.ted.source}, ${date}` });
  if (def.datasets.includes("trials") && s.trials.studies) insights.push({ text: <>{s.trials.companies} companies are lead sponsor of {s.trials.studies} registered clinical studies; {s.trials.recruiting} are recruiting or about to. Most common phase: {s.trials.phases[0]?.[0]}.</>, src: `${DATASETS.trials.source}, ${date}` });
  if (def.datasets.includes("hf") && s.hf.companies) insights.push({ text: <>{s.hf.companies} companies publish {s.hf.models.toLocaleString("en-US")} models on Hugging Face, with {fmtN(s.hf.downloads)} downloads in the last 30 days; <Co c={s.hf.top[0].s} /> has the most.</>, src: `${DATASETS.hf.source}, ${date}` });
  if (def.datasets.includes("sats") && s.sats.objects) insights.push({ text: <>{s.sats.companies} companies are linked to {s.sats.objects} catalogued satellites, {s.sats.inOrbit} still in orbit.</>, src: `${DATASETS.sats.source}, ${date}` });
  if (def.datasets.includes("research") && s.research.companies) insights.push({ text: <>{s.research.companies} companies have {s.research.papers.toLocaleString("en-US")} research works on OpenAlex{s.research.grants ? <> and {s.research.grants} UK public R&amp;D grants</> : null}.</>, src: DATASETS.research.source });

  const top = useMemo(() => [...members].sort((a, b) => (s.linked.has(b.id) ? 1 : 0) - (s.linked.has(a.id) ? 1 : 0) || (b.valuationUsdB ?? 0) - (a.valuationUsdB ?? 0) || (b.rounds?.length ?? 0) - (a.rounds?.length ?? 0)).slice(0, 60), [members, s]);

  return (
    <div className="trend-detail" style={{ ["--c" as string]: def.color }}>
      <div className="trend-title">
        <h3>{def.label}</h3>
        <Switch inline checked={onMap} onChange={(e) => onOnMap((e.target as HTMLInputElement).checked)} label="On map" />
      </div>
      <div className="trend-stats">
        <div><b>{s.n.toLocaleString("en-US")}</b><span>companies</span></div>
        <div><b>{s.funded24}</b><span>funded ≤24 mo</span></div>
        <div><b>{s.linked.size}</b><span>linked records</span></div>
      </div>
      <div className="trend-subtabs">
        {(["insights", "research", "companies"] as const).map((k) => <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{k[0].toUpperCase() + k.slice(1)}</button>)}
      </div>

      {tab === "insights" && (
        <>
          <ul className="trend-insights">
            {insights.map((x, i) => <li key={i}>{x.text}<span className="trend-src">{x.src}</span></li>)}
          </ul>
          <h4>Where they are</h4>
          <Bars rows={s.countries} color={def.color} />
          {s.topRounds.length > 0 && (<><h4>Largest disclosed rounds, last 24 months</h4>
            <table className="trend-table"><tbody>{s.topRounds.map((r, i) => <tr key={i}><td><Co c={r.s} /></td><td className="dim">{r.stage}</td><td className="mono">{fmtUsd(r.amount)}</td><td className="mono dim">{r.date}</td></tr>)}</tbody></table></>)}
          {def.datasets.includes("ted") && s.ted.latest.length > 0 && (<><h4>Latest EU contract awards</h4>
            <table className="trend-table"><tbody>{s.ted.latest.map(({ s: c, a }) => <tr key={a.id}><td><Co c={c} /></td><td><a href={a.url} target="_blank" rel="noreferrer" className="dim">{a.buyer ?? a.area}</a></td><td className="mono">{a.value ? fmtEur(a.value) : "—"}</td><td className="mono dim">{a.date}</td></tr>)}</tbody></table></>)}
          {def.datasets.includes("trials") && s.trials.studies > 0 && (<><h4>Clinical studies by phase</h4><Bars rows={s.trials.phases} color={def.color} />
            <table className="trend-table"><tbody>{s.trials.latest.map(({ s: c, t }) => <tr key={t.id}><td><Co c={c} /></td><td><a href={t.url} target="_blank" rel="noreferrer" className="dim">{t.conditions[0] ?? t.title}</a></td><td className="mono dim">{t.start}</td></tr>)}</tbody></table></>)}
          {def.datasets.includes("hf") && s.hf.top.length > 0 && (<><h4>Most downloaded on Hugging Face</h4>
            <table className="trend-table"><tbody>{s.hf.top.map(({ s: c, h }) => <tr key={c.id}><td><Co c={c} /></td><td><a href={h.url} target="_blank" rel="noreferrer" className="dim">{h.org}</a></td><td className="mono">{h.models} models</td><td className="mono">{fmtN(h.downloads)} ↓</td></tr>)}</tbody></table></>)}
          {def.datasets.includes("sats") && s.sats.list.length > 0 && (<><h4>Satellites</h4>
            <table className="trend-table"><tbody>{s.sats.list.map(({ s: c, n, last }) => <tr key={c.id}><td><Co c={c} /></td><td className="mono">{n} objects</td><td className="mono dim">last {last}</td></tr>)}</tbody></table></>)}
        </>
      )}

      {tab === "research" && (
        <div className="trend-research">
          <p>{def.research}</p>
          <h4>What this view measures</h4>
          <ul>{def.measures.map((m) => <li key={m}>{m}</li>)}</ul>
          <h4>Sources</h4>
          <ul>{def.datasets.map((d) => <li key={d}>{DATASETS[d].label}: {DATASETS[d].url ? <a href={DATASETS[d].url} target="_blank" rel="noreferrer">{DATASETS[d].source}</a> : DATASETS[d].source}</li>)}</ul>
          <h4>How companies are matched</h4>
          <p className="dim">By keywords in each company's name, sector, tags and description{def.include ? ", plus companies with a linked record in the datasets above" : ""}. Records are linked by exact company name (contracts also by country, satellites by owner country and launch date), so some companies are missing and a few matches may be wrong.</p>
        </div>
      )}

      {tab === "companies" && (
        <div className="trend-companies">
          {top.map((c) => (
            <div key={c.id} className="trend-co" onClick={() => onOpen(c.id)}>
              <span>{c.name}{s.linked.has(c.id) && <i title="Has linked records" />}</span>
              <span className="dim">{c.hqCity ?? c.country}</span>
              <span className="mono dim">{c.valuationUsdB ? `$${c.valuationUsdB}B` : c.rounds?.[0]?.stage ?? ""}</span>
            </div>
          ))}
          {members.length > top.length && <div className="dim trend-more">+{(members.length - top.length).toLocaleString("en-US")} more on the map</div>}
        </div>
      )}
    </div>
  );
}
