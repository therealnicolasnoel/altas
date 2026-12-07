import { useEffect, useMemo, useState } from "react";
import { Button, FormGroup, InputGroup, NonIdealState, Tag, TextArea, Tooltip } from "@blueprintjs/core";
import type { SignalCategory, Startup } from "../types";
import { ROUND_BUCKETS, VALUATION_BUCKETS, roundColor } from "../buckets";
import { SIGNAL_CATEGORIES } from "../signals";
import { flag, fmtUsdB } from "../format";
import { matchesKeywords, newFund, portfolioOf, shareLink, slugify, type FundFocus, type FundView } from "../funds";
import type { AdminStore } from "./store";

const toggleIn = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
export const csv = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

export function Chips<T extends string>({ options, value, onChange, color }: {
  options: readonly { key: T; label?: string; color?: string }[]; value: T[]; onChange: (v: T[]) => void; color?: boolean;
}) {
  return (
    <div className="chips">
      {options.map((o) => (
        <Tag key={o.key} interactive minimal={!value.includes(o.key)} intent={value.includes(o.key) ? "primary" : "none"}
          onClick={() => onChange(toggleIn(value, o.key))}
          style={color && o.color ? { borderLeft: `3px solid ${o.color}` } : undefined}>
          {o.label ?? o.key}
        </Tag>
      ))}
    </div>
  );
}

