import { useEffect, useMemo, useRef, useState, type ReactNode, type UIEvent } from "react";
import { ChipMenu, Ic, type IconKey } from "./ui";

type Value = string | number | null | undefined;
export interface Column<T> {
  key: string; label: string; icon: IconKey; width: number; help?: string; unit?: string; // unit: for money, shown in filters and the export
  value: (row: T) => Value; // what is sorted, filtered and exported
  cell?: (row: T) => ReactNode; // how it is shown, when that differs from the value
  num?: boolean; // right-aligned number, sorts high to low first, filters by range
  pick?: boolean; // filters by choosing one or more of its values
}
type Filter = { eq?: string[]; min?: string; max?: string };
interface Props<T> {
  id: string; columns: Column<T>[]; rows: T[]; rowId: (row: T) => string; unit: string;
  sort: { key: string; desc: boolean }; selectedId: string | null; onOpen: (id: string) => void; title: string; tabs?: ReactNode; search?: ReactNode;
}

const ROW = 36, OVER = 12;
const fmt = (n: number) => n.toLocaleString("en-US");
const order = new Intl.Collator("en", { sensitivity: "base", numeric: true });
const named = (c: { label: string; unit?: string }) => (c.unit ? `${c.label} (${c.unit})` : c.label);
const empty = (v: Value) => v == null || v === "";
const active = (f: Filter | undefined) => !!f && !!(f.eq?.length || f.min || f.max);
const hiddenKey = (id: string) => `atlas.table.${id}.hidden`;
const loadHidden = (id: string): Set<string> => { try { return new Set(JSON.parse(localStorage.getItem(hiddenKey(id)) ?? "[]") as string[]); } catch { return new Set(); } };

/** Quotes a value; text that a spreadsheet would run as a formula is made plain text. */
const csv = (v: Value) => { if (empty(v)) return ""; const t = typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v); return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };

