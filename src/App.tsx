import { useEffect, useMemo, useState } from "react";
import { Alignment, Button, HTMLSelect, Icon, InputGroup, Navbar, NonIdealState, Spinner, Switch, Tag, Tooltip } from "@blueprintjs/core";
import type { Dataset, Signal, SignalCategory, SignalDataset, Startup } from "./types";
import { ROUND_BUCKETS, roundBucket, roundColor, valuationBucket, type RoundBucket, type ValuationBucket } from "./buckets";
import { MAP_CATEGORIES, PERIODS, SIGNAL_CATEGORIES, withinPeriod, type PeriodKey } from "./signals";
import { flag, fmtCoord, fmtUsdB } from "./format";
import MapView from "./components/MapView";
import Inspector from "./components/Inspector";
import SignalInspector from "./components/SignalInspector";
import SignalsFeed from "./components/SignalsFeed";
import FacetPanel from "./components/FacetPanel";

type SortKey = "valuation" | "recent" | "signals" | "name" | "completeness";
type Module = "map" | "signals" | "memos" | "investors";

const toggle = <T,>(set: Set<T>, v: T) => {
  const n = new Set(set);
  n.has(v) ? n.delete(v) : n.add(v);
  return n;
};
const getJson = <T,>(path: string) =>
  fetch(`${import.meta.env.BASE_URL}${path}`).then((r) => (r.ok ? (r.json() as Promise<T>) : Promise.reject(new Error(`HTTP ${r.status}`))));

