import { useMemo, useState } from "react";
import { Button, Icon, InputGroup, Tag } from "@blueprintjs/core";
import type { Signal, Startup } from "../types";
import type { Industry } from "../industries";
import { flag, fmtUsdB } from "../format";

interface Props {
  industries: Industry[];
  generatedAt: string | null;
  startupsById: Map<string, Startup>;
  signalsById: Map<string, Signal>;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onOpenStartup: (id: string) => void;
  onOpenSignal: (id: string) => void;
  onShowOnMap: (id: string) => void;
}

const CAT_COLOR: Record<string, string> = { funding: "#72CA9B", patent: "#F5498B", grant: "#D1F26D", research: "#68C1EE", "pre-inception": "#2EE6D6", contract: "#FBB360", news: "#8F99A8" };
const CAT_LABEL: Record<string, string> = { funding: "Funding", patent: "Patents", grant: "Grants", research: "Research", "pre-inception": "Pre-inception", contract: "Contracts", news: "News" };

/** Stacked bars of signals per quarter. */
function QuarterChart({ data }: { data: Industry["signalsByQuarter"] }) {
  const cats = Object.keys(CAT_COLOR);
  const max = Math.max(1, ...data.map((d) => cats.reduce((a, c) => a + (d[c as keyof typeof d] as number ?? 0), 0)));
  const W = 560, H = 120, bw = W / data.length - 6;
  return (
    <svg viewBox={`0 0 ${W} ${H + 16}`} className="ind-chart">
      {data.map((d, i) => {
        let y = H;
        return (
          <g key={d.q}>
            {cats.map((c) => {
              const v = (d[c as keyof typeof d] as number) ?? 0;
              const h = (v / max) * (H - 4);
              y -= h;
              return v ? <rect key={c} x={i * (bw + 6)} y={y} width={bw} height={h} fill={CAT_COLOR[c]}><title>{`${d.q} · ${CAT_LABEL[c]}: ${v}`}</title></rect> : null;
            })}
            {i % 2 === 0 && <text x={i * (bw + 6) + bw / 2} y={H + 12} textAnchor="middle">{d.q.replace("-", " ")}</text>}
          </g>
        );
      })}
    </svg>
  );
}

function FundingChart({ data }: { data: Industry["fundingByYear"] }) {
  const max = Math.max(1, ...data.map((d) => d.rounds));
  return (
    <div className="ind-funding">
      {data.map((d) => (
        <div key={d.year} className="ind-fy" title={`${d.rounds} rounds${d.usdM ? `, $${d.usdM.toLocaleString("en-US")}M disclosed` : ""}`}>
          <span className="mono dim">{d.year}</span>
          <div className="ind-fbar"><i style={{ width: `${(d.rounds / max) * 100}%` }} /></div>
          <span className="mono">{d.rounds}</span>
          <span className="mono dim">{d.usdM ? `$${d.usdM >= 1000 ? `${(d.usdM / 1000).toFixed(1)}B` : `${d.usdM}M`}` : ""}</span>
        </div>
      ))}
    </div>
  );
}

