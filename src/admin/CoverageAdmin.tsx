import { useMemo } from "react";
import { InputGroup, Switch, Tag } from "@blueprintjs/core";
import type { Startup } from "../types";
import { flag } from "../format";
import { COVERAGE_COLOR, COVERAGE_HELP, type CountryCoverage } from "../coverage";
import type { AdminStore } from "./store";

/** One row per country: toggle "actively covered" vs "scraped", with a short public note. */
export default function CoverageAdmin({ store, startups }: { store: AdminStore; startups: Startup[] }) {
  const rows = useMemo(() => {
    const m = new Map<string, { iso: string; name: string; n: number }>();
    for (const s of startups) {
      const r = m.get(s.countryCode) ?? { iso: s.countryCode, name: s.country, n: 0 };
      r.n++;
      m.set(s.countryCode, r);
    }
    return [...m.values()].sort((a, b) => b.n - a.n);
  }, [startups]);
  const cov = store.coverage.countries;
  const active = rows.filter((r) => cov[r.iso]?.status === "active");

  const set = (iso: string, patch: Partial<CountryCoverage>) =>
    store.setCoverage((c) => {
      const cur: CountryCoverage = c.countries[iso] ?? { status: "scraped", note: "", since: null };
      const next = { ...cur, ...patch };
      const countries = { ...c.countries };
      // Keep the file small: a plain "scraped" country with no note needs no entry.
      if (next.status === "scraped" && !next.note) delete countries[iso]; else countries[iso] = next;
      return { ...c, countries };
    });

  return (
    <div className="admin-section">
      <div className="admin-main">
        <div className="admin-form">
          <div className="admin-form-head">
            <h2>Country coverage</h2>
            <span className="mono dim">{active.length} actively covered · {rows.length - active.length} scraped</span>
          </div>
          <div className="dim admin-hint">
            <b style={{ color: COVERAGE_COLOR }}>Actively covered</b>: {COVERAGE_HELP.active} It is highlighted on the map, in the country filter and on profiles.
            {" "}<b>Scraped</b>: {COVERAGE_HELP.scraped}
          </div>
          <div className="coverage-table">
            <div className="coverage-row head mono">
              <span>Country</span><span>Companies</span><span>Actively covered</span><span>Since</span><span>Public note</span>
            </div>
            {rows.map((r) => {
              const c = cov[r.iso];
              const on = c?.status === "active";
              return (
                <div key={r.iso} className={`coverage-row ${on ? "on" : ""}`}>
                  <span>{flag(r.iso)} {r.name}</span>
                  <span className="mono dim">{r.n}</span>
                  <span>
                    <Switch checked={on} innerLabel="Scraped" innerLabelChecked="Active" className="coverage-switch"
                      onChange={(e) => set(r.iso, { status: e.currentTarget.checked ? "active" : "scraped", since: e.currentTarget.checked ? (c?.since ?? new Date().toISOString().slice(0, 7)) : c?.since ?? null })} />
                  </span>
                  <span>{on ? <InputGroup small value={c?.since ?? ""} placeholder="2026-12" onChange={(e) => set(r.iso, { since: e.target.value || null })} /> : <span className="dim">—</span>}</span>
                  <span>
                    <InputGroup small value={c?.note ?? ""} placeholder={on ? "e.g. Dedicated scraper + AI analysis" : "Optional"}
                      onChange={(e) => set(r.iso, { note: e.target.value })} />
                  </span>
                </div>
              );
            })}
          </div>
          {active.length > 0 && (
            <div className="admin-hint">Highlighted on the map: {active.map((r) => <Tag key={r.iso} minimal className="coverage-tag">{flag(r.iso)} {r.name}</Tag>)}</div>
          )}
        </div>
      </div>
    </div>
  );
}
