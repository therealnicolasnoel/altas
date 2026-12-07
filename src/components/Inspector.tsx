import { Button, Callout, NonIdealState, Tab, Tabs, Tag, Icon } from "@blueprintjs/core";
import type { Startup } from "../types";
import { sectorOf } from "../sectors";
import { flag, fmtCoord, fmtNum, fmtUsdB } from "../format";

export default function Inspector({ startup: s, onClose }: { startup: Startup; onClose: () => void }) {
  const sec = sectorOf(s.industry);
  const host = s.website?.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");

  const overview = (
    <div className="inspector-body">
      {s.summary && <p className="summary">{s.summary}</p>}
      {s.geoPrecision === "country" && (
        <Callout intent="warning" icon="geosearch" compact className="geo-warn">
          HQ coordinates unresolved — plotted near the {s.country} capital.
        </Callout>
      )}
      <div className="panel-header"><span>Properties</span></div>
      <table className="props">
        <tbody>
          <tr><th>Valuation</th><td className="mono strong">{fmtUsdB(s.valuationUsdB)}</td></tr>
          <tr><th>As of</th><td className="mono">{s.valuationDate ?? "—"}</td></tr>
          <tr><th>Industry</th><td>{s.industry}</td></tr>
          <tr><th>Headquarters</th><td>{flag(s.countryCode)} {s.hqCity ? `${s.hqCity}, ` : ""}{s.country}</td></tr>
          <tr><th>Coordinates</th><td className="mono">{fmtCoord(s.lat, s.lon)} <span className="dim">[{s.geoPrecision}]</span></td></tr>
          <tr><th>Founded</th><td className="mono">{s.founded ?? "—"}</td></tr>
          <tr><th>Employees</th><td className="mono">{fmtNum(s.employees)}</td></tr>
          <tr><th>Founders</th><td>{s.founders.length ? s.founders.join(", ") : "—"}</td></tr>
          <tr><th>Website</th><td>{s.website ? <a href={s.website} target="_blank" rel="noreferrer">{host}</a> : "—"}</td></tr>
          <tr><th>Object ID</th><td className="mono dim">{s.id}{s.wikidata ? ` · ${s.wikidata}` : ""}</td></tr>
        </tbody>
      </table>
      <div className="panel-header"><span>Provenance</span></div>
      <ul className="sources">
        {s.sources.map((src) => (
          <li key={src.url}><Icon icon="link" size={12} /> <a href={src.url} target="_blank" rel="noreferrer">{src.name}</a></li>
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

  return (
    <aside className="panel right inspector">
      <div className="inspector-head">
        <div className="inspector-type"><Icon icon="office" size={12} /> COMPANY</div>
        <Button minimal small icon="cross" onClick={onClose} title="Close (Esc)" />
      </div>
      <h2 className="inspector-title">{s.name}</h2>
      <div className="inspector-tags">
        <Tag minimal style={{ borderLeft: `3px solid ${sec.color}` }}>{sec.key}</Tag>
        <Tag minimal>{flag(s.countryCode)} {s.country}</Tag>
        <Tag minimal intent="primary" className="mono">{fmtUsdB(s.valuationUsdB)}</Tag>
      </div>
      <Tabs id="inspector-tabs" className="inspector-tabs" renderActiveTabPanelOnly>
        <Tab id="overview" title="Overview" panel={overview} />
        <Tab id="signals" title={<>Signals <Tag minimal round>{s.signals.length}</Tag></>} panel={empty("pulse", "signals")} />
        <Tab id="memos" title={<>Memos <Tag minimal round>{s.memos.length}</Tag></>} panel={empty("document", "memos")} />
        <Tab id="investors" title={<>Investors <Tag minimal round>{s.investors.length}</Tag></>} panel={empty("bank-account", "investors")} />
      </Tabs>
    </aside>
  );
}
