import { useMemo, useState } from "react";
import { Button, Callout, Checkbox, FormGroup, HTMLSelect, InputGroup, NonIdealState, Switch, Tag, TextArea } from "@blueprintjs/core";
import type { Round, Startup } from "../types";
import { roundColor } from "../buckets";
import { flag } from "../format";
import { applyPatch, isDataEdit, type CompanyPatch } from "../overrides";
import { slugify } from "../funds";
import { REGISTER_ROUND_SOURCES, registerOf } from "../registers";
import { ListInput } from "./FundsAdmin";
import type { AdminStore } from "./store";

type Field = keyof CompanyPatch;
const num = (s: string) => (s.trim() === "" ? null : Number.isFinite(+s) ? +s : undefined);

/** Text input that only commits parseable values (numbers) but lets you type freely. */
function NumInput({ value, onChange, placeholder }: { value: number | null | undefined; onChange: (v: number | null) => void; placeholder?: string }) {
  const [text, setText] = useState<string | null>(null);
  return (
    <InputGroup value={text ?? (value == null ? "" : String(value))} placeholder={placeholder}
      intent={text != null && num(text) === undefined ? "danger" : "none"}
      onChange={(e) => { setText(e.target.value); const v = num(e.target.value); if (v !== undefined) onChange(v); }}
      onBlur={() => setText(null)} />
  );
}

