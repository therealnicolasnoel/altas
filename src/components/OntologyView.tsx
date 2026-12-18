import { useMemo, useState, type ReactNode } from "react";
import { Button, ButtonGroup, HTMLTable, Icon, Switch, Tag, type IconName } from "@blueprintjs/core";
import type { Signal, Startup } from "../types";
import { PRESETS, PROPERTIES, SOURCES, TRACTION_SOURCE, signalSourceOf, sourceOf, type OntologyView as View } from "../ontology";

const has: Record<string, (s: Startup) => boolean> = {
  round: (s) => !!s.latestRound, valuation: (s) => s.valuationUsdB != null, fundingHistory: (s) => s.rounds.length > 0,
  sector: (s) => !!s.industry, industry: (s) => !!s.industry, tags: (s) => s.tags.length > 0, website: (s) => !!s.website,
  yc: (s) => !!s.yc, businessId: (s) => !!s.businessId, evidence: () => true, hq: (s) => !!s.hqCity, coords: (s) => s.geoPrecision !== "country",
  founded: (s) => s.founded != null, employees: (s) => s.employees != null, founders: (s) => s.founders.length > 0,
  webRank: (s) => s.traction?.webRank != null, webSince: (s) => !!s.traction?.webSince, openRoles: (s) => s.traction?.openRoles != null,
  registered: (s) => !!s.traction?.registered, headcount: (s) => !!s.traction?.headcount, papers: (s) => s.traction?.papers != null,
  grants: (s) => s.traction?.grants != null, objectId: () => true, provenance: () => true,
};
const pct = (n: number, d: number) => (d ? `${n >= d ? 100 : Math.round((n / d) * 1000) / 10}%` : "—");

/** A data layer in the ontology: what it is, whether it is on the map, its controls and the sources that feed it. */
export interface OntLayer {
  key: string; label: string; icon: IconName; color: string; group: "Map layers" | "Model";
  count?: number | null; unit?: string; on?: boolean; onToggle?: (v: boolean) => void;
  sources?: string[]; // ontology source ids feeding this layer
  body?: ReactNode;
}

