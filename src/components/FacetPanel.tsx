import { useMemo, useState } from "react";
import { Switch, Tooltip } from "@blueprintjs/core";
import { COVERAGE_HELP, type CountryCoverage } from "../coverage";
import type { Signal, SignalCategory, Startup } from "../types";
import { MAP_CATEGORIES, categoryOf } from "../signals";
import { ROUND_BUCKETS, VALUATION_BUCKETS, roundBucket, valuationBucket, type RoundBucket, type ValuationBucket } from "../buckets";
import { flag, fmtUsdB } from "../format";

interface Props {
  pool: Startup[]; // startups after data-quality toggles, before facet filters (facet counts)
  filtered: Startup[];
  rounds: Set<RoundBucket>;
  valuations: Set<ValuationBucket>;
  countries: Set<string>;
  onToggleRound: (k: RoundBucket) => void;
  onToggleValuation: (k: ValuationBucket) => void;
  onToggleCountry: (c: string) => void;
  signalsByStartup: Map<string, Signal[]>;
  withSignals: Set<SignalCategory>;
  onToggleSignal: (k: SignalCategory) => void;
  coverage: Record<string, CountryCoverage>;
  coveredOnly: boolean;
  onCoveredOnly: (v: boolean) => void;
  showSparse: boolean;
  onlyComplete: boolean;
  sparseCount: number;
  onShowSparse: (v: boolean) => void;
  onOnlyComplete: (v: boolean) => void;
  showCandidates: boolean;
  candidateCount: number;
  onShowCandidates: (v: boolean) => void;
}

function count<K>(list: Startup[], key: (s: Startup) => K) {
  const m = new Map<K, number>();
  for (const s of list) m.set(key(s), (m.get(key(s)) ?? 0) + 1);
  return m;
}

function FacetRow({ label, n, max, on, dimmed, color, onClick }: {
  label: React.ReactNode; n: number; max: number; on: boolean; dimmed: boolean; color?: string; onClick: () => void;
}) {
  return (
    <div className={`facet-row ${on ? "on" : ""} ${dimmed ? "off" : ""}`} onClick={onClick}>
      <span className="facet-label">{color && <i style={{ background: color }} />}{label}</span>
      <span className="facet-bar"><span style={{ width: `${(n / Math.max(1, max)) * 100}%`, ...(color ? { background: color } : {}) }} /></span>
      <span className="mono facet-n">{n}</span>
    </div>
  );
}

