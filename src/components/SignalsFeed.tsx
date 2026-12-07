import { useMemo, useState } from "react";
import { Button, ButtonGroup, HTMLSelect, InputGroup, NonIdealState, Switch } from "@blueprintjs/core";
import type { Signal, SignalCategory, Startup } from "../types";
import { NEWS_TYPES, PERIODS, SIGNAL_CATEGORIES, withinPeriod, type PeriodKey } from "../signals";
import SignalCard from "./SignalCard";

interface Props {
  signals: Signal[];
  startupsById: Map<string, Startup>;
  onOpenStartup: (id: string) => void;
  onOpenSignal: (id: string) => void;
}

const PAGE = 120;

export default function SignalsFeed({ signals, startupsById, onOpenStartup, onOpenSignal }: Props) {
  const [cats, setCats] = useState<Set<SignalCategory>>(new Set());
  const [newsType, setNewsType] = useState<string>("all");
  const [period, setPeriod] = useState<PeriodKey>("1y");
  const [linkedOnly, setLinkedOnly] = useState(false);
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(PAGE);

  const inPeriod = useMemo(() => signals.filter((s) => withinPeriod(s, period)), [signals, period]);
  const counts = useMemo(() => {
    const m = new Map<SignalCategory, number>();
    for (const s of inPeriod) m.set(s.category, (m.get(s.category) ?? 0) + 1);
    return m;
  }, [inPeriod]);

  const list = useMemo(() => {
    const query = q.trim().toLowerCase();
    return inPeriod.filter((s) => {
      if (cats.size && !cats.has(s.category)) return false;
      if (newsType !== "all" && s.category === "news" && s.newsType !== newsType) return false;
      if (linkedOnly && !s.startupIds.length) return false;
      if (!query) return true;
      return [s.title, s.summary ?? "", s.org ?? "", s.place ?? "", s.source, s.fund ?? ""].some((f) => f.toLowerCase().includes(query));
    });
  }, [inPeriod, cats, newsType, linkedOnly, q]);

  const toggle = (k: SignalCategory) => setCats((s) => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const showNewsTypes = cats.size === 0 || cats.has("news");

  return (
    <div className="signals-feed">
      <div className="feed-filters">
        <div className="panel-header"><span>Signal type</span></div>
        {SIGNAL_CATEGORIES.map((c) => (
          <div key={c.key} className={`facet-row ${cats.has(c.key) ? "on" : ""} ${cats.size && !cats.has(c.key) ? "off" : ""}`}
            onClick={() => toggle(c.key)} title={c.help}>
            <span className="facet-label"><i style={{ background: c.color }} />{c.label}</span>
            <span />
            <span className="mono facet-n">{counts.get(c.key) ?? 0}</span>
          </div>
        ))}
        {showNewsTypes && (
          <>
            <div className="panel-header"><span>News</span></div>
            <div className="feed-pad">
              <ButtonGroup fill>
                <Button small text="All" active={newsType === "all"} onClick={() => setNewsType("all")} />
                {NEWS_TYPES.map((t) => <Button key={t.key} small text={t.label} active={newsType === t.key} onClick={() => setNewsType(t.key)} />)}
              </ButtonGroup>
            </div>
          </>
        )}
        <div className="panel-header"><span>Period</span></div>
        <div className="feed-pad">
          <HTMLSelect fill value={period} onChange={(e) => setPeriod(e.target.value as PeriodKey)} options={PERIODS.map((p) => ({ value: p.key, label: p.label }))} />
        </div>
        <div className="feed-pad">
          <Switch checked={linkedOnly} onChange={(e) => setLinkedOnly(e.currentTarget.checked)} label="Only signals linked to tracked startups" />
        </div>
        <div className="feed-help dim">
          {SIGNAL_CATEGORIES.map((c) => <p key={c.key}><b style={{ color: c.color }}>{c.label}.</b> {c.help}</p>)}
        </div>
      </div>
      <div className="feed-main">
        <div className="feed-toolbar">
          <InputGroup leftIcon="filter" placeholder="Filter signals by title, organisation, place, fund…" value={q}
            onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} />
          <span className="mono dim">{list.length} signals</span>
        </div>
        <div className="feed-list">
          {list.slice(0, limit).map((s) => (
            <SignalCard key={s.id} signal={s} startupsById={startupsById} onOpenStartup={onOpenStartup} onOpenSignal={onOpenSignal} />
          ))}
          {list.length > limit && <Button className="feed-more" minimal text={`Show more (${list.length - limit} remaining)`} onClick={() => setLimit((l) => l + PAGE)} />}
          {list.length === 0 && <NonIdealState icon="pulse" title="No signals" description="Widen the period or clear filters." />}
        </div>
      </div>
    </div>
  );
}