export default function OntologyView({ all, visible, signals, view, onView, worldCounts, layers: mapLayers }: {
  all: Startup[]; visible: Startup[]; signals: Signal[]; view: View; onView: (v: View) => void; worldCounts?: Record<string, number>; layers: OntLayer[];
}) {
  const off = new Set(view.off), hidden = new Set(view.hidden);

  // How many objects / values each source contributes (raw, before the view).
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    const add = (k: string) => m.set(k, (m.get(k) ?? 0) + 1);
    for (const s of all) {
      for (const g of s.src?.length ? s.src : ["curated"]) add(g);
      for (const k of Object.keys(s.traction ?? {}) as (keyof typeof TRACTION_SOURCE)[]) {
        if (k === "regStatus") continue;
        add(k === "registered" ? (s.countryCode === "FR" ? "sirene" : "companies-house") : TRACTION_SOURCE[k]);
      }
    }
    for (const sig of signals) add(signalSourceOf(sig));
    for (const [k, v] of Object.entries(worldCounts ?? {})) m.set(k, v);
    return m;
  }, [all, signals, worldCounts]);
  const coverage = useMemo(() => new Map(PROPERTIES.map((p) => [p.key, visible.filter(has[p.key] ?? (() => false)).length])), [visible]);

  const toggleSource = (id: string) => onView({ ...view, off: off.has(id) ? view.off.filter((x) => x !== id) : [...view.off, id] });
  const toggleProp = (k: string) => onView({ ...view, hidden: hidden.has(k) ? view.hidden.filter((x) => x !== k) : [...view.hidden, k] });
  const activePreset = PRESETS.find((p) => JSON.stringify([...p.view.off].sort()) === JSON.stringify([...view.off].sort()) && JSON.stringify([...p.view.hidden].sort()) === JSON.stringify([...view.hidden].sort()));

  const sourceTable = (ids: string[]) => (
    <HTMLTable compact className="ont-table">
      <thead><tr><th /><th>Source</th><th>Publisher</th><th className="num">Count</th><th>Refresh</th><th>Description</th></tr></thead>
      <tbody>
        {SOURCES.filter((s) => ids.includes(s.id)).map((s) => (
          <tr key={s.id} className={off.has(s.id) ? "off" : ""}>
            <td><Switch checked={!off.has(s.id)} onChange={() => toggleSource(s.id)} /></td>
            <td className="strong">{s.url ? <a href={s.url} target="_blank" rel="noreferrer">{s.label}</a> : s.label}</td>
            <td className="dim">{s.publisher}</td>
            <td className="mono num">{counts.has(s.id) ? counts.get(s.id)!.toLocaleString("en-US") : s.kind === "world" ? "tiles" : "0"}</td>
            <td className="dim">{s.cadence}</td>
            <td className="dim">{s.help}</td>
          </tr>
        ))}
      </tbody>
    </HTMLTable>
  );

  // The model layers (data plumbing) sit at the bottom of the stack, under the map layers.
  const layers: OntLayer[] = [
    ...mapLayers,
    { key: "properties", label: "Properties", icon: "properties", color: "#8ABBFF", group: "Model", count: PROPERTIES.length - view.hidden.length, unit: `of ${PROPERTIES.length} shown`,
      body: (
        <HTMLTable compact className="ont-table">
          <thead><tr><th /><th>Property</th><th>Group</th><th>Sources</th><th className="num">Coverage (in view)</th></tr></thead>
          <tbody>
            {PROPERTIES.map((p) => {
              const n = coverage.get(p.key) ?? 0;
              return (
                <tr key={p.key} className={hidden.has(p.key) ? "off" : ""}>
                  <td><Switch checked={!hidden.has(p.key)} onChange={() => toggleProp(p.key)} /></td>
                  <td className="strong">{p.label}</td>
                  <td className="dim">{p.group}</td>
                  <td>{p.sources.length ? p.sources.map((id) => <Tag key={id} minimal className={off.has(id) ? "src-off" : ""}>{sourceOf(id)?.label ?? id}</Tag>) : <span className="dim">system</span>}</td>
                  <td className="num"><div className="cov"><i style={{ width: `${visible.length ? (n / visible.length) * 100 : 0}%` }} /></div><span className="mono dim">{pct(n, visible.length)}</span></td>
                </tr>
              );
            })}
          </tbody>
        </HTMLTable>
      ) },
    { key: "schema", label: "Object types", icon: "cube", color: "#A984E8", group: "Model", count: 4, unit: "types",
      body: (
        <div className="ont-objects">
          {[
            { icon: "office", name: "Company", n: visible.length, props: PROPERTIES.length, links: ["Signal (involves)", "Round (raised)", "Investor (backed by)", "Country (located in)"] },
            { icon: "pulse", name: "Signal", n: signals.filter((s) => !off.has(signalSourceOf(s))).length, props: 8, links: ["Company (involves)", "Country (located in)"] },
            { icon: "bank-account", name: "Funding round", n: visible.reduce((a, s) => a + s.rounds.length, 0), props: 6, links: ["Company (raised by)", "Investor (led by)"] },
            { icon: "people", name: "Investor", n: new Set(visible.flatMap((s) => s.investors.map((i) => i.name))).size, props: 2, links: ["Company (backs)", "Round (leads)"] },
          ].map((o) => (
            <div key={o.name} className="ont-object">
              <div className="ont-object-head"><Icon icon={o.icon as IconName} size={18} /><b>{o.name}</b><span className="mono dim">{o.n.toLocaleString("en-US")} objects</span></div>
              <div className="dim">{o.props} properties</div>
              <div className="ont-links">{o.links.map((l) => <Tag key={l} minimal icon="link">{l}</Tag>)}</div>
            </div>
          ))}
        </div>
      ) },
    { key: "sources", label: "All data sources", icon: "database", color: "#5F6B7C", group: "Model", count: SOURCES.length - view.off.length, unit: `of ${SOURCES.length} on`,
      body: sourceTable(SOURCES.map((s) => s.id)) },
  ];

  const [sel, setSel] = useState(layers[0].key);
  const cur = layers.find((l) => l.key === sel) ?? layers[0];

  // Isometric wireframe stack: one plane per layer, top = closest to the map.
  const W = 300, PH = 34, GAP = 46, TOP = 22, SKEW = 64;
  const H = TOP + layers.length * GAP + PH + 12;
  const plane = (y: number) => `M ${SKEW},${y} L ${W - 6},${y} L ${W - 6 - SKEW},${y + PH} L 6,${y + PH} Z`;

  return (
    <div className="ontology">
      <div className="ont-head">
        <div>
          <h2><Icon icon="layers" /> Ontology</h2>
          <p className="dim">Every layer of data on the map, stacked. Pick a layer to switch it on or off, filter it and choose the sources that feed it. Saved in this browser.</p>
        </div>
        <div className="ont-presets">
          <span className="dim">View</span>
          <ButtonGroup>
            {PRESETS.map((p) => <Button key={p.key} small text={p.label} title={p.help} active={activePreset?.key === p.key} onClick={() => onView(p.view)} />)}
          </ButtonGroup>
        </div>
      </div>

      <div className="ont-grid">
        <div className="ont-stack">
          <svg viewBox={`0 0 ${W + 150} ${H}`} role="list" aria-label="Data layers">
            {layers.map((l, i) => {
              const y = TOP + i * GAP;
              const active = l.key === cur.key, lit = l.on !== false;
              return (
                <g key={l.key} className={`ont-plane ${active ? "active" : ""} ${lit ? "" : "dark"}`} onClick={() => setSel(l.key)} role="listitem" aria-label={l.label}>
                  {i < layers.length - 1 && <line x1={W / 2} y1={y + PH} x2={W / 2} y2={y + GAP} className="ont-tie" />}
                  <path d={plane(y)} fill={active ? `${l.color}33` : lit ? `${l.color}12` : "transparent"} stroke={l.color} strokeOpacity={lit ? 0.9 : 0.3} />
                  {/* wireframe grid on the plane */}
                  {[1, 2, 3, 4, 5].map((k) => { const t = k / 6; return <line key={`v${k}`} x1={SKEW + t * (W - 6 - SKEW)} y1={y} x2={6 + t * (W - 6 - SKEW)} y2={y + PH} stroke={l.color} strokeOpacity={lit ? 0.25 : 0.1} />; })}
                  <line x1={SKEW / 2 + 3} y1={y + PH / 2} x2={W - 6 - SKEW / 2} y2={y + PH / 2} stroke={l.color} strokeOpacity={lit ? 0.25 : 0.1} />
                  <text x={W + 8} y={y + PH / 2 - 2} className="ont-plane-label">{l.label}</text>
                  <text x={W + 8} y={y + PH / 2 + 11} className="ont-plane-count">
                    {l.on === false ? "off" : l.count != null ? `${l.count.toLocaleString("en-US")}${l.unit ? ` ${l.unit}` : ""}` : l.group === "Model" ? "" : "on"}
                  </text>
                </g>
              );
            })}
            <text x={6} y={12} className="ont-plane-group">MAP</text>
            <text x={6} y={TOP + mapLayers.length * GAP + 4} className="ont-plane-group">MODEL</text>
          </svg>
        </div>

        <div className="ont-detail">
          <div className="ont-detail-head">
            <i style={{ background: cur.color }} />
            <Icon icon={cur.icon} />
            <b>{cur.label}</b>
            {cur.count != null && <span className="mono dim">{cur.count.toLocaleString("en-US")}{cur.unit ? ` ${cur.unit}` : ""}</span>}
            {cur.onToggle && <Switch className="ont-detail-switch" checked={!!cur.on} label="On map" onChange={(e) => cur.onToggle!(e.currentTarget.checked)} />}
          </div>
          {cur.body && <div className="ont-detail-body">{cur.body}</div>}
          {cur.sources && cur.sources.length > 0 && (
            <section>
              <div className="panel-header"><span>Sources feeding this layer</span></div>
              {sourceTable(cur.sources)}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
