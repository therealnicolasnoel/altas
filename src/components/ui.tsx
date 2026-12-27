import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

/** Thin line icons on a 12 px grid. */
const PATHS = {
  map: "M1.4 3.1l3-1.3 3.200 1.400 3-1.300v7l-3 1.300-3.200-1.400-3 1.300zM4.400 1.800v7M7.600 3.200v7",
  table: "M2.500 2h7a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zM1.500 5h9M1.500 7.500h9M5 2v8",
  layers: "M6 1.400l4.600 2.300L6 6 1.400 3.700zM1.400 6L6 8.300 10.600 6M1.400 8.300L6 10.600l4.600-2.300",
  caret: "M3 4.500l3 3 3-3", back: "M7.500 2.500L4 6l3.500 3.500", close: "M2.500 2.500l7 7M9.500 2.500l-7 7",
  panel: "M2.300 2h7.400a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H2.300a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zM4.600 2v8",
  trends: "M1.400 9.200l3-3.400 2.200 2 4-4.800M7.600 2.800h3v3",
  signals: "M1.200 6.200h2.200L4.900 2.300l2.300 7.400 1.500-3.500h2.100",
  investors: "M1.400 4.500L6 1.700l4.600 2.800zM2.500 4.700v4.200M4.800 4.700v4.200M7.200 4.700v4.200M9.500 4.700v4.200M1.400 10.300h9.200",
  sliders: "M1.500 3.500h5M9 3.500h1.500M1.500 8.500H3M5.500 8.500h5M7.750 2.250a1.250 1.250 0 1 0 0 2.500 1.250 1.250 0 0 0 0-2.500zM4.250 7.250a1.250 1.250 0 1 0 0 2.500 1.250 1.250 0 0 0 0-2.500z",
  search: "M5.200 1.500a3.700 3.700 0 1 0 0 7.400 3.700 3.700 0 0 0 0-7.400zM8 8l2.500 2.500",
  minus: "M2.500 6h7", plus: "M2.500 6h7M6 2.500v7", reset: "M2 6a4 4 0 1 0 1.200-2.850M2 1.800v2.400h2.400",
  network: "M3.300 4.300l2.200 3.200M4.300 3.200l3.400.4M8.300 4.900L7 7.600M3 1.700a1.300 1.300 0 1 0 0 2.600 1.300 1.300 0 0 0 0-2.600zM9 2.500a1.200 1.200 0 1 0 0 2.400 1.200 1.200 0 0 0 0-2.400zM6.300 7.400a1.400 1.400 0 1 0 0 2.800 1.400 1.400 0 0 0 0-2.800z",
  up: "M6 9.500v-7M3 5.500l3-3 3 3", down: "M6 2.500v7M3 6.500l3 3 3-3", download: "M6 1.500v6M3.400 5L6 7.600 8.600 5M1.800 10.300h8.400",
  columns: "M2.500 2h7a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zM4.500 2v8M7.500 2v8",
  office: "M2.500 10.500v-9h5v9M7.500 4.500h2.500v6M1.300 10.500h9.400M4.200 3.700h1.600M4.200 5.700h1.600M4.200 7.700h1.600",
  text: "M1.500 3h9M1.500 6h9M1.500 9h5.500", tag: "M1.500 1.500h4.300l4.700 4.700-4.300 4.300L1.500 5.800zM3.900 3.900h.01",
  globe: "M6 1.400a4.600 4.600 0 1 0 0 9.200 4.600 4.600 0 0 0 0-9.200zM1.400 6h9.200M6 1.400c2.600 2.600 2.600 6.600 0 9.200M6 1.400c-2.600 2.600-2.600 6.600 0 9.200",
  pin: "M6 10.700S2.400 7.300 2.400 4.800a3.600 3.600 0 0 1 7.200 0C9.600 7.300 6 10.700 6 10.700zM6 3.600a1.300 1.300 0 1 0 0 2.600 1.300 1.300 0 0 0 0-2.600z",
  calendar: "M2.500 2.400h7a1 1 0 0 1 1 1v6.100a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1V3.400a1 1 0 0 1 1-1zM1.500 5h9M4 1.200v2M8 1.200v2",
  money: "M8.600 3.600C8.300 2.700 7.300 2.300 6 2.300c-1.500 0-2.600.7-2.600 1.800C3.400 6.700 8.700 5.300 8.700 8c0 1.100-1.200 1.800-2.700 1.800-1.400 0-2.500-.6-2.800-1.600M6 1.200v9.600",
  bars: "M2 10.400V7M6 10.400V4.400M10 10.400V1.600",
  person: "M6 1.600a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM2.200 10.400c0-2.100 1.700-3.400 3.800-3.400s3.800 1.300 3.800 3.400",
  people: "M4.400 2a1.700 1.700 0 1 0 0 3.400 1.700 1.700 0 0 0 0-3.400zM1.200 10c0-1.800 1.400-3 3.200-3s3.200 1.200 3.200 3M7.800 2.300a1.600 1.600 0 0 1 0 2.900M9 7.200c1.100.4 1.800 1.400 1.800 2.800",
  star: "M6 1.300l1.350 3.100 3.350.3-2.550 2.200.8 3.300L6 8.450 3.050 10.200l.8-3.300L1.300 4.700l3.350-.3z",
  bag: "M2.500 4h7a1 1 0 0 1 1 1v4.300a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM4.200 4V2h3.600v2M1.500 6.700h9",
  link: "M5 7l2-2M5.300 3.400l1-1a2.350 2.350 0 0 1 3.300 3.300l-1 1M6.700 8.600l-1 1a2.350 2.350 0 0 1-3.300-3.300l1-1",
  database: "M6 1.400c2.300 0 4.200.7 4.200 1.500S8.300 4.400 6 4.400 1.800 3.700 1.800 2.900 3.700 1.400 6 1.400zM1.800 2.900v6.200c0 .8 1.900 1.500 4.200 1.500s4.200-.7 4.200-1.500V2.900M1.800 6c0 .8 1.900 1.500 4.200 1.500s4.200-.7 4.200-1.500",
  paper: "M2.800 1.300h4.400l2 2v7.400H2.800zM4.500 5.500h3M4.500 7.700h3",
} as const;
export type IconKey = keyof typeof PATHS;
export const Ic = ({ k, className }: { k: IconKey; className?: string }) => <svg viewBox="0 0 12 12" className={`ic ${className ?? ""}`} aria-hidden><path d={PATHS[k]} /></svg>;

