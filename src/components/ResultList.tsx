import { memo, useEffect, useRef, useState } from "react";
import { Icon, Tooltip } from "@blueprintjs/core";
import type { Signal, Startup } from "../types";
import { roundColor } from "../buckets";
import { flag, fmtUsdB } from "../format";
import { hoverStore, useStore } from "../live";

/**
 * Virtualised company list: only the rows in view (plus a small buffer) are in the DOM,
 * so 3,000 or 300,000 companies cost the same to render and scroll.
 */
export const ROW_H = 46;
const OVERSCAN = 8;

interface RowProps { s: Startup; top: number; selected: boolean; pick: boolean; nSig: number; onOpen: (id: string) => void }

const Row = memo(function Row({ s, top, selected, pick, nSig, onOpen }: RowProps) {
  // Each row subscribes to "am I hovered", so a hover re-renders two rows, not the list.
  const hovered = useStore(hoverStore, (h) => h === s.id);
  const q = s.completeness.quality;
  return (
    <div
      className={`result-row ${selected ? "selected" : ""} ${hovered ? "hover" : ""} q-${q}`}
      style={{ top, height: ROW_H }}
      onClick={() => onOpen(s.id)}
      onMouseEnter={() => hoverStore.set(s.id)}
      onMouseLeave={() => hoverStore.set(null)}
    >
      <span className="sector-dot" style={{ background: roundColor(s) }} />
      <div className="result-main">
        <div className="result-name">
          {pick && <Icon icon="star" size={10} className="pick-star" title="Curated pick" />}
          {s.name}
          {q !== "complete" && (
            <Tooltip content={`${q === "sparse" ? "Sparse" : "Incomplete"} profile — missing ${s.completeness.missing.join(", ")}`}>
              <Icon icon={q === "sparse" ? "warning-sign" : "issue"} size={11} className={`quality-icon ${q}`} />
            </Tooltip>
          )}
          {nSig > 0 && <span className="sig-badge mono" title={`${nSig} signals`}><Icon icon="pulse" size={9} /> {nSig}</span>}
        </div>
        <div className="result-meta">
          {flag(s.countryCode)} {s.hqCity ?? s.country} · {s.latestRound ? `${s.latestRound.stage}${s.latestRound.date ? ` ${s.latestRound.date.slice(0, 4)}` : ""}` : "No round data"}
        </div>
      </div>
      <div className="mono result-val">
        {s.valuationUsdB != null ? fmtUsdB(s.valuationUsdB) : <span className="dim">{s.latestRound?.amountText ?? "—"}</span>}
      </div>
    </div>
  );
});

interface Props {
  items: Startup[];
  selectedId: string | null;
  pickIds: string[];
  signalsByStartup: Map<string, Signal[]>;
  onOpen: (id: string) => void;
  empty?: React.ReactNode;
}

export default function ResultList({ items, selectedId, pickIds, signalsByStartup, onOpen, empty }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [scroll, setScroll] = useState(0);
  const [height, setHeight] = useState(600);

  useEffect(() => {
    const el = ref.current!;
    const ro = new ResizeObserver(() => setHeight(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // New result set: back to the top.
  useEffect(() => { if (ref.current) ref.current.scrollTop = 0; setScroll(0); }, [items]);
  // Keep the selected company in view when it is picked on the map.
  useEffect(() => {
    const el = ref.current;
    const i = selectedId ? items.findIndex((s) => s.id === selectedId) : -1;
    if (!el || i < 0) return;
    const top = i * ROW_H;
    if (top < el.scrollTop || top + ROW_H > el.scrollTop + el.clientHeight) el.scrollTop = top - el.clientHeight / 2;
  }, [selectedId, items]);

  const first = Math.max(0, Math.floor(scroll / ROW_H) - OVERSCAN);
  const last = Math.min(items.length, Math.ceil((scroll + height) / ROW_H) + OVERSCAN);
  const picks = new Set(pickIds);

  return (
    <div className="result-list" ref={ref} onScroll={(e) => setScroll(e.currentTarget.scrollTop)}>
      <div className="result-spacer" style={{ height: items.length * ROW_H }}>
        {items.slice(first, last).map((s, k) => (
          <Row key={s.id} s={s} top={(first + k) * ROW_H} selected={s.id === selectedId} pick={picks.has(s.id)}
            nSig={signalsByStartup.get(s.id)?.length ?? 0} onOpen={onOpen} />
        ))}
      </div>
      {items.length === 0 && empty}
    </div>
  );
}
