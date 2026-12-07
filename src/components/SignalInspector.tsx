import { Button, Icon, Tag } from "@blueprintjs/core";
import type { Signal, Startup } from "../types";
import { categoryOf } from "../signals";
import { fmtCoord } from "../format";

interface Props {
  signal: Signal;
  startupsById: Map<string, Startup>;
  onOpenStartup: (id: string) => void;
  onClose: () => void;
}

export default function SignalInspector({ signal: s, startupsById, onOpenStartup, onClose }: Props) {
  const cat = categoryOf(s.category);
  const linked = s.startupIds.map((id) => startupsById.get(id)).filter((x): x is Startup => Boolean(x));
  return (
    <aside className="panel right inspector">
      <div className="inspector-head">
        <div className="inspector-type" style={{ color: cat.color }}><Icon icon="pulse" size={12} /> SIGNAL · {cat.label.toUpperCase()}</div>
        <Button minimal small icon="cross" onClick={onClose} title="Close (Esc)" />
      </div>
      <h2 className="inspector-title signal-h">{s.title}</h2>
      <div className="inspector-tags">
        <Tag minimal style={{ borderLeft: `3px solid ${cat.color}` }}>{s.type}</Tag>
        <Tag minimal className="mono">{s.date}</Tag>
        {s.amountText && <Tag minimal intent="primary" className="mono">{s.amountText}</Tag>}
      </div>
      <div className="inspector-body">
        {s.summary && <p className="summary">{s.summary}</p>}
        <p className="summary dim">{cat.help}</p>
        <div className="panel-header"><span>Properties</span></div>
        <table className="props">
          <tbody>
            {s.org && <tr><th>Organisation</th><td>{s.org}{s.orgType && <span className="dim"> · {s.orgType}</span>}</td></tr>}
            {s.place && <tr><th>Location</th><td>{s.place}</td></tr>}
            {s.lat != null && s.lon != null && <tr><th>Coordinates</th><td className="mono">{fmtCoord(s.lat, s.lon)}</td></tr>}
            {s.amountText && <tr><th>{s.amountLabel ?? "Amount"}</th><td className="mono strong">{s.amountText}</td></tr>}
            {s.partners && s.partners.length > 0 && <tr><th>Partners</th><td>{s.partners.join(", ")}</td></tr>}
            <tr><th>Source</th><td><a href={s.url} target="_blank" rel="noreferrer">{s.source} <Icon icon="share" size={10} /></a></td></tr>
          </tbody>
        </table>
        <div className="panel-header"><span>Linked companies</span></div>
        <div className="linked-list">
          {linked.length ? linked.map((st) => (
            <Button key={st.id} minimal alignText="left" icon="office" text={st.name} rightIcon="chevron-right" onClick={() => onOpenStartup(st.id)} />
          )) : <span className="dim">Not linked to a tracked startup{s.category === "pre-inception" ? " — likely pre-company research." : "."}</span>}
        </div>
      </div>
    </aside>
  );
}
