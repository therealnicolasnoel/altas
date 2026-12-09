import { useMemo, useState } from "react";
import { AnchorButton, Button, ButtonGroup, Checkbox, HTMLSelect, Icon, InputGroup, NonIdealState, Tag, Tooltip } from "@blueprintjs/core";
import type { Startup } from "../types";
import { FUND_STATUS_INTENT, type Investor, type PortfolioCompany } from "../investors";
import { flag } from "../format";
import NetworkGraph from "./NetworkGraph";
import { investorsByStartup } from "../investors";

interface Props {
  investors: Investor[];
  startupsById: Map<string, Startup>;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onOpenStartup: (id: string) => void;
  onShowPortfolio: (id: string) => void;
  scouted: Startup[]; // companies linked from memos
}

const GROUPS = ["All", "Finland", "Sweden", "Nordics", "Pan-European"];
const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };

function CompanyChip({ c, startupsById, onOpenStartup }: { c: { name: string; startupId: string | null }; startupsById: Map<string, Startup>; onOpenStartup: (id: string) => void }) {
  const s = c.startupId ? startupsById.get(c.startupId) : null;
  return s
    ? <Tag minimal interactive intent="primary" icon="office" onClick={() => onOpenStartup(s.id)}>{s.name}</Tag>
    : <Tag minimal className="dim">{c.name}</Tag>;
}

function PortfolioRow({ c, startupsById, onOpenStartup }: { c: PortfolioCompany; startupsById: Map<string, Startup>; onOpenStartup: (id: string) => void }) {
  const s = c.startupId ? startupsById.get(c.startupId) : null;
  return (
    <tr className={s ? "clickable" : ""} onClick={() => s && onOpenStartup(s.id)}>
      <th>
        {s ? <Icon icon="map-marker" size={10} className="inv-on-map" title="Has a profile on the map" /> : <span className="inv-off-map" />}
        {c.name}
        {c.status === "exited" && <Tag minimal className="inv-exit">Exited</Tag>}
      </th>
      <td className="dim">{c.country ? `${flag(c.country)} ${c.country}` : ""}</td>
      <td className="dim">{c.partner ?? ""}</td>
      <td className="dim">
        {c.via === "rounds" ? <Tooltip content="Not on the firm's portfolio page; named in this company's funding rounds"><span>round data</span></Tooltip>
          : c.website ? <a href={c.website} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>{host(c.website)}</a> : ""}
      </td>
    </tr>
  );
}