export default function App() {
  const [data, setData] = useState<Dataset | null>(null);
  const [signalData, setSignalData] = useState<SignalDataset | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [rounds, setRounds] = useState<Set<RoundBucket>>(new Set());
  const [valuations, setValuations] = useState<Set<ValuationBucket>>(new Set());
  const [countries, setCountries] = useState<Set<string>>(new Set());
  const [withSignals, setWithSignals] = useState<Set<SignalCategory>>(new Set());
  const [showSparse, setShowSparse] = useState(false);
  const [onlyComplete, setOnlyComplete] = useState(false);
  const [sort, setSort] = useState<SortKey>("valuation");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedSignalId, setSelectedSignalId] = useState<string | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [cursor, setCursor] = useState<[number, number] | null>(null);
  const [module, setModule] = useState<Module>("map");
  // Map signals layer
  const [layerOn, setLayerOn] = useState(true);
  const [layerCats, setLayerCats] = useState<Set<SignalCategory>>(new Set(MAP_CATEGORIES));
  const [layerPeriod, setLayerPeriod] = useState<PeriodKey>("1y");

  useEffect(() => {
    getJson<Dataset>("data/startups.json").then(setData).catch((e) => setError(String(e.message ?? e)));
    // Signals are optional: the map works without them.
    getJson<SignalDataset>("data/signals.json").then(setSignalData).catch(() => setSignalData({ generatedAt: "", counts: {}, signals: [] }));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "/" && document.activeElement?.tagName !== "INPUT") {
        e.preventDefault();
        document.getElementById("omnisearch")?.focus();
      }
      if (e.key === "Escape") { setSelectedId(null); setSelectedSignalId(null); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const all = data?.startups ?? [];
  const signals = signalData?.signals ?? [];
  const startupsById = useMemo(() => new Map(all.map((s) => [s.id, s])), [all]);
  const signalsByStartup = useMemo(() => {
    const m = new Map<string, Signal[]>();
    for (const sig of signals) for (const id of sig.startupIds) m.set(id, [...(m.get(id) ?? []), sig]);
    return m;
  }, [signals]);
  const sparseCount = useMemo(() => all.filter((s) => s.completeness.quality === "sparse").length, [all]);

  const pool = useMemo(() => all.filter((s) => {
    if (s.completeness.quality === "sparse" && !showSparse) return false;
    if (onlyComplete && s.completeness.quality !== "complete") return false;
    return true;
  }), [all, showSparse, onlyComplete]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = pool.filter((s) => {
      if (rounds.size && !rounds.has(roundBucket(s))) return false;
      if (valuations.size && !valuations.has(valuationBucket(s))) return false;
      if (countries.size && !countries.has(s.country)) return false;
      if (withSignals.size && !(signalsByStartup.get(s.id) ?? []).some((x) => withSignals.has(x.category))) return false;
      if (!q) return true;
      return [s.name, s.industry ?? "", s.country, s.hqCity ?? "", ...s.founders, ...s.tags, ...s.investors.map((i) => i.name)]
        .some((f) => f.toLowerCase().includes(q));
    });
    const sigCount = (s: Startup) => signalsByStartup.get(s.id)?.length ?? 0;
    const cmp: Record<SortKey, (a: Startup, b: Startup) => number> = {
      valuation: (a, b) => (b.valuationUsdB ?? -1) - (a.valuationUsdB ?? -1) || b.completeness.score - a.completeness.score,
      recent: (a, b) => (b.latestRound?.date ?? "").localeCompare(a.latestRound?.date ?? ""),
      signals: (a, b) => sigCount(b) - sigCount(a),
      name: (a, b) => a.name.localeCompare(b.name),
      completeness: (a, b) => b.completeness.score - a.completeness.score,
    };
    return [...list].sort(cmp[sort]);
  }, [pool, query, rounds, valuations, countries, withSignals, signalsByStartup, sort]);

  // Signals drawn on the map: geolocated, chosen categories and period, and the country filter.
  const isoFilter = useMemo(() => new Set(all.filter((s) => countries.has(s.country)).map((s) => s.countryCode)), [all, countries]);
  const mapSignals = useMemo(() => !layerOn ? [] : signals.filter((s) =>
    s.lat != null && layerCats.has(s.category) && withinPeriod(s, layerPeriod) && (!countries.size || isoFilter.has(s.countryCode ?? ""))),
  [signals, layerOn, layerCats, layerPeriod, countries, isoFilter]);
  const layerCounts = useMemo(() => {
    const m = new Map<SignalCategory, number>();
    for (const s of signals) if (s.lat != null && withinPeriod(s, layerPeriod)) m.set(s.category, (m.get(s.category) ?? 0) + 1);
    return m;
  }, [signals, layerPeriod]);

  const selected = selectedId ? startupsById.get(selectedId) ?? null : null;
  const selectedSignal = selectedSignalId ? signals.find((s) => s.id === selectedSignalId) ?? null : null;
  const openStartup = (id: string | null) => { setSelectedSignalId(null); setSelectedId(id); if (id) setModule("map"); };
  const openSignal = (id: string | null) => { setSelectedId(null); setSelectedSignalId(id); if (id) setModule("map"); };
  const filtersActive = rounds.size + valuations.size + countries.size + withSignals.size + (query ? 1 : 0);
  const clearFilters = () => { setRounds(new Set()); setValuations(new Set()); setCountries(new Set()); setWithSignals(new Set()); setQuery(""); };

  return (
    <div className="atlas">
      <Navbar className="atlas-nav">
        <Navbar.Group align={Alignment.LEFT}>
          <div className="atlas-logo"><span className="atlas-logo-mark">◆</span> ATLAS</div>
          <Navbar.Divider />
          <span className="atlas-crumb">Europe <span>/</span> Startups</span>
          <Navbar.Divider />
          {(["map", "signals", "memos", "investors"] as Module[]).map((m) => (
            <Button
              key={m}
              minimal
              small
              active={module === m}
              icon={{ map: "globe-network", signals: "pulse", memos: "document", investors: "bank-account" }[m] as never}
              text={m[0].toUpperCase() + m.slice(1)}
              onClick={() => setModule(m)}
              rightIcon={m === "signals" && signals.length ? <Tag minimal round className="soon-tag">{signals.length}</Tag>
                : m !== "map" && m !== "signals" ? <Tag minimal className="soon-tag">SOON</Tag> : undefined}
            />
          ))}
        </Navbar.Group>
        <Navbar.Group align={Alignment.RIGHT}>
          <InputGroup
            id="omnisearch"
            className="omnisearch"
            leftIcon="search"
            placeholder="Search companies, founders, investors…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            rightElement={query ? <Button minimal icon="cross" onClick={() => setQuery("")} /> : <kbd className="kbd-hint">/</kbd>}
          />
        </Navbar.Group>
      </Navbar>

      <div className="atlas-body">
        <aside className="panel left">
          <FacetPanel
            pool={pool}
            filtered={filtered}
            rounds={rounds}
            valuations={valuations}
            countries={countries}
            onToggleRound={(k) => setRounds((s) => toggle(s, k))}
            onToggleValuation={(k) => setValuations((s) => toggle(s, k))}
            onToggleCountry={(c) => setCountries((s) => toggle(s, c))}
            signalsByStartup={signalsByStartup}
            withSignals={withSignals}
            onToggleSignal={(k) => setWithSignals((s) => toggle(s, k))}
            showSparse={showSparse}
            onlyComplete={onlyComplete}
            sparseCount={sparseCount}
            onShowSparse={setShowSparse}
            onOnlyComplete={setOnlyComplete}
          />
          <div className="panel-header">
            <span>Objects <span className="mono dim">({filtered.length})</span></span>
            <HTMLSelect minimal value={sort} onChange={(e) => setSort(e.target.value as SortKey)}
              options={[
                { value: "valuation", label: "Valuation ↓" },
                { value: "recent", label: "Recently funded" },
                { value: "signals", label: "Most signals" },
                { value: "completeness", label: "Most complete" },
                { value: "name", label: "Name A–Z" },
              ]} />
          </div>
          <div className="result-list">
            {filtered.map((s) => {
              const q = s.completeness.quality;
              const nSig = signalsByStartup.get(s.id)?.length ?? 0;
              return (
                <div
                  key={s.id}
                  className={`result-row ${s.id === selectedId ? "selected" : ""} ${s.id === hoverId ? "hover" : ""} q-${q}`}
                  onClick={() => openStartup(s.id)}
                  onMouseEnter={() => setHoverId(s.id)}
                  onMouseLeave={() => setHoverId(null)}
                >
                  <span className="sector-dot" style={{ background: roundColor(s) }} />
                  <div className="result-main">
                    <div className="result-name">
                      {s.name}
                      {q !== "complete" && (
                        <Tooltip content={`${q === "sparse" ? "Sparse" : "Incomplete"} profile — missing ${s.completeness.missing.join(", ")}`}>
                          <Icon icon={q === "sparse" ? "warning-sign" : "issue"} size={11} className={`quality-icon ${q}`} />
                        </Tooltip>
                      )}
                      {nSig > 0 && <span className="sig-badge mono" title={`${nSig} signals`}><Icon icon="pulse" size={9} /> {nSig}</span>}
                    </div>
                    <div className="result-meta">
                      {flag(s.countryCode)} {s.hqCity ?? s.country} · {s.latestRound ? `${s.latestRound.stage}${s.latestRound.date ? ` ${s.latestRound.date.slice(0, 4)}` : ""}` : "No round data"}
                    </div>
                  </div>
                  <div className="mono result-val">
                    {s.valuationUsdB != null ? fmtUsdB(s.valuationUsdB) : <span className="dim">{s.latestRound?.amountText ?? "—"}</span>}
                  </div>
                </div>
              );
            })}
            {data && filtered.length === 0 && <NonIdealState icon="search" title="No matches" description="Adjust filters or search." />}
          </div>
        </aside>

        <main className="map-wrap">
          {error ? (
            <NonIdealState icon="error" title="Dataset unavailable" description={`Run "npm run scrape". (${error})`} />
          ) : !data ? (
            <NonIdealState icon={<Spinner />} title="Loading dataset…" />
          ) : (
            <>
              <MapView
                startups={filtered}
                selectedId={selectedId}
                hoverId={hoverId}
                onSelect={openStartup}
                onHover={setHoverId}
                onCursor={setCursor}
                signals={mapSignals}
                selectedSignalId={selectedSignalId}
                onSelectSignal={openSignal}
              />
              <div className="signal-layer-panel">
                <div className="slp-head">
                  <Switch checked={layerOn} onChange={(e) => setLayerOn(e.currentTarget.checked)} label="Signals layer" />
                  <HTMLSelect minimal value={layerPeriod} onChange={(e) => setLayerPeriod(e.target.value as PeriodKey)}
                    options={PERIODS.map((p) => ({ value: p.key, label: p.label }))} />
                </div>
                {layerOn && SIGNAL_CATEGORIES.filter((c) => c.onMap).map((c) => (
                  <Tooltip key={c.key} content={<div className="evidence">{c.help}</div>} placement="right">
                    <div className={`slp-row ${layerCats.has(c.key) ? "" : "off"}`} onClick={() => setLayerCats((s) => toggle(s, c.key))}>
                      <i style={{ borderColor: c.color }} />
                      <span>{c.label}</span>
                      <span className="mono dim">{layerCounts.get(c.key) ?? 0}</span>
                    </div>
                  </Tooltip>
                ))}
              </div>
              <div className="map-legend">
                <span className="legend-title">Latest round</span>
                {ROUND_BUCKETS.map((b) => <span key={b.key}><i style={{ background: b.color }} />{b.key}</span>)}
                <span className="dim">● size = valuation · ○ signal</span>
              </div>
              {module === "signals" && (
                <div className="module-overlay solid">
                  <SignalsFeed signals={signals} startupsById={startupsById} onOpenStartup={openStartup} onOpenSignal={openSignal} />
                </div>
              )}
              {(module === "memos" || module === "investors") && (
                <div className="module-overlay">
                  <NonIdealState
                    icon={{ memos: "document", investors: "bank-account" }[module] as never}
                    title={`${module[0].toUpperCase() + module.slice(1)} module not yet connected`}
                    description="The data model already reserves this slot on every company object. Wire up an ingestion pipeline to populate it."
                    action={<Button outlined text="Back to map" onClick={() => setModule("map")} />}
                  />
                </div>
              )}
            </>
          )}
        </main>

        {selectedSignal ? (
          <SignalInspector signal={selectedSignal} startupsById={startupsById} onOpenStartup={openStartup} onClose={() => setSelectedSignalId(null)} />
        ) : selected ? (
          <Inspector startup={selected} signals={signalsByStartup.get(selected.id) ?? []} onOpenSignal={openSignal} onClose={() => setSelectedId(null)} />
        ) : null}
      </div>

      <footer className="statusbar mono">
        <span><span className="live-dot" /> {data ? "DATASET LOADED" : "CONNECTING"}</span>
        <span>{filtered.length}/{all.length} OBJECTS</span>
        <span>{mapSignals.length} SIGNALS ON MAP</span>
        {!showSparse && sparseCount > 0 && <span>{sparseCount} SPARSE HIDDEN</span>}
        {filtersActive > 0 && (
          <Tooltip content="Clear all filters">
            <a className="clear-link" onClick={clearFilters}>{filtersActive} FILTER{filtersActive > 1 ? "S" : ""} ✕</a>
          </Tooltip>
        )}
        <span className="spacer" />
        {cursor && <span>{fmtCoord(cursor[1], cursor[0])}</span>}
        {data && <span>SRC: {data.sources.map((s) => `${s.name.toUpperCase()} ${s.count}`).join(" · ")}</span>}
        {data && <span>UPDATED {new Date(data.generatedAt).toISOString().slice(0, 16).replace("T", " ")}Z</span>}
      </footer>
    </div>
  );
}
