import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@blueprintjs/core";
import type { Startup } from "../types";
import { CLUSTER_COLORS, type Answer, type Semantic } from "../semantic";
import { SECTORS, sectorOf } from "../sectors";
import { ROUND_BUCKETS, roundBucket } from "../buckets";
import { flag } from "../format";
import { Ic, isPhone, type IconKey } from "./ui";

/** Startups placed by what they do: alike ones sit together and are linked. A ball that turns, or a flat map. */
type Cat = { label: string; color: string };
type Dim = { key: string; label: string; icon: IconKey; cats: Cat[]; of: Int16Array };
const PALETTE = ["#4f5d59", "#d9784e", "#7c87e2", "#e0ad45", "#d77c9c", "#4e9c8b", "#9a6fb0", "#8aa05a", "#c4574f", "#5b8fb8"], OTHER = "#bdb7ae", DIM = "#dcd8d1", INK = "#1b1a18";
const YEARS: [string, string, number][] = [["2022 onwards", "#2c4b42", 2022], ["2018–2021", "#4a7466", 2018], ["2014–2017", "#6c9283", 2014], ["2008–2013", "#93ab9f", 2008], ["Before 2008", "#c9cfc4", 1]];
type NetworkMove = "in" | "out" | "reset";
export const moveNetwork = (detail: NetworkMove) => window.dispatchEvent(new CustomEvent<NetworkMove>("network-move", { detail }));

function dimensions(sem: Semantic, list: (Startup | undefined)[]): Dim[] {
  const fixed = (cats: Cat[], pick: (s: Startup) => number) => ({ cats, of: Int16Array.from(list, (s) => (s ? pick(s) : cats.length - 1)) });
  const count = new Map<string, number>(); for (const s of list) if (s) count.set(s.country, (count.get(s.country) ?? 0) + 1);
  const top = [...count].sort((a, b) => b[1] - a[1]).slice(0, PALETTE.length).map((x) => x[0]), cc = new Map(list.flatMap((s) => (s ? [[s.country, s.countryCode]] : [])));
  const sectors = [...SECTORS.map((x) => ({ label: x.key as string, color: x.color as string })), { label: "Other", color: OTHER }];
  const or = (i: number, last: number) => (i < 0 ? last : i);
  return [
    { key: "cluster", label: "Topic cluster", icon: "layers", cats: sem.clusters.map((c, i) => ({ label: c.label, color: CLUSTER_COLORS[i % CLUSTER_COLORS.length] })), of: Int16Array.from(sem.cl) },
    { key: "sector", label: "Sector", icon: "tag", ...fixed(sectors, (s) => or(sectors.findIndex((x) => x.label === sectorOf(s.industry).key), sectors.length - 1)) },
    { key: "country", label: "Country", icon: "globe", ...fixed([...top.map((c, i) => ({ label: `${flag(cc.get(c)!)} ${c}`, color: PALETTE[i] })), { label: "Other countries", color: OTHER }], (s) => or(top.indexOf(s.country), top.length)) },
    { key: "round", label: "Latest round", icon: "money", ...fixed(ROUND_BUCKETS.map((b) => ({ label: b.key, color: b.key === "No round data" ? OTHER : b.color })), (s) => ROUND_BUCKETS.findIndex((b) => b.key === roundBucket(s))) },
    { key: "founded", label: "Founded", icon: "calendar", ...fixed([...YEARS.map(([label, color]) => ({ label, color })), { label: "Unknown", color: OTHER }], (s) => (s.founded ? YEARS.findIndex((y) => s.founded! >= y[2]) : YEARS.length)) },
  ];
}

/** Fill the ball evenly, and work out the flat map from it. */
function places(sem: Semantic) {
  const n = sem.ids.length, p = Array.from({ length: n }, (_, i) => [sem.pos[i * 3], sem.pos[i * 3 + 1], sem.pos[i * 3 + 2]]);
  const mid = [0, 1, 2].map((d) => p.reduce((a, x) => a + x[d], 0) / n);
  p.forEach((x) => x.forEach((v, d) => { x[d] = v - mid[d]; }));
  const far = p.map((x) => Math.hypot(...x)).sort((a, b) => a - b)[Math.floor(n * 0.98)] || 1;
  return p.map((x) => {
    const l = Math.hypot(...x) || 1e-6, k = Math.min(0.98, (l / far) ** 0.75) / l, [a, b, c] = x.map((v) => v * k), r = Math.hypot(a, b, c), flat = r ** 0.85 * 1.05, turn = Math.atan2(c, a);
    return [a, b, c, Math.cos(turn) * flat, (b / r) * flat];
  });
}