export default function InvestorsView({ investors, startupsById, selectedId, onSelect, onOpenStartup, onShowPortfolio, scouted }: Props) {
  const [q, setQ] = useState("");
  const [group, setGroup] = useState("All");
  const [pq, setPq] = useState("");
  const [mode, setMode] = useState<"profile" | "network">("profile");
  const [scope, setScope] = useState<"firm" | "all">("firm");
  const [showPartners, setShowPartners] = useState(true);
  const [showScouted, setShowScouted] = useState(false);
  const backedBy = useMemo(() => investorsByStartup(investors), [investors]);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return investors.filter((i) => (group === "All" || i.group === group) &&
      (!s || [i.name, i.hq, i.thesis, i.summary ?? "", ...i.sectors, ...i.partners.map((p) => p.name), ...i.portfolio.map((c) => c.name)].some((x) => x.toLowerCase().includes(s))));
  }, [investors, q, group]);
  const inv = investors.find((i) => i.id === selectedId) ?? list[0] ?? null;
  const portfolio = useMemo(() => {
    const s = pq.trim().toLowerCase();
    return (inv?.portfolio ?? []).filter((c) => !s || [c.name, c.partner ?? "", c.country ?? ""].some((x) => x.toLowerCase().includes(s)));
  }, [inv, pq]);

  if (!investors.length) return <NonIdealState icon="bank-account" title="No investors yet" description='Run "npm run investors".' />;
  const onMap = inv ? inv.portfolio.filter((c) => c.startupId).length : 0;

  return (
    <div className="memos-view investors-view">
      <div className="feed-filters memos-list">
        <div className="feed-pad inv-filters">
          <InputGroup small leftIcon="search" placeholder="Firm, partner, sector, company…" value={q} onChange={(e) => setQ(e.target.value)} />
          <HTMLSelect minimal value={group} onChange={(e) => setGroup(e.target.value)} options={GROUPS} />
        </div>
        {list.map((i) => (
          <div key={i.id} className={`admin-item ${inv?.id === i.id ? "selected" : ""}`} onClick={() => onSelect(i.id)}>
            <b>{i.name}</b>
            <span className="mono dim">{i.country ? flag(i.country) : ""} {i.hq} · {i.portfolio.length} cos · {i.fundStatus}</span>
          </div>
        ))}
      </div>
      <div className="inv-main">
      <div className="inv-mode">
        <ButtonGroup>
          <Button small icon="id-number" text="Profile" active={mode === "profile"} onClick={() => setMode("profile")} />
          <Button small icon="graph" text="Network" active={mode === "network"} onClick={() => setMode("network")} />
        </ButtonGroup>
        {mode === "network" && <>
          <HTMLSelect minimal value={scope} onChange={(e) => setScope(e.target.value as "firm" | "all")}
            options={[{ value: "firm", label: inv ? `${inv.name} + co-investors` : "Selected firm" }, { value: "all", label: "All firms (shared companies)" }]} />
          {scope === "firm" && <Checkbox inline checked={showPartners} label="Partners" onChange={(e) => setShowPartners(e.currentTarget.checked)} />}
          <Checkbox inline checked={showScouted} label={`Scouted startups (${scouted.length})`} onChange={(e) => setShowScouted(e.currentTarget.checked)} />
        </>}
      </div>
      {mode === "network" && (
        <div className="memos-reader inv-network">
          <NetworkGraph investors={investors} focus={scope === "firm" ? inv : null} showPartners={showPartners}
            scouted={showScouted ? scouted : []} startupsById={startupsById} onOpenStartup={onOpenStartup} onSelectInvestor={onSelect} />
          <div className="net-legend mono">
            <span><i className="firm" />Firm</span>
            {scope === "firm" && showPartners && <span><i style={{ background: "#9D3F9D" }} />Partner</span>}
            <span><i style={{ background: "#BD6BBD" }} />Company (sector colour)</span>
            <span><i style={{ background: "#5F6B7C" }} />No profile</span>
            {showScouted && <span><i style={{ background: "#FBB360" }} />Scouted</span>}
            {showScouted && <span><b className="dash" />fit / similar</span>}
            <span className="dim">scroll to zoom · drag to pan · click to open</span>
          </div>
          {showScouted && (
            <div className="net-scouted">
              <b>Scouted startups</b>
              {scouted.length === 0 ? <div className="dim small">Link companies in a memo to see how they connect to the network.</div>
                : scouted.map((s) => {
                  const backers = backedBy.get(s.id) ?? [];
                  return (
                    <div key={s.id} className="small">
                      <a onClick={() => onOpenStartup(s.id)}>{s.name}</a>{" "}
                      <span className="dim">{backers.length ? `backed by ${backers.map((b) => b.investor.name + (b.company.partner ? ` (${b.company.partner})` : "")).join(", ")}` : "no tracked investor yet"}</span>
                    </div>
                  );
                })}
            </div>
          )}
        </div>
      )}
      {mode === "profile" && inv && (
        <div className="memos-reader">
          <article className="memo-article investor-article">
            <div className="inspector-type"><Icon icon="bank-account" size={12} /> INVESTOR · #{inv.rank} · {inv.group}</div>
            <h1>{inv.name}</h1>
            <div className="chips">
              <Tag minimal intent={FUND_STATUS_INTENT[inv.fundStatus] ?? "none"}>{inv.fundStatus}</Tag>
              <Tag minimal>{inv.country ? flag(inv.country) : ""} {inv.hq}</Tag>
              {inv.sectors.slice(0, 6).map((s) => <Tag key={s} minimal>{s}</Tag>)}
            </div>
            <div className="inv-actions">
              {onMap > 0 && <Button small intent="primary" icon="map" text={`Show ${onMap} portfolio companies on map`} onClick={() => onShowPortfolio(inv.id)} />}
              {inv.website && <AnchorButton small minimal icon="link" text={host(inv.website)} href={inv.website} target="_blank" rel="noreferrer" />}
            </div>

            <table className="props inv-facts">
              <tbody>
                <tr><th>Current fund</th><td>{inv.currentFund}</td></tr>
                <tr><th>Stage & ticket</th><td>{inv.stageTicket}</td></tr>
                <tr><th>Thesis</th><td>{inv.thesis}</td></tr>
                {inv.notes && <tr><th>Notes</th><td className="dim">{inv.notes}</td></tr>}
              </tbody>
            </table>

            <h3>What they look for</h3>
            {inv.summary ? <p>{inv.summary}</p> : <p className="dim">Deep-dive not researched yet.</p>}
            {inv.lookingFor.length > 0 && <ul>{inv.lookingFor.map((x) => <li key={x}>{x}</li>)}</ul>}

            <h3>Partners <span className="dim mono">({inv.partners.length})</span></h3>
            {inv.partners.length ? (
              <div className="inv-partners">
                {inv.partners.map((p) => (
                  <div key={p.name} className="inv-partner">
                    <div>
                      <b>{p.url ? <a href={p.url} target="_blank" rel="noreferrer">{p.name}</a> : p.name}</b>
                      {p.title && <span className="dim"> · {p.title}</span>}
                    </div>
                    {p.focus && <div className="dim small">{p.focus}</div>}
                    <div className="chips">
                      {p.companies.length ? p.companies.map((c) => <CompanyChip key={c.name} c={c} startupsById={startupsById} onOpenStartup={onOpenStartup} />)
                        : <span className="dim small">No company assignments found in public sources</span>}
                    </div>
                  </div>
                ))}
              </div>
            ) : <p className="dim">No partner data yet.</p>}

            <h3>Portfolio <span className="dim mono">({inv.portfolio.length} · {onMap} on the map)</span></h3>
            <InputGroup small leftIcon="search" placeholder="Filter portfolio…" value={pq} onChange={(e) => setPq(e.target.value)} className="inv-pq" />
            <table className="props inv-portfolio">
              <thead><tr><th>Company</th><th>Country</th><th>Partner</th><th>Source</th></tr></thead>
              <tbody>{portfolio.map((c) => <PortfolioRow key={c.name + c.startupId} c={c} startupsById={startupsById} onOpenStartup={onOpenStartup} />)}</tbody>
            </table>

            {(inv.caveats || inv.sources.length > 0) && (
              <>
                <h3>Sources</h3>
                {inv.caveats && <p className="dim small">Caveats: {inv.caveats}</p>}
                <ul className="inv-sources">{inv.sources.map((u) => <li key={u}><a href={u} target="_blank" rel="noreferrer">{host(u)}</a></li>)}</ul>
              </>
            )}
          </article>
        </div>
      )}
      </div>
    </div>
  );
}
