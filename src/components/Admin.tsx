import { useEffect, useMemo, useState } from "react";
import { Button, Callout, FormGroup, InputGroup, Intent, NonIdealState, Tag, TextArea, Tooltip } from "@blueprintjs/core";
import type { SignalCategory, Startup } from "../types";
import { ROUND_BUCKETS, VALUATION_BUCKETS, roundColor } from "../buckets";
import { SIGNAL_CATEGORIES } from "../signals";
import { flag, fmtUsdB } from "../format";
import {
  FUNDS_PATH, loadDrafts, loadGitHub, matchesKeywords, newFund, portfolioOf, publishFunds, saveDrafts, saveGitHub, shareLink, slugify,
  type FundFocus, type FundView, type GitHubTarget,
} from "../funds";

interface Props {
  startups: Startup[];
  published: FundView[];
  onPreview: (f: FundView) => void;
  onExit: () => void;
}

const toggleIn = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
const csv = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

function Chips<T extends string>({ options, value, onChange, color }: {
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

/** Text field that keeps its own string so typing commas/spaces isn't fought by re-formatting. */
function ListInput({ value, onChange, placeholder }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  const [text, setText] = useState(value.join(", "));
  useEffect(() => { if (csv(text).join("|") !== value.join("|")) setText(value.join(", ")); }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return <InputGroup value={text} placeholder={placeholder} onChange={(e) => { setText(e.target.value); onChange(csv(e.target.value)); }} />;
}

export default function Admin({ startups, published, onPreview, onExit }: Props) {
  const [funds, setFunds] = useState<FundView[]>(() => loadDrafts() ?? published);
  const [activeId, setActiveId] = useState<string | null>(() => (loadDrafts() ?? published)[0]?.id ?? null);
  const [gh, setGh] = useState<GitHubTarget>(loadGitHub);
  const [showSettings, setShowSettings] = useState(() => !loadGitHub().token);
  const [status, setStatus] = useState<{ intent: Intent; text: string; link?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [pickQuery, setPickQuery] = useState("");

  useEffect(() => saveDrafts(funds), [funds]);
  const dirty = JSON.stringify(funds) !== JSON.stringify(published);
  const active = funds.find((f) => f.id === activeId) ?? null;
  const byId = useMemo(() => new Map(startups.map((s) => [s.id, s])), [startups]);
  const countries = useMemo(() => [...new Set(startups.map((s) => s.country))].sort().map((c) => ({ key: c })), [startups]);

  const update = (patch: Partial<FundView>) => {
    if (!active) return;
    setFunds((list) => list.map((f) => (f.id === active.id ? { ...f, ...patch, updatedAt: new Date().toISOString() } : f)));
  };
  const updateFocus = (patch: Partial<FundFocus>) => active && update({ focus: { ...active.focus, ...patch } });
  const rename = (name: string) => {
    if (!active) return;
    // The id doubles as the share-link slug: keep it stable once published.
    const wasPublished = published.some((p) => p.id === active.id);
    let id = active.id;
    if (!wasPublished) {
      id = slugify(name);
      let n = 2;
      while (funds.some((f) => f.id === id && f !== active)) id = `${slugify(name)}-${n++}`;
    }
    setFunds((list) => list.map((f) => (f === active ? { ...f, name, id, updatedAt: new Date().toISOString() } : f)));
    setActiveId(id);
  };
  const add = () => {
    let f = newFund();
    let n = 2;
    while (funds.some((x) => x.id === f.id)) f = { ...f, id: `fund-${n++}` };
    setFunds((l) => [...l, f]);
    setActiveId(f.id);
  };
  const remove = () => {
    if (!active || !confirm(`Delete the view for “${active.name}”? It disappears from the site when you publish.`)) return;
    const rest = funds.filter((f) => f !== active);
    setFunds(rest);
    setActiveId(rest[0]?.id ?? null);
  };
  const discard = () => {
    if (!confirm("Discard all unpublished changes?")) return;
    setFunds(published);
    setActiveId(published[0]?.id ?? null);
  };
  const file = () => ({ updatedAt: new Date().toISOString(), funds });
  const download = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(file(), null, 2) + "\n"], { type: "application/json" }));
    a.download = "funds.json";
    a.click();
  };
  const publish = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const link = await publishFunds(file(), gh);
      setStatus({ intent: "success", text: "Published. GitHub Pages redeploys in about 2 minutes.", link });
    } catch (e) {
      setStatus({ intent: "danger", text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const pickResults = useMemo(() => {
    const q = pickQuery.trim().toLowerCase();
    if (!q || !active) return [];
    const taken = new Set(active.picks.map((p) => p.startupId));
    return startups.filter((s) => !taken.has(s.id) && (s.name.toLowerCase().includes(q) || (s.industry ?? "").toLowerCase().includes(q))).slice(0, 8);
  }, [pickQuery, startups, active]);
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
    <div className="admin">
      <div className="admin-side">
        <div className="panel-header"><span>Fund views <span className="mono dim">({funds.length})</span></span>
          <Button small minimal icon="plus" text="New" onClick={add} />
        </div>
        <div className="admin-funds">
          {funds.map((f) => (
            <div key={f.id} className={`admin-fund ${f.id === activeId ? "selected" : ""}`} onClick={() => setActiveId(f.id)}>
              <b>{f.name}</b>
              <span className="mono dim">{f.picks.length} picks{published.some((p) => p.id === f.id) ? "" : " · new"}</span>
            </div>
          ))}
          {!funds.length && <div className="dim admin-pad">No fund views yet — create one.</div>}
        </div>
        <div className="admin-publish">
          <div className={`mono admin-state ${dirty ? "dirty" : ""}`}>{dirty ? "● Unpublished changes" : "✓ In sync with the live site"}</div>
          <Button fill intent="primary" icon="cloud-upload" text="Publish to site" loading={busy} disabled={!dirty} onClick={publish} />
          <div className="admin-row">
            <Button small minimal icon="download" text="Download JSON" onClick={download} />
            <Button small minimal icon="undo" text="Discard" disabled={!dirty} onClick={discard} />
          </div>
          {status && (
            <Callout intent={status.intent} compact className="admin-status">
              {status.text} {status.link && <a href={status.link} target="_blank" rel="noreferrer">View commit</a>}
            </Callout>
          )}
          <Button small minimal icon="cog" text={showSettings ? "Hide publishing settings" : "Publishing settings"} onClick={() => setShowSettings((v) => !v)} />
          {showSettings && (
            <div className="admin-settings">
              <FormGroup label="Repository" helperText="owner/name">
                <InputGroup small value={gh.repo} onChange={(e) => { const n = { ...gh, repo: e.target.value.trim() }; setGh(n); saveGitHub(n); }} />
              </FormGroup>
              <FormGroup label="Branch">
                <InputGroup small value={gh.branch} onChange={(e) => { const n = { ...gh, branch: e.target.value.trim() }; setGh(n); saveGitHub(n); }} />
              </FormGroup>
              <FormGroup label="GitHub token" helperText={<>Fine-grained token with <b>Contents: read &amp; write</b> on this repo only. Stored in this browser; never sent anywhere but api.github.com.</>}>
                <InputGroup small type="password" value={gh.token} onChange={(e) => { const n = { ...gh, token: e.target.value.trim() }; setGh(n); saveGitHub(n); }} />
              </FormGroup>
              <div className="dim admin-hint">Publishing commits <span className="mono">{FUNDS_PATH}</span>. Note: that file is public, so any visitor could read every fund's curation.</div>
            </div>
          )}
        </div>
        <Button minimal icon="arrow-left" text="Exit admin" className="admin-exit" onClick={onExit} />
      </div>

      <div className="admin-main">
        {!active ? (
          <NonIdealState icon="bookmark" title="Curate a view per fund"
            description="Each fund gets a focus (rounds, valuation, countries, signals, keywords), a thesis note, and hand-picked companies with your notes. Visitors pick their fund on arrival."
            action={<Button intent="primary" icon="plus" text="Create the first fund view" onClick={add} />} />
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
              <FormGroup label="Fund name">
                <InputGroup value={active.name} onChange={(e) => rename(e.target.value)} />
              </FormGroup>
              <FormGroup label="Tagline" helperText="Shown under the name in the picker">
                <InputGroup value={active.tagline} placeholder="Seed–Series A · climate & industrial tech" onChange={(e) => update({ tagline: e.target.value })} />
              </FormGroup>
            </div>
            <FormGroup label="Also known as" helperText={`Names used in round and news data, for matching portfolio and news. Portfolio found: ${portfolio.length}${portfolio.length ? ` (${portfolio.slice(0, 4).map((s) => s.name).join(", ")}${portfolio.length > 4 ? "…" : ""})` : ""}`}>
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

            <div className="panel-header"><span>Hand-picked companies <span className="mono dim">({active.picks.length})</span></span></div>
            <div className="admin-pick-search">
              <InputGroup leftIcon="search" placeholder="Search a company to add…" value={pickQuery} onChange={(e) => setPickQuery(e.target.value)} />
              {pickResults.length > 0 && (
                <div className="admin-pick-results">
                  {pickResults.map((s) => (
                    <div key={s.id} className="admin-pick-result" onClick={() => { update({ picks: [...active.picks, { startupId: s.id, note: "" }] }); setPickQuery(""); }}>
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