export default function SemanticMap({ sem, byId, visible, selectedId, onSelect, flat, answer, ask, onAsk, panelOpen }: {
  sem: Semantic; byId: Map<string, Startup>; visible: Startup[]; selectedId: string | null; onSelect: (id: string | null) => void;
  flat: boolean; answer: Answer | null; ask: string; onAsk: (v: string) => void; panelOpen: boolean;
}) {
  const [dimKey, setDimKey] = useState("cluster"), [open, setOpen] = useState(() => !isPhone()), [list, setList] = useState(() => !isPhone());
  const [picked, setPicked] = useState<Record<string, number[]>>({}); // filters: chosen categories per dimension
  const [over, setOver] = useState<number | null>(null), [tip, setTip] = useState(-1);
  const canvas = useRef<HTMLCanvasElement>(null), tipBox = useRef<HTMLDivElement>(null);

  const nodes = useMemo(() => sem.ids.map((id) => byId.get(id)), [sem, byId]);
  const dims = useMemo(() => dimensions(sem, nodes), [sem, nodes]), dim = dims.find((d) => d.key === dimKey)!;
  const xyz = useMemo(() => places(sem), [sem]);
  const near = useMemo(() => { const m: number[][] = sem.ids.map(() => []); for (let i = 0; i < sem.links.length; i += 2) { m[sem.links[i]].push(sem.links[i + 1]); m[sem.links[i + 1]].push(sem.links[i]); } return m; }, [sem]);
  const size = useMemo(() => { const v = nodes.map((s) => s?.score ?? 0), lo = Math.min(...v), hi = Math.max(...v, lo + 1); return v.map((x) => 1.5 + 3.2 * ((x - lo) / (hi - lo)) ** 1.6); }, [nodes]);
  // Shown in colour: matches the site's own filters and every filter picked here.
  const inView = useMemo(() => new Set(visible.map((s) => s.id)), [visible]);
  const passes = (i: number, skip?: string) => !!nodes[i] && inView.has(sem.ids[i]) && dims.every((d) => d.key === skip || !picked[d.key]?.length || picked[d.key].includes(d.of[i]));
  const on = useMemo(() => sem.ids.map((_, i) => passes(i)), [sem, nodes, inView, picked, dims]);
  const counts = useMemo(() => { const c = dim.cats.map(() => 0); sem.ids.forEach((_, i) => { if (passes(i, dim.key)) c[dim.of[i]]++; }); return c; }, [sem, nodes, inView, picked, dim]);
  const found = useMemo(() => (answer ? [...answer.scores].flatMap(([id, c]) => { const i = sem.row.get(id)!; return on[i] ? [{ i, c }] : []; }) : null), [answer, sem, on]);
  const nOn = on.filter(Boolean).length, nPicked = Object.values(picked).reduce((n, l) => n + l.length, 0);
  const toggle = (k: string, i: number) => setPicked((p) => ({ ...p, [k]: p[k]?.includes(i) ? p[k].filter((x) => x !== i) : [...(p[k] ?? []), i] }));
  const sel = selectedId ? sem.row.get(selectedId) ?? -1 : -1;

  // The drawing loop reads the latest of everything from here.
  const live = { nodes, dim, xyz, near, size, on, found, sel, flat, over, panelOpen: panelOpen || (!!found?.length && list), onSelect };
  const now = useRef(live); now.current = live;
  const view = useRef({ yaw: 0.4, pitch: -0.22, zoom: 1, zoomT: 1, panX: 0, panY: 0, m: flat ? 1 : 0, hover: -1, drag: false, turnTo: null as number | null, shift: 0, lift: 0 });
  useEffect(() => { const v = view.current; if (!flat) { v.panX = 0; v.panY = 0; } }, [flat]);
  useEffect(() => { if (sel >= 0 && view.current.hover !== sel) view.current.turnTo = Math.atan2(-xyz[sel][0], xyz[sel][2]); }, [sel, xyz]); // bring a startup opened elsewhere to the front

  useEffect(() => {
    const cv = canvas.current!, ctx = cv.getContext("2d")!, n = sem.ids.length, v = view.current, still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const px = new Float32Array(n), py = new Float32Array(n), pz = new Float32Array(n), ps = new Float32Array(n), order = Uint32Array.from({ length: n }, (_, i) => i), delay = Float32Array.from({ length: n }, (_, i) => ((i * 7919) % 997) / 997 * 0.35);
    let W = 0, H = 0, D = 1, raf = 0, start = 0;
    const fit = () => { D = Math.min(devicePixelRatio || 1, 2); W = cv.clientWidth; H = cv.clientHeight; cv.width = W * D; cv.height = H * D; };
    const watch = new ResizeObserver(fit); watch.observe(cv); fit();
    const limit = (z: number) => Math.max(0.5, Math.min(6, z));

    let taken: [number, number, number][] = []; // names drawn in this frame; one that would cover another is left out
    const name = (i: number, strong: boolean) => {
      const t = now.current.nodes[i]?.name; if (!t) return;
      ctx.font = `${strong ? 600 : 500} 11.5px "Inter Tight Variable", "Helvetica Neue", Arial, sans-serif`; ctx.textBaseline = "middle"; ctx.lineWidth = 3; ctx.strokeStyle = "rgba(247,246,243,.92)"; ctx.fillStyle = strong ? INK : "#55524d";
      const x = px[i] + now.current.size[i] * ps[i] * Math.sqrt(v.zoom) * 1.6 + 6, end = x + ctx.measureText(t).width;
      if (taken.some(([a, b, y]) => x < b + 6 && end > a - 6 && Math.abs(py[i] - y) < 14)) return; taken.push([x, end, py[i]]);
      ctx.strokeText(t, x, py[i]); ctx.fillText(t, x, py[i]);
    };
    const frame = (at: number) => {
      raf = requestAnimationFrame(frame);
      const c = now.current; if (!W || !H) return;
      start ||= at; const intro = still ? 1 : Math.min(1, (at - start) / 1600), ease = (t: number) => 1 - (1 - t) ** 3;
      v.m += ((c.flat ? 1 : 0) - v.m) * (still ? 1 : 0.09); if (Math.abs((c.flat ? 1 : 0) - v.m) < 1e-3) v.m = c.flat ? 1 : 0;
      v.zoom += (v.zoomT - v.zoom) * 0.15;
      const focus = v.hover >= 0 ? v.hover : c.sel, m = v.m;
      if (v.turnTo != null) { let d = v.turnTo - v.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); v.yaw += d * 0.08; v.pitch += (-0.05 - v.pitch) * 0.08; if (Math.abs(d) < 0.002) v.turnTo = null; }
      else if (focus < 0 && !v.drag && !c.flat && !c.found && !still) v.yaw += 0.0013;
      const phone = W <= 820; v.shift += ((!phone && c.panelOpen ? Math.min(150, W * 0.1) : 0) - v.shift) * 0.12; v.lift += ((phone && c.panelOpen ? H * 0.2 : 0) - v.lift) * 0.12;
      const cy = Math.cos(v.yaw), sy = Math.sin(v.yaw), cp = Math.cos(v.pitch), sp = Math.sin(v.pitch), R = (phone && H > W ? W * 0.5 : Math.min(W, H) * 0.4) * v.zoom, cx = W / 2 + v.panX - v.shift, cyy = H / 2 + v.panY - v.lift, f = 3.4;
      for (let i = 0; i < n; i++) {
        const [a, b, d, x2, y2] = c.xyz[i], e = ease(Math.max(0, Math.min(1, (intro - delay[i]) / 0.65))), x = a * e, y = b * e, z = d * e;
        const x1 = x * cy + z * sy, z1 = -x * sy + z * cy, y1 = y * cp - z1 * sp, z2 = y * sp + z1 * cp, Z = z2 * (1 - m), s = f / (f - Z);
        px[i] = cx + (x1 + (x2 * e - x1) * m) * R * s; py[i] = cyy + (y1 + (y2 * e - y1) * m) * R * s; pz[i] = Z; ps[i] = s;
      }
      order.sort((a, b) => pz[a] - pz[b]);
      ctx.setTransform(D, 0, 0, D, 0, 0); ctx.clearRect(0, 0, W, H);
      const quiet = focus >= 0 || !!c.found, shown = Math.max(0, (intro - 0.35) / 0.65), hit = c.found ? new Set(c.found.map((x) => x.i)) : null, friends = focus >= 0 ? new Set(c.near[focus]) : null;
      // Links between startups alike in meaning, in colour within a category.
      ctx.lineWidth = 0.55; ctx.strokeStyle = `rgba(150,144,136,${(quiet ? 0.07 : 0.2) * shown})`; ctx.beginPath();
      for (let i = 0; i < sem.links.length; i += 2) { const a = sem.links[i], b = sem.links[i + 1]; if (c.on[a] && c.on[b]) { ctx.moveTo(px[a], py[a]); ctx.lineTo(px[b], py[b]); } }
      ctx.stroke();
      if (c.over != null && focus < 0) { ctx.strokeStyle = c.dim.cats[c.over].color; ctx.globalAlpha = 0.35 * shown; ctx.beginPath(); for (let i = 0; i < sem.links.length; i += 2) { const a = sem.links[i], b = sem.links[i + 1]; if (c.dim.of[a] === c.over && c.dim.of[b] === c.over && c.on[a] && c.on[b]) { ctx.moveTo(px[a], py[a]); ctx.lineTo(px[b], py[b]); } } ctx.stroke(); ctx.globalAlpha = 1; }
      if (focus >= 0) { ctx.strokeStyle = INK; ctx.globalAlpha = 0.45; ctx.lineWidth = 0.9; ctx.beginPath(); for (const b of c.near[focus]) { ctx.moveTo(px[focus], py[focus]); ctx.lineTo(px[b], py[b]); } ctx.stroke(); ctx.globalAlpha = 1; }
      const zs = Math.sqrt(v.zoom), fade = Math.min(1, intro * 3);
      for (let k = 0; k < n; k++) {
        const i = order[k], cat = c.dim.of[i], lit = c.on[i] && (c.over == null || c.over === cat); let a = 0.4 + 0.6 * ((pz[i] + 1) / 2 * (1 - m) + m), r = c.size[i] * ps[i] * zs, col = lit ? c.dim.cats[cat].color : DIM;
        if (!c.nodes[i]) continue;
        if (!c.on[i]) a *= 0.5;
        if (focus >= 0) { if (i === focus) { a = 1; r *= 1.8; col = c.dim.cats[cat].color; } else if (friends!.has(i)) { a = Math.max(a, 0.95); r *= 1.3; col = c.dim.cats[cat].color; } else a *= hit?.has(i) ? 0.7 : 0.25; }
        else if (hit) { if (hit.has(i)) { a = 1; r *= 1.5; } else { a *= 0.3; col = DIM; } }
        ctx.globalAlpha = a * fade; ctx.fillStyle = col; ctx.beginPath(); ctx.arc(px[i], py[i], r, 0, 6.2832); ctx.fill();
      }
      ctx.globalAlpha = 1; taken = [];
      if (focus >= 0) { ctx.strokeStyle = INK; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(px[focus], py[focus], c.size[focus] * ps[focus] * zs * 1.8 + 4, 0, 6.2832); ctx.stroke(); if (v.hover < 0) name(focus, true); for (const b of c.near[focus].slice(0, 8)) name(b, false); }
      else if (c.found) for (const x of c.found.slice(0, 10)) name(x.i, true);
      const t = tipBox.current; if (t && v.hover >= 0) { let x = px[v.hover] + 14, y = py[v.hover] - t.offsetHeight - 10; if (x + t.offsetWidth > W - 10) x = px[v.hover] - t.offsetWidth - 14; if (y < 10) y = py[v.hover] + 14; t.style.transform = `translate(${Math.max(8, x)}px, ${y}px)`; }
    };
    raf = requestAnimationFrame(frame);

    const pick = (mx: number, my: number, least = 7) => {
      const c = now.current; let best = -1, bz = -9, bd = 1e9;
      for (let i = 0; i < n; i++) { if (!c.on[i]) continue; const d = (px[i] - mx) ** 2 + (py[i] - my) ** 2, r = Math.max(least, c.size[i] * ps[i] * 2); if (d < r * r && (least > 7 ? d < bd : pz[i] > bz + 0.05 || (Math.abs(pz[i] - bz) <= 0.05 && d < bd))) { best = i; bz = pz[i]; bd = d; } }
      return best;
    };
    const hover = (i: number) => { if (i !== v.hover) { v.hover = i; setTip(i); cv.classList.toggle("pointing", i >= 0); } };
    const fingers = new Map<number, [number, number]>(); let drag: { x: number; y: number; yaw: number; pitch: number; panX: number; panY: number; moved: boolean } | null = null, pinch: { d: number; x: number; y: number; zoom: number; panX: number; panY: number } | null = null;
    const pos = (e: PointerEvent): [number, number] => { const b = cv.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
    const grab = (x: number, y: number, moved: boolean) => ({ x, y, yaw: v.yaw, pitch: v.pitch, panX: v.panX, panY: v.panY, moved });
    const two = () => { const [a, b] = [...fingers.values()]; return { d: Math.max(10, Math.hypot(a[0] - b[0], a[1] - b[1])), x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 }; };
    const down = (e: PointerEvent) => { cv.setPointerCapture(e.pointerId); const p = pos(e); fingers.set(e.pointerId, p); v.turnTo = null; v.drag = true; if (fingers.size === 2) { pinch = { ...two(), zoom: v.zoomT, panX: v.panX, panY: v.panY }; hover(-1); } else if (fingers.size === 1) drag = grab(p[0], p[1], false); };
    const move = (e: PointerEvent) => {
      const [x, y] = pos(e); if (fingers.has(e.pointerId)) fingers.set(e.pointerId, [x, y]);
      if (pinch) { if (fingers.size < 2) return; const s = two(); v.zoom = v.zoomT = limit(pinch.zoom * s.d / pinch.d); if (now.current.flat) { const g = v.zoomT / pinch.zoom; v.panX = s.x - W / 2 - (pinch.x - W / 2 - pinch.panX) * g; v.panY = s.y - H / 2 - (pinch.y - H / 2 - pinch.panY) * g; } return; }
      if (!drag) return hover(e.pointerType === "touch" ? -1 : pick(x, y));
      const dx = x - drag.x, dy = y - drag.y; if (Math.abs(dx) + Math.abs(dy) > 3) { drag.moved = true; cv.classList.add("dragging"); hover(-1); }
      if (drag.moved) { if (now.current.flat) { v.panX = drag.panX + dx; v.panY = drag.panY + dy; } else { v.yaw = drag.yaw + dx * 0.006; v.pitch = Math.max(-1.3, Math.min(1.3, drag.pitch + dy * 0.006)); } }
    };
    const up = (e: PointerEvent) => {
      fingers.delete(e.pointerId);
      if (pinch) { pinch = null; const p = [...fingers.values()][0]; drag = p ? grab(p[0], p[1], true) : null; v.drag = !!drag; return; }
      const d = drag; drag = null; v.drag = false; cv.classList.remove("dragging");
      if (d && !d.moved && e.type === "pointerup") { const [x, y] = pos(e), i = pick(x, y, e.pointerType === "touch" ? 20 : 7); now.current.onSelect(i >= 0 ? sem.ids[i] : null); }
    };
    const out = () => { if (!drag) hover(-1); };
    const wheel = (e: WheelEvent) => { e.preventDefault(); const z = limit(v.zoomT * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0012))); if (now.current.flat) { const g = z / v.zoomT, b = cv.getBoundingClientRect(), x = e.clientX - b.left - W / 2 + v.shift, y = e.clientY - b.top - H / 2; v.panX = x - (x - v.panX) * g; v.panY = y - (y - v.panY) * g; } v.zoomT = z; };
    const button = (e: Event) => { const d = (e as CustomEvent<NetworkMove>).detail; if (d === "reset") Object.assign(v, { zoomT: 1, panX: 0, panY: 0, pitch: -0.22, turnTo: null }); else v.zoomT = limit(v.zoomT * (d === "in" ? 1.3 : 1 / 1.3)); };
    cv.addEventListener("pointerdown", down); cv.addEventListener("pointermove", move); cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up); cv.addEventListener("pointerleave", out); cv.addEventListener("wheel", wheel, { passive: false }); window.addEventListener("network-move", button);
    return () => { cancelAnimationFrame(raf); watch.disconnect(); window.removeEventListener("network-move", button); cv.removeEventListener("pointerdown", down); cv.removeEventListener("pointermove", move); cv.removeEventListener("pointerup", up); cv.removeEventListener("pointercancel", up); cv.removeEventListener("pointerleave", out); cv.removeEventListener("wheel", wheel); };
  }, [sem]);

  const t = tip >= 0 ? nodes[tip] : undefined, cat = tip >= 0 ? dim.cats[dim.of[tip]] : null;
  return (
    <>
      <canvas ref={canvas} className="network" role="img" aria-label={`Network map of ${nOn} startups, placed by what they do`} />
      <div ref={tipBox} className={`network-tip card ${t ? "show" : ""}`} aria-hidden={!t}>
        {t && <><b>{t.name}</b><span>{t.product ?? t.industry}</span><em><i style={{ background: cat!.color }} />{cat!.label}<span>{near[tip].length} similar</span></em></>}
      </div>
      <div className="ui network-left">
        <div className="views">
          <nav className="rail card" aria-label="Colour and filter by">
            <button aria-expanded={open} aria-label={open ? "Hide panel" : "Show panel"} data-tip={open ? "Hide panel" : "Show panel"} onClick={() => setOpen(!open)}><Ic k="panel" /></button><hr />
            {dims.map((d) => <button key={d.key} data-name={d.label} data-tip={d.label} aria-label={d.label} aria-pressed={d.key === dimKey} className={`${d.key === dimKey ? "on" : ""} ${picked[d.key]?.length ? "lock" : ""}`} style={{ ["--lock" as string]: INK }}
              onClick={() => { if (d.key === dimKey) setOpen(!open); else { setDimKey(d.key); setOver(null); setOpen(true); } }}><Ic k={d.icon} /></button>)}
          </nav>
          {open && <div className="legend card">
            <div className="head"><span>{dim.label}</span><span className="dim">{nPicked ? `${nPicked} filter${nPicked > 1 ? "s" : ""}` : "Click to filter"}</span><button aria-label="Hide panel" title="Hide panel" onClick={() => setOpen(false)}><Ic k="back" /></button></div>
            <div className="legend-body" onMouseLeave={() => setOver(null)}>
              {dim.cats.map((c, i) => { const yes = picked[dim.key]?.includes(i); return (counts[i] > 0 || yes) && (
                <button key={c.label} title={c.label} aria-pressed={!!yes} className={`trend-tab ${yes ? "on" : picked[dim.key]?.length ? "off" : ""}`} onMouseEnter={() => setOver(i)} onClick={() => { toggle(dim.key, i); setOver(null); }}><i style={{ background: c.color }} /><span>{c.label}</span><span className="n">{counts[i].toLocaleString("en-US")}</span></button>); })}
              {nPicked > 0 && <button className="trend-tab" onClick={() => setPicked({})}><Ic k="close" /><span>Clear filters</span></button>}
            </div>
          </div>}
        </div>
      </div>
      <form className="ui network-ask" onSubmit={(e) => { e.preventDefault(); if (found?.length) { setList(true); if (isPhone()) (document.activeElement as HTMLElement | null)?.blur(); } }}>
        <div className="card">
          <Ic k="search" /><input aria-label="Search by meaning" placeholder={isPhone() ? "Search by meaning…" : "Search by meaning, for example “robots for warehouses”"} value={ask} onChange={(e) => { onAsk(e.target.value); if (!isPhone()) setList(true); }} />
          {ask && <button type="button" aria-label="Clear search" onClick={() => onAsk("")}><Ic k="close" /></button>}
        </div>
        {ask.trim() && <span className="hint">{!answer ? "Searching…" : found!.length ? <>{found!.length} close matches{!list && !panelOpen && <> · <button type="button" onClick={() => setList(true)}>Show list</button></>}</> : answer.scores.size ? "No matches with these filters" : "No startups close to this. Try describing what the startup makes."}{answer && answer.unknown.length > 0 && ` · not used: ${[...new Set(answer.unknown)].slice(0, 3).join(", ")}`}</span>}
      </form>
      {list && !panelOpen && !!found?.length && (
        <aside className="panel right side-detail" aria-label="Matches">
          <div className="inspector-head"><span className="inspector-type"><i style={{ background: INK }} />Closest in meaning</span><Button minimal small icon="cross" aria-label="Close" onClick={() => setList(false)} /></div>
          <h2 className="inspector-title">{ask}</h2>
          <div className="network-list">{found.map(({ i, c }) => <button key={sem.ids[i]} onClick={() => onSelect(sem.ids[i])}><i style={{ background: dim.cats[dim.of[i]].color }} /><span><b>{nodes[i]!.name}</b><em>{nodes[i]!.product ?? nodes[i]!.industry}</em></span><span className="mono dim">{c.toFixed(2)}</span></button>)}</div>
          <p className="dim does-note">1 is the same meaning, 0 is unrelated. Only startups read by AI so far are included.</p>
        </aside>
      )}
      <div className="ui bl network-stats"><div className="stats"><span><b>{nOn.toLocaleString("en-US")}</b> {nOn < sem.ids.length ? `of ${sem.ids.length.toLocaleString("en-US")} ` : ""}startups read by AI so far</span>{nOn === sem.ids.length && <span><b>{(sem.links.length / 2).toLocaleString("en-US")}</b> links</span>}{selectedId && sel < 0 && <span>This company is not on this map yet</span>}</div></div>
    </>
  );
}
