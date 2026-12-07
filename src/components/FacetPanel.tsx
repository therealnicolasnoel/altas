import { useMemo, useState } from "react";
import type { Startup } from "../types";
import { ALL_SECTORS, sectorOf, type SectorKey } from "../sectors";
import { flag, fmtUsdB } from "../format";

interface Props {
  all: Startup[];
  filtered: Startup[];
  sectors: Set<SectorKey>;
  countries: Set<string>;
  onToggleSector: (k: SectorKey) => void;
  onToggleCountry: (c: string) => void;
}

export default function FacetPanel({ all, filtered, sectors, countries, onToggleSector, onToggleCountry }: Props) {
  const [showAllCountries, setShowAllCountries] = useState(false);

  const sectorCounts = useMemo(() => {
    const m = new Map<SectorKey, number>();
    for (const s of all) m.set(sectorOf(s.industry).key, (m.get(sectorOf(s.industry).key) ?? 0) + 1);
    return m;
  }, [all]);

  const countryCounts = useMemo(() => {
    const m = new Map<string, { n: number; iso: string; v: number }>();
    for (const s of all) {
      const c = m.get(s.country) ?? { n: 0, iso: s.countryCode, v: 0 };
      c.n++; c.v += s.valuationUsdB ?? 0;
      m.set(s.country, c);
    }
    return [...m.entries()].sort((a, b) => b[1].n - a[1].n);
  }, [all]);

  const total = filtered.reduce((a, s) => a + (s.valuationUsdB ?? 0), 0);
  const vals = filtered.map((s) => s.valuationUsdB ?? 0).sort((a, b) => a - b);
  const median = vals.length ? vals[Math.floor(vals.length / 2)] : null;
  const maxSector = Math.max(1, ...sectorCounts.values());
  const maxCountry = Math.max(1, ...countryCounts.map(([, c]) => c.n));

  return (
    <div className="facets">
      <div className="kpis">
        <div className="kpi"><label>Companies</label><b className="mono">{filtered.length}</b></div>
        <div className="kpi"><label>Agg. value</label><b className="mono">{fmtUsdB(total)}</b></div>
        <div className="kpi"><label>Median</label><b className="mono">{fmtUsdB(median)}</b></div>
        <div className="kpi"><label>Countries</label><b className="mono">{new Set(filtered.map((s) => s.country)).size}</b></div>
      </div>

      <div className="panel-header"><span>Sector</span></div>
      {ALL_SECTORS.filter((s) => sectorCounts.get(s.key)).map((s) => {
        const n = sectorCounts.get(s.key) ?? 0;
        const on = sectors.has(s.key);
        return (
          <div key={s.key} className={`facet-row ${on ? "on" : ""} ${sectors.size && !on ? "off" : ""}`} onClick={() => onToggleSector(s.key)}>
            <span className="facet-label"><i style={{ background: s.color }} />{s.key}</span>
            <span className="facet-bar"><span style={{ width: `${(n / maxSector) * 100}%`, background: s.color }} /></span>
            <span className="mono facet-n">{n}</span>
          </div>
        );
      })}

      <div className="panel-header"><span>Country</span></div>
      {(showAllCountries ? countryCounts : countryCounts.slice(0, 8)).map(([c, { n, iso }]) => {
        const on = countries.has(c);
        return (
          <div key={c} className={`facet-row ${on ? "on" : ""} ${countries.size && !on ? "off" : ""}`} onClick={() => onToggleCountry(c)}>
            <span className="facet-label">{flag(iso)} {c}</span>
            <span className="facet-bar"><span style={{ width: `${(n / maxCountry) * 100}%` }} /></span>
            <span className="mono facet-n">{n}</span>
          </div>
        );
      })}
      {countryCounts.length > 8 && (
        <a className="facet-more" onClick={() => setShowAllCountries((v) => !v)}>
          {showAllCountries ? "Show fewer" : `Show all ${countryCounts.length}`}
        </a>
      )}
    </div>
  );
}
