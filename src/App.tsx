import { useEffect, useMemo, useState } from "react";
import {
  Alignment, Button, InputGroup, Navbar, NonIdealState, Spinner, Tag, HTMLSelect, Tooltip,
} from "@blueprintjs/core";
import type { Dataset, Startup } from "./types";
import { ALL_SECTORS, sectorOf, type SectorKey } from "./sectors";
import { flag, fmtCoord, fmtUsdB } from "./format";
import MapView from "./components/MapView";
import Inspector from "./components/Inspector";
import FacetPanel from "./components/FacetPanel";

type SortKey = "valuation" | "name" | "founded";
type Module = "map" | "signals" | "memos" | "investors";

export default function App() {
  const [data, setData] = useState<Dataset | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [sectors, setSectors] = useState<Set<SectorKey>>(new Set());
  const [countries, setCountries] = useState<Set<string>>(new Set());
  const [sort, setSort] = useState<SortKey>("valuation");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [cursor, setCursor] = useState<[number, number] | null>(null);
  const [module, setModule] = useState<Module>("map");

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}data/startups.json`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then(setData)
      .catch((e) => setError(String(e.message ?? e)));
  }, []);

  // "/" focuses search, Esc clears selection — standard Palantir-style keyboard affordances.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "/" && document.activeElement?.tagName !== "INPUT") {
        e.preventDefault();
        document.getElementById("omnisearch")?.focus();
      }
      if (e.key === "Escape") setSelectedId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const all = data?.startups ?? [];

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = all.filter((s) => {
      if (sectors.size && !sectors.has(sectorOf(s.industry).key)) return false;
      if (countries.size && !countries.has(s.country)) return false;
      if (!q) return true;
      return [s.name, s.industry, s.country, s.hqCity ?? "", ...s.founders].some((f) => f.toLowerCase().includes(q));
    });
    const cmp: Record<SortKey, (a: Startup, b: Startup) => number> = {
      valuation: (a, b) => (b.valuationUsdB ?? 0) - (a.valuationUsdB ?? 0),
      name: (a, b) => a.name.localeCompare(b.name),
      founded: (a, b) => (b.founded ?? 0) - (a.founded ?? 0),
    };
    return list.sort(cmp[sort]);
  }, [all, query, sectors, countries, sort]);

  const selected = all.find((s) => s.id === selectedId) ?? null;
  const toggle = <T,>(set: Set<T>, v: T) => {
    const n = new Set(set);
    n.has(v) ? n.delete(v) : n.add(v);
    return n;
  };
  const filtersActive = sectors.size + countries.size + (query ? 1 : 0);

  return (
    <div className="atlas">
      <Navbar className="atlas-nav">
        <Navbar.Group align={Alignment.LEFT}>
          <div className="atlas-logo">
            <span className="atlas-logo-mark">◆</span> ATLAS
          </div>
          <Navbar.Divider />
          <span className="atlas-crumb">Europe <span>/</span> Startups <span>/</span> Unicorns</span>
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
              rightIcon={m !== "map" ? <Tag minimal className="soon-tag">SOON</Tag> : undefined}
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
            onChange={(e) => setQuery(e.target.value)}
            rightElement={query ? <Button minimal icon="cross" onClick={() => setQuery("")} /> : <kbd className="kbd-hint">/</kbd>}
          />
        </Navbar.Group>
      </Navbar>

      <div className="atlas-body">
        <aside className="panel left">
          <FacetPanel
            all={all}
            filtered={filtered}
            sectors={sectors}
            countries={countries}
            onToggleSector={(k) => setSectors((s) => toggle(s, k))}
            onToggleCountry={(c) => setCountries((s) => toggle(s, c))}
          />
          <div className="panel-header">
            <span>Objects <span className="mono dim">({filtered.length})</span></span>
            <HTMLSelect minimal value={sort} onChange={(e) => setSort(e.target.value as SortKey)}
              options={[{ value: "valuation", label: "Valuation ↓" }, { value: "name", label: "Name A–Z" }, { value: "founded", label: "Newest" }]} />
          </div>
          <div className="result-list">
            {filtered.map((s) => {
              const sec = sectorOf(s.industry);
              return (
                <div
                  key={s.id}
                  className={`result-row ${s.id === selectedId ? "selected" : ""} ${s.id === hoverId ? "hover" : ""}`}
                  onClick={() => setSelectedId(s.id)}
                  onMouseEnter={() => setHoverId(s.id)}
                  onMouseLeave={() => setHoverId(null)}
                >
                  <span className="sector-dot" style={{ background: sec.color }} />
                  <div className="result-main">
                    <div className="result-name">{s.name}</div>
                    <div className="result-meta">{flag(s.countryCode)} {s.hqCity ?? s.country} · {s.industry}</div>
                  </div>
                  <div className="mono result-val">{fmtUsdB(s.valuationUsdB)}</div>
                </div>
              );
            })}
            {data && filtered.length === 0 && (
              <NonIdealState icon="search" title="No matches" description="Adjust filters or search." />
            )}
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
                onSelect={setSelectedId}
                onHover={setHoverId}
                onCursor={setCursor}
              />
              <div className="map-legend">
                {ALL_SECTORS.map((s) => (
                  <span key={s.key}><i style={{ background: s.color }} />{s.key}</span>
                ))}
                <span className="dim">● size = valuation</span>
              </div>
              {module !== "map" && (
                <div className="module-overlay">
                  <NonIdealState
                    icon={{ signals: "pulse", memos: "document", investors: "bank-account" }[module] as never}
                    title={`${module[0].toUpperCase() + module.slice(1)} module not yet connected`}
                    description="The data model already reserves this slot on every company object. Wire up an ingestion pipeline to populate it."
                    action={<Button outlined text="Back to map" onClick={() => setModule("map")} />}
                  />
                </div>
              )}
            </>
          )}
        </main>

        {selected && <Inspector startup={selected} onClose={() => setSelectedId(null)} />}
      </div>

      <footer className="statusbar mono">
        <span><span className="live-dot" /> {data ? "DATASET LOADED" : "CONNECTING"}</span>
        <span>{filtered.length}/{all.length} OBJECTS</span>
        <span>Σ {fmtUsdB(filtered.reduce((a, s) => a + (s.valuationUsdB ?? 0), 0))}</span>
        {filtersActive > 0 && (
          <Tooltip content="Clear all filters">
            <a className="clear-link" onClick={() => { setSectors(new Set()); setCountries(new Set()); setQuery(""); }}>
              {filtersActive} FILTER{filtersActive > 1 ? "S" : ""} ✕
            </a>
          </Tooltip>
        )}
        <span className="spacer" />
        {cursor && <span>{fmtCoord(cursor[1], cursor[0])}</span>}
        {data && <span>SRC: WIKIPEDIA rev {data.source.revid} · WIKIDATA</span>}
        {data && <span>UPDATED {new Date(data.generatedAt).toISOString().slice(0, 16).replace("T", " ")}Z</span>}
      </footer>
    </div>
  );
}
