import { useEffect, useMemo, useState } from "react";
import { Alignment, Button, Icon, InputGroup, Navbar, NonIdealState, Spinner, Tag, HTMLSelect, Tooltip } from "@blueprintjs/core";
import type { Dataset, Startup } from "./types";
import { ROUND_BUCKETS, roundBucket, roundColor, valuationBucket, type RoundBucket, type ValuationBucket } from "./buckets";
import { flag, fmtCoord, fmtUsdB } from "./format";
import MapView from "./components/MapView";
import Inspector from "./components/Inspector";
import FacetPanel from "./components/FacetPanel";

type SortKey = "valuation" | "recent" | "name" | "completeness";
type Module = "map" | "signals" | "memos" | "investors";

const toggle = <T,>(set: Set<T>, v: T) => {
  const n = new Set(set);
  n.has(v) ? n.delete(v) : n.add(v);
  return n;
};

export default function App() {
  const [data, setData] = useState<Dataset | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [rounds, setRounds] = useState<Set<RoundBucket>>(new Set());
  const [valuations, setValuations] = useState<Set<ValuationBucket>>(new Set());
  const [countries, setCountries] = useState<Set<string>>(new Set());
  const [showSparse, setShowSparse] = useState(false);
  const [onlyComplete, setOnlyComplete] = useState(false);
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

  // "/" focuses search, Esc clears selection.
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
  const sparseCount = useMemo(() => all.filter((s) => s.completeness.quality === "sparse").length, [all]);

  // Data-quality toggles define the pool; facets and search narrow it further.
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
      if (!q) return true;
      return [s.name, s.industry ?? "", s.country, s.hqCity ?? "", ...s.founders, ...s.tags, ...s.investors.map((i) => i.name)]
        .some((f) => f.toLowerCase().includes(q));
    });
    const cmp: Record<SortKey, (a: Startup, b: Startup) => number> = {
      valuation: (a, b) => (b.valuationUsdB ?? -1) - (a.valuationUsdB ?? -1) || b.completeness.score - a.completeness.score,
      recent: (a, b) => (b.latestRound?.date ?? "").localeCompare(a.latestRound?.date ?? ""),
      name: (a, b) => a.name.localeCompare(b.name),
      completeness: (a, b) => b.completeness.score - a.completeness.score,
    };
    return [...list].sort(cmp[sort]);
  }, [pool, query, rounds, valuations, countries, sort]);

  const selected = all.find((s) => s.id === selectedId) ?? null;
  const filtersActive = rounds.size + valuations.size + countries.size + (query ? 1 : 0);
  const clearFilters = () => { setRounds(new Set()); setValuations(new Set()); setCountries(new Set()); setQuery(""); };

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
              rightIcon={m !== "map" ? <Tag minimal className="soon-tag">SOON</Tag> : undefined}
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
                { value: "completeness", label: "Most complete" },
                { value: "name", label: "Name A–Z" },
              ]} />
          </div>
          <div className="result-list">
            {filtered.map((s) => {
              const q = s.completeness.quality;
              return (
                <div
                  key={s.id}
                  className={`result-row ${s.id === selectedId ? "selected" : ""} ${s.id === hoverId ? "hover" : ""} q-${q}`}
                  onClick={() => setSelectedId(s.id)}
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
                <span className="legend-title">Latest round</span>
                {ROUND_BUCKETS.map((b) => (
                  <span key={b.key}><i style={{ background: b.color }} />{b.key}</span>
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