export default function CompaniesAdmin({ store, scraped, countries }: {
  store: AdminStore; scraped: Startup[]; countries: { name: string; iso: string }[];
}) {
  const patches = store.overrides.companies;
  const [q, setQ] = useState("");
  const [f, setF] = useState({ country: "", tier: "", status: "", quality: "", missing: "", source: "" });
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [activeId, setActiveId] = useState<string | null>(null);
  const [geoMsg, setGeoMsg] = useState<string | null>(null);
  const byId = useMemo(() => new Map(scraped.map((s) => [s.id, s])), [scraped]);

  // Every company the admin can touch: scraped ones + hand-added ones.
  const all = useMemo(() => {
    const added = Object.entries(patches).filter(([id, p]) => p.isNew && !byId.has(id)).map(([id, p]) => applyPatch(undefined, id, { ...p, hidden: false })!);
    return [...added, ...scraped];
  }, [scraped, patches, byId]);
  // Effective review state = scraped values with the draft patch on top.
  const tierOf = (c: Startup) => patches[c.id]?.tier ?? c.tier ?? "confirmed";
  const reviewedOf = (c: Startup) => patches[c.id]?.reviewed ?? c.reviewed ?? false;
  const sourceOf = (n: string) => n.split(" — ")[0].replace(/ \(.*\)$/, "");
  const sources = useMemo(() => [...new Set(all.flatMap((c) => c.sources.map((x) => sourceOf(x.name))))].filter((x) => x !== "Manual edit").sort(), [all]);
  const MISSING = ["HQ location", "Website", "Description", "Founded", "Industry", "Latest round", "Valuation", "Team size", "Founders"];
  const matches = useMemo(() => {
    const s = q.trim().toLowerCase();
    return all.filter((c) => {
      const p = patches[c.id];
      if (s && !(c.name.toLowerCase().includes(s) || c.id.includes(s) || (c.businessId ?? "").includes(s) || (c.legalName ?? "").toLowerCase().includes(s))) return false;
      if (f.country && c.countryCode !== f.country) return false;
      if (f.tier && tierOf(c) !== f.tier) return false;
      if (f.status === "unreviewed" && (reviewedOf(c) || p?.hidden)) return false;
      if (f.status === "reviewed" && !reviewedOf(c)) return false;
      if (f.status === "edited" && !(p && isDataEdit(p))) return false;
      if (f.status === "hidden" && !p?.hidden) return false;
      if (f.status === "visible" && p?.hidden) return false;
      if (f.status === "noid" && c.businessId) return false;
      if (f.status === "issues" && c.rounds.filter((r) => REGISTER_ROUND_SOURCES.has(r.source)).length < (c.countryCode === "FI" ? 2 : 1)) return false;
      if (f.quality && c.completeness.quality !== f.quality) return false;
      if (f.missing && !c.completeness.missing.includes(f.missing)) return false;
      if (f.source && !c.sources.some((x) => sourceOf(x.name) === f.source)) return false;
      return true;
    });
  }, [all, q, f, patches]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = useMemo(() => [...matches]
    .sort((a, b) => Number(Boolean(patches[b.id])) - Number(Boolean(patches[a.id])) || a.name.localeCompare(b.name))
    .slice(0, 300), [matches, patches]);
  const setFilter = (k: keyof typeof f, v: string) => { setF((x) => ({ ...x, [k]: v })); setPicked(new Set()); };
  const bulk = (fn: (p: CompanyPatch) => CompanyPatch) => {
    const ids = picked.size ? [...picked] : matches.map((c) => c.id);
    if (ids.length > 50 && !confirm(`Apply to ${ids.length} companies?`)) return;
    store.setOverrides((o) => {
      const companies = { ...o.companies };
      const now = new Date().toISOString();
      for (const id of ids) {
        const next = fn(companies[id] ?? {});
        // Drop patches that no longer say anything.
        if (Object.keys(next).filter((k) => k !== "editedAt" && (next as Record<string, unknown>)[k] !== undefined).length) companies[id] = { ...next, editedAt: now };
        else delete companies[id];
      }
      return { ...o, companies };
    });
    setPicked(new Set());
  };
  const togglePick = (id: string) => setPicked((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const scope = picked.size ? `${picked.size} selected` : `all ${matches.length} matching`;

  const patch = activeId ? patches[activeId] : undefined;
  const base = activeId ? byId.get(activeId) : undefined;
  const view = activeId ? applyPatch(base, activeId, { ...(patch ?? {}), hidden: false }) ?? base ?? null : null;

  const setPatch = (id: string, f: (p: CompanyPatch) => CompanyPatch | null) =>
    store.setOverrides((o) => {
      const next = f(o.companies[id] ?? {});
      const companies = { ...o.companies };
      if (next) companies[id] = { ...next, editedAt: new Date().toISOString() }; else delete companies[id];
      return { ...o, companies };
    });
  const set = <K extends Field>(k: K, v: CompanyPatch[K]) => activeId && setPatch(activeId, (p) => ({ ...p, [k]: v }));
  const edited = (k: Field) => patch != null && k in patch;
  const lbl = (text: string, k: Field) => <span>{text}{edited(k) && <span className="edited-dot" title="Edited — differs from scraped data"> ●</span>}</span>;

  const addCompany = () => {
    const name = prompt("Company name");
    if (!name) return;
    let id = slugify(name), n = 2;
    while (byId.has(id) || patches[id]) id = `${slugify(name)}-${n++}`;
    const c = countries[0];
    setPatch(id, () => ({ isNew: true, name, country: c?.name, countryCode: c?.iso }));
    setActiveId(id);
  };
  const geocode = async () => {
    if (!view?.hqCity) return;
    setGeoMsg("Locating…");
    try {
      const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name: view.hqCity, count: "10", language: "en" })}`).then((x) => x.json());
      const hit = (r.results ?? []).filter((x: { country_code: string }) => x.country_code === view.countryCode)
        .sort((a: { population?: number }, b: { population?: number }) => (b.population ?? 0) - (a.population ?? 0))[0];
      if (!hit) return setGeoMsg(`No “${view.hqCity}” found in ${view.country}.`);
      activeId && setPatch(activeId, (p) => ({ ...p, lat: +hit.latitude.toFixed(4), lon: +hit.longitude.toFixed(4) }));
      setGeoMsg(`Placed at ${hit.name}${hit.admin1 ? `, ${hit.admin1}` : ""}.`);
    } catch { setGeoMsg("Geocoding failed — enter coordinates by hand."); }
  };
  const rounds = patch?.rounds ?? [];
  const setRound = (i: number, r: Partial<Round>) => set("rounds", rounds.map((x, j) => (j === i ? { ...x, ...r } : x)));

  return (
    <div className="admin-section">
      <div className="admin-list">
        <div className="panel-header"><span>Companies <span className="mono dim">({Object.keys(patches).length} edited)</span></span>
          <Button small minimal icon="plus" text="New" onClick={addCompany} />
        </div>
        <div className="admin-pad-sm">
          <InputGroup small leftIcon="search" placeholder="Name, legal name or business ID…" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="admin-filters">
            <HTMLSelect minimal value={f.country} onChange={(e) => setFilter("country", e.target.value)}
              options={[{ value: "", label: "All countries" }, ...countries.map((c) => ({ value: c.iso, label: `${flag(c.iso)} ${c.name}` }))]} />
            <HTMLSelect minimal value={f.tier} onChange={(e) => setFilter("tier", e.target.value)}
              options={[{ value: "", label: "Confirmed + candidates" }, { value: "confirmed", label: "Confirmed" }, { value: "candidate", label: "Register candidates" }]} />
            <HTMLSelect minimal value={f.status} onChange={(e) => setFilter("status", e.target.value)}
              options={[{ value: "", label: "Any status" }, { value: "unreviewed", label: "Not reviewed" }, { value: "reviewed", label: "Reviewed" }, { value: "edited", label: "Data edited" }, { value: "hidden", label: "Hidden" }, { value: "visible", label: "Not hidden" }, { value: "issues", label: "Raised capital (register filings)" }, { value: "noid", label: "Not matched to a register" }]} />
            <HTMLSelect minimal value={f.quality} onChange={(e) => setFilter("quality", e.target.value)}
              options={[{ value: "", label: "Any quality" }, { value: "complete", label: "Complete" }, { value: "partial", label: "Partial" }, { value: "sparse", label: "Sparse" }]} />
            <HTMLSelect minimal value={f.missing} onChange={(e) => setFilter("missing", e.target.value)}
              options={[{ value: "", label: "Missing: any" }, ...MISSING.map((m) => ({ value: m, label: `Missing ${m.toLowerCase()}` }))]} />
            <HTMLSelect minimal value={f.source} onChange={(e) => setFilter("source", e.target.value)}
              options={[{ value: "", label: "Any source" }, ...sources.map((x) => ({ value: x, label: x }))]} />
          </div>
        </div>
        <div className="admin-bulk">
          <Checkbox checked={picked.size > 0 && picked.size === list.length} indeterminate={picked.size > 0 && picked.size < list.length}
            onChange={() => setPicked(picked.size ? new Set() : new Set(list.map((c) => c.id)))} />
          <span className="mono dim admin-bulk-label">{matches.length} match{matches.length === 1 ? "" : "es"}{list.length < matches.length ? ` (first ${list.length} listed)` : ""} · actions apply to {scope}</span>
          <Button small minimal icon="tick" title={`Mark ${scope} as reviewed`} onClick={() => bulk((p) => ({ ...p, reviewed: true }))} />
          <Button small minimal icon="endorsed" title={`Confirm ${scope} as startups`} onClick={() => bulk((p) => ({ ...p, tier: "confirmed", reviewed: true }))} />
          <Button small minimal icon="eye-off" title={`Hide ${scope}`} onClick={() => bulk((p) => ({ ...p, hidden: true, reviewed: true }))} />
          <Button small minimal icon="eye-open" title={`Unhide ${scope}`} onClick={() => bulk((p) => ({ ...p, hidden: undefined }))} />
          <Button small minimal icon="undo" title={`Clear review state of ${scope}`} onClick={() => bulk((p) => ({ ...p, reviewed: undefined, tier: undefined, hidden: undefined }))} />
        </div>
        <div className="admin-scroll">
          {list.map((c) => {
            const p = patches[c.id];
            return (
              <div key={c.id} className={`admin-item ${c.id === activeId ? "selected" : ""} ${p?.hidden ? "is-hidden" : ""}`} onClick={() => { setActiveId(c.id); setGeoMsg(null); }}>
                <b><span className="sector-dot" style={{ background: roundColor(c) }} /> {c.name}
                  {tierOf(c) === "candidate" && <span className="tier-chip candidate mono">CAND</span>}
                  {reviewedOf(c) && <span className="tier-chip reviewed mono">✓</span>}</b>
                <span className="mono dim">{flag(c.countryCode || "EU")} {c.hqCity ?? c.country}{p ? (p.isNew ? " · added" : p.hidden ? " · hidden" : isDataEdit(p) ? " · edited" : "") : ""}</span>
                <span className="admin-pick" onClick={(e) => e.stopPropagation()}><Checkbox checked={picked.has(c.id)} onChange={() => togglePick(c.id)} /></span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="admin-main">
        {!view || !activeId ? (
          <NonIdealState icon="office" title="Edit company data"
            description="Fix or complete any company — description, HQ, round, valuation, founders, investors — or add one the scrapers missed. Edits are stored separately and survive every re-scrape."
            action={<Button icon="plus" text="Add a company" onClick={addCompany} />} />
        ) : (
          <div className="admin-form" key={activeId}>
            <div className="admin-form-head">
              <h2>{view.name} {patch?.isNew && <Tag minimal intent="success">Added by hand</Tag>}</h2>
              <div className="admin-row">
                <Switch checked={Boolean(patch?.hidden)} label={patch?.isNew ? "Hide" : "Hide from map"} onChange={(e) => set("hidden", e.currentTarget.checked || undefined)} />
                {patch && <Button small minimal intent="danger" icon="undo" text={patch.isNew ? "Delete" : "Revert all edits"}
                  onClick={() => confirm(patch.isNew ? `Delete ${view.name}?` : `Revert all manual edits to ${view.name}?`) && setPatch(activeId, () => null)} />}
              </div>
            </div>
            <div className="admin-row">
              {view.businessId && <Tag minimal className="mono">{registerOf(view.countryCode)
                ? <a href={registerOf(view.countryCode)!.url(view.businessId)} target="_blank" rel="noreferrer">{registerOf(view.countryCode)!.label} {view.businessId}</a> : view.businessId}</Tag>}
              {view.legalName && <span className="dim">{view.legalName}</span>}
              <span className="spacer" />
              <Switch checked={tierOf(view) === "confirmed"} innerLabel="Candidate" innerLabelChecked="Confirmed startup"
                onChange={(e) => set("tier", e.currentTarget.checked ? (view.tier === "candidate" ? "confirmed" : undefined) : "candidate")} />
              <Switch checked={reviewedOf(view)} label="Reviewed" onChange={(e) => set("reviewed", e.currentTarget.checked || undefined)} />
            </div>
            {view.evidence && view.evidence.length > 0 && (
              <Callout compact icon="search-template" className="admin-evidence"><b>Why it was listed</b>
                <ul className="evidence-list">{view.evidence.map((e, i) => <li key={i}>{e}</li>)}</ul>
              </Callout>
            )}
            {!patch?.isNew && <div className="dim admin-hint">Fields marked ● are edited; everything else shows the scraped value. Clearing a field sets it empty.</div>}

            <div className="admin-cols">
              <FormGroup label={lbl("Name", "name")}><InputGroup value={view.name} onChange={(e) => set("name", e.target.value)} /></FormGroup>
              <FormGroup label={lbl("Website", "website")}><InputGroup value={view.website ?? ""} placeholder="https://…" onChange={(e) => set("website", e.target.value || null)} /></FormGroup>
            </div>
            <FormGroup label={lbl("Description", "summary")}>
              <TextArea fill autoResize value={view.summary ?? ""} onChange={(e) => set("summary", e.target.value || null)} />
            </FormGroup>
            <div className="admin-cols">
              <FormGroup label={lbl("Industry", "industry")}><InputGroup value={view.industry ?? ""} onChange={(e) => set("industry", e.target.value || null)} /></FormGroup>
              <FormGroup label={lbl("Tags", "tags")}><ListInput value={view.tags} onChange={(v) => set("tags", v)} /></FormGroup>
            </div>

            <div className="panel-header"><span>Location</span></div>
            <div className="admin-cols three">
              <FormGroup label={lbl("Country", "country")}>
                <HTMLSelect fill value={view.country} onChange={(e) => {
                  const c = countries.find((x) => x.name === e.target.value);
                  if (c && activeId) setPatch(activeId, (p) => ({ ...p, country: c.name, countryCode: c.iso }));
                }} options={countries.map((c) => ({ value: c.name, label: `${flag(c.iso)} ${c.name}` }))} />
              </FormGroup>
              <FormGroup label={lbl("HQ city", "hqCity")}>
                <InputGroup value={view.hqCity ?? ""} onChange={(e) => set("hqCity", e.target.value || null)}
                  rightElement={<Button minimal small icon="locate" title="Place on map from city" onClick={geocode} />} />
              </FormGroup>
              <FormGroup label={lbl("Lat, lon", "lat")}>
                <div className="admin-row nowrap">
                  <NumInput value={view.lat} onChange={(v) => v != null && set("lat", v)} />
                  <NumInput value={view.lon} onChange={(v) => v != null && set("lon", v)} />
                </div>
              </FormGroup>
            </div>
            {geoMsg && <div className="dim admin-hint">{geoMsg}</div>}

            <div className="panel-header"><span>Company</span></div>
            <div className="admin-cols three">
              <FormGroup label={lbl("Founded", "founded")}><NumInput value={view.founded} placeholder="2019" onChange={(v) => set("founded", v)} /></FormGroup>
              <FormGroup label={lbl("Team size", "employees")}><NumInput value={view.employees} placeholder="120" onChange={(v) => set("employees", v)} /></FormGroup>
              <FormGroup label={lbl("Founders", "founders")}><ListInput value={view.founders} onChange={(v) => set("founders", v)} /></FormGroup>
            </div>

            <div className="panel-header"><span>Funding</span></div>
            <div className="admin-cols three">
              <FormGroup label={lbl("Valuation ($B)", "valuationUsdB")}><NumInput value={view.valuationUsdB} placeholder="1.2" onChange={(v) => set("valuationUsdB", v)} /></FormGroup>
              <FormGroup label={lbl("Valuation date", "valuationDate")}><InputGroup value={view.valuationDate ?? ""} placeholder="2026-06" onChange={(e) => set("valuationDate", e.target.value || null)} /></FormGroup>
              <FormGroup label={lbl("Investors", "investors")}><ListInput value={view.investors.map((i) => i.name)} onChange={(v) => set("investors", v)} /></FormGroup>
            </div>
            <FormGroup label={lbl("Rounds added by hand", "rounds")} helperText="Merged with scraped rounds; the most recent one becomes the latest round.">
              {rounds.map((r, i) => (
                <div key={i} className="admin-round">
                  <InputGroup small value={r.stage} placeholder="Series A" onChange={(e) => setRound(i, { stage: e.target.value })} />
                  <InputGroup small value={r.date ?? ""} placeholder="2026-11" onChange={(e) => setRound(i, { date: e.target.value || null })} />
                  <InputGroup small value={r.amountText ?? ""} placeholder="€20M" onChange={(e) => setRound(i, { amountText: e.target.value || null })} />
                  <NumInput value={r.amountUsdM} placeholder="USD M" onChange={(v) => setRound(i, { amountUsdM: v })} />
                  <ListInput value={r.leadInvestors} placeholder="Lead investors" onChange={(v) => setRound(i, { leadInvestors: v })} />
                  <Button small minimal icon="cross" onClick={() => set("rounds", rounds.filter((_, j) => j !== i))} />
                </div>
              ))}
              <Button small icon="plus" text="Add round" onClick={() => set("rounds", [{ stage: "", date: new Date().toISOString().slice(0, 7), amountText: null, amountUsdM: null, leadInvestors: [], source: "Manual", evidence: "Entered by an admin." }, ...rounds])} />
            </FormGroup>
            {view.latestRound && (
              <Callout compact className="admin-status">Latest round shown on the map: <b>{view.latestRound.stage || "?"}</b> {view.latestRound.amountText ?? ""} {view.latestRound.date ?? ""} <span className="dim">({view.latestRound.source})</span></Callout>
            )}
            <div className="dim admin-hint">Profile quality after edits: <b>{view.completeness.quality}</b>{view.completeness.missing.length ? ` — missing ${view.completeness.missing.join(", ")}` : ""}.</div>
          </div>
        )}
      </div>
    </div>
  );
}
