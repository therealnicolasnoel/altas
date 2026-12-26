import { useEffect, useMemo, useRef, useState } from "react";
import { Button, InputGroup, Switch } from "@blueprintjs/core";
import type { Startup } from "../types";
import { C_INVESTOR, type Investor } from "../investors";
import { flag } from "../format";

const TOP = 6, PAGE = 60;
const fmt = (n: number) => n.toLocaleString("en-US");

/** Sidebar section: search every investor, or pick one of the largest portfolios on the map. */
export function InvestorTabs({ list, held, active, onActive }: { list: Investor[]; held: Map<string, Startup[]>; active: string | null; onActive: (id: string | null) => void }) {
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  const n = (v: Investor) => held.get(v.id)?.length ?? 0;
  const ranked = useMemo(() => [...list].sort((a, b) => n(b) - n(a) || a.name.localeCompare(b.name)), [list, held]); // eslint-disable-line react-hooks/exhaustive-deps
  const query = q.trim().toLowerCase();
  const hits = query ? ranked.filter((v) => v.name.toLowerCase().includes(query)) : ranked;
  const limit = query || all ? PAGE : TOP;
  const shown = hits.slice(0, limit), current = active && !shown.some((v) => v.id === active) ? list.find((v) => v.id === active) : null;
  return (
    <>
      <div className="panel-header"><span>Investors</span><span className="mono dim">{fmt(list.length)}</span></div>
      <div className="investor-search"><InputGroup small leftIcon="search" placeholder="Find an investor…" aria-label="Find an investor" value={q} onChange={(e) => setQ(e.target.value)} rightElement={q ? <Button minimal small icon="cross" aria-label="Clear" onClick={() => setQ("")} /> : undefined} /></div>
      <div className="trend-tabs investor-tabs">
        {[...(current ? [current] : []), ...shown].map((v) => (
          <button key={v.id} title={`${v.name}: ${n(v)} companies on the map`} className={`trend-tab ${active === v.id ? "on" : ""}`} onClick={() => onActive(active === v.id ? null : v.id)} style={{ ["--c" as string]: C_INVESTOR }}>
            <i /><span>{v.name}{v.cc ? <span className="dim"> {flag(v.cc)}</span> : null}</span><span className="mono dim">{fmt(n(v))}</span>
          </button>
        ))}
        {!hits.length && <div className="dim investor-none">No investor by that name.</div>}
        {!query && hits.length > TOP && <Button minimal small fill text={all ? "Show fewer" : "Show more"} onClick={() => setAll(!all)} />}
        {(query || all) && hits.length > limit && <div className="dim investor-none">{fmt(hits.length - limit)} more. Search by name to find them.</div>}
      </div>
    </>
  );
}

const top = (list: Startup[], key: (s: Startup) => string | null) => {
  const m = new Map<string, number>(); for (const s of list) { const k = key(s); if (k) m.set(k, (m.get(k) ?? 0) + 1); }
  return [...m].sort((a, b) => b[1] - a[1]).slice(0, 6);
};

/** The chosen investor: where it is, what its portfolio on the map looks like, and who invests alongside it. */
export function InvestorDetail({ investor: v, companies, byId, onMap, onOnMap, onOpenStartup, onInvestor }: {
  investor: Investor; companies: Startup[]; byId: Map<string, Investor>; onMap: boolean; onOnMap: (v: boolean) => void; onOpenStartup: (id: string) => void; onInvestor: (id: string) => void;
}) {
  const [limit, setLimit] = useState(PAGE);
  const box = useRef<HTMLDivElement>(null);
  // It opens under a long list: bring it into view, also when picked from a company panel.
  useEffect(() => { setLimit(PAGE); box.current?.scrollIntoView({ block: "start", behavior: "smooth" }); }, [v.id]);
  const countries = useMemo(() => top(companies, (s) => s.country), [companies]);
  const max = Math.max(1, ...countries.map((c) => c[1]));
  const together = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of companies) for (const id of new Set(s.investors.map((i) => i.id))) if (id !== v.id && byId.has(id)) m.set(id, (m.get(id) ?? 0) + 1);
    return [...m].filter((x) => x[1] > 1).sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [companies, byId, v.id]);
  const list = useMemo(() => [...companies].sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || a.name.localeCompare(b.name)), [companies]);
  return (
    <div ref={box} className="trend-detail" style={{ ["--c" as string]: C_INVESTOR }}>
      <div className="trend-title"><h3>{v.name}</h3><Switch inline checked={onMap} onChange={(e) => onOnMap(e.currentTarget.checked)} label="On map" /></div>
      <p className="signal-help dim">
        {[v.kind === "vc" ? "Venture investor" : v.kind === "pe" ? "Private equity or mixed investor" : "Investor", [v.city, v.cc && flag(v.cc)].filter(Boolean).join(" ")].filter(Boolean).join(" · ")}
        {v.website && <> · <a href={v.website} target="_blank" rel="noreferrer">{v.website.replace(/^https?:\/\//, "")}</a></>}
      </p>
      <div className="trend-stats">
        <div><b>{fmt(companies.length)}</b><span>on the map</span></div>
        <div><b>{v.listed ? fmt(v.listed) : "—"}</b><span>on its page</span></div>
        <div><b>{new Set(companies.map((s) => s.countryCode)).size}</b><span>countries</span></div>
      </div>
      {companies.length > 0 && <>
        <h4>Where they are</h4>
        <div className="trend-bars">{countries.map(([k, n]) => <div key={k} className="trend-bar"><span>{k}</span><b><i style={{ width: `${(n / max) * 100}%`, background: C_INVESTOR }} /></b><span className="mono">{n}</span></div>)}</div>
      </>}
      {together.length > 0 && <>
        <h4>Shares companies with</h4>
        {together.map(([id, n]) => <div key={id} className="trend-co" onClick={() => onInvestor(id)}><span>{byId.get(id)!.name}</span><span /><span className="mono dim">{n}</span></div>)}
      </>}
      <h4>Portfolio on the map</h4>
      {list.slice(0, limit).map((s) => (
        <div key={s.id} className="trend-co" onClick={() => onOpenStartup(s.id)}><span>{s.name}</span><span className="dim">{s.hqCity ?? s.country}</span><span>{flag(s.countryCode)}</span></div>
      ))}
      {list.length > limit && <Button fill minimal small text={`Show more (${fmt(list.length - limit)} remaining)`} onClick={() => setLimit((l) => l + PAGE)} />}
      {!list.length && <div className="dim trend-more">None of its companies are on the map{v.listed ? "" : "; its portfolio could not be read automatically"}.</div>}
      <span className="trend-src">
        {v.page ? <>Source: <a href={v.page} target="_blank" rel="noreferrer">portfolio page</a>{v.at ? `, read ${v.at}` : ""}, and funding rounds. </> : "Source: funding rounds. "}Listed in: {v.src.join(", ")}.
      </span>
    </div>
  );
}
