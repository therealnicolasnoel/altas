import { useMemo, useState } from "react";
import { Button, ButtonGroup, HTMLTable, Icon, Switch, Tag } from "@blueprintjs/core";
import type { Signal, Startup } from "../types";
import { PRESETS, PROPERTIES, SOURCES, TRACTION_SOURCE, signalSourceOf, sourceOf, type OntologyView as View, type SourceKind } from "../ontology";

const has: Record<string, (s: Startup) => boolean> = {
  round: (s) => !!s.latestRound, valuation: (s) => s.valuationUsdB != null, fundingHistory: (s) => s.rounds.length > 0,
  sector: (s) => !!s.industry, industry: (s) => !!s.industry, tags: (s) => s.tags.length > 0, website: (s) => !!s.website,
  yc: (s) => !!s.yc, businessId: (s) => !!s.businessId, evidence: () => true, hq: (s) => !!s.hqCity, coords: (s) => s.geoPrecision !== "country",
  founded: (s) => s.founded != null, employees: (s) => s.employees != null, founders: (s) => s.founders.length > 0,
  webRank: (s) => s.traction?.webRank != null, webSince: (s) => !!s.traction?.webSince, openRoles: (s) => s.traction?.openRoles != null,
  registered: (s) => !!s.traction?.registered, headcount: (s) => !!s.traction?.headcount, papers: (s) => s.traction?.papers != null,
  grants: (s) => s.traction?.grants != null, objectId: () => true, provenance: () => true,
};
const KIND_LABEL: Record<SourceKind, string> = { discovery: "Company discovery", enrichment: "Enrichment", signal: "Signals (events)", world: "Physical world (map layers)" };
const pct = (n: number, d: number) => (d ? `${n >= d ? 100 : Math.round((n / d) * 1000) / 10}%` : "—");

export default function OntologyView({ all, visible, signals, view, onView, worldCounts }: {
  all: Startup[]; visible: Startup[]; signals: Signal[]; view: View; onView: (v: View) => void; worldCounts?: Record<string, number>;
}) {
  const [tab, setTab] = useState<"sources" | "properties" | "objects">("sources");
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

  return (
    <div className="ontology">
      <div className="ont-head">
        <div>
          <h2><Icon icon="layout-hierarchy" /> Ontology</h2>
          <p className="dim">Choose which sources you trust and which properties you see. The map, list, signals and company panel all follow this view. Saved in this browser.</p>
        </div>
        <div className="ont-presets">
          <span className="dim">View</span>
          <ButtonGroup>
            {PRESETS.map((p) => <Button key={p.key} small text={p.label} title={p.help} active={activePreset?.key === p.key} onClick={() => onView(p.view)} />)}
          </ButtonGroup>
        </div>
      </div>

      <div className="ont-stats mono">
        <div><b>{visible.length.toLocaleString("en-US")}</b><span>of {all.length.toLocaleString("en-US")} companies in view</span></div>
        <div><b>{SOURCES.length - view.off.length}</b><span>of {SOURCES.length} sources on</span></div>
        <div><b>{PROPERTIES.length - view.hidden.length}</b><span>of {PROPERTIES.length} properties shown</span></div>
        <div><b>{signals.filter((s) => !off.has(signalSourceOf(s))).length.toLocaleString("en-US")}</b><span>signals in view</span></div>
      </div>

      <ButtonGroup minimal className="ont-tabs">
        <Button icon="database" text="Data sources" active={tab === "sources"} onClick={() => setTab("sources")} />
        <Button icon="properties" text="Properties" active={tab === "properties"} onClick={() => setTab("properties")} />
        <Button icon="cube" text="Object types" active={tab === "objects"} onClick={() => setTab("objects")} />
      </ButtonGroup>

      {tab === "sources" && (["discovery", "enrichment", "signal", "world"] as SourceKind[]).map((kind) => (
        <section key={kind}>
          <div className="panel-header"><span>{KIND_LABEL[kind]}</span></div>
          <HTMLTable compact className="ont-table">
            <thead><tr><th /><th>Source</th><th>Publisher</th><th className="num">{kind === "signal" ? "Events" : kind === "discovery" ? "Companies" : kind === "world" ? "Features" : "Values"}</th><th>Refresh</th><th>Description</th></tr></thead>
            <tbody>
              {SOURCES.filter((s) => s.kind === kind).map((s) => (
                <tr key={s.id} className={off.has(s.id) ? "off" : ""}>
                  <td><Switch checked={!off.has(s.id)} onChange={() => toggleSource(s.id)} /></td>
                  <td className="strong">{s.url ? <a href={s.url} target="_blank" rel="noreferrer">{s.label}</a> : s.label}</td>
                  <td className="dim">{s.publisher}</td>
                  <td className="mono num">{counts.has(s.id) ? counts.get(s.id)!.toLocaleString("en-US") : kind === "world" ? "tiles" : "0"}</td>
                  <td className="dim">{s.cadence}</td>
                  <td className="dim">{s.help}</td>
                </tr>
              ))}
            </tbody>
          </HTMLTable>
        </section>
      ))}

      {tab === "properties" && (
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
      )}

      {tab === "objects" && (
        <div className="ont-objects">
          {[
            { icon: "office", name: "Company", n: visible.length, props: PROPERTIES.length, links: ["Signal (involves)", "Round (raised)", "Investor (backed by)", "Country (located in)"] },
            { icon: "pulse", name: "Signal", n: signals.filter((s) => !off.has(signalSourceOf(s))).length, props: 8, links: ["Company (involves)", "Country (located in)"] },
            { icon: "bank-account", name: "Funding round", n: visible.reduce((a, s) => a + s.rounds.length, 0), props: 6, links: ["Company (raised by)", "Investor (led by)"] },
            { icon: "people", name: "Investor", n: new Set(visible.flatMap((s) => s.investors.map((i) => i.name))).size, props: 2, links: ["Company (backs)", "Round (leads)"] },
          ].map((o) => (
            <div key={o.name} className="ont-object">
              <div className="ont-object-head"><Icon icon={o.icon as never} size={18} /><b>{o.name}</b><span className="mono dim">{o.n.toLocaleString("en-US")} objects</span></div>
              <div className="dim">{o.props} properties</div>
              <div className="ont-links">{o.links.map((l) => <Tag key={l} minimal icon="link">{l}</Tag>)}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
