import { Freshness } from "./components/Freshness";
import TrendDetail, { TrendTabs } from "./components/TrendPanel";
import { TRENDS, trendMembers, type TrendData } from "./trends";
import { useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import { Button, HTMLSelect, NonIdealState, Spinner, Tooltip } from "@blueprintjs/core";
import type { Dataset, Signal, SignalCategory, SignalDataset, Startup, StartupGroup } from "./types";
import { ROUND_BUCKETS, roundBucket, valuationBucket, type RoundBucket, type ValuationBucket } from "./buckets";
import { MAP_CATEGORIES, PERIODS, SIGNAL_CATEGORIES, withinPeriod, type PeriodKey } from "./signals";
import ResultList from "./components/ResultList";
import { hydrate, withDetails } from "./dataset";
import MapView, { C_INFRA, C_SIGNAL, C_STARTUP, moveMap, type TracPoint } from "./components/MapView";
import Inspector from "./components/Inspector";
import SignalInspector from "./components/SignalInspector";
import { SignalDetail, SignalTabs } from "./components/SignalTypePanel";
import GroupMenu from "./components/GroupTabs";
import { GROUPS, groupOf, loadGroups, saveGroups } from "./groups";
import { Ic, SearchBox, isPhone, type Hit } from "./components/ui";
import FacetPanel from "./components/FacetPanel";
import { applyOverrides, emptyOverrides, type Overrides } from "./overrides";
import { activeIsos, emptyCoverage, type Coverage } from "./coverage";
import OntologyView, { type OntLayer, type OntPage } from "./components/OntologyView";
import TractionCard from "./components/TractionCard";
import { WorldInfra, WorldNetwork, WorldRegions, WorldView } from "./components/WorldPanel";
import { PLACE_CATS, loadWorld, placeSource, saveWorld, type Place, type World } from "./world";
import { investorLinks, portfolioLinks } from "./links";
import { C_INVESTOR, portfolios, type InvestorData } from "./investors";
import { InvestorDetail, InvestorTabs } from "./components/InvestorPanel";
import SemanticMap, { moveNetwork } from "./components/SemanticMap";
import { useSemantic } from "./semantic";
import TableView, { type TableTab } from "./components/TableView";
import { SOURCES, TRACTION_LAYERS, applyView, loadView, saveView, signalSourceOf, type OntologyView as View } from "./ontology";

type SortKey = "evidence" | "valuation" | "recent" | "signals" | "name" | "web" | "hiring" | "research";
type Module = "map" | "table" | "ontology";
type RailKey = "trends" | "signals" | "investors" | "layers";
const RAIL: { key: RailKey; label: string }[] = [{ key: "trends", label: "Trends" }, { key: "signals", label: "Signal types" }, { key: "investors", label: "Investors" }, { key: "layers", label: "Map layers" }];
const RAIL_KEY = "atlas.rail.v1";

const toggle = <T,>(set: Set<T>, v: T) => {
  const n = new Set(set);
  n.has(v) ? n.delete(v) : n.add(v);
  return n;
};
// no-cache: ask whether the copy in the browser is still current; unchanged files are not downloaded again.
const getJson = <T,>(path: string) =>
  fetch(`${import.meta.env.BASE_URL}${path}`, { cache: "no-cache" }).then((r) => (r.ok ? (r.json() as Promise<T>) : Promise.reject(new Error(`HTTP ${r.status}`))));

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
  // Startups by meaning: the network map, and searching the table by meaning instead of by words.
  const [network, setNetwork] = useState(false);
  const [networkFlat, setNetworkFlat] = useState(false);
  const [byMeaning, setByMeaning] = useState(false);
  const [ask, setAsk] = useState("");
  // Left rail: which list is shown, and whether its panel is open (hidden at first on phones).
  const [rail, setRail] = useState<RailKey>("trends");
  const [railOpen, setRailOpenState] = useState(() => !isPhone() && localStorage.getItem(RAIL_KEY) !== "hidden");
  const setRailOpen = (v: boolean) => { setRailOpenState(v); if (!isPhone()) localStorage.setItem(RAIL_KEY, v ? "open" : "hidden"); };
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
  // Picking one shows it in the panel on the right, in place of an open company or signal.
  const pick = (t: string | null, sig: SignalCategory | null, inv: string | null) => {
    setTrendKey(t); setSignalKey(sig); setInvestorKey(inv); setSelectedId(null); setSelectedSignalId(null);
    if ((t || sig || inv) && isPhone()) setRailOpenState(false); // the panel comes up from below
  };
  const pickTrend = (k: string | null) => pick(k, null, null);
  const pickSignal = (k: SignalCategory | null) => pick(null, k, null);
  const pickInvestor = (k: string | null) => pick(null, null, k);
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
      // Closes the company or signal first, then the trend, signal type or investor behind it.
      if (e.key === "Escape") { if (selectedId || selectedSignalId) { setSelectedId(null); setSelectedSignalId(null); } else { setTrendKey(null); setSignalKey(null); setInvestorKey(null); } }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedId, selectedSignalId]);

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
    [s.name, s.product ?? "", s.customer ?? "", s.industry ?? "", s.country, s.hqCity ?? "", ...s.founders, ...s.tags, ...s.investors.map((i) => i.name)].join("\u0001").toLowerCase()])), [all]);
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
  const needPlaces = world.places.length > 0 || module === "ontology" || (rail === "layers" && railOpen);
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
  const openStartup = useCallback((id: string | null) => { setSelectedSignalId(null); setSelectedId(id); if (id) { setModule("map"); } }, []);
  const openSignal = (id: string | null) => { setSelectedId(null); setSelectedSignalId(id); if (id) { setModule("map"); } };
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
    { key: "traction", label: "Traction", icon: "trending-up", color: "#8AA05A", group: "Map layers", count: tracOn ? tracPoints.length : null, unit: "on map",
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
    { key: "network", label: "Investor network", icon: "graph", color: C_INVESTOR, group: "Map layers",
      on: world.links, onToggle: (v) => setWorld({ ...world, links: v }), body: <WorldNetwork world={world} onWorld={setWorld} /> },
    { key: "infra", label: "Infrastructure & places", icon: "office", color: C_INFRA, group: "Map layers",
      count: mapPlaces.length || null, unit: "on map", on: world.places.length > 0 || world.power || world.telecom,
      sources: ["osm", "peeringdb", "wri", "openinframap"], body: <WorldInfra world={world} onWorld={setWorld} counts={placeData?.counts ?? null} /> },
    { key: "regions", label: "Regional economy", icon: "heat-grid", color: "#4E9C8B", group: "Map layers",
      on: world.region !== "off", sources: ["eurostat"], body: <WorldRegions world={world} onWorld={setWorld} /> },
    { key: "terrain", label: "Terrain & 3D", icon: "mountain", color: "#A39D94", group: "Map layers",
      on: true, sources: ["terrain"], body: <WorldView world={world} onWorld={setWorld} /> },
  ];
  const deferredAsk = useDeferredValue(ask);
  const { sem, failed: semFailed, answer } = useSemantic((module === "map" && network) || module === "table" || module === "ontology" || !!selectedId, module === "table" && !byMeaning ? "" : deferredAsk);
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
  const hits = useMemo<Hit[]>(() => {
    const q = deferredQuery.trim().toLowerCase();
    if (!q) return [];
    const rank = (n: string) => { const x = n.toLowerCase(); return x === q ? 0 : x.startsWith(q) ? 1 : x.includes(q) ? 2 : 3; };
    const co = [...filtered].sort((x, y) => rank(x.name) - rank(y.name)).slice(0, 7).map((x): Hit & { r: number } => ({ id: x.id, kind: "company", name: x.name, note: [x.hqCity ?? x.country, x.industry].filter(Boolean).join(" · "), r: rank(x.name) }));
    const inv = investorList.filter((v) => v.name.toLowerCase().includes(q)).sort((x, y) => rank(x.name) - rank(y.name) || (held.get(y.id)?.length ?? 0) - (held.get(x.id)?.length ?? 0)).slice(0, 3)
      .map((v): Hit & { r: number } => ({ id: v.id, kind: "investor", name: v.name, note: `Investor · ${held.get(v.id)?.length ?? 0} companies on the map`, r: rank(v.name) }));
    return [...co, ...inv].sort((x, y) => x.r - y.r);
  }, [deferredQuery, filtered, investorList, held]);
  const meaningSearch = module === "table" && tableTab === "startups" && byMeaning;
  const search = (withHits: boolean) => <SearchBox value={meaningSearch ? ask : query} onChange={meaningSearch ? setAsk : setQuery} placeholder={meaningSearch ? "Describe what it does…" : module === "table" && tableTab === "investors" ? "Search investors…" : "Search companies, founders, cities…"}
    hits={withHits ? hits : undefined} onPick={(h) => { if (h.kind === "company") openStartup(h.id); else { setQuery(""); setTrendOnMap(true); pickInvestor(h.id); } }} />;
  const picked: Record<RailKey, string | null> = { trends: trendDef?.color ?? null, signals: signalKey ? SIGNAL_CATEGORIES.find((c) => c.key === signalKey)!.color : null, investors: investor ? C_INVESTOR : null, layers: null };
  const n = (x: number) => x.toLocaleString("en-US");
  const mapStartups = investorMap ? investorMap.members : signalMap ? signalMap.members : trendMap ? trendMap.members : filtered;
  const togglePlace = (k: string) => setWorld({ ...world, places: world.places.includes(k) ? world.places.filter((x) => x !== k) : [...world.places, k] });
  const layerRow = (label: string, color: string, isOn: boolean, onClick: () => void, count?: number | null, help?: string) => (
    <button key={label} title={help} aria-pressed={isOn} className={`trend-tab ${isOn ? "" : "off"}`} onClick={onClick}><i style={{ background: color }} /><span>{label}</span><span className="n">{count != null ? n(count) : isOn ? "On" : "Off"}</span></button>
  );
  const move = network ? moveNetwork : moveMap;
  // From the ontology to the page it describes.
  const openPage = (page: OntPage, id?: string) => {
    if (page === "card") { setNetwork(false); if (id) openStartup(id); return; }
    if (page === "table") { setTableTab("startups"); setModule("table"); return; }
    pick(null, null, null); setModule("map"); setNetwork(page === "semantic");
    if (page === "trends" || page === "investors" || page === "signals") { setRail(page); setRailOpen(true); }
  };
  const closeButton = (onClick: () => void) => <Button minimal small icon="cross" aria-label="Close" title="Close (Esc)" onClick={onClick} />;
  const side = module === "ontology" ? null : selectedSignal ? (
    <SignalInspector signal={selectedSignal} startupsById={startupsById} onOpenStartup={openStartup} onClose={() => setSelectedSignalId(null)} />
  ) : selected ? (
    <Inspector startup={selected} hidden={view.hidden} signals={signalsByStartup.get(selected.id) ?? []} coverage={coverage[selected.countryCode]} onOpenSignal={openSignal} semantic={sem} onOpenStartup={(id) => { setSelectedSignalId(null); setSelectedId(id); }} investorsById={investorsById} onOpenInvestor={(id) => { pickInvestor(id); setTrendOnMap(true); if (module === "table") setTableTab("investors"); }} onClose={() => setSelectedId(null)} />
  ) : investor && (module === "map" || (module === "table" && tableTab === "investors")) ? (
    <aside className="panel right side-detail" aria-label={investor.name}>
      <div className="inspector-head"><span className="inspector-type"><i style={{ background: C_INVESTOR }} />Investor</span>
        <span>{module === "table" && <Button minimal small text="Show on map" onClick={() => { setTrendOnMap(true); setModule("map"); }} />}{closeButton(() => setInvestorKey(null))}</span></div>
      <InvestorDetail key={investor.id} investor={investor} companies={investorCompanies} byId={investorsById} onMap={trendOnMap} onOnMap={setTrendOnMap} onOpenStartup={(id) => { if (module === "table") { setTableTab("startups"); setSelectedId(id); } else openStartup(id); }} onInvestor={pickInvestor} />
    </aside>
  ) : module === "map" && signalKey ? (
    <aside className="panel right side-detail" aria-label="Signal type">
      <div className="inspector-head"><span className="inspector-type"><i style={{ background: picked.signals! }} />Signal type</span>{closeButton(() => setSignalKey(null))}</div>
      <SignalDetail key={signalKey} category={signalKey} signals={signals} period={layerPeriod} onPeriod={setLayerPeriod} onMap={trendOnMap} onOnMap={setTrendOnMap} startupsById={startupsById} onOpenStartup={openStartup} onOpenSignal={openSignal} />
    </aside>
  ) : module === "map" && trendDef ? (
    <aside className="panel right side-detail" aria-label={trendDef.label}>
      <div className="inspector-head"><span className="inspector-type"><i style={{ background: trendDef.color }} />Trend</span>{closeButton(() => setTrendKey(null))}</div>
      <TrendDetail key={trendDef.key} def={trendDef} pool={pool} data={trendData} onMap={trendOnMap} onOnMap={setTrendOnMap} onOpen={openStartup} />
    </aside>
  ) : null;
  return (
    <div className={`app ${module}mode ${side ? "has-side" : ""}`}>
      <main className="map-wrap">
        {error ? (
          <NonIdealState icon="error" title="Dataset unavailable" description={`Run "npm run scrape". (${error})`} />
        ) : !data ? (
          <NonIdealState icon={<Spinner size={24} />} description="Loading map…" />
        ) : (
          <MapView
            startups={mapStartups}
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
        )}
        {network && module === "map" && data && (sem
          ? <SemanticMap sem={sem} byId={startupsById} visible={mapStartups} selectedId={selectedId} onSelect={openStartup} flat={networkFlat} answer={answer} ask={ask} onAsk={setAsk} panelOpen={!!side} />
          : <div className="network network-wait">{semFailed ? "The semantic map could not be loaded." : <Spinner size={24} />}</div>)}
      </main>

      <div className="ui tl">
        <div className="row">
          <div className="tabs" role="tablist" aria-label="View">
            {([["map", "Map", "map"], ["table", "Table", "table"], ["ontology", "Ontology", "layers"]] as const).map(([m, label, ic]) => (
              <button key={m} role="tab" aria-selected={module === m} className={module === m ? "on" : ""} onClick={() => setModule(m)}><Ic k={ic} />{label}</button>
            ))}
          </div>
          <GroupMenu list={viewed} on={groups} onToggle={toggleGroup} />
          {filtersActive - (query ? 1 : 0) > 0 && <button className="chip" title="Clear the company filters" onClick={clearFilters}><span>{filtersActive - (query ? 1 : 0)} filter{filtersActive - (query ? 1 : 0) > 1 ? "s" : ""}</span><Ic k="close" /></button>}
        </div>
        {module === "map" && !network && data && (
          <div className="views">
            <nav className="rail card" aria-label="Show on the map">
              <button aria-expanded={railOpen} aria-label={railOpen ? "Hide panel" : "Show panel"} data-tip={railOpen ? "Hide panel" : "Show panel"} onClick={() => setRailOpen(!railOpen)}><Ic k="panel" /></button><hr />
              {RAIL.map((x) => (
                <button key={x.key} data-name={x.label} data-tip={x.label} aria-label={x.label} aria-pressed={rail === x.key} className={`${rail === x.key ? "on" : ""} ${picked[x.key] ? "lock" : ""}`} style={{ ["--lock" as string]: picked[x.key] ?? undefined }}
                  onClick={() => { if (rail === x.key) setRailOpen(!railOpen); else { setRail(x.key); setRailOpen(true); } }}><Ic k={x.key === "layers" ? "sliders" : x.key} /></button>
              ))}
            </nav>
            {railOpen && (
              <div className="legend card">
                <div className="head"><span>{RAIL.find((x) => x.key === rail)!.label}</span>
                  <span className="dim">{rail === "signals" ? PERIODS.find((x) => x.key === layerPeriod)!.label : rail === "investors" ? n(investorList.length) : ""}</span>
                  <button aria-label="Hide panel" title="Hide panel" onClick={() => setRailOpen(false)}><Ic k="back" /></button></div>
                <div className="legend-body">
                  {rail === "trends" ? <TrendTabs pool={pool} data={trendData} active={trendKey} onActive={pickTrend} />
                    : rail === "signals" ? <SignalTabs signals={signals} period={layerPeriod} active={signalKey} onActive={pickSignal} />
                    : rail === "investors" ? <InvestorTabs list={investorList} held={held} active={investorKey} onActive={pickInvestor} />
                    : <div className="trend-tabs layer-tabs">
                        {layerRow("Signals", C_SIGNAL, layerOn, () => setLayerOn(!layerOn), layerOn ? mapSignals.length : null)}
                        {layerRow("Traction", "#8AA05A", tracOn, () => setTracOn(!tracOn), tracOn ? tracPoints.length : null, "Hiring, web traffic and research per company")}
                        {layerRow("Investor network", C_INVESTOR, world.links, () => setWorld({ ...world, links: !world.links }), null, "Lines to companies with the same investors, when a company is selected")}
                        {layerRow("Power grid", "#B08D57", world.power, () => setWorld({ ...world, power: !world.power }))}
                        {layerRow("Telecom & subsea cables", "#C4574F", world.telecom, () => setWorld({ ...world, telecom: !world.telecom }))}
                        {layerRow("3D buildings", "#A39D94", world.buildings, () => setWorld({ ...world, buildings: !world.buildings }), null, "Shown from street zoom")}
                        <div className="lbl">Places</div>
                        {PLACE_CATS.map((c) => layerRow(c.label, C_INFRA, world.places.includes(c.key), () => togglePlace(c.key), placeData?.counts[c.key], c.help))}
                      </div>}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {module === "map" && (
        <div className="ui tr">
          {search(true)}
          <div className="seg mode" role="group" aria-label="View">
            {([["2D", true], ["3D", false]] as const).map(([label, isFlat]) => { const yes = (network ? networkFlat : !world.globe) === isFlat; return (
              <button key={label} className={yes ? "on" : ""} aria-pressed={yes} onClick={() => (network ? setNetworkFlat(isFlat) : setWorld({ ...world, globe: !isFlat, terrain: !isFlat }))}>{label}</button>); })}
          </div>
          <button className={`chip semantic ${network ? "dark" : ""}`} aria-pressed={network} title={network ? "Back to the map of Europe" : "Map startups by what they do and search by meaning"} onClick={() => { if (!network) { pickTrend(null); setSelectedTrac(null); } setNetwork(!network); }}><Ic k="network" /><span>Semantic</span></button>
          <div className="seg zoom" role="group" aria-label="Zoom">
            <button aria-label="Zoom out" title="Zoom out" onClick={() => move("out")}><Ic k="minus" /></button>
            <button aria-label="Zoom in" title="Zoom in" onClick={() => move("in")}><Ic k="plus" /></button>
            <button aria-label="Reset view" title="Reset view" onClick={() => move("reset")}><Ic k="reset" /></button>
          </div>
        </div>
      )}

      {module === "map" && !network && data && (
        <div className="ui bl">
          <div className="stats">
            <span><i style={{ background: C_STARTUP }} /><b>{n(mapStartups.length)}</b> {investorMap ? "portfolio companies" : "companies"}</span>
            {shownSignals.length > 0 && <span><i style={{ background: C_SIGNAL }} /><b>{n(shownSignals.length)}</b> signals</span>}
            {mapPlaces.length > 0 && <span><i style={{ background: C_INFRA }} /><b>{n(mapPlaces.length)}</b> places</span>}
            {trendMap && trendMap.linkedIds.length > 0 && <span><i className="ring" />has linked records{trendMap.sites.length ? ", small dots are trial sites" : ""}</span>}
            {view.off.length > 0 && <button onClick={() => setModule("ontology")}>{view.off.length} source{view.off.length > 1 ? "s" : ""} off</button>}
            <Freshness generatedAt={data.generatedAt} sources={data.sources.map((x) => `${x.name} ${x.count}`).join(" · ")} />
            <button className="graveyard-link" aria-label="Something lurks in the Pacific" title="Something lurks in the Pacific…" onClick={() => window.dispatchEvent(new Event("fly-graveyard"))}>☠</button>
          </div>
        </div>
      )}

      {module === "table" && data && (
        <TableView semantic={sem} answer={byMeaning ? answer : null} byMeaning={byMeaning} asking={byMeaning && !!ask.trim()} onByMeaning={(v) => { setByMeaning(v); if (v) { if (query) setAsk(query); setQuery(""); } else { setQuery(ask); setAsk(""); } }} tab={tableTab} onTab={(t) => { setTableTab(t); setSelectedId(null); setSelectedSignalId(null); setInvestorKey(null); }} startups={filtered} signalsByStartup={signalsByStartup}
          title={groups.size === GROUPS.length ? "All companies" : GROUPS.find((g) => groups.has(g.key))!.label} search={search(false)}
          investors={investorList} held={held} query={deferredQuery} selectedId={selectedId} investorId={investorKey} onOpenStartup={(id) => { setSelectedSignalId(null); setSelectedId(id); }} onOpenInvestor={pickInvestor} />
      )}
      {module === "ontology" && data && (
        <div className="page onto-page">
          <OntologyView all={all} visible={pool} signals={rawSignals} view={view} onView={setView} layers={ontLayers}
            investors={investorList.length} trends={trendData} semantic={sem} updated={data.generatedAt} onGo={openPage}
            worldCounts={{ ...(placeData ? { osm: placeData.places.filter((p) => placeSource(p.c) === "osm" && p.c !== "event").length, peeringdb: placeData.places.filter((p) => placeSource(p.c) === "peeringdb").length, wri: placeData.places.filter((p) => p.c === "plant").length } : {}), ...(regionData ? { eurostat: regionData.features.length } : {}) }} />
        </div>
      )}
      {side}
      {!side && module === "map" && selectedTrac && startupsById.get(selectedTrac.id) && (
        <TractionCard startup={startupsById.get(selectedTrac.id)!} layer={selectedTrac.layer} onOpenStartup={openStartup} onClose={() => setSelectedTrac(null)} />
      )}
    </div>
  );
}
