import { Icon, Tag } from "@blueprintjs/core";
import type { Signal, Startup } from "../types";
import { categoryOf } from "../signals";

interface Props {
  signal: Signal;
  startupsById: Map<string, Startup>;
  onOpenStartup?: (id: string) => void;
  onOpenSignal?: (id: string) => void;
  compact?: boolean;
  active?: boolean;
}

export default function SignalCard({ signal: s, startupsById, onOpenStartup, onOpenSignal, compact, active }: Props) {
  const cat = categoryOf(s.category);
  const linked = s.startupIds.map((id) => startupsById.get(id)).filter((x): x is Startup => Boolean(x));
  return (
    <div className={`signal-card ${compact ? "compact" : ""} ${active ? "active" : ""}`} style={{ borderLeftColor: cat.color }}>
      <div className="signal-meta">
        <span className="signal-cat" style={{ color: cat.color }}>{s.type}</span>
        <span className="mono dim">{s.date}</span>
        {s.place && !compact && <span className="dim"><Icon icon="map-marker" size={10} /> {s.place}</span>}
        <span className="spacer" />
        <span className="dim signal-source">{s.source}</span>
      </div>
      <a className="signal-title" href={s.url} target="_blank" rel="noreferrer"
        onClick={(e) => { if (onOpenSignal && s.lat != null) { e.preventDefault(); onOpenSignal(s.id); } }}>
        {s.title}
      </a>
      {s.summary && !compact && <div className="signal-summary">{s.summary}</div>}
      {(s.amountText || linked.length > 0 || (s.fund && !compact)) && (
        <div className="signal-foot">
          {s.amountText && <Tag minimal className="mono">{s.amountLabel ? `${s.amountLabel}: ` : ""}{s.amountText}</Tag>}
          {s.fund && <Tag minimal icon="bank-account">{s.fund}</Tag>}
          {linked.map((st) => (
            <Tag key={st.id} minimal interactive intent="primary" icon="office" onClick={() => onOpenStartup?.(st.id)}>{st.name}</Tag>
          ))}
          {s.lat != null && onOpenSignal && (
            <a className="dim open-link" href={s.url} target="_blank" rel="noreferrer">Source <Icon icon="share" size={10} /></a>
          )}
        </div>
      )}
    </div>
  );
}
