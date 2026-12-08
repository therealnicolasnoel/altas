import { Checkbox, HTMLSelect, Icon, Switch, Tooltip } from "@blueprintjs/core";
import { flag } from "../format";
import { TREND_LENSES, lensOf, type HeatResult } from "../heatmap";

interface Props {
  open: boolean;
  onOpen: (v: boolean) => void;
  lens: string | null; // null = heatmap off
  onLens: (k: string | null) => void;
  lastLens: string;
  scope: { iso: string; name: string }[]; // actively covered countries
  includeCandidates: boolean;
  onIncludeCandidates: (v: boolean) => void;
  result: HeatResult | null;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const signed = (x: number) => `${x > 0 ? "+" : ""}${Math.round(x * 100)}%`;

/** Left-panel section: pick a trend lens, read where it concentrates and how it moves. */
export default function HeatPanel(p: Props) {
  const lens = p.lens ? lensOf(p.lens) : null;
  const r = p.result;
  return (
    <div className="signal-layer-panel heat-panel">
      <div className="panel-header slp-toggle" onClick={() => p.onOpen(!p.open)}>
        <span><Icon icon={p.open ? "chevron-down" : "chevron-right"} size={12} /> Trend heatmap</span>
        <span className="mono dim">{lens ? lens.label : "off"}</span>
      </div>
      {p.open && (
        <div className="slp-body">
          {p.scope.length === 0 ? (
            <div className="dim heat-note">Heatmaps cover actively covered countries. Mark a country as active in Admin → Coverage.</div>
          ) : (
            <>
              <div className="slp-head">
                <Switch checked={p.lens != null} label="Show on map" onChange={(e) => p.onLens(e.currentTarget.checked ? p.lastLens : null)} />
                <span className="dim heat-scope">{p.scope.map((c) => `${flag(c.iso)} ${c.name}`).join(" · ")}</span>
              </div>
              <HTMLSelect fill minimal value={p.lens ?? p.lastLens} onChange={(e) => p.onLens(e.target.value)}
                options={TREND_LENSES.map((l) => ({ value: l.key, label: l.label }))} />
              {lens && <div className="dim heat-note">{lens.help}</div>}
              <Tooltip content="Register candidates are companies found only in the trade register. They widen coverage but include some non-startups." placement="right">
                <Checkbox checked={p.includeCandidates} label="Include register candidates" onChange={(e) => p.onIncludeCandidates(e.currentTarget.checked)} />
              </Tooltip>
              {lens && r && (
                <div className="heat-insights">
                  <div className="heat-ramp"><span>low</span><i /><span>high</span></div>
                  <div className="heat-kpi mono">
                    {r.companies} companies{lens.key !== "density" && lens.key !== "new" && !lens.sector ? ` · weight ${Math.round(r.total)}` : ""}
                  </div>
                  {r.trend && (r.trend.recent + r.trend.before > 0) && (
                    <div className={`heat-trend ${r.trend.recent >= r.trend.before ? "up" : "down"}`}>
                      <Icon icon={r.trend.recent >= r.trend.before ? "trending-up" : "trending-down"} size={12} />
                      {lens.key === "new"
                        ? <> {r.trend.recent} founded in the last 2 years vs {r.trend.before} in the 2 before</>
                        : <> {r.trend.recent} in the last 12 months vs {r.trend.before} in the 12 before</>}
                      {r.trend.before > 0 && <b> ({signed((r.trend.recent - r.trend.before) / r.trend.before)})</b>}
                    </div>
                  )}
                  {r.sectorShift && (
                    <div className={`heat-trend ${r.sectorShift.recentShare >= r.sectorShift.olderShare ? "up" : "down"}`}>
                      <Icon icon={r.sectorShift.recentShare >= r.sectorShift.olderShare ? "trending-up" : "trending-down"} size={12} />
                      {" "}{pct(r.sectorShift.recentShare)} of companies founded since {r.sectorShift.since} vs {pct(r.sectorShift.olderShare)} before
                    </div>
                  )}
                  <div className="heat-cities">
                    {r.cities.map((c) => (
                      <div key={c.city} className="heat-city">
                        <span>{c.city}</span>
                        <span className="heat-bar"><i style={{ width: `${Math.max(c.share / (r.cities[0]?.share || 1), 0.03) * 100}%` }} /></span>
                        <span className="mono dim">{pct(c.share)}</span>
                        {c.trend != null && <span className={`mono heat-delta ${c.trend >= 0 ? "up" : "down"}`}>{signed(c.trend)}</span>}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
