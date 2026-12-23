import { useEffect, useMemo, useState } from "react";
import { Button, HTMLSelect, InputGroup, Switch } from "@blueprintjs/core";
import type { Signal, SignalCategory, Startup } from "../types";
import { PERIODS, SIGNAL_CATEGORIES, categoryOf, withinPeriod, type PeriodKey } from "../signals";
import SignalCard from "./SignalCard";

const PAGE = 40;

/** Sidebar section under the trends: one tab per signal type. */
export function SignalTabs({ signals, period, active, onActive }: { signals: Signal[]; period: PeriodKey; active: SignalCategory | null; onActive: (k: SignalCategory | null) => void }) {
  const counts = useMemo(() => {
    const m = new Map<SignalCategory, number>();
    for (const s of signals) if (withinPeriod(s, period)) m.set(s.category, (m.get(s.category) ?? 0) + 1);
    return m;
  }, [signals, period]);
  return (
    <>
      <div className="panel-header"><span>Signal type</span><span className="mono dim">{PERIODS.find((p) => p.key === period)!.label.toUpperCase()}</span></div>
      <div className="trend-tabs">
        {SIGNAL_CATEGORIES.map((c) => (
          <button key={c.key} title={c.help} className={`trend-tab ${active === c.key ? "on" : ""}`} onClick={() => onActive(active === c.key ? null : c.key)} style={{ ["--c" as string]: c.color }}>
            <i /><span>{c.label}</span><span className="mono dim">{(counts.get(c.key) ?? 0).toLocaleString("en-US")}</span>
          </button>
        ))}
      </div>
    </>
  );
}

interface DetailProps {
  category: SignalCategory;
  signals: Signal[];
  period: PeriodKey;
  onPeriod: (p: PeriodKey) => void;
  onMap: boolean;
  onOnMap: (v: boolean) => void;
  startupsById: Map<string, Startup>;
  onOpenStartup: (id: string) => void;
  onOpenSignal: (id: string) => void;
}

/** The chosen signal type: what it is, and its records, newest first. */
export function SignalDetail({ category, signals, period, onPeriod, onMap, onOnMap, startupsById, onOpenStartup, onOpenSignal }: DetailProps) {
  const def = categoryOf(category);
  const [q, setQ] = useState("");
  const [linkedOnly, setLinkedOnly] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  useEffect(() => setLimit(PAGE), [category, period, q, linkedOnly]);
  const inPeriod = useMemo(() => signals.filter((s) => s.category === category && withinPeriod(s, period)).sort((a, b) => b.date.localeCompare(a.date)), [signals, category, period]);
  const list = useMemo(() => {
    const query = q.trim().toLowerCase();
    return inPeriod.filter((s) => (!linkedOnly || s.startupIds.length > 0) &&
      (!query || [s.title, s.summary ?? "", s.org ?? "", s.place ?? "", s.source, s.fund ?? ""].some((f) => f.toLowerCase().includes(query))));
  }, [inPeriod, q, linkedOnly]);
  const companies = useMemo(() => new Set(inPeriod.flatMap((s) => s.startupIds)).size, [inPeriod]);
  return (
    <div className="trend-detail" style={{ ["--c" as string]: def.color }}>
      <div className="trend-title">
        <h3>{def.label}</h3>
        <Switch inline checked={onMap} onChange={(e) => onOnMap(e.currentTarget.checked)} label="On map" />
      </div>
      <p className="signal-help dim">{def.help}</p>
      <div className="trend-stats">
        <div><b>{inPeriod.length.toLocaleString("en-US")}</b><span>signals</span></div>
        <div><b>{companies.toLocaleString("en-US")}</b><span>companies</span></div>
        <div><b>{inPeriod.filter((s) => s.lat != null).length.toLocaleString("en-US")}</b><span>located</span></div>
      </div>
      <div className="signal-controls">
        <HTMLSelect fill value={period} onChange={(e) => onPeriod(e.target.value as PeriodKey)} options={PERIODS.map((p) => ({ value: p.key, label: p.label }))} />
        <InputGroup small leftIcon="filter" placeholder="Filter by title, organisation, place…" value={q} onChange={(e) => setQ(e.target.value)} />
        <Switch checked={linkedOnly} onChange={(e) => setLinkedOnly(e.currentTarget.checked)} label="Only signals linked to a company" />
      </div>
      <div className="signal-list">
        {list.slice(0, limit).map((s) => <SignalCard key={s.id} signal={s} startupsById={startupsById} onOpenStartup={onOpenStartup} onOpenSignal={onOpenSignal} />)}
        {list.length > limit && <Button fill minimal small text={`Show more (${(list.length - limit).toLocaleString("en-US")} remaining)`} onClick={() => setLimit((l) => l + PAGE)} />}
        {list.length === 0 && <div className="dim trend-more">No signals. Widen the period or clear the filter.</div>}
      </div>
    </div>
  );
}