/** Comma-separated list field that keeps its own text so typing isn't fought by re-formatting. */
export function ListInput({ value, onChange, placeholder }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  const [text, setText] = useState(value.join(", "));
  useEffect(() => { if (csv(text).join("|") !== value.join("|")) setText(value.join(", ")); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return <InputGroup value={text} placeholder={placeholder} onChange={(e) => { setText(e.target.value); onChange(csv(e.target.value)); }} />;
}

/** Search-and-add list of companies (used for fund picks and memo links). */
export function CompanyPicker({ startups, exclude, onAdd, placeholder = "Search a company to add…" }: {
  startups: Startup[]; exclude: string[]; onAdd: (s: Startup) => void; placeholder?: string;
}) {
  const [q, setQ] = useState("");
  const results = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return [];
    const taken = new Set(exclude);
    return startups.filter((x) => !taken.has(x.id) && (x.name.toLowerCase().includes(s) || (x.industry ?? "").toLowerCase().includes(s))).slice(0, 8);
  }, [q, startups, exclude]);
  return (
    <div className="admin-pick-search">
      <InputGroup leftIcon="search" placeholder={placeholder} value={q} onChange={(e) => setQ(e.target.value)} />
      {results.length > 0 && (
        <div className="admin-pick-results">
          {results.map((s) => (
            <div key={s.id} className="admin-pick-result" onClick={() => { onAdd(s); setQ(""); }}>
              <span className="sector-dot" style={{ background: roundColor(s) }} />
              <b>{s.name}</b>
              <span className="dim">{flag(s.countryCode)} {s.hqCity ?? s.country} · {s.latestRound?.stage ?? "No round"}{s.valuationUsdB != null ? ` · ${fmtUsdB(s.valuationUsdB)}` : ""}</span>
              <span className="spacer" />
              <Tag minimal icon="plus">Add</Tag>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function FundsAdmin({ store, published, startups, onPreview }: {
  store: AdminStore; published: FundView[]; startups: Startup[]; onPreview: (f: FundView) => void;
}) {
  const funds = store.funds;
  const [activeId, setActiveId] = useState<string | null>(funds[0]?.id ?? null);
  const active = funds.find((f) => f.id === activeId) ?? null;
  const byId = useMemo(() => new Map(startups.map((s) => [s.id, s])), [startups]);
  const countries = useMemo(() => [...new Set(startups.map((s) => s.country))].sort().map((c) => ({ key: c })), [startups]);

  const update = (patch: Partial<FundView>) => {
    if (!active) return;
    store.setFunds((list) => list.map((f) => (f.id === active.id ? { ...f, ...patch, updatedAt: new Date().toISOString() } : f)));
  };
  const updateFocus = (patch: Partial<FundFocus>) => active && update({ focus: { ...active.focus, ...patch } });
  const rename = (name: string) => {
    if (!active) return;
    // The id is the share-link slug: keep it stable once published.
    let id = active.id;
    if (!published.some((p) => p.id === active.id)) {
      id = slugify(name);
      let n = 2;
      while (funds.some((f) => f.id === id && f.id !== active.id)) id = `${slugify(name)}-${n++}`;
    }
    store.setFunds((list) => list.map((f) => (f.id === active.id ? { ...f, name, id, updatedAt: new Date().toISOString() } : f)));
    setActiveId(id);
  };
  const add = () => {
    let f = newFund();
    let n = 2;
    while (funds.some((x) => x.id === f.id)) f = { ...f, id: `fund-${n++}` };
    store.setFunds((l) => [...l, f]);
    setActiveId(f.id);
  };
  const remove = () => {
    if (!active || !confirm(`Delete the view for “${active.name}”? It disappears from the site when you publish.`)) return;
    const rest = funds.filter((f) => f.id !== active.id);
    store.setFunds(() => rest);
    setActiveId(rest[0]?.id ?? null);
  };
  const focusCount = useMemo(() => {
    if (!active) return 0;
    const f = active.focus;
    return startups.filter((s) => matchesKeywords(s, f.keywords) && (!f.countries.length || f.countries.includes(s.country))).length;
  }, [active, startups]);
  const portfolio = useMemo(() => (active ? portfolioOf(active, startups) : []), [active, startups]);
  const movePick = (i: number, d: number) => {
    if (!active) return;
    const picks = [...active.picks];
    const j = i + d;
    if (j < 0 || j >= picks.length) return;
    [picks[i], picks[j]] = [picks[j], picks[i]];
    update({ picks });
  };

  return (
    <div className="admin-section">
      <div className="admin-list">
        <div className="panel-header"><span>Fund views <span className="mono dim">({funds.length})</span></span>
          <Button small minimal icon="plus" text="New" onClick={add} />
        </div>
        {funds.map((f) => (
          <div key={f.id} className={`admin-item ${f.id === activeId ? "selected" : ""}`} onClick={() => setActiveId(f.id)}>
            <b>{f.name}</b>
            <span className="mono dim">{f.picks.length} picks{published.some((p) => p.id === f.id) ? "" : " · new"}</span>
          </div>
        ))}
        {!funds.length && <div className="dim admin-pad">No fund views yet.</div>}
      </div>

      <div className="admin-main">
        {!active ? (
          <NonIdealState icon="bookmark" title="Curate a view per fund"
            description="Each fund gets a focus (rounds, valuation, countries, signals, keywords), a thesis note and hand-picked companies with your notes. Visitors enter their fund's name on arrival."
            action={<Button intent="primary" icon="plus" text="Create a fund view" onClick={add} />} />
        ) : (
          <div className="admin-form">
            <div className="admin-form-head">
              <h2>{active.name}</h2>
              <div className="admin-row">
                <Tooltip content={shareLink(active.id)}>
                  <Button small icon="link" text="Copy share link" onClick={() => navigator.clipboard.writeText(shareLink(active.id))} />
                </Tooltip>
                <Button small icon="eye-open" text="Preview as this fund" onClick={() => onPreview(active)} />
                <Button small minimal intent="danger" icon="trash" onClick={remove} />
              </div>
            </div>
            <div className="admin-cols">
              <FormGroup label="Fund name" helperText="What visitors type to open this view">
                <InputGroup value={active.name} onChange={(e) => rename(e.target.value)} />
              </FormGroup>
              <FormGroup label="Tagline">
                <InputGroup value={active.tagline} placeholder="Seed–Series A · climate & industrial tech" onChange={(e) => update({ tagline: e.target.value })} />
              </FormGroup>
            </div>
            <FormGroup label="Also known as" helperText={`Also accepted at sign-in, and used to match portfolio and news. Portfolio found: ${portfolio.length}${portfolio.length ? ` (${portfolio.slice(0, 4).map((s) => s.name).join(", ")}${portfolio.length > 4 ? "…" : ""})` : ""}`}>
              <ListInput value={active.aliases} placeholder="e.g. Index, Index Ventures" onChange={(aliases) => update({ aliases })} />
            </FormGroup>
            <FormGroup label="Note to the fund / thesis" helperText="Shown at the top of their view">
              <TextArea fill autoResize value={active.thesis} placeholder="What we're seeing in your space this quarter…" onChange={(e) => update({ thesis: e.target.value })} />
            </FormGroup>

            <div className="panel-header"><span>Focus — applied as filters when they open the map</span><span className="mono dim">≈{focusCount} companies by country + keywords</span></div>
            <FormGroup label="Latest round"><Chips options={ROUND_BUCKETS} color value={active.focus.rounds} onChange={(rounds) => updateFocus({ rounds })} /></FormGroup>
            <FormGroup label="Valuation"><Chips options={VALUATION_BUCKETS} value={active.focus.valuations} onChange={(valuations) => updateFocus({ valuations })} /></FormGroup>
            <FormGroup label="Countries"><Chips options={countries} value={active.focus.countries} onChange={(c) => updateFocus({ countries: c })} /></FormGroup>
            <FormGroup label="Has signal">
              <Chips options={SIGNAL_CATEGORIES.map((c) => ({ key: c.key, label: c.label, color: c.color }))} color
                value={active.focus.signalCategories} onChange={(v) => updateFocus({ signalCategories: v as SignalCategory[] })} />
            </FormGroup>
            <FormGroup label="Keywords" helperText="Comma-separated; matched against name, industry, tags and description (any match)">
              <ListInput value={active.focus.keywords} placeholder="fintech, payments, banking" onChange={(keywords) => updateFocus({ keywords })} />
            </FormGroup>

            <div className="panel-header"><span>Curated list <span className="mono dim">({active.picks.length})</span></span></div>
            <CompanyPicker startups={startups} exclude={active.picks.map((p) => p.startupId)}
              onAdd={(s) => update({ picks: [...active.picks, { startupId: s.id, note: "" }] })} />
            {active.picks.map((p, i) => {
              const s = byId.get(p.startupId);
              return (
                <div key={p.startupId} className="admin-pick">
                  <div className="admin-pick-head">
                    <span className="sector-dot" style={{ background: s ? roundColor(s) : "#5F6B7C" }} />
                    <b>{s?.name ?? `${p.startupId} (no longer in dataset)`}</b>
                    {s && <span className="dim">{flag(s.countryCode)} {s.hqCity ?? s.country} · {s.latestRound?.stage ?? "No round"}</span>}
                    <span className="spacer" />
                    <Button small minimal icon="arrow-up" disabled={i === 0} onClick={() => movePick(i, -1)} />
                    <Button small minimal icon="arrow-down" disabled={i === active.picks.length - 1} onClick={() => movePick(i, 1)} />
                    <Button small minimal icon="cross" onClick={() => update({ picks: active.picks.filter((x) => x !== p) })} />
                  </div>
                  <TextArea fill autoResize small value={p.note} placeholder="Why this one, for this fund…"
                    onChange={(e) => update({ picks: active.picks.map((x) => (x === p ? { ...x, note: e.target.value } : x)) })} />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
