import { useEffect, useMemo, useRef, useState, type ReactNode, type UIEvent } from "react";
import { Button, Checkbox, HTMLSelect, Icon, InputGroup, NonIdealState, Popover } from "@blueprintjs/core";

type Value = string | number | null | undefined;
export interface Column<T> {
  key: string; label: string; icon: string; width: number; help?: string; unit?: string; // unit: for money, shown in filters and the export
  value: (row: T) => Value; // what is sorted, filtered and exported
  cell?: (row: T) => ReactNode; // how it is shown, when that differs from the value
  num?: boolean; // right-aligned number, sorts high to low first, filters by range
  pick?: boolean; // filters by choosing one of its values
}
type Filter = { eq?: string; min?: string; max?: string };
interface Props<T> {
  id: string; columns: Column<T>[]; rows: T[]; rowId: (row: T) => string; unit: string;
  sort: { key: string; desc: boolean }; selectedId: string | null; onOpen: (id: string) => void; extra?: ReactNode;
}

const ROW = 32, OVER = 12;
const fmt = (n: number) => n.toLocaleString("en-US");
const order = new Intl.Collator("en", { sensitivity: "base", numeric: true });
const named = (c: { label: string; unit?: string }) => (c.unit ? `${c.label} (${c.unit})` : c.label);
const empty = (v: Value) => v == null || v === "";
const active = (f: Filter | undefined) => !!f && !!(f.eq || f.min || f.max);
const hiddenKey = (id: string) => `atlas.table.${id}.hidden`;
const loadHidden = (id: string): Set<string> => { try { return new Set(JSON.parse(localStorage.getItem(hiddenKey(id)) ?? "[]") as string[]); } catch { return new Set(); } };

/** Quotes a value; text that a spreadsheet would run as a formula is made plain text. */
const csv = (v: Value) => { if (empty(v)) return ""; const t = typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v); return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };

/** A sortable, filterable grid. Only the rows on screen are drawn, so it stays fast with tens of thousands of rows. */
export default function DataTable<T>({ id, columns, rows, rowId, unit, sort: first, selectedId, onOpen, extra }: Props<T>) {
  const [sort, setSort] = useState(first);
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
  const on = columns.filter((c) => active(filters[c.key]));

  const list = useMemo(() => {
    const tests = columns.filter((c) => active(filters[c.key])).map((c) => {
      const f = filters[c.key], min = f.min ? +f.min : -Infinity, max = f.max ? +f.max : Infinity;
      return (r: T) => { const v = c.value(r); return c.num ? !empty(v) && +v! >= min && +v! <= max : v === f.eq; };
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
  const setFilter = (key: string, f: Filter) => setFilters((x) => ({ ...x, [key]: { ...x[key], ...f } }));
  const sortBy = (c: Column<T>) => setSort((s) => (s.key === c.key ? { key: c.key, desc: !s.desc } : { key: c.key, desc: !!c.num }));
  const download = () => {
    const text = [columns.map((c) => csv(named(c))).join(","), ...list.map((r) => columns.map((c) => csv(c.value(r))).join(","))].join("\r\n");
    const a = document.createElement("a"), url = URL.createObjectURL(new Blob(["\ufeff", text], { type: "text/csv;charset=utf-8" }));
    a.href = url; a.download = `${id}-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <>
      <div className="dt-tools">
        <Popover placement="bottom-start" content={<Filters columns={columns} rows={rows} filters={filters} onFilter={setFilter} onClear={() => setFilters({})} />}>
          <Button small outlined icon="filter" text={on.length ? `Filter (${on.length})` : "Filter"} active={on.length > 0} />
        </Popover>
        <Popover placement="bottom-start" content={
          <div className="dt-pop dt-columns">{columns.slice(1).map((c) => <Checkbox key={c.key} checked={!hidden.has(c.key)} onChange={() => toggleColumn(c.key)} label={c.label} />)}</div>
        }><Button small outlined icon="column-layout" text="Columns" /></Popover>
        {extra}
        {on.map((c) => { const f = filters[c.key]; return (
          <button key={c.key} className="dt-chip" title="Remove this filter" onClick={() => setFilters((x) => { const n = { ...x }; delete n[c.key]; return n; })}>
            {named(c)}: {f.eq ?? [f.min && `from ${f.min}`, f.max && `to ${f.max}`].filter(Boolean).join(" ")} <Icon icon="small-cross" size={12} />
          </button>); })}
        <span className="spacer" />
        <span className="mono dim dt-count">{fmt(list.length)} {list.length === 1 ? unit.replace(/ies$/, "y").replace(/s$/, "") : unit}</span>
        <Button small intent="primary" icon="download" text="Export CSV" disabled={!list.length} onClick={download} />
      </div>
      <div className="dt-scroll" ref={box} onScroll={(e: UIEvent<HTMLDivElement>) => setTop(e.currentTarget.scrollTop)}>
        <table className="dt" style={{ width: shown.reduce((n, c) => n + c.width, 0) }} aria-rowcount={list.length + 1}>
          <colgroup>{shown.map((c) => <col key={c.key} style={{ width: c.width }} />)}</colgroup>
          <thead><tr>
            {shown.map((c) => (
              <th key={c.key} aria-sort={sort.key === c.key ? (sort.desc ? "descending" : "ascending") : "none"}>
                <button title={c.help ?? `Sort by ${c.label.toLowerCase()}`} onClick={() => sortBy(c)}>
                  <Icon icon={c.icon as never} size={12} /><span>{c.label}</span>{sort.key === c.key && <Icon icon={sort.desc ? "arrow-down" : "arrow-up"} size={12} className="dt-dir" />}
                </button>
              </th>
            ))}
          </tr></thead>
          <tbody>
            {from > 0 && <tr aria-hidden className="dt-gap"><td colSpan={shown.length} style={{ height: from * ROW }} /></tr>}
            {list.slice(from, to).map((r, i) => { const k = rowId(r); return (
              <tr key={k} aria-rowindex={from + i + 2} className={k === selectedId ? "on" : ""} onClick={(e) => { if (!(e.target as HTMLElement).closest("a")) onOpen(k); }}>
                {shown.map((c, j) => { const v = c.value(r), body = empty(v) ? null : c.cell ? c.cell(r) : c.num && typeof v === "number" ? fmt(v) : v; return (
                  <td key={c.key} className={c.num ? "num mono" : ""} title={typeof v === "string" ? v : undefined}>
                    {empty(v) ? <span className="dt-none">—</span> : j === 0 ? <button className="dt-name">{body}</button> : body}
                  </td>); })}
              </tr>); })}
            {to < list.length && <tr aria-hidden className="dt-gap"><td colSpan={shown.length} style={{ height: (list.length - to) * ROW }} /></tr>}
          </tbody>
        </table>
        {!list.length && <div className="dt-empty"><NonIdealState icon="search" title="No matches" description="Change the search or the filters." /></div>}
      </div>
    </>
  );
}

function Filters<T>({ columns, rows, filters, onFilter, onClear }: { columns: Column<T>[]; rows: T[]; filters: Record<string, Filter>; onFilter: (key: string, f: Filter) => void; onClear: () => void }) {
  const picks = useMemo(() => columns.filter((c) => c.pick).map((c) => {
    const m = new Map<string, number>(); for (const r of rows) { const v = c.value(r); if (!empty(v)) m.set(String(v), (m.get(String(v)) ?? 0) + 1); }
    return { c, options: [...m].sort((a, b) => b[1] - a[1]).slice(0, 80) };
  }), [columns, rows]);
  return (
    <div className="dt-pop">
      {picks.map(({ c, options }) => (
        <label key={c.key} className="dt-filter"><span>{c.label}</span>
          <HTMLSelect fill value={filters[c.key]?.eq ?? ""} onChange={(e) => onFilter(c.key, { eq: e.target.value || undefined })}
            options={[{ value: "", label: "Any" }, ...options.map(([v, n]) => ({ value: v, label: `${v} (${fmt(n)})` }))]} />
        </label>
      ))}
      {columns.filter((c) => c.num).map((c) => (
        <div key={c.key} className="dt-filter"><span>{named(c)}</span>
          <div className="dt-range">
            {(["min", "max"] as const).map((k) => <InputGroup key={k} small type="number" placeholder={k === "min" ? "From" : "To"} aria-label={`${c.label} ${k === "min" ? "from" : "to"}`} value={filters[c.key]?.[k] ?? ""} onChange={(e) => onFilter(c.key, { [k]: e.target.value || undefined })} />)}
          </div>
        </div>
      ))}
      <Button small minimal fill text="Clear filters" onClick={onClear} />
    </div>
  );
}
