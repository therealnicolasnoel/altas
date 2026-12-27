import { registerOf } from "../registers";
import { Button, Callout, NonIdealState, Tab, Tabs, Tag, Icon, Tooltip } from "@blueprintjs/core";
import type { Round, Signal, Startup } from "../types";
import type { Investor } from "../investors";
import SignalCard from "./SignalCard";
import { COVERAGE_HELP, type CountryCoverage } from "../coverage";
import { GROUPS, groupOf } from "../groups";
import { sectorOf } from "../sectors";
import { roundColor } from "../buckets";
import { CLUSTER_COLORS, vectorColor, vectorOf, type Semantic } from "../semantic";
import { flag, fmtCoord, fmtNum, fmtUsdB } from "../format";

const roundLine = (r: Round) =>
  [r.stage === "Undisclosed" ? "Round (stage undisclosed)" : r.stage, r.amountText, r.date].filter(Boolean).join(" · ");

export default function Inspector({ startup: s, hidden = [], signals, coverage, semantic: sem, onOpenStartup, onOpenSignal, investorsById, onOpenInvestor, onClose }: {
  startup: Startup; hidden?: string[]; signals: Signal[]; coverage?: CountryCoverage; semantic?: Semantic | null; onOpenStartup?: (id: string) => void; onOpenSignal: (id: string) => void; investorsById?: Map<string, Investor>; onOpenInvestor?: (id: string) => void; onClose: () => void;
}) {
  const selfMap = new Map([[s.id, s]]);
  const signalPanel = signals.length ? (
    <div className="linked-signals">
      {signals.map((sig) => <SignalCard key={sig.id} signal={sig} startupsById={selfMap} onOpenSignal={onOpenSignal} compact />)}
    </div>
  ) : (
    <NonIdealState icon="pulse" title="No signals yet"
      description="No grants, patents or public contracts matched this company in the current signal sweep." />
  );
  const sec = sectorOf(s.industry);
  const grp = GROUPS.find((g) => g.key === groupOf(s))!;
  const from = (k: string) => s.filled?.[k] ? <span className="dim sans"> · {s.filled[k]}</span> : null;
  const host = s.website?.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
  const r = s.latestRound;
  const show = (k: string) => !hidden.includes(k);

  const overview = (
    <div className="inspector-body">
      {s.summary && <p className="summary">{s.summary}</p>}
      {s.profile?.product && <div className="does">
        <div className="panel-header"><span>What it does</span></div>
        <table className="props"><tbody>
          {([["Product", s.profile.product], ["Customer", s.profile.customer], ["Problem", s.profile.problem], ["How it works", s.profile.how]] as const).map(([k, v]) =>
            <tr key={k}><th>{k}</th><td>{v ?? <span className="dim">Not stated</span>}</td></tr>)}
        </tbody></table>
        <p className="dim does-note">Read by AI{s.profile.url && <> from <a href={s.profile.url} target="_blank" rel="noreferrer">this page</a></>}{s.profile.at && ` on ${s.profile.at}`}. It can contain mistakes.</p>
      </div>}
      {s.geoPrecision === "country" && (
        <Callout intent="none" icon="geosearch" compact className="geo-warn">
          HQ city unknown — plotted near the {s.country} capital.
        </Callout>
      )}
      <div className="group-box" style={{ ["--c" as string]: grp.color }} title={grp.help}>
        <div><b>{grp.one}</b><span className="mono">evidence {s.score ?? "—"}/100</span></div>
        {s.groupKind && <p>{s.groupKind}</p>}
        {s.groupWhy && s.groupWhy.length > 0 ? <ul>{s.groupWhy.map((w) => <li key={w}>{w}</li>)}</ul> : !s.groupKind && <p className="dim">No outside evidence found in the public sources yet.</p>}
      </div>
      <div className="panel-header"><span>Properties</span></div>
      <table className="props">
        <tbody>
          {show("round") && <tr>
            <th>Latest round</th>
            <td>
              {r ? (
                <>
                  <span className="strong">{roundLine(r)}</span>
                  {r.leadInvestors.length > 0 && <div className="dim">Led by {r.leadInvestors.join(", ")}</div>}
                </>
              ) : "—"}
            </td>
          </tr>}
          {show("round") && s.profile?.raised && <tr><th>Raised</th><td>{s.profile.raised.v} <span className="dim sans"> · <a href={s.profile.raised.url} target="_blank" rel="noreferrer">Company says</a></span></td></tr>}
          {show("valuation") && <tr>
            <th>Valuation</th>
            <td className="mono">
              <span className="strong">{fmtUsdB(s.valuationUsdB)}</span>
              {s.valuationDate && <span className="dim"> · {s.valuationDate}</span>}
              {s.valuationSource && <div className="dim sans">{s.valuationSource}</div>}
            </td>
          </tr>}
          {show("sector") && <tr><th>Sector</th><td><span className="sector-chip" style={{ background: sec.color }} />{sec.key}</td></tr>}
          {show("industry") && <tr><th>Industry</th><td>{s.industry ?? "—"}{from("industry")}</td></tr>}
          {show("hq") && <tr><th>Headquarters</th><td>{flag(s.countryCode)} {s.hqCity ? `${s.hqCity}, ` : ""}{s.country}</td></tr>}
          {show("coords") && <tr><th>Coordinates</th><td className="mono">{fmtCoord(s.lat, s.lon)} <span className="dim">[{s.geoPrecision}]</span></td></tr>}
          {show("founded") && <tr><th>Founded</th><td className="mono">{s.founded ?? "—"}{from("founded")}</td></tr>}
          {show("employees") && <tr><th>Team size</th><td className="mono">{fmtNum(s.employees)}{from("employees")}</td></tr>}
          {show("founders") && <tr><th>Founders</th><td>{s.founders.length ? s.founders.join(", ") : "—"}{s.founders.length > 0 && s.filled?.founders && <span className="dim sans"> · <a href={s.filled.founders} target="_blank" rel="noreferrer">Named on this page</a></span>}</td></tr>}
          {show("website") && <tr><th>Website</th><td>{s.website ? <a href={s.website} target="_blank" rel="noreferrer">{host}</a> : "—"}{from("website")}</td></tr>}
          {show("yc") && s.yc && <tr><th>Y Combinator</th><td><a href={s.yc.url} target="_blank" rel="noreferrer">{s.yc.batch}</a>{s.yc.stage && <span className="dim"> · {s.yc.stage} stage</span>}</td></tr>}
          {show("tags") && s.tags.length > 0 && <tr><th>Tags</th><td className="tag-cell">{s.tags.map((t) => <Tag key={t} minimal>{t}</Tag>)}</td></tr>}
          {show("businessId") && s.businessId && <tr><th>{registerOf(s.countryCode)?.label ?? "Business ID"}</th><td className="mono">{registerOf(s.countryCode)
            ? <a href={registerOf(s.countryCode)!.url(s.businessId)} target="_blank" rel="noreferrer">{s.businessId}</a> : s.businessId}{s.legalName && <span className="dim sans"> · {s.legalName}</span>}</td></tr>}
          {show("evidence") && s.evidence && s.evidence.length > 0 && <tr><th>Why listed</th><td><ul className="evidence-list">{s.evidence.map((e, i) => <li key={i}>{e}</li>)}</ul></td></tr>}
          {([
            ["webRank", "Web rank", s.traction?.webRank != null ? `Tranco #${s.traction.webRank.toLocaleString("en-US")}` : null],
            ["webSince", "Website since", s.traction?.webSince],
            ["openRoles", "Open roles", s.traction?.openRoles],
            ["registered", "Incorporated (register)", s.traction?.registered && `${s.traction.registered}${s.traction.regStatus ? ` · ${s.traction.regStatus}` : ""}`],
            ["headcount", "Headcount band", s.traction?.headcount],
            ["papers", "Research papers", s.traction?.papers],
            ["grants", "UK R&D grants", s.traction?.grants],
          ] as const).filter(([k, , v]) => show(k) && v != null && v !== "").map(([k, label, v]) => (
            <tr key={k}><th>{label}</th><td className="mono">{v}</td></tr>
          ))}
          {show("objectId") && <tr><th>Object ID</th><td className="mono dim">{s.id}{s.wikidata ? ` · ${s.wikidata}` : ""}</td></tr>}
        </tbody>
      </table>

      {show("fundingHistory") && s.rounds.length > 0 && (
        <>
          <div className="panel-header"><span>Funding history <span className="dim">(extracted)</span></span></div>
          <ul className="rounds">
            {s.rounds.map((x, i) => (
              <li key={i}>
                <span className="mono round-date">{x.date ?? "—"}</span>
                <div>
                  <div><span className="strong">{x.stage === "Undisclosed" ? "Undisclosed stage" : x.stage}</span>{x.amountText && <span className="mono"> · {x.amountText}</span>}</div>
                  {x.leadInvestors.length > 0 && <div className="dim">Led by {x.leadInvestors.join(", ")}</div>}
                  <Tooltip content={<div className="evidence">{x.evidence}</div>} placement="left">
                    <span className="dim source-link"><Icon icon="citation" size={10} /> {x.source}</span>
                  </Tooltip>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      {sem?.row.has(s.id) && <>
        <div className="panel-header"><span>Vector</span></div>
        <div className="vecbox">
          <div className="vecgrid" role="img" aria-label="Vector as coloured squares">{Array.from(vectorOf(sem, s.id)!, (x, i) => <i key={i} style={{ background: vectorColor(x) }} />)}</div>
          <p className="dim">{sem.dim} dimensions, compressed to {sem.small} · {sem.model}. Orange is positive, blue is negative.</p>
          <p><i className="sector-dot" style={{ background: CLUSTER_COLORS[sem.cl[sem.row.get(s.id)!] % CLUSTER_COLORS.length] }} />{sem.clusters[sem.cl[sem.row.get(s.id)!]].label}</p>
          {s.similar && <p>Closest: {s.similar.map(([id, name], i) => <span key={id}>{i > 0 && ", "}<button className="text-link" onClick={() => onOpenStartup?.(id)}>{name}</button></span>)}</p>}
        </div>
      </>}
      {show("provenance") && <><div className="panel-header"><span>Provenance</span></div>
      <ul className="sources">
        {s.sources.map((src) => (
          <li key={src.name + src.url}>{src.url
            ? <><Icon icon="link" size={12} /> <a href={src.url} target="_blank" rel="noreferrer">{src.name}</a></>
            : <><Icon icon="edit" size={12} /> {src.name}</>}</li>
        ))}
        {s.wikipedia && <li><Icon icon="link" size={12} /> <a href={s.wikipedia} target="_blank" rel="noreferrer">Wikipedia article</a></li>}
        {s.wikidata && <li><Icon icon="link" size={12} /> <a href={`https://www.wikidata.org/wiki/${s.wikidata}`} target="_blank" rel="noreferrer">Wikidata {s.wikidata}</a></li>}
      </ul></>}
    </div>
  );

  const empty = (icon: "pulse" | "document" | "bank-account", what: string) => (
    <NonIdealState
      className="inspector-empty"
      icon={icon}
      title={`No ${what} yet`}
      description={`The ${what} pipeline isn't connected. This object's "${what}" array is ready to be populated.`}
    />
  );

  const nInvestors = s.investors.length;
  const investors = nInvestors ? (
    <div className="inspector-body">
      {s.investors.length > 0 && <>
        <div className="panel-header"><span>Investors <span className="dim">(funding rounds and portfolio pages)</span></span></div>
        <table className="props">
          <tbody>
            {s.investors.map((i) => <tr key={i.id}><th className="inv-name">{onOpenInvestor && investorsById?.has(i.id) ? <a onClick={() => onOpenInvestor(i.id)}>{i.name}</a> : i.name}</th><td className="dim">{i.round}</td></tr>)}
          </tbody>
        </table>
      </>}
    </div>
  ) : empty("bank-account", "investors");

  return (
    <aside className="panel right inspector">
      <div className="inspector-head">
        <div className="inspector-type"><i style={{ background: grp.color }} />{grp.one}</div>
        <Button minimal small icon="cross" aria-label="Close" onClick={onClose} title="Close (Esc)" />
      </div>
      <h2 className="inspector-title">{s.name}</h2>
      <div className="inspector-tags">
        <Tag minimal style={{ borderLeft: `3px solid ${roundColor(s)}` }}>{r ? r.stage : "No round data"}</Tag>
        <Tag minimal>{flag(s.countryCode)} {s.country}</Tag>
        {coverage?.status === "active" && (
          <Tooltip content={<div className="evidence">{coverage.note || COVERAGE_HELP.active}{coverage.since ? ` (since ${coverage.since})` : ""}</div>}>
            <Tag minimal className="coverage-tag" icon="satellite">Actively covered</Tag>
          </Tooltip>
        )}
        {s.valuationUsdB != null && <Tag minimal intent="primary" className="mono">{fmtUsdB(s.valuationUsdB)}</Tag>}
        {s.reviewed && <Tooltip content="Checked by an admin"><Tag minimal intent="success" icon="tick">Reviewed</Tag></Tooltip>}
        {s.manual && <Tooltip content="Some data on this profile was entered or corrected by hand"><Tag minimal intent="success" icon="edit">Curated</Tag></Tooltip>}
      </div>
      <Tabs id="inspector-tabs" className="inspector-tabs" renderActiveTabPanelOnly>
        <Tab id="overview" title="Overview" panel={overview} />
        <Tab id="signals" title={<>Signals <Tag minimal round>{signals.length}</Tag></>} panel={signalPanel} />
        <Tab id="investors" title={<>Investors <Tag minimal round>{nInvestors}</Tag></>} panel={investors} />
      </Tabs>
    </aside>
  );
}
