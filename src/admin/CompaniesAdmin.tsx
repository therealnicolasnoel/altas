import { useMemo, useState } from "react";
import { Button, Callout, FormGroup, HTMLSelect, InputGroup, NonIdealState, Switch, Tag, TextArea } from "@blueprintjs/core";
import type { Round, Startup } from "../types";
import { roundColor } from "../buckets";
import { flag } from "../format";
import { applyPatch, type CompanyPatch } from "../overrides";
import { slugify } from "../funds";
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
  const [onlyEdited, setOnlyEdited] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [geoMsg, setGeoMsg] = useState<string | null>(null);
  const byId = useMemo(() => new Map(scraped.map((s) => [s.id, s])), [scraped]);

  // Every company the admin can touch: scraped ones + hand-added ones.
  const all = useMemo(() => {
    const added = Object.entries(patches).filter(([id, p]) => p.isNew && !byId.has(id)).map(([id, p]) => applyPatch(undefined, id, { ...p, hidden: false })!);
    return [...added, ...scraped];
  }, [scraped, patches, byId]);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return all.filter((c) => (!onlyEdited || patches[c.id]) && (!s || c.name.toLowerCase().includes(s) || c.id.includes(s)))
      .sort((a, b) => Number(Boolean(patches[b.id])) - Number(Boolean(patches[a.id])) || a.name.localeCompare(b.name))
      .slice(0, 200);
  }, [all, q, onlyEdited, patches]);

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
          <InputGroup small leftIcon="search" placeholder="Find a company…" value={q} onChange={(e) => setQ(e.target.value)} />
          <Switch checked={onlyEdited} label="Edited only" onChange={(e) => setOnlyEdited(e.currentTarget.checked)} className="admin-switch" />
        </div>
        <div className="admin-scroll">
          {list.map((c) => {
            const p = patches[c.id];
            return (
              <div key={c.id} className={`admin-item ${c.id === activeId ? "selected" : ""} ${p?.hidden ? "is-hidden" : ""}`} onClick={() => { setActiveId(c.id); setGeoMsg(null); }}>
                <b><span className="sector-dot" style={{ background: roundColor(c) }} /> {c.name}</b>
                <span className="mono dim">{flag(c.countryCode || "EU")} {c.hqCity ?? c.country}{p ? (p.isNew ? " · added" : p.hidden ? " · hidden" : " · edited") : ""}</span>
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
                <Switch checked={Boolean(patch?.hidden)} label={patch?.isNew ? "Hide" : "Hide from atlas"} onChange={(e) => set("hidden", e.currentTarget.checked || undefined)} />
                {patch && <Button small minimal intent="danger" icon="undo" text={patch.isNew ? "Delete" : "Revert all edits"}
                  onClick={() => confirm(patch.isNew ? `Delete ${view.name}?` : `Revert all manual edits to ${view.name}?`) && setPatch(activeId, () => null)} />}
              </div>
            </div>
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