export default function FacetPanel(p: Props) {
  const [showAllCountries, setShowAllCountries] = useState(false);
  const roundCounts = useMemo(() => count(p.pool, roundBucket), [p.pool]);
  const valCounts = useMemo(() => count(p.pool, valuationBucket), [p.pool]);
  const countryCounts = useMemo(() => {
    const iso = new Map(p.pool.map((s) => [s.country, s.countryCode]));
    const active = (c: string) => (p.coverage[iso.get(c)!]?.status === "active" ? 1 : 0);
    // Actively covered countries are pinned to the top.
    return [...count(p.pool, (s) => s.country).entries()].sort((a, b) => active(b[0]) - active(a[0]) || b[1] - a[1]).map(([c, n]) => ({ c, n, iso: iso.get(c)! }));
  }, [p.pool, p.coverage]);

  const sigCounts = useMemo(() => {
    const m = new Map<SignalCategory, number>();
    for (const s of p.pool) {
      const cats = new Set((p.signalsByStartup.get(s.id) ?? []).map((x) => x.category));
      for (const c of cats) m.set(c, (m.get(c) ?? 0) + 1);
    }
    return m;
  }, [p.pool, p.signalsByStartup]);
  const maxSig = Math.max(...sigCounts.values(), 1);
  const known = p.filtered.map((s) => s.valuationUsdB).filter((v): v is number => v != null).sort((a, b) => a - b);
  const total = known.reduce((a, v) => a + v, 0);
  const median = known.length ? known[Math.floor(known.length / 2)] : null;
  const funded = p.filtered.filter((s) => s.latestRound).length;
  const maxRound = Math.max(...roundCounts.values(), 1);
  const maxVal = Math.max(...valCounts.values(), 1);
  const maxCountry = countryCounts[0]?.n ?? 1;

  return (
    <div className="facets">
      <div className="kpis">
        <div className="kpi"><label>Companies</label><b className="mono">{p.filtered.length}</b></div>
        <div className="kpi"><label>Known value</label><b className="mono">{fmtUsdB(total)}</b></div>
        <div className="kpi"><label>Median val.</label><b className="mono">{fmtUsdB(median)}</b></div>
        <div className="kpi"><label>With round data</label><b className="mono">{funded}</b></div>
      </div>

      <div className="panel-header"><span>Latest round</span></div>
      {ROUND_BUCKETS.filter((b) => roundCounts.get(b.key)).map((b) => (
        <FacetRow key={b.key} label={b.key} color={b.color} n={roundCounts.get(b.key) ?? 0} max={maxRound}
          on={p.rounds.has(b.key)} dimmed={p.rounds.size > 0 && !p.rounds.has(b.key)} onClick={() => p.onToggleRound(b.key)} />
      ))}

      <div className="panel-header"><span>Valuation</span></div>
      {VALUATION_BUCKETS.filter((b) => valCounts.get(b.key)).map((b) => (
        <FacetRow key={b.key} label={<span className="mono">{b.key}</span>} n={valCounts.get(b.key) ?? 0} max={maxVal}
          on={p.valuations.has(b.key)} dimmed={p.valuations.size > 0 && !p.valuations.has(b.key)} onClick={() => p.onToggleValuation(b.key)} />
      ))}

      <div className="panel-header"><span>Country</span>
        {Object.values(p.coverage).some((x) => x.status === "active") && (
          <Tooltip content={COVERAGE_HELP.active}>
            <label className="covered-toggle">
              <input type="checkbox" checked={p.coveredOnly} onChange={(e) => p.onCoveredOnly(e.target.checked)} /> Actively covered only
            </label>
          </Tooltip>
        )}
      </div>
      {(showAllCountries ? countryCounts : countryCounts.slice(0, 8)).map(({ c, n, iso }) => (
        <FacetRow key={c} n={n} max={maxCountry}
          label={<>{flag(iso)} {c}{p.coverage[iso]?.status === "active" && <span className="covered-badge" title={p.coverage[iso].note || COVERAGE_HELP.active}>ACTIVE</span>}</>}
          on={p.countries.has(c)} dimmed={p.countries.size > 0 && !p.countries.has(c)} onClick={() => p.onToggleCountry(c)} />
      ))}
      {countryCounts.length > 8 && (
        <a className="facet-more" onClick={() => setShowAllCountries((v) => !v)}>
          {showAllCountries ? "Show fewer" : `Show all ${countryCounts.length}`}
        </a>
      )}

      {sigCounts.size > 0 && <div className="panel-header"><span>Has signal</span></div>}
      {[...MAP_CATEGORIES, "news" as SignalCategory].filter((k) => sigCounts.get(k)).map((k) => {
        const c = categoryOf(k);
        return (
          <FacetRow key={k} label={c.label} color={c.color} n={sigCounts.get(k) ?? 0} max={maxSig}
            on={p.withSignals.has(k)} dimmed={p.withSignals.size > 0 && !p.withSignals.has(k)} onClick={() => p.onToggleSignal(k)} />
        );
      })}

      <div className="panel-header"><span>Data quality</span></div>
      <div className="quality-switches">
        <Switch checked={p.onlyComplete} onChange={(e) => p.onOnlyComplete(e.currentTarget.checked)} label="Only complete profiles" />
        <Switch checked={p.showSparse} onChange={(e) => p.onShowSparse(e.currentTarget.checked)}
          label={`Show sparse profiles (${p.sparseCount})`} />
        {p.candidateCount > 0 && (
          <Tooltip content="Companies found in a national trade register (young, tech/R&D business line, website or English trade name) that nobody has confirmed as a startup yet. Clean them up in Admin → Companies." placement="right">
            <Switch checked={p.showCandidates} onChange={(e) => p.onShowCandidates(e.currentTarget.checked)}
              label={`Show register candidates (${p.candidateCount})`} />
          </Tooltip>
        )}
      </div>
    </div>
  );
}
