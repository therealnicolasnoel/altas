import { useMemo } from "react";
import { Button, Icon, NonIdealState, Tag } from "@blueprintjs/core";
import type { Signal, Startup } from "../types";
import { fundNews, portfolioOf, type FundView } from "../funds";
import { roundColor } from "../buckets";
import { categoryOf } from "../signals";
import { flag, fmtUsdB } from "../format";
import SignalCard from "./SignalCard";
import type { Memo } from "../memos";

interface Props {
  fund: FundView;
  preview: boolean;
  all: Startup[];
  inFocus: Startup[]; // startups matching the fund's focus
  signals: Signal[];
  signalsByStartup: Map<string, Signal[]>;
  startupsById: Map<string, Startup>;
  onOpenStartup: (id: string) => void;
  onOpenSignal: (id: string) => void;
  onShowMap: () => void;
  memos: Memo[]; // memos visible to this fund
  onOpenMemos: () => void;
}

function CompanyRow({ s, note, nSig, onOpen }: { s: Startup; note?: string; nSig: number; onOpen: () => void }) {
  return (
    <div className="brief-company" onClick={onOpen}>
      <span className="sector-dot" style={{ background: roundColor(s) }} />
      <div className="brief-company-main">
        <div className="result-name">
          {s.name}
          {nSig > 0 && <span className="sig-badge mono"><Icon icon="pulse" size={9} /> {nSig}</span>}
        </div>
        <div className="result-meta">
          {flag(s.countryCode)} {s.hqCity ?? s.country} · {s.latestRound ? `${s.latestRound.stage}${s.latestRound.amountText ? ` ${s.latestRound.amountText}` : ""}${s.latestRound.date ? ` · ${s.latestRound.date.slice(0, 7)}` : ""}` : "No round data"}
          {s.valuationUsdB != null && <> · <span className="mono">{fmtUsdB(s.valuationUsdB)}</span></>}
        </div>
        {note && <div className="brief-note">{note}</div>}
        {!note && s.summary && <div className="brief-summary dim">{s.summary}</div>}
      </div>
      <Icon icon="chevron-right" className="dim" />
    </div>
  );
}

export default function FundBrief(p: Props) {
  const { fund: f } = p;
  const picks = f.picks.map((x) => ({ ...x, s: p.startupsById.get(x.startupId) })).filter((x): x is typeof x & { s: Startup } => Boolean(x.s));
  const portfolio = useMemo(() => portfolioOf(f, p.all), [f, p.all]);
  const news = useMemo(() => fundNews(f, p.signals).slice(0, 12), [f, p.signals]);
  // Latest non-news signals on companies in focus (picks first).
  const focusSignals = useMemo(() => {
    const ids = new Set([...f.picks.map((x) => x.startupId), ...p.inFocus.map((s) => s.id)]);
    const cats = f.focus.signalCategories.filter((c) => c !== "news");
    return p.signals
      .filter((s) => s.category !== "news" && s.startupIds.some((id) => ids.has(id)) && (!cats.length || cats.includes(s.category)))
      .slice(0, 30);
  }, [f, p.inFocus, p.signals]);
  const pickSet = new Set(f.picks.map((x) => x.startupId));
  const fundMemos = p.memos.filter((m) => m.funds.includes(f.id) || m.companies.some((id) => pickSet.has(id))).slice(0, 6);
  const nSig = (id: string) => p.signalsByStartup.get(id)?.length ?? 0;
  const focusTags = [
    ...f.focus.rounds, ...f.focus.valuations, ...f.focus.countries,
    ...f.focus.signalCategories.map((c) => `Signal: ${categoryOf(c).label}`),
    ...f.focus.keywords.map((k) => `“${k}”`),
  ];

  return (
    <div className="fund-brief">
      <div className="brief-inner">
        <div className="brief-head">
          <div>
            <div className="inspector-type"><Icon icon="bookmark" size={12} /> CURATED VIEW{p.preview && <Tag minimal intent="warning" className="brief-preview">DRAFT PREVIEW</Tag>}</div>
            <h1>{f.name}</h1>
            {f.tagline && <div className="brief-tagline">{f.tagline}</div>}
          </div>
          <Button icon="globe-network" text="Open map with your focus" intent="primary" onClick={p.onShowMap} />
        </div>
        {f.thesis && <p className="brief-thesis">{f.thesis}</p>}
        {focusTags.length > 0 && (
          <div className="brief-focus">
            <span className="dim">Focus</span>
            {focusTags.map((t) => <Tag key={t} minimal>{t}</Tag>)}
            <span className="dim mono">· {p.inFocus.length} companies</span>
          </div>
        )}

        <div className="brief-grid">
          <section>
            <div className="panel-header"><span>Curated for you <span className="mono dim">({picks.length})</span></span></div>
            {picks.length ? picks.map((x) => (
              <CompanyRow key={x.s.id} s={x.s} note={x.note} nSig={nSig(x.s.id)} onOpen={() => p.onOpenStartup(x.s.id)} />
            )) : <div className="brief-empty dim">No hand-picked companies yet.</div>}

            {fundMemos.length > 0 && (
              <>
                <div className="panel-header"><span>Memos for you <span className="mono dim">({fundMemos.length})</span></span></div>
                {fundMemos.map((m) => (
                  <div key={m.slug} className="brief-company" onClick={p.onOpenMemos}>
                    <Icon icon="document" className="dim" />
                    <div className="brief-company-main">
                      <div className="result-name">{m.title}</div>
                      <div className="result-meta mono">{m.date}{m.author ? ` · ${m.author}` : ""}</div>
                    </div>
                    <Icon icon="chevron-right" className="dim" />
                  </div>
                ))}
              </>
            )}

            {portfolio.length > 0 && (
              <>
                <div className="panel-header"><span>Your portfolio on the map <span className="mono dim">({portfolio.length})</span></span></div>
                {portfolio.slice(0, 20).map((s) => <CompanyRow key={s.id} s={s} nSig={nSig(s.id)} onOpen={() => p.onOpenStartup(s.id)} />)}
              </>
            )}
          </section>

          <section>
            <div className="panel-header"><span>Latest signals in your focus</span></div>
            {focusSignals.length ? focusSignals.map((s) => (
              <SignalCard key={s.id} signal={s} startupsById={p.startupsById} onOpenStartup={p.onOpenStartup} onOpenSignal={p.onOpenSignal} compact />
            )) : <NonIdealState icon="pulse" description="No signals on companies in this focus yet." />}
            {news.length > 0 && (
              <>
                <div className="panel-header"><span>{f.name} in the news</span></div>
                {news.map((s) => <SignalCard key={s.id} signal={s} startupsById={p.startupsById} onOpenStartup={p.onOpenStartup} compact />)}
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
