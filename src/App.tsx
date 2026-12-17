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
import { applyOverrides, emptyOverrides, type Overrides } from "./overrides";
import { activeIsos, emptyCoverage, type Coverage } from "./coverage";
import OntologyView from "./components/OntologyView";
import TractionCard from "./components/TractionCard";
import WorldPanel from "./components/WorldPanel";
import MapHud from "./components/MapHud";
import { loadWorld, saveWorld, type Place, type World } from "./world";
import { TRACTION_LAYERS, applyView, loadView, saveView, signalSourceOf, type OntologyView as View } from "./ontology";

type SortKey = "valuation" | "recent" | "signals" | "name" | "web" | "hiring" | "research";
type Module = "map" | "signals" | "ontology";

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
  const [sort, setSort] = useState<SortKey>("valuation");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedSignalId, setSelectedSignalId] = useState<string | null>(null);
  const [module, setModule] = useState<Module>("map");
  // Phones: the filters + list panel is a bottom sheet over the map.
  const [sheetOpen, setSheetOpen] = useState(false);
  const [overridesPub, setOverridesPub] = useState<Overrides | null>(null);
  const [coveragePub, setCoveragePub] = useState<Coverage | null>(null);
  const [coveredOnly, setCoveredOnly] = useState(false);
  // Map signals layer
  const [layerOn, setLayerOn] = useState(true);
  const [layerOpen, setLayerOpen] = useState(() => localStorage.getItem("ui.layerOpen") !== "0");
  useEffect(() => { localStorage.setItem("ui.layerOpen", layerOpen ? "1" : "0"); }, [layerOpen]);
  const [layerCats, setLayerCats] = useState<Set<SignalCategory>>(new Set(MAP_CATEGORIES));
  const [layerPeriod, setLayerPeriod] = useState<PeriodKey>("1y");
  // Ontology view (sources / properties the user has chosen) and the traction overlay
  const [view, setViewState] = useState<View>(loadView);
  const setView = (v: View) => { setViewState(v); saveView(v); };
  const [tracOn, setTracOn] = useState(false);
  const [tracOpen, setTracOpen] = useState(() => localStorage.getItem("ui.tracOpen") !== "0");
  useEffect(() => { localStorage.setItem("ui.tracOpen", tracOpen ? "1" : "0"); }, [tracOpen]);
  const [tracLayers, setTracLayers] = useState<Set<string>>(new Set(["hiring", "web", "research"]));
  const [selectedTrac, setSelectedTrac] = useState<{ id: string; layer: string } | null>(null);
  // Physical world
  const [world, setWorldState] = useState<World>(loadWorld);
  const setWorld = (w: World) => { setWorldState(w); saveWorld(w); };
  const [worldOpen, setWorldOpen] = useState(() => localStorage.getItem("ui.worldOpen") === "1");
  useEffect(() => { localStorage.setItem("ui.worldOpen", worldOpen ? "1" : "0"); }, [worldOpen]);
  const [placeData, setPlaceData] = useState<{ counts: Record<string, number>; places: Place[] } | null>(null);
  const [regionData, setRegionData] = useState<GeoJSON.FeatureCollection | null>(null);
  const [timeYear, setTimeYear] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [tracking, setTracking] = useState(false);
  const [trackIdx, setTrackIdx] = useState(0);

  useEffect(() => {
    getJson<Dataset>("data/app/startups.json").then((d) => setData(hydrate(d))).catch((e) => setError(String(e.message ?? e)));
    // Signals are optional: the map works without them.
    // Curated content changes often: skip the HTTP cache.
    getJson<Overrides>(`data/overrides.json?t=${Date.now()}`).then((o) => setOverridesPub({ ...emptyOverrides(), ...o })).catch(() => setOverridesPub(emptyOverrides()));
    getJson<Coverage>(`data/coverage.json?t=${Date.now()}`).then((c) => setCoveragePub({ ...emptyCoverage(), ...c })).catch(() => setCoveragePub(emptyCoverage()));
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
  useEffect(() => { localStorage.setItem("ui.heatOpen", heatOpen ? "1" : "0"); }, [heatOpen]);
  const chooseLens = (k: string | null) => { setHeatLens(k); if (k) setLastLens(k); };
  const off = useMemo(() => new Set(view.off), [view]);
  const rawSignals = signalData?.signals ?? [];
  const signals = useMemo(() => (off.size ? rawSignals.filter((s) => !off.has(signalSourceOf(s))) : rawSignals), [rawSignals, off]);
  const startupsById = useMemo(() => new Map(all.map((s) => [s.id, s])), [all]);
  const signalsByStartup = useMemo(() => {
    const m = new Map<string, Signal[]>();
    for (const sig of signals) for (const id of sig.startupIds) m.set(id, [...(m.get(id) ?? []), sig]);
    return m;
  }, [signals]);
  const heatScope = useMemo(() => coveredIsos.map((iso) => ({ iso, name: all.find((s) => s.countryCode === iso)?.country ?? iso })), [coveredIsos, all]);
  const heat = useMemo(() => {
    if (!heatLens || !coveredIsos.length) return null;
    const scope = all.filter((s) => coveredIsos.includes(s.countryCode));
    return buildHeat(lensOf(heatLens), scope, signalsByStartup);
  }, [heatLens, coveredIsos, all, signalsByStartup]);
  const pool = useMemo(() => applyView(all, view), [all, view]);
  // Search text per company, built once per dataset instead of on every keystroke.
  const haystack = useMemo(() => new Map(all.map((s) => [s.id,
    [s.name, s.industry ?? "", s.country, s.hqCity ?? "", ...s.founders, ...s.tags, ...s.investors.map((i) => i.name)].join("\u0001").toLowerCase()])), [all]);
  // Typing stays responsive: the list and map catch up a frame later.
  const deferredQuery = useDeferredValue(query);
  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    const list = pool.filter((s) => {
      if (timeYear != null && !(s.founded != null && s.founded <= timeYear)) return false;
      if (rounds.size && !rounds.has(roundBucket(s))) return false;
      if (valuations.size && !valuations.has(valuationBucket(s))) return false;
      if (countries.size && !countries.has(s.country)) return false;
      if (coveredOnly && !coveredIsos.includes(s.countryCode)) return false;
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
      web: (a, b) => (a.traction?.webRank ?? Infinity) - (b.traction?.webRank ?? Infinity),
      hiring: (a, b) => (b.traction?.openRoles ?? -1) - (a.traction?.openRoles ?? -1),
      research: (a, b) => (b.traction?.papers ?? -1) - (a.traction?.papers ?? -1),
    };
    return [...list].sort(cmp[sort]);
  }, [timeYear, pool, deferredQuery, haystack, rounds, valuations, countries, coveredOnly, coveredIsos, withSignals, signalsByStartup, sort]);
  // Signals drawn on the map: geolocated, chosen categories and period, and the country filter.
  const isoFilter = useMemo(() => new Set(all.filter((s) => countries.has(s.country)).map((s) => s.countryCode)), [all, countries]);
  const mapSignals = useMemo(() => !layerOn ? [] : signals.filter((s) =>
    s.lat != null && layerCats.has(s.category) && (timeYear != null ? s.date <= `${timeYear}-12-31` : withinPeriod(s, layerPeriod)) && (!countries.size || isoFilter.has(s.countryCode ?? ""))),
  [signals, layerOn, layerCats, layerPeriod, countries, isoFilter, timeYear]);
  // Physical-world data is loaded only when a layer needs it.
  const needPlaces = world.places.length > 0 || worldOpen;
  useEffect(() => {
    if (!needPlaces || placeData) return;
    getJson<{ counts: Record<string, number>; places: Place[] }>("data/places.json").then(setPlaceData).catch(() => setPlaceData({ counts: {}, places: [] }));
  }, [needPlaces, placeData]);
  useEffect(() => {
    if (world.region === "off" || regionData) return;
    getJson<GeoJSON.FeatureCollection>("data/regions.json").then(setRegionData).catch(() => {});
  }, [world.region, regionData]);
  // The ontology view can switch physical-world sources off; the map follows the effective world.
  const effWorld = useMemo<World>(() => ({
    ...world,
    places: off.has("osm") ? [] : world.places,
    power: world.power && !off.has("openinframap"), telecom: world.telecom && !off.has("openinframap"),
    region: off.has("eurostat") ? "off" : world.region,
    basemap: (world.basemap === "satellite" && off.has("eox")) || (world.basemap === "night" && off.has("nasa")) ? "dark" : world.basemap,
    terrain: world.terrain && !off.has("terrain"), buildings: world.buildings && !off.has("terrain"),
  }), [world, off]);
  const mapPlaces = useMemo(() => {
    if (!placeData || !effWorld.places.length) return [];
    const on = new Set(effWorld.places);
    return placeData.places.filter((p) => on.has(p.c) && (!countries.size || isoFilter.has(p.cc ?? "") || p.c === "event"));
  }, [placeData, effWorld.places, countries, isoFilter]);
  const regionStops = useMemo(() => {
    if (!regionData || world.region === "off") return [];
    const v = regionData.features.map((f) => f.properties?.[world.region]).filter((x): x is number => typeof x === "number").sort((a, b) => a - b);
    return v.length ? [1, 2, 3, 4, 5].map((i) => v[Math.min(v.length - 1, Math.floor((i / 6) * v.length))]) : [];
  }, [regionData, world.region]);
  const yearRange = useMemo(() => {
    const ys = all.map((s) => s.founded).filter((y): y is number => y != null && y >= 1980);
    return { min: Math.max(1990, Math.min(...ys, 2000)), max: new Date().getFullYear() };
  }, [all]);
  // Track mode: fly through the top 20 of the current list.
  useEffect(() => {
    if (!tracking) return;
    const list = filtered.slice(0, 20);
    if (!list.length) { setTracking(false); return; }
    const t = setTimeout(() => { const s = list[trackIdx % list.length]; setSelectedSignalId(null); setSelectedId(s.id); setTrackIdx((i) => i + 1); }, trackIdx === 0 ? 0 : 4500);
    return () => clearTimeout(t);
  }, [tracking, trackIdx, filtered]);
  // Traction overlay: one proportional symbol per company and chosen feed, sized within its layer.
  const tracCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of filtered) if (s.traction) for (const l of TRACTION_LAYERS) if (l.value(s.traction) != null) m.set(l.key, (m.get(l.key) ?? 0) + 1);
    return m;
  }, [filtered]);
  const tracPoints = useMemo(() => {
    if (!tracOn) return [];
    const out: { id: string; layer: string; lon: number; lat: number; color: string; r: number; label: string; name: string }[] = [];
    TRACTION_LAYERS.forEach((l, li) => {
      if (!tracLayers.has(l.key)) return;
      const vals = filtered.flatMap((s) => { const v = s.traction ? l.value(s.traction) : null; return v != null ? [{ s, v }] : []; });
      const max = Math.max(1, ...vals.map((x) => x.v));
      // A tiny per-layer offset so feeds at the same company sit side by side when zoomed in.
      const a = (li / TRACTION_LAYERS.length) * Math.PI * 2;
      for (const { s, v } of vals) out.push({ id: s.id, layer: l.key, lon: s.lon + Math.cos(a) * 0.012, lat: s.lat + Math.sin(a) * 0.008,
        color: l.color, r: Math.sqrt(v / max), label: l.unit(s.traction!), name: s.name });
    });
    return out;
  }, [tracOn, tracLayers, filtered]);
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
  const openSignal = (id: string | null) => { setSelectedId(null); setSelectedSignalId(id); if (id) setModule("map"); };
  const filtersActive = rounds.size + valuations.size + countries.size + withSignals.size + (query ? 1 : 0) + (coveredOnly ? 1 : 0);
  const clearFilters = () => { setRounds(new Set()); setValuations(new Set()); setCountries(new Set()); setWithSignals(new Set()); setQuery(""); setCoveredOnly(false); };

  return (
    <div className="app">
      <Navbar className={`app-nav ${query ? "has-query" : ""}`}>
        <Navbar.Group align={Alignment.LEFT}>
          <div className="app-logo"><span className="app-logo-mark">◆</span></div>
          <Navbar.Divider />
          {(["map", "signals", "ontology"] as const).map((m) => (
            <Button
              key={m}
              minimal
              small
              active={module === m}
              icon={{ map: "globe-network", signals: "pulse", ontology: "layout-hierarchy" }[m] as never}
              text={m[0].toUpperCase() + m.slice(1)}
              onClick={() => setModule(m)}
              rightIcon={m === "signals" && signals.length ? <Tag minimal round className="soon-tag">{signals.length}</Tag>
                : undefined}
            />
          ))}
        </Navbar.Group>
        <Navbar.Group align={Alignment.RIGHT}>
          <InputGroup
            id="omnisearch"
            className="omnisearch"
            leftIcon="search"
            placeholder="Search companies, founders, cities…"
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
          <FacetPanel
            top={<><HeatPanel open={heatOpen} onOpen={setHeatOpen} lens={heatLens} onLens={chooseLens} lastLens={lastLens}
              scope={heatScope} result={heat} />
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
            </div>
            <WorldPanel open={worldOpen} onOpen={setWorldOpen} world={world} onWorld={setWorld} counts={placeData?.counts ?? null} />
            <div className={`signal-layer-panel ${tracOpen ? "" : "collapsed"}`}>
              <div className="panel-header slp-toggle" onClick={() => setTracOpen((v) => !v)}>
                <span><Icon icon={tracOpen ? "chevron-down" : "chevron-right"} size={12} /> Traction layer</span>
                <span className="mono dim">{tracOn ? tracPoints.length : "off"}</span>
              </div>
              {tracOpen && (
                <div className="slp-body">
                  <div className="slp-head">
                    <Switch checked={tracOn} onChange={(e) => setTracOn(e.currentTarget.checked)} label="Show on map" />
                    <span className="dim small">size = value</span>
                  </div>
                  {tracOn && TRACTION_LAYERS.map((l) => (
                    <Tooltip key={l.key} content={<div className="evidence">Raw feed: {l.source === "companies-house" ? "Companies House / SIRENE" : l.source}</div>} placement="right">
                      <div className={`slp-row ${tracLayers.has(l.key) ? "" : "off"} ${tracCounts.get(l.key) ? "" : "empty"}`} onClick={() => setTracLayers((s) => toggle(s, l.key))}>
                        <i className="trac-swatch" style={{ background: l.color }} />
                        <span>{l.label}</span>
                        <span className="mono dim">{tracCounts.get(l.key) ?? 0}</span>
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
          />
          <div className="panel-header">
            <span>Objects <span className="mono dim">({filtered.length})</span></span>
            <HTMLSelect minimal value={sort} onChange={(e) => setSort(e.target.value as SortKey)}
              options={[
                { value: "valuation", label: "Valuation ↓" },
                { value: "recent", label: "Recently funded" },
                { value: "signals", label: "Most signals" },
                { value: "web", label: "Top web traffic" },
                { value: "hiring", label: "Most open roles" },
                { value: "research", label: "Most research" },
                { value: "name", label: "Name A–Z" },
              ]} />
          </div>
          <ResultList items={filtered} selectedId={selectedId} signalsByStartup={signalsByStartup} onOpen={openStartup}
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
                highlightIds={[]}
                coveredIsos={coveredIsos}
                heat={heat?.points ?? null}
                traction={tracPoints}
                onSelectTraction={(id, layer) => setSelectedTrac({ id, layer })}
                world={effWorld}
                places={mapPlaces}
                regions={effWorld.region !== "off" ? regionData : null}
                regionStops={regionStops}
              />
              {module === "map" && (
                <MapHud year={timeYear} minYear={yearRange.min} maxYear={yearRange.max} onYear={setTimeYear} playing={playing} onPlaying={setPlaying}
                  shown={filtered.length} tracking={tracking} onTracking={(v) => { setTracking(v); setTrackIdx(0); }}
                  trackLabel={tracking && filtered.length ? `${(trackIdx - 1) % Math.min(20, filtered.length) + 1}/${Math.min(20, filtered.length)} · stop` : null} />
              )}
              {selectedTrac && startupsById.get(selectedTrac.id) && (
                <TractionCard startup={startupsById.get(selectedTrac.id)!} layer={selectedTrac.layer} onOpenStartup={openStartup} onClose={() => setSelectedTrac(null)} />
              )}
              <div className="map-legend">
                <span className="legend-title">Latest round</span>
                {ROUND_BUCKETS.map((b) => <span key={b.key}><i style={{ background: b.color }} />{b.key}</span>)}
                {coveredIsos.length > 0 && <span><i className="legend-coverage" />Actively covered</span>}
                <span className="legend-title">Clusters</span>
                <span><i style={{ background: "#4A5768" }} /><i style={{ background: "#2D72D2" }} /><i style={{ background: "#00A396" }} /><i style={{ background: "#D1980B" }} /><i style={{ background: "#FF6E4A" }} />share funded in 24 mo</span>
                <span className="dim">ring = hiring · $ = known valuation · ▲ = recently funded</span>
                <span className="dim">● size = valuation · ○ signal{tracOn ? " · ◍ traction" : ""}</span>
              </div>
              {module === "ontology" && (
                <div className="module-overlay solid">
                  <OntologyView all={all} visible={pool} signals={rawSignals} view={view} onView={setView}
                    worldCounts={{ ...(placeData ? { osm: placeData.places.filter((p) => p.c !== "event").length } : {}), ...(regionData ? { eurostat: regionData.features.length } : {}) }} />
                </div>
              )}
              {module === "signals" && (
                <div className="module-overlay solid">
                  <SignalsFeed signals={signals} startupsById={startupsById} onOpenStartup={openStartup} onOpenSignal={openSignal} />
                </div>
              )}
            </>
          )}
        </main>

        {selectedSignal ? (
          <SignalInspector signal={selectedSignal} startupsById={startupsById} onOpenStartup={openStartup} onClose={() => setSelectedSignalId(null)} />
        ) : selected ? (
          <Inspector startup={selected} hidden={view.hidden} signals={signalsByStartup.get(selected.id) ?? []} coverage={coverage[selected.countryCode]} onOpenSignal={openSignal} onClose={() => setSelectedId(null)} />
        ) : null}
      </div>

      <footer className="statusbar mono">
        <span><span className="live-dot" /> {data ? "DATASET LOADED" : "CONNECTING"}</span>
        <span>{filtered.length}/{all.length} OBJECTS</span>
        <span>{mapSignals.length} SIGNALS ON MAP</span>
        {tracOn && <span>{tracPoints.length} TRACTION POINTS</span>}
        {mapPlaces.length > 0 && <span>{mapPlaces.length} PLACES</span>}
        {timeYear != null && <span>T = {timeYear}</span>}
        {view.off.length > 0 && <a className="clear-link" onClick={() => setModule("ontology")}>{view.off.length} SOURCE{view.off.length > 1 ? "S" : ""} OFF</a>}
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