export default function IndustriesView({ industries, generatedAt, startupsById, signalsById, selectedId, onSelect, onOpenStartup, onOpenSignal, onShowOnMap }: Props) {
  const [q, setQ] = useState("");
  const [sigTab, setSigTab] = useState<"funding" | "patent" | "grant" | "news" | "contract">("funding");
  const ind = industries.find((i) => i.id === selectedId) ?? industries[0];
  const list = industries.filter((i) => !q || i.name.toLowerCase().includes(q.toLowerCase()));
  const sigs = useMemo(() => (ind?.signalIds[sigTab] ?? []).map((id) => signalsById.get(id)).filter((g): g is Signal => !!g), [ind, sigTab, signalsById]);
  if (!ind) return <div className="memos-view"><div className="dim" style={{ padding: 24 }}>No industry report yet. Run <span className="mono">npm run industries</span>.</div></div>;

  return (
    <div className="memos-view industries-view">
      <div className="feed-filters memos-list">
        <div className="feed-pad"><InputGroup small leftIcon="search" placeholder="Filter industries" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        {list.map((i) => (
          <div key={i.id} className={`admin-item ${ind.id === i.id ? "selected" : ""}`} onClick={() => onSelect(i.id)}>
            <b>{i.name}</b>
            <span className="mono dim">{i.companyCount.toLocaleString("en-US")} cos · <span className={i.momentum.changePct >= 0 ? "up" : "down"}>{i.momentum.changePct >= 0 ? "▲" : "▼"} {Math.abs(i.momentum.changePct)}%</span> signals y/y</span>
          </div>
        ))}
      </div>
      <div className="memos-reader">
        <article className="memo-article ind-article">
          <div className="kicker mono"><Icon icon="chart" size={11} /> INDUSTRY REPORT{generatedAt ? ` · ${generatedAt.slice(0, 10)}` : ""}</div>
          <h1>{ind.name}</h1>
          <div className="inv-actions">
            <Button small intent="primary" icon="map" text={`Show ${ind.companyCount.toLocaleString("en-US")} companies on map`} onClick={() => onShowOnMap(ind.id)} />
            {ind.countries.map((c) => <Tag key={c.iso} minimal>{flag(c.iso)} {c.iso} {c.n}</Tag>)}
          </div>

          <ul className="ind-takeaways">{ind.takeaways.map((t, i) => <li key={i}>{t}</li>)}</ul>

          {ind.emerging.length > 0 && <>
            <div className="panel-header"><span>Rising themes <span className="dim">(share of signals, last 12 months vs before)</span></span></div>
            <div className="chips">{ind.emerging.map((e) => <Tag key={e.term} minimal intent="warning" title={`${e.recent} signals in the last 12 months, ${e.before} before`}>{e.term} <span className="dim">×{e.lift.toFixed(1)}</span></Tag>)}</div>
          </>}

          <div className="ind-grid">
            <div>
              <div className="panel-header"><span>Signals per quarter</span></div>
              <QuarterChart data={ind.signalsByQuarter} />
              <div className="ind-legend mono">{Object.entries(CAT_LABEL).map(([k, l]) => <span key={k}><i style={{ background: CAT_COLOR[k] }} />{l}</span>)}</div>
            </div>
            <div>
              <div className="panel-header"><span>Funding rounds per year <span className="dim">(companies in database)</span></span></div>
              <FundingChart data={ind.fundingByYear} />
            </div>
          </div>

          <div className="panel-header"><span>Most active companies <span className="dim">(recent signals, rounds and scale)</span></span></div>
          <table className="props inv-portfolio"><tbody>
            {ind.topCompanies.map((c) => {
              const s = startupsById.get(c.id);
              if (!s) return null;
              return (
                <tr key={c.id} className="clickable" onClick={() => onOpenStartup(c.id)}>
                  <th>{s.name}</th>
                  <td className="dim">{flag(s.countryCode)} {s.hqCity ?? s.country}</td>
                  <td className="dim">{s.latestRound ? `${s.latestRound.stage} ${s.latestRound.date ?? ""}` : "—"}</td>
                  <td className="dim">{s.valuationUsdB ? fmtUsdB(s.valuationUsdB) : ""}</td>
                  <td className="mono dim">{c.recentSignals ? `${c.recentSignals} signals` : ""}</td>
                </tr>
              );
            })}
          </tbody></table>

          <div className="panel-header"><span>Recent funding rounds</span></div>
          <table className="props inv-portfolio"><tbody>
            {ind.recentRounds.slice(0, 12).map((r, i) => {
              const s = startupsById.get(r.startupId);
              return (
                <tr key={i} className="clickable" onClick={() => onOpenStartup(r.startupId)}>
                  <td className="mono dim">{r.date}</td><th>{s?.name ?? r.startupId}</th><td>{r.stage}</td><td className="mono">{r.amountText ?? ""}</td>
                  <td className="dim">{r.leadInvestors.slice(0, 2).join(", ")}</td>
                </tr>
              );
            })}
          </tbody></table>

          <div className="panel-header ind-tabs">
            {(["funding", "patent", "grant", "contract", "news"] as const).map((t) => (
              <Button key={t} small minimal active={sigTab === t} text={`${t === "grant" ? "Grants & research" : CAT_LABEL[t]} (${ind.signalIds[t].length})`} onClick={() => setSigTab(t)} />
            ))}
          </div>
          {sigs.map((g) => (
            <div key={g.id} className="ind-sig" onClick={() => onOpenSignal(g.id)}>
              <span className="mono dim">{g.date}</span>
              <i style={{ background: CAT_COLOR[g.category] }} />
              <span className="ind-sig-title">{g.title}</span>
              {g.startupIds.slice(0, 2).map((id) => startupsById.get(id) && <Tag key={id} minimal interactive intent="primary" icon="office" onClick={(e) => { e.stopPropagation(); onOpenStartup(id); }}>{startupsById.get(id)!.name}</Tag>)}
            </div>
          ))}
          {!sigs.length && <div className="dim small">No signals of this type.</div>}

          <div className="panel-header"><span>In the news <span className="dim">(Google News, last 60 days · “{ind.newsQuery}”)</span></span></div>
          {ind.news.map((n, i) => (
            <a key={i} className="ind-news" href={n.url} target="_blank" rel="noreferrer">
              <span className="mono dim">{n.date}</span> {n.title.replace(new RegExp(` - ${n.source.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`), "")} <span className="dim">· {n.source}</span>
            </a>
          ))}
          {!ind.news.length && <div className="dim small">{ind.newsError ? `Headlines unavailable (${ind.newsError}).` : "No recent headlines."}</div>}
          <p className="dim small ind-method">Companies are grouped by keywords in their industry, tags and description (a company can sit in several industries). Signals are linked through their companies, or by keywords when no company is attached. Trends and takeaways are computed from the scraped data.</p>
        </article>
      </div>
    </div>
  );
}
