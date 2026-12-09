import { registerOf } from "../registers";
import { Button, Callout, NonIdealState, Tab, Tabs, Tag, Icon, Tooltip } from "@blueprintjs/core";
import type { Round, Signal, Startup } from "../types";
import SignalCard from "./SignalCard";
import type { Memo } from "../memos";
import { COVERAGE_HELP, type CountryCoverage } from "../coverage";
import { MemoArticle } from "./MemosView";
import type { Investor, PortfolioCompany } from "../investors";
import { sectorOf } from "../sectors";
import { roundColor } from "../buckets";
import { flag, fmtCoord, fmtNum, fmtUsdB } from "../format";

const roundLine = (r: Round) =>
  [r.stage === "Undisclosed" ? "Round (stage undisclosed)" : r.stage, r.amountText, r.date].filter(Boolean).join(" · ");

export default function Inspector({ startup: s, signals, memos, coverage, onOpenSignal, onClose, trackedInvestors = [], onOpenInvestor }: {
  startup: Startup; signals: Signal[]; memos: Memo[]; coverage?: CountryCoverage; onOpenSignal: (id: string) => void; onClose: () => void;
  trackedInvestors?: { investor: Investor; company: PortfolioCompany }[]; onOpenInvestor?: (id: string) => void;
}) {
  const selfMap = new Map([[s.id, s]]);
  const memoPanel = memos.length ? (
    <div className="inspector-body inspector-memos">
      {memos.map((m) => <MemoArticle key={m.slug} memo={m} startupsById={selfMap} />)}
    </div>
  ) : <NonIdealState icon="document" title="No memos yet" description="Memos about this company appear here." />;
  const signalPanel = signals.length ? (
    <div className="linked-signals">
      {signals.map((sig) => <SignalCard key={sig.id} signal={sig} startupsById={selfMap} onOpenSignal={onOpenSignal} compact />)}
    </div>
  ) : (
    <NonIdealState icon="pulse" title="No signals yet"
      description="No grants, patents, public contracts or news matched this company in the current signal sweep." />
  );
  const sec = sectorOf(s.industry);
  const host = s.website?.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
  const { quality, missing, score } = s.completeness;
  const r = s.latestRound;

  const overview = (
    <div className="inspector-body">
      {s.summary && <p className="summary">{s.summary}</p>}
      {quality !== "complete" && (
        <Callout intent="warning" icon={quality === "sparse" ? "warning-sign" : "issue"} compact className="geo-warn">
          <b>{quality === "sparse" ? "Sparse" : "Incomplete"} profile</b> ({Math.round(score * 100)}% of fields) — missing {missing.join(", ")}.
        </Callout>
      )}
      {s.geoPrecision === "country" && (
        <Callout intent="none" icon="geosearch" compact className="geo-warn">
          HQ city unknown — plotted near the {s.country} capital.
        </Callout>
      )}
      <div className="panel-header"><span>Properties</span></div>
      <table className="props">
        <tbody>
          <tr>
            <th>Latest round</th>
            <td>
              {r ? (
                <>
                  <span className="strong">{roundLine(r)}</span>
                  {r.leadInvestors.length > 0 && <div className="dim">Led by {r.leadInvestors.join(", ")}</div>}
                </>
              ) : "—"}
            </td>
          </tr>
          <tr>
            <th>Valuation</th>
            <td className="mono">
              <span className="strong">{fmtUsdB(s.valuationUsdB)}</span>
              {s.valuationDate && <span className="dim"> · {s.valuationDate}</span>}
              {s.valuationSource && <div className="dim sans">{s.valuationSource}</div>}
            </td>
          </tr>
          <tr><th>Sector</th><td><span className="sector-chip" style={{ background: sec.color }} />{sec.key}</td></tr>
          <tr><th>Industry</th><td>{s.industry ?? "—"}</td></tr>
          <tr><th>Headquarters</th><td>{flag(s.countryCode)} {s.hqCity ? `${s.hqCity}, ` : ""}{s.country}</td></tr>
          <tr><th>Coordinates</th><td className="mono">{fmtCoord(s.lat, s.lon)} <span className="dim">[{s.geoPrecision}]</span></td></tr>
          <tr><th>Founded</th><td className="mono">{s.founded ?? "—"}</td></tr>
          <tr><th>Team size</th><td className="mono">{fmtNum(s.employees)}</td></tr>
          <tr><th>Founders</th><td>{s.founders.length ? s.founders.join(", ") : "—"}</td></tr>
          <tr><th>Website</th><td>{s.website ? <a href={s.website} target="_blank" rel="noreferrer">{host}</a> : "—"}</td></tr>
          {s.yc && <tr><th>Y Combinator</th><td><a href={s.yc.url} target="_blank" rel="noreferrer">{s.yc.batch}</a>{s.yc.stage && <span className="dim"> · {s.yc.stage} stage</span>}</td></tr>}
          {s.tags.length > 0 && <tr><th>Tags</th><td className="tag-cell">{s.tags.map((t) => <Tag key={t} minimal>{t}</Tag>)}</td></tr>}
          {s.businessId && <tr><th>{registerOf(s.countryCode)?.label ?? "Business ID"}</th><td className="mono">{registerOf(s.countryCode)
            ? <a href={registerOf(s.countryCode)!.url(s.businessId)} target="_blank" rel="noreferrer">{s.businessId}</a> : s.businessId}{s.legalName && <span className="dim sans"> · {s.legalName}</span>}</td></tr>}
          {s.evidence && s.evidence.length > 0 && <tr><th>Why listed</th><td><ul className="evidence-list">{s.evidence.map((e, i) => <li key={i}>{e}</li>)}</ul></td></tr>}
          <tr><th>Object ID</th><td className="mono dim">{s.id}{s.wikidata ? ` · ${s.wikidata}` : ""}</td></tr>
        </tbody>
      </table>

      {s.rounds.length > 0 && (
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

      <div className="panel-header"><span>Provenance</span></div>
      <ul className="sources">
        {s.sources.map((src) => (
          <li key={src.name + src.url}>{src.url
            ? <><Icon icon="link" size={12} /> <a href={src.url} target="_blank" rel="noreferrer">{src.name}</a></>
            : <><Icon icon="edit" size={12} /> {src.name}</>}</li>
        ))}
        {s.wikipedia && <li><Icon icon="link" size={12} /> <a href={s.wikipedia} target="_blank" rel="noreferrer">Wikipedia article</a></li>}
        {s.wikidata && <li><Icon icon="link" size={12} /> <a href={`https://www.wikidata.org/wiki/${s.wikidata}`} target="_blank" rel="noreferrer">Wikidata {s.wikidata}</a></li>}
      </ul>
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

  const nInvestors = s.investors.length + trackedInvestors.length;
  const investors = nInvestors ? (
    <div className="inspector-body">
      {trackedInvestors.length > 0 && <>
        <div className="panel-header"><span>Tracked investors <span className="dim">(portfolio)</span></span></div>
        <table className="props">
          <tbody>
            {trackedInvestors.map(({ investor: i, company: c }) => (
              <tr key={i.id} className="clickable" onClick={() => onOpenInvestor?.(i.id)}>
                <th className="inv-name"><Icon icon="bank-account" size={10} /> {i.name}{c.status === "exited" ? " (exited)" : ""}</th>
                <td className="dim">{c.partner ? `Partner: ${c.partner}` : c.via === "rounds" ? "round data" : ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </>}
      {s.investors.length > 0 && <>
        <div className="panel-header"><span>Lead investors <span className="dim">(from funding rounds)</span></span></div>
        <table className="props">
          <tbody>
            {s.investors.map((i) => <tr key={i.id}><th className="inv-name">{i.name}</th><td className="dim">{i.round}</td></tr>)}
          </tbody>
        </table>
      </>}
    </div>
  ) : empty("bank-account", "investors");

  return (
    <aside className="panel right inspector">
      <div className="inspector-head">
        <div className="inspector-type"><Icon icon="office" size={12} /> COMPANY</div>
        <Button minimal small icon="cross" onClick={onClose} title="Close (Esc)" />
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
        {s.tier === "candidate" && <Tooltip content="Found in the trade register; not yet confirmed as a startup"><Tag minimal intent="warning" icon="search-template">Register candidate</Tag></Tooltip>}
        {s.reviewed && <Tooltip content="Checked by an admin"><Tag minimal intent="success" icon="tick">Reviewed</Tag></Tooltip>}
        {s.manual && <Tooltip content="Some data on this profile was entered or corrected by hand"><Tag minimal intent="success" icon="edit">Curated</Tag></Tooltip>}
        {quality !== "complete" && <Tag minimal intent="warning">{quality === "sparse" ? "Sparse" : "Incomplete"}</Tag>}
      </div>
      <Tabs id="inspector-tabs" className="inspector-tabs" renderActiveTabPanelOnly>
        <Tab id="overview" title="Overview" panel={overview} />
        <Tab id="signals" title={<>Signals <Tag minimal round>{signals.length}</Tag></>} panel={signalPanel} />
        <Tab id="memos" title={<>Memos <Tag minimal round>{memos.length}</Tag></>} panel={memoPanel} />
        <Tab id="investors" title={<>Investors <Tag minimal round>{nInvestors}</Tag></>} panel={investors} />
      </Tabs>
    </aside>
  );
}