export const isPhone = () => window.matchMedia("(max-width: 820px)").matches;

/** A chip that opens a small card; on phones the card is a bottom sheet. */
export function ChipMenu({ label, icon, solid, on, right, width, children }: { label: ReactNode; icon?: IconKey; solid?: boolean; on?: boolean; right?: boolean; width?: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    // Runs first, so Escape closes the menu and not the panel behind it.
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); box.current?.querySelector("button")?.focus(); } };
    window.addEventListener("pointerdown", out, true); window.addEventListener("keydown", esc, true);
    return () => { window.removeEventListener("pointerdown", out, true); window.removeEventListener("keydown", esc, true); };
  }, [open]);
  return (
    <div className="rel" ref={box}>
      <button className={`chip ${solid ? "solid" : ""} ${on ? "on" : ""}`} aria-haspopup="true" aria-expanded={open} onClick={() => setOpen(!open)}>
        {icon && <Ic k={icon} />}<span>{label}</span><Ic k="caret" className="caret" />
      </button>
      {open && <><div className="shade" onClick={() => setOpen(false)} /><div className={`menu card ${right ? "right" : ""}`} style={{ "--w": `${width ?? 240}px` } as CSSProperties}>{children}</div></>}
    </div>
  );
}

export interface Hit { id: string; name: string; note: string; kind: "company" | "investor" }

/** Search field; on the map it also lists the best matches. */
export function SearchBox({ value, onChange, placeholder, hits, onPick }: { value: string; onChange: (v: string) => void; placeholder: string; hits?: Hit[]; onPick?: (h: Hit) => void }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  useEffect(() => setAt(0), [value]);
  const pick = (h?: Hit) => { if (h) { onPick?.(h); setOpen(false); (document.activeElement as HTMLElement | null)?.blur(); } };
  return (
    <div className="search" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <div className="box"><Ic k="search" />
        <input id="omnisearch" aria-label="Search" placeholder={placeholder} autoComplete="off" spellCheck={false} value={value} onFocus={() => setOpen(true)} onChange={(e) => { setOpen(true); onChange(e.target.value); }}
          onKeyDown={(e) => {
            if (e.key === "Escape") { e.stopPropagation(); setOpen(false); e.currentTarget.blur(); }
            if (!hits?.length) return;
            if (e.key === "Enter") pick(hits[at]);
            if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setAt((i) => (i + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length); }
          }} />
        {value ? <button className="x" aria-label="Clear search" onClick={() => onChange("")}><Ic k="close" /></button> : <kbd>/</kbd>}
      </div>
      {open && value.trim() && hits && (
        <div className="results card">
          {hits.map((h, i) => <button key={h.kind + h.id} className={i === at ? "act" : ""} onClick={() => pick(h)}><span className="t">{h.name}</span><span className="s">{h.note}</span></button>)}
          {!hits.length && <div className="empty">No matches</div>}
        </div>
      )}
    </div>
  );
}