/** A sortable, filterable grid. Only the rows on screen are drawn, so it stays fast with tens of thousands of rows. */
export default function DataTable<T>({ id, columns, rows, rowId, unit, sort: first, selectedId, onOpen, title, tabs, search }: Props<T>) {
  const [sort, setSort] = useState(first);
  useEffect(() => setSort(first), [first.key]); // a search by meaning sorts by match, and back
  const [filters, setFilters] = useState<Record<string, Filter>>({});
  const [hidden, setHidden] = useState(() => loadHidden(id));
  const [top, setTop] = useState(0);
  const [height, setHeight] = useState(700);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const o = new ResizeObserver(() => setHeight(el.clientHeight)); o.observe(el);
    return () => o.disconnect();
  }, []);

  const narrow = window.innerWidth < 600; // phones: a slimmer name column leaves room for the others
  const shown = columns.filter((c, i) => i === 0 || !hidden.has(c.key)).map((c, i) => (i === 0 && narrow ? { ...c, width: 150 } : c));
  const toggleColumn = (key: string) => { const n = new Set(hidden); n.has(key) ? n.delete(key) : n.add(key); setHidden(n); try { localStorage.setItem(hiddenKey(id), JSON.stringify([...n])); } catch { /* private mode */ } };
  const on = columns.filter((c) => active(filters[c.key])), ranges = on.filter((c) => c.num);

  const list = useMemo(() => {
    const tests = columns.filter((c) => active(filters[c.key])).map((c) => {
      const f = filters[c.key], min = f.min ? +f.min : -Infinity, max = f.max ? +f.max : Infinity;
      return (r: T) => { const v = c.value(r); return c.num ? !empty(v) && +v! >= min && +v! <= max : !empty(v) && f.eq!.includes(String(v)); };
    });
    const col = columns.find((c) => c.key === sort.key) ?? columns[0], dir = sort.desc ? -1 : 1;
    // Each value is read once; rows without one always come last.
    return rows.filter((r) => tests.every((t) => t(r))).map((r) => ({ r, v: col.value(r) })).sort((a, b) => {
      if (empty(a.v) || empty(b.v)) return +empty(a.v) - +empty(b.v);
      return dir * (typeof a.v === "number" && typeof b.v === "number" ? a.v - b.v : order.compare(String(a.v), String(b.v)));
    }).map((x) => x.r);
  }, [rows, columns, filters, sort]);
  useEffect(() => { box.current?.scrollTo({ top: 0 }); setTop(0); }, [filters, sort, rows]);

  const from = Math.max(0, Math.floor(top / ROW) - OVER), to = Math.min(list.length, Math.ceil((top + height) / ROW) + OVER);
  // The rows on screen, for the line under the table (the header takes one row).
  const first1 = Math.min(list.length, Math.floor(top / ROW) + 1), last1 = Math.min(list.length, Math.max(first1, Math.floor((top + height - ROW) / ROW)));
  const page = (d: number) => box.current?.scrollBy({ top: d * (Math.floor(height / ROW) - 2) * ROW });
  const setFilter = (key: string, f: Filter) => setFilters((x) => ({ ...x, [key]: { ...x[key], ...f } }));
  const sortBy = (c: Column<T>) => setSort((s) => (s.key === c.key ? { key: c.key, desc: !s.desc } : { key: c.key, desc: !!c.num }));
  const download = () => {
    const text = [columns.map((c) => csv(named(c))).join(","), ...list.map((r) => columns.map((c) => csv(c.value(r))).join(","))].join("\r\n");
    const a = document.createElement("a"), url = URL.createObjectURL(new Blob(["\ufeff", text], { type: "text/csv;charset=utf-8" }));
    a.href = url; a.download = `${id}-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <>
      <div className="tv-head"><h1>{title}</h1><span className="n">{fmt(list.length)}{list.length < rows.length ? ` of ${fmt(rows.length)}` : ""} {rows.length === 1 ? unit.replace(/ies$/, "y").replace(/s$/, "") : unit}</span></div>
      <div className="tv-bar">
        {tabs}
        {columns.filter((c) => c.pick).map((c) => <PickFilter key={c.key} column={c} rows={rows} value={filters[c.key]?.eq ?? NONE} onValue={(eq) => setFilter(c.key, { eq })} />)}
        <ChipMenu icon="sliders" label={ranges.length ? `Numbers · ${ranges.length}` : "Numbers"} on={ranges.length > 0} width={300}>
          <div className="lbl">From, to</div>
          {columns.filter((c) => c.num).map((c) => (
            <div key={c.key} className="rowin"><span title={c.help}>{named(c)}</span>
              {(["min", "max"] as const).map((k) => <input key={k} type="number" placeholder={k === "min" ? "From" : "To"} aria-label={`${c.label} ${k === "min" ? "from" : "to"}`} value={filters[c.key]?.[k] ?? ""} onChange={(e) => setFilter(c.key, { [k]: e.target.value || undefined })} />)}
            </div>
          ))}
        </ChipMenu>
        {on.length > 0 && <button className="clear" onClick={() => setFilters({})}>Clear filters</button>}
        <span className="sp" />
        {search}
        <ChipMenu icon="columns" label="Columns" right width={210}>
          {columns.slice(1).map((c) => <label key={c.key}><input type="checkbox" checked={!hidden.has(c.key)} onChange={() => toggleColumn(c.key)} />{c.label}</label>)}
        </ChipMenu>
        <button className="chip dark" disabled={!list.length} onClick={download}><Ic k="download" /><span>Export CSV</span></button>
      </div>
      <div className="dt-scroll" ref={box} onScroll={(e: UIEvent<HTMLDivElement>) => setTop(e.currentTarget.scrollTop)}>
        <table className="dt" style={{ width: shown.reduce((n, c) => n + c.width, 0) }} aria-rowcount={list.length + 1}>
          <colgroup>{shown.map((c) => <col key={c.key} style={{ width: c.width }} />)}</colgroup>
          <thead><tr>
            {shown.map((c) => (
              <th key={c.key} className={c.num ? "num" : ""} aria-sort={sort.key === c.key ? (sort.desc ? "descending" : "ascending") : "none"}>
                <button title={c.help ?? `Sort by ${c.label.toLowerCase()}`} onClick={() => sortBy(c)}>
                  <Ic k={c.icon} /><span>{c.label}</span>{sort.key === c.key && <Ic k={sort.desc ? "down" : "up"} className="dt-dir" />}
                </button>
              </th>
            ))}
          </tr></thead>
          <tbody>
            {from > 0 && <tr aria-hidden className="dt-gap"><td colSpan={shown.length} style={{ height: from * ROW }} /></tr>}
            {list.slice(from, to).map((r, i) => { const k = rowId(r); return (
              <tr key={k} aria-rowindex={from + i + 2} className={k === selectedId ? "on" : ""} onClick={(e) => { if (!(e.target as HTMLElement).closest("a")) onOpen(k); }}>
                {shown.map((c, j) => { const v = c.value(r), body = empty(v) ? null : c.cell ? c.cell(r) : c.num && typeof v === "number" ? fmt(v) : v; return (
                  <td key={c.key} className={c.num ? "num" : ""} title={typeof v === "string" ? v : undefined}>
                    {empty(v) ? <span className="dt-none">—</span> : j === 0 ? <button className="dt-name">{body}</button> : body}
                  </td>); })}
              </tr>); })}
            {to < list.length && <tr aria-hidden className="dt-gap"><td colSpan={shown.length} style={{ height: (list.length - to) * ROW }} /></tr>}
          </tbody>
        </table>
        {!list.length && <div className="dt-empty">Nothing matches this search and these filters.</div>}
      </div>
      <div className="tv-foot"><span>{list.length ? `${fmt(first1)}–${fmt(last1)} of ${fmt(list.length)}` : `0 ${unit}`}</span><span className="sp" />
        <button className="iconbtn" aria-label="Page up" title="Page up" disabled={first1 <= 1} onClick={() => page(-1)}><Ic k="up" /></button>
        <button className="iconbtn" aria-label="Page down" title="Page down" disabled={last1 >= list.length} onClick={() => page(1)}><Ic k="down" /></button>
      </div>
    </>
  );
}

const NONE: string[] = [];

/** One column's values as a list of checkboxes, most common first. */
function PickFilter<T>({ column: c, rows, value, onValue }: { column: Column<T>; rows: T[]; value: string[]; onValue: (v: string[]) => void }) {
  return (
    <ChipMenu icon={c.icon} on={value.length > 0} label={!value.length ? c.label : value.length === 1 ? value[0] : `${c.label} · ${value.length}`} width={270}>
      <PickList column={c} rows={rows} value={value} onValue={onValue} />
    </ChipMenu>
  );
}
function PickList<T>({ column: c, rows, value, onValue }: { column: Column<T>; rows: T[]; value: string[]; onValue: (v: string[]) => void }) {
  const [q, setQ] = useState("");
  const options = useMemo(() => {
    const m = new Map<string, number>(); for (const r of rows) { const v = c.value(r); if (!empty(v)) m.set(String(v), (m.get(String(v)) ?? 0) + 1); }
    return [...m].sort((a, b) => b[1] - a[1]);
  }, [c, rows]);
  const hits = q.trim() ? options.filter(([v]) => v.toLowerCase().includes(q.trim().toLowerCase())) : options, shown = hits.slice(0, 80);
  return (
    <>
      {options.length > 12 && <div className="rowin"><input aria-label={`Find in ${c.label}`} placeholder={`Find in ${c.label.toLowerCase()}…`} value={q} onChange={(e) => setQ(e.target.value)} /></div>}
      {shown.map(([v, n]) => (
        <label key={v}><input type="checkbox" checked={value.includes(v)} onChange={() => onValue(value.includes(v) ? value.filter((x) => x !== v) : [...value, v])} /><span className="l">{v}</span><span className="sub">{fmt(n)}</span></label>
      ))}
      {!hits.length && <div className="lbl">No matches</div>}
      <div className="foot"><span>{hits.length > shown.length ? `${fmt(hits.length - shown.length)} more: type to find them` : ""}</span>{value.length > 0 && <button onClick={() => onValue([])}>Clear</button>}</div>
    </>
  );
}
