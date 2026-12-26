import TrendPanel from "./components/TrendPanel";
import { TRENDS, trendMembers, type TrendData } from "./trends";
import { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import { Alignment, Button, HTMLSelect, Icon, InputGroup, Navbar, NonIdealState, Spinner, Tooltip } from "@blueprintjs/core";
import type { Dataset, Signal, SignalCategory, SignalDataset, Startup, StartupGroup } from "./types";
import { ROUND_BUCKETS, roundBucket, valuationBucket, type RoundBucket, type ValuationBucket } from "./buckets";
import { MAP_CATEGORIES, PERIODS, SIGNAL_CATEGORIES, withinPeriod, type PeriodKey } from "./signals";
import ResultList from "./components/ResultList";
import { hydrate, withDetails } from "./dataset";
import CursorReadout from "./components/CursorReadout";
import MapView, { C_INFRA, C_SIGNAL, C_STARTUP, type TracPoint } from "./components/MapView";
import Inspector from "./components/Inspector";
import SignalInspector from "./components/SignalInspector";
import { SignalDetail, SignalTabs } from "./components/SignalTypePanel";
import GroupTabs from "./components/GroupTabs";
import { groupOf, loadGroups, saveGroups } from "./groups";
import FacetPanel from "./components/FacetPanel";
import { applyOverrides, emptyOverrides, type Overrides } from "./overrides";
import { activeIsos, emptyCoverage, type Coverage } from "./coverage";
import OntologyView, { type OntLayer } from "./components/OntologyView";
import TractionCard from "./components/TractionCard";
import { WorldInfra, WorldNetwork, WorldRegions, WorldView } from "./components/WorldPanel";
import { loadWorld, placeSource, saveWorld, type Place, type World } from "./world";
import { investorLinks, portfolioLinks } from "./links";
import { portfolios, type InvestorData } from "./investors";
import { InvestorDetail, InvestorTabs } from "./components/InvestorPanel";
import TableView, { type TableTab } from "./components/TableView";
import { SOURCES, TRACTION_LAYERS, applyView, loadView, saveView, signalSourceOf, type OntologyView as View } from "./ontology";

type SortKey = "evidence" | "valuation" | "recent" | "signals" | "name" | "web" | "hiring" | "research";
type Module = "map" | "table" | "ontology";

const toggle = <T,>(set: Set<T>, v: T) => {
  const n = new Set(set);
  n.has(v) ? n.delete(v) : n.add(v);
  return n;
};
const getJson = <T,>(path: string) =>
  fetch(`${import.meta.env.BASE_URL}${path}`).then((r) => (r.ok ? (r.json() as Promise<T>) : Promise.reject(new Error(`HTTP ${r.status}`))));

const NO_SIGNALS: Signal[] = [];
const NO_INVESTORS: InvestorData["investors"] = [];

export default function App() {
  const [data, setData] = useState<Dataset | null>(null);
  const [signalData, setSignalData] = useState<SignalDataset | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [rounds, setRounds] = useState<Set<RoundBucket>>(new Set());
  const [valuations, setValuations] = useState<Set<ValuationBucket>>(new Set());
  const [countries, setCountries] = useState<Set<string>>(new Set());
  const [withSignals, setWithSignals] = useState<Set<SignalCategory>>(new Set());
  const [sort, setSort] = useState<SortKey>("evidence");
  // Which groups of companies are shown (startups by default).
  const [groups, setGroups] = useState<Set<StartupGroup>>(loadGroups);
  const toggleGroup = (k: StartupGroup) => { const n = toggle(groups, k); if (!n.size) return; setGroups(n); saveGroups(n); };
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedSignalId, setSelectedSignalId] = useState<string | null>(null);
  const [module, setModule] = useState<Module>("map");
  const [tableTab, setTableTab] = useState<TableTab>("startups");
  // Phones: the filters + list panel is a bottom sheet over the map.
  const [sheetOpen, setSheetOpen] = useState(false);
  const [overridesPub, setOverridesPub] = useState<Overrides | null>(null);
  const [coveragePub, setCoveragePub] = useState<Coverage | null>(null);
  const [coveredOnly, setCoveredOnly] = useState(false);
  // Map signals layer
  const [layerOn, setLayerOn] = useState(true);
  const [layerCats, setLayerCats] = useState<Set<SignalCategory>>(new Set(MAP_CATEGORIES));
  const [layerPeriod, setLayerPeriod] = useState<PeriodKey>("1y");
  // Ontology view (sources / properties the user has chosen) and the traction overlay
  const [view, setViewState] = useState<View>(loadView);
  const setView = (v: View) => { setViewState(v); saveView(v); };
  const [tracOn, setTracOn] = useState(false);
  const [tracLayers, setTracLayers] = useState<Set<string>>(new Set(["hiring", "web", "research"]));
  const [selectedTrac, setSelectedTrac] = useState<{ id: string; layer: string } | null>(null);
  // Physical world
  const [trendData, setTrendData] = useState<TrendData | null>(null);
  const [trendKey, setTrendKey] = useState<string | null>(null);
  const [trendOnMap, setTrendOnMap] = useState(true);
  // Sidebar: one trend, signal type or investor is open at a time.
  const [signalKey, setSignalKey] = useState<SignalCategory | null>(null);
  const [investorKey, setInvestorKey] = useState<string | null>(null);
  const [investorData, setInvestorData] = useState<InvestorData | null>(null);
  const pickTrend = (k: string | null) => { setTrendKey(k); setSignalKey(null); setInvestorKey(null); };
  const pickSignal = (k: SignalCategory | null) => { setSignalKey(k); setTrendKey(null); setInvestorKey(null); };
  const pickInvestor = (k: string | null) => { setInvestorKey(k); setTrendKey(null); setSignalKey(null); };
  useEffect(() => { getJson<InvestorData>("data/investors.json").then(setInvestorData).catch(() => {}); }, []);
  useEffect(() => { getJson<TrendData>("data/trends.json").then(setTrendData).catch(() => {}); }, []);
  const [world, setWorldState] = useState<World>(loadWorld);
  const setWorld = (w: World) => { setWorldState(w); saveWorld(w); };
  const [placeData, setPlaceData] = useState<{ counts: Record<string, number>; places: Place[] } | null>(null);
  const [regionData, setRegionData] = useState<GeoJSON.FeatureCollection | null>(null);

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

  const off = useMemo(() => new Set(view.off), [view]);
  const rawSignals = signalData?.signals ?? [];
  const signals = useMemo(() => (off.size ? rawSignals.filter((s) => !off.has(signalSourceOf(s))) : rawSignals), [rawSignals, off]);
  const startupsById = useMemo(() => new Map(all.map((s) => [s.id, s])), [all]);
  const signalsByStartup = useMemo(() => {
    const m = new Map<string, Signal[]>();
    for (const sig of signals) for (const id of sig.startupIds) m.set(id, [...(m.get(id) ?? []), sig]);
    return m;
  }, [signals]);
  const viewed = useMemo(() => applyView(all, view), [all, view]);
  const pool = useMemo(() => viewed.filter((s) => groups.has(groupOf(s))), [viewed, groups]);
  // Search text per company, built once per dataset instead of on every keystroke.
  const haystack = useMemo(() => new Map(all.map((s) => [s.id,
    [s.name, s.industry ?? "", s.country, s.hqCity ?? "", ...s.founders, ...s.tags, ...s.investors.map((i) => i.name)].join("\u0001").toLowerCase()])), [all]);
  // Typing stays responsive: the list and map catch up a frame later.
  const deferredQuery = useDeferredValue(query);
  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    // A search looks through every group, so a company is never missing because of the group filter.
    const list = (q ? viewed : pool).filter((s) => {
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
      evidence: (a, b) => (b.score ?? 0) - (a.score ?? 0) || (b.valuationUsdB ?? 0) - (a.valuationUsdB ?? 0),
      valuation: (a, b) => (b.valuationUsdB ?? -1) - (a.valuationUsdB ?? -1) || b.completeness.score - a.completeness.score,
      recent: (a, b) => (b.latestRound?.date ?? "").localeCompare(a.latestRound?.date ?? ""),
      signals: (a, b) => sigCount(b) - sigCount(a),
      name: (a, b) => a.name.localeCompare(b.name),
      web: (a, b) => (a.traction?.webRank ?? Infinity) - (b.traction?.webRank ?? Infinity),
      hiring: (a, b) => (b.traction?.openRoles ?? -1) - (a.traction?.openRoles ?? -1),
      research: (a, b) => (b.traction?.papers ?? -1) - (a.traction?.papers ?? -1),
    };
    return [...list].sort(cmp[sort]);
  }, [pool, viewed, deferredQuery, haystack, rounds, valuations, countries, coveredOnly, coveredIsos, withSignals, signalsByStartup, sort]);
  // Signals drawn on the map: geolocated, chosen categories and period, and the country filter.
  const isoFilter = useMemo(() => new Set(all.filter((s) => countries.has(s.country)).map((s) => s.countryCode)), [all, countries]);
  const mapSignals = useMemo(() => !layerOn ? [] : signals.filter((s) =>
    s.lat != null && layerCats.has(s.category) && withinPeriod(s, layerPeriod) && (!countries.size || isoFilter.has(s.countryCode ?? ""))),
  [signals, layerOn, layerCats, layerPeriod, countries, isoFilter]);
  // Physical-world data is loaded only when a layer needs it.
  const needPlaces = world.places.length > 0 || module === "ontology";
  useEffect(() => {
    if (!needPlaces || placeData) return;
    type PD = { counts: Record<string, number>; places: Place[] };
    const empty: PD = { counts: {}, places: [] };
    Promise.all([getJson<PD>("data/places.json").catch(() => empty), getJson<PD>("data/infra.json").catch(() => empty)])
      .then(([a, b]) => setPlaceData({ counts: { ...a.counts, ...b.counts }, places: [...a.places, ...b.places] }));
  }, [needPlaces, placeData]);
  useEffect(() => {
    if (world.region === "off" || regionData) return;
    getJson<GeoJSON.FeatureCollection>("data/regions.json").then(setRegionData).catch(() => {});
  }, [world.region, regionData]);
  // The ontology view can switch physical-world sources off; the map follows the effective world.
  const effWorld = useMemo<World>(() => ({
    ...world,
    places: world.places.filter((k) => !off.has(placeSource(k))),
    power: world.power && !off.has("openinframap"), telecom: world.telecom && !off.has("openinframap"),
    region: off.has("eurostat") ? "off" : world.region,
    relief: !off.has("terrain"), buildings: world.buildings && !off.has("terrain"),
  }), [world, off]);
  const mapPlaces = useMemo(() => {
    if (!placeData || !effWorld.places.length) return [];
    const on = new Set(effWorld.places);
    return placeData.places.filter((p) => on.has(p.c) && (!countries.size || isoFilter.has(p.cc ?? "") || p.c === "event"));
  }, [placeData, effWorld.places, countries, isoFilter]);
  // Investor network: arcs from the selected company to other companies backed by the same investors.
  const companyLinks = useMemo(() => (world.links && selectedId ? investorLinks(selectedId, pool) : null), [world.links, selectedId, pool]);
  // A picked investor shows its whole portfolio, whichever company groups are on.
  const investorList = investorData?.investors ?? NO_INVESTORS;
  const investorsById = useMemo(() => new Map(investorList.map((v) => [v.id, v])), [investorList]);
  const held = useMemo(() => portfolios(viewed), [viewed]);
  const investor = investorKey ? investorsById.get(investorKey) ?? null : null;
  const investorCompanies = useMemo(() => (investor ? held.get(investor.id) ?? [] : []), [investor, held]);
  const investorMap = useMemo(() => {
    if (!investor || !trendOnMap) return null;
    const shown = countries.size ? investorCompanies.filter((s) => countries.has(s.country)) : investorCompanies;
    return { members: shown, links: world.links ? portfolioLinks(investor, shown) : null };
  }, [investor, trendOnMap, investorCompanies, countries, world.links]);
  const links = companyLinks ?? investorMap?.links ?? null;
  const regionStops = useMemo(() => {
    if (!regionData || world.region === "off") return [];
    const v = regionData.features.map((f) => f.properties?.[world.region]).filter((x): x is number => typeof x === "number").sort((a, b) => a - b);
    return v.length ? [1, 2, 3, 4, 5].map((i) => v[Math.min(v.length - 1, Math.floor((i / 6) * v.length))]) : [];
  }, [regionData, world.region]);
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
  const openSignal = (id: string | null) => { setSelectedId(null); setSelectedSignalId(id); if (id) { setModule("map"); setSheetOpen(false); } };
  const filtersActive = rounds.size + valuations.size + countries.size + withSignals.size + (query ? 1 : 0) + (coveredOnly ? 1 : 0);
  const clearFilters = () => { setRounds(new Set()); setValuations(new Set()); setCountries(new Set()); setWithSignals(new Set()); setQuery(""); setCoveredOnly(false); };

  // Ontology layers: everything that used to live in the sidebar, one layer per type of data.
  const srcIds = (kind: string) => SOURCES.filter((x) => x.kind === kind).map((x) => x.id);
  const ontLayers: OntLayer[] = [
    { key: "companies", label: "Companies", icon: "office", color: C_STARTUP, group: "Map layers", count: filtered.length, unit: `of ${pool.length.toLocaleString("en-US")}`,
      sources: srcIds("discovery"),
      body: (
        <div className="ont-companies">
          <div className="ont-col">
            <FacetPanel pool={pool} filtered={filtered} rounds={rounds} valuations={valuations} countries={countries}
              onToggleRound={(k) => setRounds((x) => toggle(x, k))} onToggleValuation={(k) => setValuations((x) => toggle(x, k))}
              onToggleCountry={(c) => setCountries((x) => toggle(x, c))} coverage={coverage} coveredOnly={coveredOnly} onCoveredOnly={setCoveredOnly}
              signalsByStartup={signalsByStartup} withSignals={withSignals} onToggleSignal={(k) => setWithSignals((x) => toggle(x, k))} />
          </div>
          <div className="ont-col ont-list">
            <div className="panel-header">
              <span>Objects <span className="mono dim">({filtered.length})</span></span>
              <HTMLSelect minimal value={sort} onChange={(e) => setSort(e.target.value as SortKey)}
                options={[
                  { value: "evidence", label: "Most evidence" }, { value: "valuation", label: "Valuation ↓" }, { value: "recent", label: "Recently funded" }, { value: "signals", label: "Most signals" },
                  { value: "web", label: "Top web traffic" }, { value: "hiring", label: "Most open roles" }, { value: "research", label: "Most research" }, { value: "name", label: "Name A–Z" },
                ]} />
            </div>
            <ResultList items={filtered} selectedId={selectedId} signalsByStartup={signalsByStartup} onOpen={openStartup}
              empty={data ? <NonIdealState icon="search" title="No matches" description="Adjust filters or search." /> : null} />
          </div>
        </div>
      ) },
    { key: "signals", label: "Signals", icon: "pulse", color: C_SIGNAL, group: "Map layers", count: layerOn ? mapSignals.length : null, unit: "on map",
      on: layerOn, onToggle: setLayerOn, sources: srcIds("signal"),
      body: (
        <div className="slp-body">
          <div className="slp-head">
            <span className="dim">Period</span>
            <HTMLSelect minimal value={layerPeriod} onChange={(e) => setLayerPeriod(e.target.value as PeriodKey)} options={PERIODS.map((x) => ({ value: x.key, label: x.label }))} />
          </div>
          {SIGNAL_CATEGORIES.filter((c) => c.onMap).map((c) => (
            <Tooltip key={c.key} content={<div className="evidence">{c.help}</div>} placement="right">
              <div className={`slp-row ${layerCats.has(c.key) ? "" : "off"}`} onClick={() => setLayerCats((x) => toggle(x, c.key))}>
                <i style={{ borderColor: c.color }} /><span>{c.label}</span><span className="mono dim">{layerCounts.get(c.key) ?? 0}</span>
              </div>
            </Tooltip>
          ))}
        </div>
      ) },
    { key: "traction", label: "Traction", icon: "trending-up", color: "#72CA9B", group: "Map layers", count: tracOn ? tracPoints.length : null, unit: "on map",
      on: tracOn, onToggle: setTracOn, sources: srcIds("enrichment"),
      body: (
        <div className="slp-body">
          {TRACTION_LAYERS.map((l) => (
            <div key={l.key} className={`slp-row ${tracLayers.has(l.key) ? "" : "off"} ${tracCounts.get(l.key) ? "" : "empty"}`} onClick={() => setTracLayers((x) => toggle(x, l.key))}>
              <i className="trac-swatch" style={{ background: l.color }} /><span>{l.label}</span><span className="mono dim">{tracCounts.get(l.key) ?? 0}</span>
            </div>
          ))}
        </div>
      ) },
    { key: "network", label: "Investor network", icon: "graph", color: "#3FE0FF", group: "Map layers",
      on: world.links, onToggle: (v) => setWorld({ ...world, links: v }), body: <WorldNetwork world={world} onWorld={setWorld} /> },
    { key: "infra", label: "Infrastructure & places", icon: "office", color: C_INFRA, group: "Map layers",
      count: mapPlaces.length || null, unit: "on map", on: world.places.length > 0 || world.power || world.telecom,
      sources: ["osm", "peeringdb", "wri", "openinframap"], body: <WorldInfra world={world} onWorld={setWorld} counts={placeData?.counts ?? null} /> },
    { key: "regions", label: "Regional economy", icon: "heat-grid", color: "#D1F26D", group: "Map layers",
      on: world.region !== "off", sources: ["eurostat"], body: <WorldRegions world={world} onWorld={setWorld} /> },
    { key: "terrain", label: "Terrain & 3D", icon: "mountain", color: "#8F99A8", group: "Map layers",
      on: true, sources: ["terrain"], body: <WorldView world={world} onWorld={setWorld} /> },
  ];
  const trendDef = TRENDS.find((t) => t.key === trendKey) ?? null;
  const trendMap = useMemo(() => {
    if (!trendDef || !trendOnMap) return null;
    const members = trendMembers(trendDef, filtered, trendData);
    const linkedIds = members.filter((s) => { const l = trendData?.byCompany[s.id]; return l && (l.ted?.length || l.trials?.length || (l.hf?.models ?? 0) > 0 || l.sats?.length); }).map((s) => s.id);
    const sites: TracPoint[] = [];
    for (const s of members) for (const t of trendData?.byCompany[s.id]?.trials ?? []) for (const x of t.sites)
      sites.push({ id: s.id, layer: "trial", lon: x.lon, lat: x.lat, color: trendDef.color, r: 1, label: `${t.id} · ${x.city}`, name: s.name });
    return { members, linkedIds: linkedIds.slice(0, 3000), sites };
  }, [trendDef, trendOnMap, filtered, trendData]);
  // A picked signal type shows its own signals and the companies they are linked to.
  const signalMap = useMemo(() => {
    if (!signalKey || !trendOnMap) return null;
    const list = signals.filter((s) => s.category === signalKey && withinPeriod(s, layerPeriod) && (!countries.size || isoFilter.has(s.countryCode ?? "")));
    const ids = new Set(list.flatMap((s) => s.startupIds));
    return { signals: list.filter((s) => s.lat != null), members: filtered.filter((s) => ids.has(s.id)) };
  }, [signalKey, trendOnMap, signals, layerPeriod, countries, isoFilter, filtered]);
  const shownSignals = signalMap ? signalMap.signals : trendMap || investorMap ? NO_SIGNALS : mapSignals;
  return (
    <div className="app">
      <Navbar className={`app-nav ${query ? "has-query" : ""}`}>
        <Navbar.Group align={Alignment.LEFT}>
          <div className="app-logo"><span className="app-logo-mark">◆</span></div>
          <Navbar.Divider />
          {(["map", "table", "ontology"] as const).map((m) => (
            <Button
              key={m}
              minimal
              small
              aria-label={m[0].toUpperCase() + m.slice(1)}
              active={module === m}
              icon={{ map: "globe-network", table: "th", ontology: "layout-hierarchy" }[m] as never}
              text={m[0].toUpperCase() + m.slice(1)}
              onClick={() => setModule(m)}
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
            onChange={(e) => { setQuery(e.target.value); if (e.target.value) setSheetOpen(false); /* the map shows the matches */ }}
            rightElement={query ? <Button minimal icon="cross" onClick={() => setQuery("")} /> : <kbd className="kbd-hint">/</kbd>}
          />
        </Navbar.Group>
      </Navbar>

      <div className={`app-body ${module === "table" ? "no-side" : ""}`}>
        <aside className={`panel left ${sheetOpen ? "sheet-open" : ""}`}>
          <div className="sheet-handle" role="button" aria-expanded={sheetOpen} onClick={() => setSheetOpen((v) => !v)}><i /><span>{sheetOpen ? "Show map" : "Trends, signals & investors"}</span></div>
          <TrendPanel groupTabs={<GroupTabs list={viewed} on={groups} onToggle={toggleGroup} />} pool={pool} data={trendData} active={trendKey} onActive={pickTrend} onMap={trendOnMap} onOnMap={setTrendOnMap} onOpen={(id) => openStartup(id)}
            signalTabs={<>
              <SignalTabs signals={signals} period={layerPeriod} active={signalKey} onActive={pickSignal} />
              {investorList.length > 0 && <InvestorTabs list={investorList} held={held} active={investorKey} onActive={pickInvestor} />}
            </>}
            signalDetail={investor ? <InvestorDetail key={investor.id} investor={investor} companies={investorCompanies} byId={investorsById} onMap={trendOnMap} onOnMap={setTrendOnMap} onOpenStartup={openStartup} onInvestor={pickInvestor} /> : signalKey ? <SignalDetail key={signalKey} category={signalKey} signals={signals} period={layerPeriod} onPeriod={setLayerPeriod} onMap={trendOnMap} onOnMap={setTrendOnMap}
              startupsById={startupsById} onOpenStartup={openStartup} onOpenSignal={openSignal} /> : null} />
        </aside>

        <main className="map-wrap">
          {error ? (
            <NonIdealState icon="error" title="Dataset unavailable" description={`Run "npm run scrape". (${error})`} />
          ) : !data ? (
            <NonIdealState icon={<Spinner />} title="Loading dataset…" />
          ) : (
            <>
              <MapView
                startups={investorMap ? investorMap.members : signalMap ? signalMap.members : trendMap ? trendMap.members : filtered}
                selectedId={selectedId}
                onSelect={openStartup}
                signals={shownSignals}
                selectedSignalId={selectedSignalId}
                onSelectSignal={openSignal}
                highlightIds={trendMap?.linkedIds ?? []}
                traction={trendMap ? [...trendMap.sites, ...tracPoints] : tracPoints}
                onSelectTraction={(id, layer) => (layer === "trial" ? openStartup(id) : setSelectedTrac({ id, layer }))}
                world={effWorld}
                places={mapPlaces}
                links={links}
                regions={effWorld.region !== "off" ? regionData : null}
                regionStops={regionStops}
              />
              {selectedTrac && startupsById.get(selectedTrac.id) && (
                <TractionCard startup={startupsById.get(selectedTrac.id)!} layer={selectedTrac.layer} onOpenStartup={openStartup} onClose={() => setSelectedTrac(null)} />
              )}
              <div className="map-legend">
                {investor && investorMap && <span><i style={{ background: "#3FE0FF" }} />{investor.name}: {investorMap.members.length} companies{investor.lat != null && world.links ? ", lines start at its office city" : ""}</span>}
                {trendDef && trendOnMap && <span><i style={{ background: "transparent", border: "2px solid #FBB360" }} />{trendDef.label}: ringed = linked records{trendMap?.sites.length ? " · dots = trial sites" : ""}</span>}
                <span><i style={{ background: C_STARTUP }} />Startups{tracOn ? " & traction" : ""}</span>
                <span><i style={{ background: C_SIGNAL }} />Signals</span>
                <span><i style={{ background: C_INFRA }} />Infrastructure &amp; places</span>
                <span className="dim">bright = funded ≤24 mo or valued · faint = no data yet</span>
              </div>
              {module === "table" && (
                <div className="module-overlay solid">
                  <TableView tab={tableTab} onTab={(t) => { setTableTab(t); setSelectedId(null); setSelectedSignalId(null); setInvestorKey(null); }} startups={filtered} groupCounts={viewed} groups={groups} onToggleGroup={toggleGroup} signalsByStartup={signalsByStartup}
                    investors={investorList} held={held} query={deferredQuery} selectedId={selectedId} investorId={investorKey} onOpenStartup={(id) => { setSelectedSignalId(null); setSelectedId(id); }} onOpenInvestor={pickInvestor} />
                </div>
              )}
              {module === "ontology" && (
                <div className="module-overlay solid">
                  <OntologyView all={all} visible={pool} signals={rawSignals} view={view} onView={setView} layers={ontLayers}
                    worldCounts={{ ...(placeData ? { osm: placeData.places.filter((p) => placeSource(p.c) === "osm" && p.c !== "event").length, peeringdb: placeData.places.filter((p) => placeSource(p.c) === "peeringdb").length, wri: placeData.places.filter((p) => p.c === "plant").length } : {}), ...(regionData ? { eurostat: regionData.features.length } : {}) }} />
                </div>
              )}
            </>
          )}
        </main>

        {selectedSignal ? (
          <SignalInspector signal={selectedSignal} startupsById={startupsById} onOpenStartup={openStartup} onClose={() => setSelectedSignalId(null)} />
        ) : selected ? (
          <Inspector startup={selected} hidden={view.hidden} signals={signalsByStartup.get(selected.id) ?? []} coverage={coverage[selected.countryCode]} onOpenSignal={openSignal} investorsById={investorsById} onOpenInvestor={(id) => { pickInvestor(id); setTrendOnMap(true); if (module === "table") { setTableTab("investors"); setSelectedId(null); } }} onClose={() => setSelectedId(null)} />
        ) : module === "table" && tableTab === "investors" && investor ? (
          <aside className="panel right inspector investor-side">
            <div className="inspector-head"><span className="inspector-type"><Icon icon="bank-account" size={12} /> INVESTOR</span>
              <span><Button minimal small icon="globe-network" text="Show on map" onClick={() => { setTrendOnMap(true); setModule("map"); }} /><Button minimal small icon="cross" aria-label="Close" onClick={() => setInvestorKey(null)} /></span></div>
            <InvestorDetail key={investor.id} investor={investor} companies={investorCompanies} byId={investorsById} onMap={trendOnMap} onOnMap={setTrendOnMap} onOpenStartup={(id) => { setTableTab("startups"); setSelectedId(id); }} onInvestor={pickInvestor} />
          </aside>
        ) : null}
      </div>

      <footer className="statusbar mono">
        <span><span className="live-dot" /> {data ? "DATASET LOADED" : "CONNECTING"}</span>
        <span>{filtered.length}/{all.length} OBJECTS</span>
        <span>{shownSignals.length} SIGNALS ON MAP</span>
        {tracOn && <span>{tracPoints.length} TRACTION POINTS</span>}
        {mapPlaces.length > 0 && <span>{mapPlaces.length} PLACES</span>}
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
