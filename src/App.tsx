import { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import { Alignment, Button, HTMLSelect, Icon, InputGroup, Navbar, NonIdealState, Spinner, Switch, Tag, Tooltip } from "@blueprintjs/core";
import type { Dataset, Signal, SignalCategory, SignalDataset, Startup } from "./types";
import { ROUND_BUCKETS, roundBucket, valuationBucket, type RoundBucket, type ValuationBucket } from "./buckets";
import { MAP_CATEGORIES, PERIODS, SIGNAL_CATEGORIES, withinPeriod, type PeriodKey } from "./signals";
import ResultList from "./components/ResultList";
import { hydrate, withDetails } from "./dataset";
import CursorReadout from "./components/CursorReadout";
import MapView from "./components/MapView";
import Inspector from "./components/Inspector";
import SignalInspector from "./components/SignalInspector";
import SignalsFeed from "./components/SignalsFeed";
import FacetPanel from "./components/FacetPanel";
import HeatPanel from "./components/HeatPanel";
import { buildHeat, lensOf } from "./heatmap";
import FundGate from "./components/FundGate";
import FundBrief from "./components/FundBrief";
import MemosView from "./components/MemosView";
import { applyOverrides, emptyOverrides, type Overrides } from "./overrides";
import { visibleMemos, type Memo, type MemosFile } from "./memos";
import InvestorsView from "./components/InvestorsView";
import IndustriesView from "./components/IndustriesView";
import type { IndustriesFile } from "./industries";
import { investorsByStartup, type InvestorsFile } from "./investors";
import { activeIsos, emptyCoverage, type Coverage } from "./coverage";
import { NO_FUND, matchesKeywords, readFundChoice, saveFundChoice, type FundView, type FundsFile } from "./funds";

type SortKey = "valuation" | "recent" | "signals" | "name" | "completeness";
type Module = "brief" | "map" | "signals" | "memos" | "investors" | "industries";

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
  const [showCandidates, setShowCandidates] = useState(false);
  const [onlyComplete, setOnlyComplete] = useState(false);
  const [sort, setSort] = useState<SortKey>("valuation");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedSignalId, setSelectedSignalId] = useState<string | null>(null);
  const [module, setModule] = useState<Module>("map");
  // Phones: the filters + list panel is a bottom sheet over the map.
  const [sheetOpen, setSheetOpen] = useState(false);
  const [keywords, setKeywords] = useState<string[]>([]);
  // Fund views
  const [funds, setFunds] = useState<FundView[] | null>(null);
  const [fundChoice, setFundChoice] = useState<string | null>(readFundChoice);
  const [overridesPub, setOverridesPub] = useState<Overrides | null>(null);
  const [memosPub, setMemosPub] = useState<Memo[] | null>(null);
  const [coveragePub, setCoveragePub] = useState<Coverage | null>(null);
  const [coveredOnly, setCoveredOnly] = useState(false);
  // Investors
  const [investors, setInvestors] = useState<InvestorsFile["investors"]>([]);
  const [investorId, setInvestorId] = useState<string | null>(null);
  const [industryData, setIndustryData] = useState<IndustriesFile | null>(null);
  const [industryId, setIndustryId] = useState<string | null>(null);
  const [industryFocus, setIndustryFocus] = useState<string | null>(null); // map shows this industry's companies
  const [investorFocus, setInvestorFocus] = useState<string | null>(null); // map shows this firm's portfolio
  // Map signals layer
  const [layerOn, setLayerOn] = useState(true);
  const [layerOpen, setLayerOpen] = useState(() => localStorage.getItem("ui.layerOpen") !== "0");
  useEffect(() => { localStorage.setItem("ui.layerOpen", layerOpen ? "1" : "0"); }, [layerOpen]);
  const [layerCats, setLayerCats] = useState<Set<SignalCategory>>(new Set(MAP_CATEGORIES));
  const [layerPeriod, setLayerPeriod] = useState<PeriodKey>("1y");

  useEffect(() => {
    getJson<Dataset>("data/app/startups.json").then((d) => setData(hydrate(d))).catch((e) => setError(String(e.message ?? e)));
    // Signals are optional: the map works without them.
    getJson<FundsFile>(`data/funds.json?t=${Date.now()}`).then((f) => setFunds(f.funds ?? [])).catch(() => setFunds([]));
    // Curated content changes often: skip the HTTP cache.
    getJson<Overrides>(`data/overrides.json?t=${Date.now()}`).then((o) => setOverridesPub({ ...emptyOverrides(), ...o })).catch(() => setOverridesPub(emptyOverrides()));
    getJson<Coverage>(`data/coverage.json?t=${Date.now()}`).then((c) => setCoveragePub({ ...emptyCoverage(), ...c })).catch(() => setCoveragePub(emptyCoverage()));
    getJson<MemosFile>(`data/memos.json?t=${Date.now()}`).then((m) => setMemosPub(m.memos ?? [])).catch(() => setMemosPub([]));
    getJson<IndustriesFile>(`data/industries.json?t=${Date.now()}`).then(setIndustryData).catch(() => setIndustryData(null));
    getJson<InvestorsFile>(`data/investors.json?t=${Date.now()}`).then((d) => setInvestors(d.investors ?? [])).catch(() => setInvestors([]));
    getJson<SignalDataset>("data/signals.json").then(setSignalData).catch(() => setSignalData({ generatedAt: "", counts: {}, signals: [] }));
  }, []);

  const fund = (funds && fundChoice && fundChoice !== NO_FUND ? funds.find((f) => f.id === fundChoice) ?? null : null);
  // Ask on first visit, or when the chosen fund view no longer exists.
  const showGate = funds != null && (fundChoice == null || (fundChoice !== NO_FUND && !fund));
  const applyFocus = (f: FundView | null) => {
    setRounds(new Set(f?.focus.rounds ?? []));
    setValuations(new Set(f?.focus.valuations ?? []));
    setCountries(new Set(f?.focus.countries ?? []));
    setWithSignals(new Set(f?.focus.signalCategories ?? []));
    setKeywords(f?.focus.keywords ?? []);
  };
  const fundKey = fund ? `${fund.id}@${fund.updatedAt}` : "";
  useEffect(() => { if (fund) { applyFocus(fund); setModule("brief"); } }, [fundKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const chooseFund = (id: string | null) => {
    const v = id ?? NO_FUND;
    saveFundChoice(v);
    setFundChoice(v);
    if (!id) { applyFocus(null); setModule("map"); }
  };
  const switchFund = () => { saveFundChoice(null); setFundChoice(null); };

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

  // Published curation (edited outside the site, committed to the repo).
  const overrides = useMemo<Overrides>(() => overridesPub ?? emptyOverrides(), [overridesPub]);
  const coverageData = useMemo<Coverage>(() => coveragePub ?? emptyCoverage(), [coveragePub]);
  const scraped = data?.startups ?? [];
  const all = useMemo(() => applyOverrides(scraped, overrides), [scraped, overrides]);
  const coverage = coverageData.countries;
  const coveredIsos = useMemo(() => activeIsos(coverageData), [coverageData]);

  // Trend heatmap over actively covered countries (scales with coverage.json).
  const [heatOpen, setHeatOpen] = useState(() => localStorage.getItem("ui.heatOpen") !== "0");
  const [heatLens, setHeatLens] = useState<string | null>(null);
  const [lastLens, setLastLens] = useState("momentum");
  const [heatCandidates, setHeatCandidates] = useState(true);
  useEffect(() => { localStorage.setItem("ui.heatOpen", heatOpen ? "1" : "0"); }, [heatOpen]);
  const chooseLens = (k: string | null) => { setHeatLens(k); if (k) setLastLens(k); };
  const memos = useMemo(() => visibleMemos(memosPub ?? [], fund?.id ?? null), [memosPub, fund]);
  const memosByStartup = useMemo(() => {
    const m = new Map<string, Memo[]>();
    for (const x of memos) for (const id of x.companies) m.set(id, [...(m.get(id) ?? []), x]);
    return m;
  }, [memos]);
  const signals = signalData?.signals ?? [];
  const signalsById = useMemo(() => new Map(signals.map((g) => [g.id, g])), [signals]);
  const startupsById = useMemo(() => new Map(all.map((s) => [s.id, s])), [all]);
  const signalsByStartup = useMemo(() => {
    const m = new Map<string, Signal[]>();
    for (const sig of signals) for (const id of sig.startupIds) m.set(id, [...(m.get(id) ?? []), sig]);
    return m;
  }, [signals]);
  const heatScope = useMemo(() => coveredIsos.map((iso) => ({ iso, name: all.find((s) => s.countryCode === iso)?.country ?? iso })), [coveredIsos, all]);
  const heat = useMemo(() => {
    if (!heatLens || !coveredIsos.length) return null;
    const scope = all.filter((s) => coveredIsos.includes(s.countryCode) && (heatCandidates || s.tier !== "candidate"));
    return buildHeat(lensOf(heatLens), scope, signalsByStartup);
  }, [heatLens, coveredIsos, all, heatCandidates, signalsByStartup]);
  const sparseCount = useMemo(() => all.filter((s) => s.completeness.quality === "sparse").length, [all]);

  const candidateCount = useMemo(() => all.filter((s) => s.tier === "candidate").length, [all]);
  const pool = useMemo(() => all.filter((s) => {
    if (s.tier === "candidate" && !showCandidates) return false;
    if (s.completeness.quality === "sparse" && !showSparse) return false;
    if (onlyComplete && s.completeness.quality !== "complete") return false;
    return true;
  }), [all, showSparse, showCandidates, onlyComplete]);

  const focusInvestor = investors.find((i) => i.id === investorFocus) ?? null;
  const focusIndustry = industryData?.industries.find((i) => i.id === industryFocus) ?? null;
  const focusIds = useMemo(() => new Set(focusInvestor ? focusInvestor.portfolio.flatMap((c) => (c.startupId ? [c.startupId] : [])) : focusIndustry?.companyIds ?? []), [focusInvestor, focusIndustry]);
  // Scouted = companies linked from memos.
  const scoutedStartups = useMemo(() => [...new Set((memosPub ?? []).flatMap((m) => m.companies))].flatMap((id) => all.filter((s) => s.id === id)), [memosPub, all]);
  const investorsOf = useMemo(() => investorsByStartup(investors), [investors]);
  // Search text per company, built once per dataset instead of on every keystroke.
  const haystack = useMemo(() => new Map(all.map((s) => [s.id,
    [s.name, s.industry ?? "", s.country, s.hqCity ?? "", ...s.founders, ...s.tags, ...s.investors.map((i) => i.name)].join("\u0001").toLowerCase()])), [all]);
  // Typing stays responsive: the list and map catch up a frame later.
  const deferredQuery = useDeferredValue(query);
  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    // An investor's portfolio shows every matched company, candidates and sparse ones included.
    const list = (focusInvestor || focusIndustry ? all.filter((s) => focusIds.has(s.id)) : pool).filter((s) => {
      if (rounds.size && !rounds.has(roundBucket(s))) return false;
      if (valuations.size && !valuations.has(valuationBucket(s))) return false;
      if (countries.size && !countries.has(s.country)) return false;
      if (coveredOnly && !coveredIsos.includes(s.countryCode)) return false;
      if (keywords.length && !matchesKeywords(s, keywords)) return false;
      if (withSignals.size && !(signalsByStartup.get(s.id) ?? []).some((x) => withSignals.has(x.category))) return false;
      if (!q) return true;
      return haystack.get(s.id)!.includes(q);
    });
    const sigCount = (s: Startup) => signalsByStartup.get(s.id)?.length ?? 0;
    const cmp: Record<SortKey, (a: Startup, b: Startup) => number> = {
      valuation: (a, b) => (b.valuationUsdB ?? -1) - (a.valuationUsdB ?? -1) || b.completeness.score - a.completeness.score,
      recent: (a, b) => (b.latestRound?.date ?? "").localeCompare(a.latestRound?.date ?? ""),
      signals: (a, b) => sigCount(b) - sigCount(a),
      name: (a, b) => a.name.localeCompare(b.name),
      completeness: (a, b) => b.completeness.score - a.completeness.score,
    };
    // Curated picks always stay visible in a fund view.
    if (fund && !q) for (const p of fund.picks) { const s = all.find((x) => x.id === p.startupId); if (s && !list.includes(s)) list.push(s); }
    return [...list].sort(cmp[sort]);
  }, [pool, all, focusInvestor, focusIndustry, focusIds, fund, deferredQuery, haystack, rounds, valuations, countries, coveredOnly, coveredIsos, keywords, withSignals, signalsByStartup, sort]);
  const pickIds = useMemo(() => fund?.picks.map((p) => p.startupId) ?? [], [fund]);
  // Companies matching the fund's focus, for the brief (ignores the visitor's later filter changes).
  const inFocus = useMemo(() => {
    if (!fund) return [];
    const f = fund.focus;
    return all.filter((s) =>
      (!f.rounds.length || f.rounds.includes(roundBucket(s))) && (!f.valuations.length || f.valuations.includes(valuationBucket(s))) &&
      (!f.countries.length || f.countries.includes(s.country)) && matchesKeywords(s, f.keywords) &&
      (!f.signalCategories.length || (signalsByStartup.get(s.id) ?? []).some((x) => f.signalCategories.includes(x.category))));
  }, [fund, all, signalsByStartup]);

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

  const selectedBase = selectedId ? startupsById.get(selectedId) ?? null : null;
  // Sources and evidence load per country when a company is opened.
  const [selectedFull, setSelectedFull] = useState<Startup | null>(null);
  useEffect(() => {
    let live = true;
    setSelectedFull(null);
    if (selectedBase) withDetails(selectedBase).then((s) => { if (live) setSelectedFull(s); });
    return () => { live = false; };
  }, [selectedBase]);
  const selected = selectedFull?.id === selectedBase?.id ? selectedFull : selectedBase;
  const selectedSignal = selectedSignalId ? signals.find((s) => s.id === selectedSignalId) ?? null : null;
  const openStartup = useCallback((id: string | null) => { setSelectedSignalId(null); setSelectedId(id); if (id) { setModule("map"); setSheetOpen(false); } }, []);
  const openInvestor = (id: string) => { setInvestorId(id); setModule("investors"); };
  const openSignal = (id: string | null) => { setSelectedId(null); setSelectedSignalId(id); if (id) setModule("map"); };
  const filtersActive = (investorFocus || industryFocus ? 1 : 0) + rounds.size + valuations.size + countries.size + withSignals.size + keywords.length + (query ? 1 : 0) + (coveredOnly ? 1 : 0);
  const clearFilters = () => { setInvestorFocus(null); setIndustryFocus(null); setRounds(new Set()); setValuations(new Set()); setCountries(new Set()); setWithSignals(new Set()); setKeywords([]); setQuery(""); setCoveredOnly(false); };

  return (
    <div className="app">
      <Navbar className={`app-nav ${query ? "has-query" : ""}`}>
        <Navbar.Group align={Alignment.LEFT}>
          <div className="app-logo"><span className="app-logo-mark">◆</span></div>
          <Navbar.Divider />
          {fund && (
            <Button minimal small active={module === "brief"} icon="bookmark" className="fund-tab"
              text={fund.name} onClick={() => setModule("brief")} />
          )}
          {(["map", "signals", "memos", "investors", "industries"] as const).map((m) => (
            <Button
              key={m}
              minimal
              small
              active={module === m}
              icon={{ map: "globe-network", signals: "pulse", memos: "document", investors: "bank-account", industries: "chart" }[m] as never}
              text={m[0].toUpperCase() + m.slice(1)}
              onClick={() => setModule(m)}
              rightIcon={m === "signals" && signals.length ? <Tag minimal round className="soon-tag">{signals.length}</Tag>
                : m === "investors" && investors.length ? <Tag minimal round className="soon-tag">{investors.length}</Tag>
                : m === "memos" && memos.length ? <Tag minimal round className="soon-tag">{memos.length}</Tag>
                : undefined}
            />
          ))}
        </Navbar.Group>
        <Navbar.Group align={Alignment.RIGHT}>
          {(
            <Tooltip content="Switch fund view">
              <Button small minimal icon="swap-horizontal" className="fund-switch" text={fund ? fund.name : "General view"} onClick={switchFund} />
            </Tooltip>
          )}
          <InputGroup
            id="omnisearch"
            className="omnisearch"
            leftIcon="search"
            placeholder="Search companies, founders, investors…"
            value={query}
            onChange={(e) => { setQuery(e.target.value); if (e.target.value) setSheetOpen(true); }}
            rightElement={query ? <Button minimal icon="cross" onClick={() => setQuery("")} /> : <kbd className="kbd-hint">/</kbd>}
          />
        </Navbar.Group>
      </Navbar>

      <div className="app-body">
        <aside className={`panel left ${sheetOpen ? "sheet-open" : ""}`}>
          <div className="sheet-handle" onClick={() => setSheetOpen((v) => !v)}>
            <i />
            <span>{sheetOpen ? "Show map" : `${filtered.length.toLocaleString("en-US")} companies · filters`}</span>
          </div>
          {fund && (
            <div className="lens-bar">
              <span className="lens-title"><Icon icon="bookmark" size={11} /> {fund.name} lens</span>
              {keywords.map((k) => <Tag key={k} minimal onRemove={() => setKeywords((l) => l.filter((x) => x !== k))}>{k}</Tag>)}
              <span className="spacer" />
              <a className="clear-link" onClick={() => applyFocus(fund)}>Reset</a>
            </div>
          )}
          <FacetPanel
            top={<><HeatPanel open={heatOpen} onOpen={setHeatOpen} lens={heatLens} onLens={chooseLens} lastLens={lastLens}
              scope={heatScope} includeCandidates={heatCandidates} onIncludeCandidates={setHeatCandidates} result={heat} />
            <div className={`signal-layer-panel ${layerOpen ? "" : "collapsed"}`}>
              <div className="panel-header slp-toggle" onClick={() => setLayerOpen((v) => !v)}>
                <span><Icon icon={layerOpen ? "chevron-down" : "chevron-right"} size={12} /> Signals layer</span>
                <span className="mono dim">{layerOn ? mapSignals.length : "off"}</span>
              </div>
              {layerOpen && (
                <div className="slp-body">
                  <div className="slp-head">
                    <Switch checked={layerOn} onChange={(e) => setLayerOn(e.currentTarget.checked)} label="Show on map" />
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
              )}
            </div></>}
            pool={pool}
            filtered={filtered}
            rounds={rounds}
            valuations={valuations}
            countries={countries}
            onToggleRound={(k) => setRounds((s) => toggle(s, k))}
            onToggleValuation={(k) => setValuations((s) => toggle(s, k))}
            onToggleCountry={(c) => setCountries((s) => toggle(s, c))}
            coverage={coverage}
            coveredOnly={coveredOnly}
            onCoveredOnly={setCoveredOnly}
            signalsByStartup={signalsByStartup}
            withSignals={withSignals}
            onToggleSignal={(k) => setWithSignals((s) => toggle(s, k))}
            showSparse={showSparse}
            onlyComplete={onlyComplete}
            sparseCount={sparseCount}
            onShowSparse={setShowSparse}
            showCandidates={showCandidates}
            candidateCount={candidateCount}
            onShowCandidates={setShowCandidates}
            onOnlyComplete={setOnlyComplete}
          />
          <div className="panel-header">
            <span>Objects <span className="mono dim">({filtered.length})</span>
              {focusInvestor && <Tag minimal intent="primary" icon="bank-account" className="focus-tag" onRemove={() => setInvestorFocus(null)}>{focusInvestor.name}</Tag>}
              {focusIndustry && <Tag minimal intent="warning" icon="chart" className="focus-tag" onRemove={() => setIndustryFocus(null)}>{focusIndustry.name}</Tag>}</span>
            <HTMLSelect minimal value={sort} onChange={(e) => setSort(e.target.value as SortKey)}
              options={[
                { value: "valuation", label: "Valuation ↓" },
                { value: "recent", label: "Recently funded" },
                { value: "signals", label: "Most signals" },
                { value: "completeness", label: "Most complete" },
                { value: "name", label: "Name A–Z" },
              ]} />
          </div>
          <ResultList items={filtered} selectedId={selectedId} pickIds={pickIds} signalsByStartup={signalsByStartup} onOpen={openStartup}
            empty={data ? <NonIdealState icon="search" title="No matches" description="Adjust filters or search." /> : null} />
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
                onSelect={openStartup}
                signals={mapSignals}
                selectedSignalId={selectedSignalId}
                onSelectSignal={openSignal}
                highlightIds={pickIds}
                coveredIsos={coveredIsos}
                heat={heat?.points ?? null}
              />
              <div className="map-legend">
                <span className="legend-title">Latest round</span>
                {ROUND_BUCKETS.map((b) => <span key={b.key}><i style={{ background: b.color }} />{b.key}</span>)}
                {coveredIsos.length > 0 && <span><i className="legend-coverage" />Actively covered</span>}
                <span className="dim">● size = valuation · ○ signal</span>
              </div>
              {module === "brief" && fund && (
                <div className="module-overlay solid">
                  <FundBrief fund={fund} preview={false} all={all} inFocus={inFocus} signals={signals}
                    signalsByStartup={signalsByStartup} startupsById={startupsById}
                    onOpenStartup={openStartup} onOpenSignal={openSignal} onShowMap={() => setModule("map")}
                    memos={memos} onOpenMemos={() => setModule("memos")} />
                </div>
              )}
              {module === "signals" && (
                <div className="module-overlay solid">
                  <SignalsFeed signals={signals} startupsById={startupsById} onOpenStartup={openStartup} onOpenSignal={openSignal} />
                </div>
              )}
              {module === "memos" && (
                <div className="module-overlay solid">
                  <MemosView memos={memos} startupsById={startupsById} onOpenStartup={openStartup} />
                </div>
              )}
              {module === "industries" && (
                <div className="module-overlay solid">
                  <IndustriesView industries={industryData?.industries ?? []} generatedAt={industryData?.generatedAt ?? null}
                    startupsById={startupsById} signalsById={signalsById} selectedId={industryId} onSelect={setIndustryId}
                    onOpenStartup={openStartup} onOpenSignal={openSignal}
                    onShowOnMap={(id) => { setInvestorFocus(null); setIndustryFocus(id); setSelectedId(null); setModule("map"); }} />
                </div>
              )}
              {module === "investors" && (
                <div className="module-overlay solid">
                  <InvestorsView investors={investors} startupsById={startupsById} selectedId={investorId} onSelect={setInvestorId}
                    onOpenStartup={openStartup}
                    onShowPortfolio={(id) => { setIndustryFocus(null); setInvestorFocus(id); setSelectedId(null); setModule("map"); }}
                    scouted={scoutedStartups} />
                </div>
              )}
            </>
          )}
        </main>

        {selectedSignal ? (
          <SignalInspector signal={selectedSignal} startupsById={startupsById} onOpenStartup={openStartup} onClose={() => setSelectedSignalId(null)} />
        ) : selected ? (
          <Inspector startup={selected} signals={signalsByStartup.get(selected.id) ?? []} memos={memosByStartup.get(selected.id) ?? []} trackedInvestors={investorsOf.get(selected.id) ?? []} onOpenInvestor={openInvestor} coverage={coverage[selected.countryCode]} onOpenSignal={openSignal} onClose={() => setSelectedId(null)} />
        ) : null}
      </div>

      {showGate && <FundGate funds={funds ?? []} loading={funds == null} onChoose={chooseFund} />}
      <footer className="statusbar mono">
        <span><span className="live-dot" /> {data ? "DATASET LOADED" : "CONNECTING"}</span>
        <span>{filtered.length}/{all.length} OBJECTS</span>
        <span>{mapSignals.length} SIGNALS ON MAP</span>
        {!showSparse && sparseCount > 0 && <span>{sparseCount} SPARSE HIDDEN</span>}
        {!showCandidates && candidateCount > 0 && <span>{candidateCount} REGISTER CANDIDATES HIDDEN</span>}
        {filtersActive > 0 && (
          <Tooltip content="Clear all filters">
            <a className="clear-link" onClick={clearFilters}>{filtersActive} FILTER{filtersActive > 1 ? "S" : ""} ✕</a>
          </Tooltip>
        )}
        <span className="spacer" />
        {module === "map" && <button className="graveyard-link" title="Something lurks in the Pacific…" onClick={() => window.dispatchEvent(new Event("fly-graveyard"))}>☠</button>}
        <CursorReadout />
        {data && <span>SRC: {data.sources.map((s) => `${s.name.toUpperCase()} ${s.count}`).join(" · ")}</span>}
        {data && <span>UPDATED {new Date(data.generatedAt).toISOString().slice(0, 16).replace("T", " ")}Z</span>}
      </footer>
    </div>
  );
}
