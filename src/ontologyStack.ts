/**
 * The ontology drawn as a 3D stack on a canvas: open sources on the ground, the scrapers, the data and the processing on it,
 * the user's view and the connected objects above, and the pages of the site floating on top. Texts and controls are in
 * components/OntologyView.tsx; this file only knows shapes, positions and the pointer.
 */
export type LayerKey = "apps" | "graph" | "view" | "learn" | "store" | "collect" | "sources";
export type SourceGroup = "discovery" | "enrichment" | "signal" | "world";
type P2 = [number, number]; type Box = [number, number, number, number];
export interface Part { k: string; layer: LayerKey; name: string; shape: string; x: number; y: number; to: string[]; group?: SourceGroup; live?: boolean } // live: read straight by the map, nothing is stored
export interface StackState { sel: string | null; off: Set<string>; notes: Partial<Record<LayerKey, string>> } // off: switched off by the user, drawn faint

/** Top to bottom. box = [x0, y0, x1, y1], z = underside, h = thickness; without a box the parts stand on the ground or float. */
export const LAYERS: Record<LayerKey, { name: string; color: string; box?: Box; z: number; h: number }> = {
  apps: { name: "What you use", color: "#d9784e", z: 12.6, h: 0 },
  graph: { name: "Connected objects", color: "#3f74d8", box: [-7, -7, 7, 7], z: 6.6, h: 1 },
  view: { name: "Your view", color: "#c06c84", box: [-7, -7, 7, 7], z: 3.4, h: 1 },
  learn: { name: "Understand", color: "#7c87e2", box: [1.4, 1.4, 11.4, 11.4], z: 0, h: 1 },
  store: { name: "Store", color: "#d9a441", box: [3.2, -10, 10.4, -0.6], z: 0, h: 1 },
  collect: { name: "Collect", color: "#4e9c8b", box: [-10, 3.2, -0.6, 10.4], z: 0, h: 1 },
  sources: { name: "Open sources", color: "#8f8a83", z: 0, h: 0 },
};
export const ORDER = Object.keys(LAYERS) as LayerKey[];
export const isLayer = (k: string): k is LayerKey => k in LAYERS;

/** Relations drawn on the surface of the object layer, and the objects each page reads. */
export const RELATIONS: [string, string, string][] = [["company", "investor", "backed by"], ["company", "round", "raised"], ["investor", "round", "led"], ["company", "founder", "founded by"], ["company", "signal", "involved in"], ["company", "topic", "belongs to"], ["company", "country", "based in"], ["country", "place", "contains"]];
const USES: Record<string, string[]> = { map: ["company", "place"], table: ["company", "investor"], trendpage: ["company", "signal"], investorpage: ["investor", "round"], semantic: ["topic"], signalpage: ["signal", "country"], card: ["company", "founder"] };

/** Where the sources stand: companies on the left, details and events in front, the physical world on the right. */
export function sourceSpot(group: SourceGroup, i: number): P2 {
  if (group === "discovery") return [i % 2 ? -16 : -13.3, 0.6 + (i >> 1) * 2.5];
  if (group === "enrichment") return [-8.4 + (i % 4) * 2.7, 13.4 + (i >> 2) * 2.6];
  if (group === "signal") return [-8.4 + i * 2.7, 18.6];
  return [i % 2 ? 16 : 13.3, -8.8 + (i >> 1) * 2.7];
}
const CAPTIONS: [string, number, number][] = [["Companies", -16.8, 15], ["Company details", -1.4, 16.1], ["Events", 1.2, 18.7], ["Physical world", 12.4, -1.3]];

const INK = "#1b1a18", EDGE = "#a9a59e", SOFT = "#d9d5cd", FONT = '"Inter Tight Variable","Helvetica Neue",Arial,sans-serif';
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

export function createStack(cv: HTMLCanvasElement, parts: Part[], onPick: (k: string | null) => void) {
  const cx = cv.getContext("2d")!, still = matchMedia("(prefers-reduced-motion: reduce)");
  const N = new Map(parts.map((p) => [p.k, p])), kids = (l: LayerKey) => parts.filter((p) => p.layer === l);
  let st: StackState = { sel: null, off: new Set(), notes: {} };
  const v = { hover: null as string | null, yaw: 0.785, pitch: 0.56, zoom: 1, px: 0, py: 0, s: 0, x: 0, y: 0, w: 0, h: 0, W: 0, H: 0, raf: 0, dirty: true, seen: performance.now(), last: 0, t: 0 };
  const lay = Object.fromEntries(ORDER.map((k) => [k, { dz: 0, a: 1 }])) as Record<LayerKey, { dz: number; a: number }>;
  const layerOf = (k: string | null): LayerKey | null => (!k ? null : isLayer(k) ? k : N.get(k)?.layer ?? null);

  /* ---------- camera */
  // Picking a layer lifts what covers it out of the way and fades the rest.
  function goal(k: LayerKey): P2 {
    const f = layerOf(st.sel);
    if (!f || f === "apps" || (f === "graph" && k === "apps")) return [0, 1];
    if (f === "graph") return k === "graph" ? [3, 1] : [3, k === "sources" ? 0.12 : 0.28];
    if (f === "view") return k === "graph" || k === "apps" ? [7, 0] : k === "view" ? [0, 1] : [0, k === "sources" ? 0.12 : 0.35];
    if (k === f) return [0, 1];
    if (k === "sources") return [0, f === "collect" ? 0.45 : 0.2];
    if (f === "sources" && (k === "collect" || k === "store")) return [0, 1];
    return ORDER.indexOf(k) < 3 ? [8, 0] : [0, 0.3];
  }
  const proj = (x: number, y: number, z: number): P2 => { const c = Math.cos(v.yaw), s = Math.sin(v.yaw); return [x * c - y * s, (x * s + y * c) * Math.sin(v.pitch) - z * Math.cos(v.pitch)]; };
  const P = (x: number, y: number, z: number): P2 => { const p = proj(x, y, z); return [v.W + (p[0] - v.x) * v.s, v.H + (p[1] - v.y) * v.s]; };
  const depth = (p: { x: number; y: number }) => p.x * Math.sin(v.yaw) + p.y * Math.cos(v.yaw);
  const topOf = (k: LayerKey) => LAYERS[k].z + LAYERS[k].h + lay[k].dz;
  function frameBox(): Box {
    const f = layerOf(st.sel), pts: P2[] = [], add = (b: Box, z: number) => { for (const x of [b[0], b[2]]) for (const y of [b[1], b[3]]) pts.push(proj(x, y, z)); };
    const around = (list: Part[], w: number, d: number, z: number) => { for (const n of list) add([n.x - w, n.y - d, n.x + w, n.y + d], z); };
    if (!f || f === "apps") { around(kids("apps"), 2.4, 1.8, LAYERS.apps.z + 1); add([-10, -7, 11.4, 11.4], 0); if (!f) around(kids("sources"), 1, 1, 0); }
    else if (f === "sources") {
      const g = N.get(st.sel!)?.group;
      around(g ? kids("sources").filter((n) => n.group === g) : kids("sources"), 1.6, 1.6, 0);
      if (g !== "world") add(LAYERS.collect.box!, 1); if (!g || g === "world") add(LAYERS.store.box!, 1);
    } else { const l = LAYERS[f], b = l.box!; add(b, l.z + l.h + 1.2); add(b, l.z); if (f === "graph") add(b, l.z - 6); }
    const X = pts.map((p) => p[0]), Y = pts.map((p) => p[1]);
    return [Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y)];
  }
  function aim(): [number, number, number] { // the free part of the page, between the list and the panel
    const r = cv.getBoundingClientRect(), wide = r.width > 820, l = r.width > 1080 ? 250 : 16, rr = wide ? 404 : 16, t = wide ? 62 : 58, b = wide ? 26 : 14;
    v.w = r.width; v.h = r.height; v.W = (l + r.width - rr) / 2 + v.px; v.H = (t + r.height - b) / 2 + v.py;
    const q = frameBox();
    return [Math.max(2, Math.min((r.width - l - rr) / (q[2] - q[0]), (r.height - t - b) / (q[3] - q[1]), 46) * 0.96 * v.zoom), (q[0] + q[2]) / 2, (q[1] + q[3]) / 2];
  }

  /* ---------- drawing */
  const mix = (c: string, k: number) => { const n = parseInt(c.slice(1), 16), f = (x: number) => Math.round(x + (255 - x) * k); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; };
  const tint = (c: string) => [mix(c, 0.72), mix(c, 0.45), mix(c, 0.25)];
  function poly(ps: P2[], fill?: string, stroke?: string) { cx.beginPath(); ps.forEach((p, i) => (i ? cx.lineTo(...p) : cx.moveTo(...p))); cx.closePath(); if (fill) { cx.fillStyle = fill; cx.fill(); } if (stroke) { cx.strokeStyle = stroke; cx.lineWidth = 1; cx.stroke(); } }
  function box(x0: number, y0: number, x1: number, y1: number, z: number, h: number, c?: string[] | null, edge = EDGE) { // only the two near sides can be seen
    const f = c ?? ["#fff", "#eeedea", "#e3e1dd"];
    poly([P(x0, y1, z), P(x1, y1, z), P(x1, y1, z + h), P(x0, y1, z + h)], f[1], edge); poly([P(x1, y0, z), P(x1, y1, z), P(x1, y1, z + h), P(x1, y0, z + h)], f[2], edge); poly([P(x0, y0, z + h), P(x1, y0, z + h), P(x1, y1, z + h), P(x0, y1, z + h)], f[0], edge);
  }
  const cbox = (x: number, y: number, z: number, w: number, d: number, h: number, c?: string[] | null) => box(x - w / 2, y - d / 2, x + w / 2, y + d / 2, z, h, c);
  function disc(x: number, y: number, z: number, r: number, fill?: string, stroke?: string, w = 1, dash: number[] = []) { const p = P(x, y, z); cx.beginPath(); cx.ellipse(p[0], p[1], r * v.s, r * v.s * Math.sin(v.pitch), 0, 0, 7); if (fill) { cx.fillStyle = fill; cx.fill(); } if (stroke) { cx.strokeStyle = stroke; cx.lineWidth = w; cx.setLineDash(dash); cx.stroke(); cx.setLineDash([]); } }
  function cyl(x: number, y: number, z: number, r: number, h: number, c?: string | null) { const a = P(x, y, z), b = P(x, y, z + h), rx = r * v.s, ry = rx * Math.sin(v.pitch); cx.beginPath(); cx.ellipse(a[0], a[1], rx, ry, 0, 0, Math.PI); cx.lineTo(b[0] - rx, b[1]); cx.ellipse(b[0], b[1], rx, ry, 0, Math.PI, 0, true); cx.closePath(); cx.fillStyle = c ? mix(c, 0.45) : "#e9e7e3"; cx.fill(); cx.strokeStyle = EDGE; cx.lineWidth = 1; cx.stroke(); disc(x, y, z + h, r, c ? mix(c, 0.75) : "#fff", EDGE); }
  const ball = (x: number, y: number, z: number, r: number, c: string) => { const p = P(x, y, z); cx.beginPath(); cx.arc(p[0], p[1], r * v.s, 0, 7); cx.fillStyle = c; cx.fill(); cx.strokeStyle = "#fff"; cx.lineWidth = 1; cx.stroke(); };
  const line = (a: P2, b: P2, c: string, w = 1) => { cx.beginPath(); cx.moveTo(...a); cx.lineTo(...b); cx.strokeStyle = c; cx.lineWidth = w; cx.stroke(); };
  const path = (pts: P2[], c: string, w: number) => { cx.beginPath(); pts.forEach(([x, y], i) => (i ? cx.lineTo(x, y) : cx.moveTo(x, y))); cx.strokeStyle = c; cx.lineWidth = w; cx.stroke(); };
  const spot = (x: number, y: number, r: number, c: string) => { cx.beginPath(); cx.arc(x, y, r, 0, 7); cx.fillStyle = c; cx.fill(); };
  function onPlane(o: number[], ux: number[], uy: number[], fn: () => void) { // flat drawing on a surface: o is the origin, ux and uy where one unit leads
    const a = P(o[0], o[1], o[2]), b = P(o[0] + ux[0], o[1] + ux[1], o[2] + ux[2]), c = P(o[0] + uy[0], o[1] + uy[1], o[2] + uy[2]);
    cx.save(); cx.transform(b[0] - a[0], b[1] - a[1], c[0] - a[0], c[1] - a[1], a[0], a[1]); fn(); cx.restore();
  }
  const onTop = (x: number, y: number, z: number, fn: () => void) => onPlane([x, y, z], [1, 0, 0], [0, 1, 0], fn);
  const text = (s: string, x: number, y: number, size: number, c = INK, al: CanvasTextAlign = "left") => { cx.save(); cx.translate(x, y); cx.scale(size / 20, size / 20); cx.font = `500 20px ${FONT}`; cx.fillStyle = c; cx.textAlign = al; cx.textBaseline = "middle"; cx.fillText(s, 0, 0); cx.restore(); };

  const chart = (x: number, y: number, z: number, fn: () => void) => { cbox(x, y, z, 1.9, 1.5, 0.14); onTop(x - 0.95, y - 0.75, z + 0.15, fn); };
  const S: Record<string, (x: number, y: number, z: number, c: string) => void> = { // small models standing on a layer
    cube(x, y, z, c) { cbox(x, y, z, 1.5, 1.5, 0.9, tint(c)); },
    stack(x, y, z, c) { for (let i = 0; i < 4; i++) cbox(x, y, z + i * 0.24, 1.5, 1.2, 0.12, i === 3 ? tint(c) : null); },
    paper(x, y, z, c) { for (let i = 0; i < 3; i++) cbox(x + 0.12 * (2 - i), y - 0.12 * (2 - i), z + i * 0.2, 1.5, 1.9, 0.1); onTop(x - 0.75, y - 0.95, z + 0.51, () => { cx.fillStyle = c; cx.fillRect(0.2, 0.22, 0.8, 0.16); cx.fillStyle = "#bdb9b2"; for (let i = 0; i < 5; i++) cx.fillRect(0.2, 0.58 + i * 0.22, i === 4 ? 0.6 : 1.1, 0.07); }); },
    db(x, y, z, c) { for (let i = 0; i < 3; i++) cyl(x, y, z + i * 0.48, 0.85, 0.42, i === 2 ? c : null); },
    grid(x, y, z, c) { const h = [0.3, 0.9, 0.5, 1.1, 0.7, 0.25, 1, 0.45, 0.8]; for (let i = 0; i < 9; i++) cbox(x - 0.55 + (i % 3) * 0.55, y - 0.55 + Math.floor(i / 3) * 0.55, z, 0.42, 0.42, h[i], i % 2 ? tint(c) : null); },
    cluster(x, y, z, c) { const q = [[-0.6, -0.5, 0.9], [0.5, -0.6, 0.6], [0, 0, 1.2], [-0.55, 0.5, 0.5], [0.6, 0.45, 0.9]]; for (const [a, b, h] of q) line(P(x + a, y + b, z), P(x + a, y + b, z + h), EDGE); for (const i of [0, 1, 3, 4]) line(P(x + q[i][0], y + q[i][1], z + q[i][2]), P(x, y, z + 1.2), mix(c, 0.3)); q.forEach(([a, b, h], i) => ball(x + a, y + b, z + h, i === 2 ? 0.24 : 0.16, i === 2 ? c : mix(c, 0.35))); },
    rack(x, y, z, c) { for (let i = 0; i < 3; i++) { cbox(x, y, z + i * 0.42, 1.5, 1.3, 0.34, i === 2 ? tint(c) : null); onPlane([x - 0.75, y + 0.65, z + i * 0.42 + 0.17], [1, 0, 0], [0, 0, -1], () => { cx.fillStyle = c; cx.fillRect(0.15, -0.05, 0.1, 0.1); cx.fillRect(0.35, -0.05, 0.1, 0.1); cx.fillStyle = "#bdb9b2"; cx.fillRect(0.7, -0.04, 0.6, 0.08); }); } },
    plus(x, y, z, c) { cbox(x, y, z, 1.4, 1.4, 0.5); onTop(x, y, z + 0.51, () => { cx.fillStyle = c; cx.fillRect(-0.45, -0.1, 0.9, 0.2); cx.fillRect(-0.1, -0.45, 0.2, 0.9); }); },
    fork(x, y, z, c) { const q = [[-0.6, -0.5], [0.6, -0.5], [0, -0.75]]; for (const p of q) line(P(x + p[0], y + p[1], z + 0.4), P(x, y + 0.55, z + 0.4), c, 1.5); for (const p of q) cbox(x + p[0], y + p[1], z, 0.42, 0.42, 0.4); cbox(x, y + 0.55, z, 0.6, 0.6, 0.55, tint(c)); },
    queue(x, y, z, c) { for (let i = 0; i < 4; i++) cbox(x - 0.75 + i * 0.5, y, z, 0.38, 0.9, i < 2 ? 0.7 : 0.35, i < 2 ? tint(c) : null); },
    bars(x, y, z, c) { [0.35, 0.65, 0.95, 1.35].forEach((h, i) => cbox(x - 0.72 + i * 0.48, y, z, 0.38, 0.8, h, i === 3 ? tint(c) : null)); },
    chart(x, y, z, c) { chart(x, y, z, () => { for (let i = 1; i < 4; i++) path([[0.15, i * 0.36], [1.75, i * 0.36]], "#e4e1dc", 0.03); path([[0.2, 1.2], [0.6, 0.95], [1, 1], [1.65, 0.3]], c, 0.09); }); },
    pulse(x, y, z, c) { chart(x, y, z, () => path([[0.15, 0.8], [0.55, 0.8], [0.75, 0.3], [1.05, 1.25], [1.25, 0.8], [1.75, 0.8]], c, 0.1)); },
    pin(x, y, z, c) { disc(x, y, z + 0.02, 0.7, mix(c, 0.8), EDGE); line(P(x, y, z), P(x, y, z + 1.1), EDGE, 1.5); ball(x, y, z + 1.25, 0.36, c); },
    sliders(x, y, z, c) { chart(x, y, z, () => [0.38, 0.75, 1.12].forEach((yy, i) => { path([[0.25, yy], [1.65, yy]], "#bdb9b2", 0.06); spot([1.2, 0.6, 1.35][i], yy, 0.14, c); })); },
    lock(x, y, z, c) { const p = P(x, y, z + 0.8); cx.beginPath(); cx.arc(p[0], p[1] - 0.1 * v.s, 0.36 * v.s, Math.PI, 0); cx.strokeStyle = "#8f8a83"; cx.lineWidth = 0.14 * v.s; cx.stroke(); cbox(x, y, z, 1.3, 0.9, 0.75, tint(c)); },
    person(x, y, z, c) { for (const [a, b, k] of [[-0.55, -0.35, 0], [0.55, -0.35, 0], [0, 0.35, 1]]) { cyl(x + a, y + b, z, 0.3, 0.6, k ? c : null); ball(x + a, y + b, z + 0.95, 0.24, k ? c : "#cfcac2"); } },
    office(x, y, z, c) { cbox(x - 0.35, y - 0.1, z, 1, 1.3, 1.5); onPlane([x - 0.85, y + 0.55, z + 1.5], [1, 0, 0], [0, 0, -1], () => { cx.fillStyle = c; for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) cx.fillRect(0.18 + j * 0.4, 0.22 + i * 0.4, 0.24, 0.2); }); cbox(x + 0.6, y + 0.25, z, 0.8, 1, 0.7, tint(c)); },
    bank(x, y, z, c) { cbox(x, y, z, 1.8, 1.4, 0.18); for (const a of [-0.65, -0.22, 0.22, 0.65]) cyl(x + a, y + 0.3, z + 0.18, 0.12, 0.75); cbox(x, y, z + 0.93, 1.8, 1.4, 0.24, tint(c)); },
    coins(x, y, z, c) { [[-0.45, -0.3, 2], [0.45, -0.3, 4], [0, 0.45, 3]].forEach(([a, b, n], i) => { for (let j = 0; j < n; j++) cyl(x + a, y + b, z + j * 0.22, 0.4, 0.2, i === 1 && j === n - 1 ? c : null); }); },
    flag(x, y, z, c) { disc(x, y, z + 0.02, 0.8, "#fff", EDGE); line(P(x - 0.3, y, z), P(x - 0.3, y, z + 1.8), "#8f8a83", 2); onPlane([x - 0.3, y, z + 1.8], [1, 0, 0], [0, 0, -1], () => { cx.fillStyle = c; cx.fillRect(0, 0, 1.15, 0.7); }); },
    hills(x, y, z, c) { const cone = (a: number, b: number, r: number, h: number, on: boolean) => { const p = P(x + a, y + b, z + h), q = P(x + a, y + b, z), R = r * v.s; poly([[q[0] - R, q[1]], p, [q[0] + R * 0.25, q[1] + R * 0.5]], on ? mix(c, 0.6) : "#fff", EDGE); poly([p, [q[0] + R, q[1]], [q[0] + R * 0.25, q[1] + R * 0.5]], on ? mix(c, 0.3) : "#e3e1dd", EDGE); }; cone(-0.4, -0.3, 0.75, 1.1, false); cone(0.3, 0.25, 0.9, 1.5, true); },
    web(x, y, z, c) { const q = [[-0.8, -0.5], [0.8, -0.6], [-0.6, 0.7], [0.75, 0.6]]; for (const [a, b] of q) { line(P(x, y, z + 0.5), P(x + a, y + b, z + 0.25), c, 1.5); } for (const [a, b] of q) cyl(x + a, y + b, z, 0.24, 0.25); cyl(x, y, z, 0.4, 0.5, c); },
  };
  const A: Record<string, (c: string) => void> = { // what is shown on each floating page, 4.4 by 3.2
    "a-map"(c) { path([[0.5, 0.7], [1.3, 0.45], [2, 0.8], [2.9, 0.5], [3.8, 0.8], [3.9, 1.7], [3, 2.2], [2.2, 1.9], [1.4, 2.2], [0.6, 1.8], [0.5, 0.7]], SOFT, 0.05); [[1.1, 1], [1.7, 1.5], [2.4, 1.2], [3.1, 1], [2.9, 1.7], [1.2, 1.7], [3.5, 1.4]].forEach(([x, y], i) => spot(x, y, i % 3 ? 0.11 : 0.18, i % 3 ? mix(c, 0.35) : c)); },
    "a-table"(c) { for (let i = 0; i < 5; i++) { cx.fillStyle = i ? SOFT : c; cx.fillRect(0.4, 0.5 + i * 0.36, 1.7, 0.13); cx.fillRect(2.4, 0.5 + i * 0.36, 0.6, 0.13); cx.fillRect(3.3, 0.5 + i * 0.36, 0.6, 0.13); } },
    "a-bars"(c) { [1.6, 1.3, 1.1, 0.8, 0.6, 0.45].forEach((h, i) => { cx.fillStyle = i ? mix(c, 0.25 + i * 0.1) : c; cx.fillRect(0.5 + i * 0.58, 2.2 - h, 0.4, h); }); },
    "a-line"(c) { cx.strokeStyle = SOFT; cx.lineWidth = 0.04; cx.strokeRect(0.4, 0.45, 3.6, 1.8); path([[0.6, 2], [1.4, 1.7], [2.2, 1.75], [3, 1.1], [3.8, 0.65]], c, 0.1); },
    "a-net"(c) { const r = [[0.8, 0.9], [1.5, 0.6], [2, 1.3], [1.2, 1.8], [2.7, 0.8], [3.3, 1.4], [2.6, 2], [3.6, 0.7]]; for (const [a, b] of [[0, 1], [1, 2], [2, 3], [2, 4], [4, 5], [5, 6], [5, 7], [0, 3]]) path([r[a] as P2, r[b] as P2], SOFT, 0.04); r.forEach((p, i) => spot(p[0], p[1], i % 3 ? 0.13 : 0.2, [c, "#7c87e2", "#4e9c8b", "#d9a441"][i % 4])); },
    "a-pulse"(c) { path([[0.4, 1.4], [1.3, 1.4], [1.7, 0.6], [2.3, 2.2], [2.7, 1.4], [4, 1.4]], c, 0.1); },
    "a-card"(c) { cx.fillStyle = mix(c, 0.7); cx.fillRect(0.5, 0.5, 0.9, 0.9); cx.fillStyle = c; cx.fillRect(1.65, 0.55, 1.7, 0.18); cx.fillStyle = SOFT; for (let i = 0; i < 3; i++) cx.fillRect(1.65, 0.92 + i * 0.24, 2.2, 0.09); for (let i = 0; i < 2; i++) cx.fillRect(0.5, 1.75 + i * 0.28, i ? 2.4 : 3.35, 0.1); },
  };

  interface Hit { k: string; poly?: P2[]; c?: P2; r?: number; b?: Box }
  let hits: Hit[] = []; // what can be clicked, back to front
  const linked = (n: Part) => { const s = st.sel ? N.get(st.sel) : null; return !!s && (s.k === n.k || s.to.includes(n.k) || n.to.includes(s.k)); };
  const lit = (n: Part) => st.sel === n.k || v.hover === n.k;
  function along(ps: P2[], t: number): P2 { const d = ps.slice(1).map((p, i) => Math.hypot(p[0] - ps[i][0], p[1] - ps[i][1])); t *= d.reduce((a, b) => a + b, 0); for (let i = 0; i < d.length; i++) { if (t <= d[i] || i === d.length - 1) { const k = d[i] ? t / d[i] : 0; return [ps[i][0] + (ps[i + 1][0] - ps[i][0]) * k, ps[i][1] + (ps[i + 1][1] - ps[i][1]) * k]; } t -= d[i]; } return ps[0]; }
  function dot(ps: P2[], c: string, off: number) { if (!still.matches) { const p = along(ps, (v.t * 0.12 + off) % 1); spot(p[0], p[1], 1.9, c); } }
  function pill(s: string, p: P2, bg: string, fg: string, sz: number): Box { cx.font = `500 ${sz}px ${FONT}`; const w = cx.measureText(s).width + sz * 1.3, h = sz * 1.75; cx.beginPath(); cx.roundRect(p[0] - w / 2, p[1] - h / 2, w, h, h / 2); cx.fillStyle = bg; cx.fill(); if (bg === "#fff") { cx.strokeStyle = "#d5d1ca"; cx.lineWidth = 1; cx.stroke(); } cx.fillStyle = fg; cx.textAlign = "center"; cx.textBaseline = "middle"; cx.fillText(s, p[0], p[1] + 0.5); return [p[0] - w / 2, p[1] - h / 2, w, h]; }
  const base = (k: LayerKey) => lay[k].a;
  function part(n: Part, z: number, c: string) {
    const pr = lit(n) || linked(n); cx.globalAlpha = base(n.layer) * (st.off.has(n.k) && !lit(n) ? 0.35 : 1);
    disc(n.x, n.y, z + 0.01, 1.38, pr ? mix(c, 0.86) : "rgba(255,255,255,.75)", pr ? c : "#cbc7c0", lit(n) ? 2 : 1); S[n.shape](n.x, n.y, z, c);
    hits.push({ k: n.k, c: P(n.x, n.y, z + 0.4), r: 1.38 * v.s }); cx.globalAlpha = base(n.layer);
  }
  function label(n: Part, z: number, c: string, force: boolean) {
    if (!force && !lit(n) && !linked(n)) return;
    const p = P(n.x, n.y, z), strong = lit(n) || n.layer === "graph"; p[1] += 1.38 * v.s * Math.sin(v.pitch) + 3;
    const b = pill(st.off.has(n.k) ? `${n.name} · off` : n.name, p, strong ? (lit(n) ? INK : c) : "#fff", strong ? "#fff" : st.off.has(n.k) ? "#8f8a83" : INK, Math.max(v.s < 12 ? 7.5 : v.w < 820 ? 8.5 : 10, Math.min(13, v.s * 0.5))); hits.push({ k: n.k, b });
  }
  function slab(k: LayerKey) {
    const l = LAYERS[k], [x0, y0, x1, y1] = l.box!, z = l.z + lay[k].dz, top = z + l.h, on = layerOf(st.sel) === k || v.hover === k;
    if (l.z) poly([P(x0, y0, z - 1.4), P(x1, y0, z - 1.4), P(x1, y1, z - 1.4), P(x0, y1, z - 1.4)], "rgba(27,26,24,.05)");
    box(x0, y0, x1, y1, z, l.h, ["#fdfdfc", "#eeedea", "#e4e2de"], on ? mix(l.color, 0.1) : EDGE);
    hits.push({ k, poly: [P(x0, y0, top), P(x1, y0, top), P(x1, y0, z), P(x1, y1, z), P(x0, y1, z), P(x0, y1, top)] });
    onTop(x0, y0, top, () => { cx.strokeStyle = "#eceae6"; cx.lineWidth = 0.025; cx.beginPath(); for (let i = 1; i < x1 - x0; i++) { cx.moveTo(i, 0); cx.lineTo(i, y1 - y0); } for (let i = 1; i < y1 - y0; i++) { cx.moveTo(0, i); cx.lineTo(x1 - x0, i); } cx.stroke(); });
    onPlane([x0, y1, top], [1, 0, 0], [0, 0, -1], () => { cx.fillStyle = l.color; cx.fillRect(0.45, l.h / 2 - 0.14, 0.28, 0.28); text(l.name, 0.95, l.h / 2 + 0.02, 0.56); });
    const note = st.notes[k]; if (note) onPlane([x1, y1, top], [0, -1, 0], [0, 0, -1], () => text(note, y1 - y0 - 0.45, l.h / 2 + 0.02, 0.48, "#8f8a83", "right"));
    return top;
  }
  function layer(k: LayerKey) {
    if (base(k) < 0.02) return; cx.globalAlpha = base(k);
    const c = LAYERS[k].color, z = slab(k), ns = kids(k).sort((a, b) => depth(a) - depth(b)), f = layerOf(st.sel);
    if (k === "graph") RELATIONS.forEach(([a, b], i) => {
      const p = N.get(a)!, q = N.get(b)!, mx = (p.x + q.x) / 2, way = [P(p.x, p.y, z), P(mx, p.y, z), P(mx, q.y, z), P(q.x, q.y, z)], on = [a, b].includes(st.sel ?? "") || [a, b].includes(v.hover ?? "");
      cx.lineJoin = "round"; path(way, on ? c : mix(c, 0.45), on ? 2.4 : 1.5); dot(way, c, i * 0.17);
    });
    for (const n of ns) part(n, z, c);
    if (f === "graph" && k === "graph" && v.s > 17) for (const [a, b, t] of RELATIONS) { const p = N.get(a)!, q = N.get(b)!; pill(t, P((p.x + q.x) / 2, (p.y + q.y) / 2, z), "#8f8a83", "#fff", clamp(v.s * 0.4, 9, 11)); }
    for (const n of ns) label(n, z, c, k === f || k === "graph");
    cx.globalAlpha = 1;
  }
  // The way from a source to what reads it.
  function route(n: Part, i: number): P2[] {
    const c = LAYERS.collect.box!, s = LAYERS.store.box!, at = (x: number, y: number) => P(x, y, 0);
    if (n.group === "discovery") { const far = i % 2, y = far ? n.y + 1.25 : n.y, yy = 3.8 + i * 0.52; return [at(n.x, n.y), at(n.x, y), at(-11.4, y), at(-11.4, yy), at(c[0], yy)]; }
    if (n.group === "world") { const y = i % 2 ? n.y + 1.35 : n.y; return [at(n.x, n.y), at(n.x, y), at(s[2], y)]; }
    const x = n.x - 1.2 - (n.group === "signal" ? 0.24 : i > 3 ? 0.12 : 0); return [at(n.x, n.y), at(x, n.y), at(x, c[3])];
  }
  function ground() {
    const a = lay.sources.a; if (a < 0.02) return; cx.globalAlpha = a; const c = LAYERS.sources.color, all = kids("sources"), focus = layerOf(st.sel) === "sources", nth: Record<string, number> = {};
    all.forEach((n, j) => { const i = nth[n.group!] = (nth[n.group!] ?? -1) + 1; if (n.live) return; const w = route(n, i), on = lit(n) || linked(n), off = st.off.has(n.k); cx.globalAlpha = a * (off ? 0.4 : 1); cx.setLineDash(off ? [3, 4] : []); path(w, on ? INK : "#c4c0b9", on ? 1.6 : 1); cx.setLineDash([]); if (!off) dot(w, n.group === "world" ? LAYERS.store.color : LAYERS.collect.color, j * 0.13); });
    cx.globalAlpha = a; for (const [t, x, y] of CAPTIONS) onPlane([x, y, 0], [1, 0, 0], [0, 1, 0], () => text(t, 0, 0, 0.8, focus ? "#55524d" : "#a9a59e"));
    const back = [...all].sort((p, q) => depth(p) - depth(q));
    for (const n of back) { const off = st.off.has(n.k), on = lit(n) || linked(n); cx.globalAlpha = a * (off && !lit(n) ? 0.55 : 1); if (off) cbox(n.x, n.y, 0, 1.5, 1.5, 0.12); else S.cube(n.x, n.y, 0, on ? "#55524d" : c); hits.push({ k: n.k, c: P(n.x, n.y, 0.4), r: 1.2 * v.s }); }
    cx.globalAlpha = a; const sz = clamp(v.s * 0.5, 9.5, 12.5);
    for (const n of back) {
      if (!lit(n) && !linked(n) && !(focus && v.s > 25)) continue;
      const p = P(n.x, n.y, 0); p[1] += 1.1 * v.s * Math.sin(v.pitch) + sz * 0.75;
      if (lit(n)) { pill(n.name, p, INK, "#fff", sz); continue; }
      cx.font = `500 ${sz}px ${FONT}`; cx.textAlign = "center"; cx.textBaseline = "middle"; cx.lineWidth = 4; cx.strokeStyle = "rgba(250,250,248,.9)"; cx.strokeText(n.name, ...p); cx.fillStyle = st.off.has(n.k) ? "#a9a59e" : "#55524d"; cx.fillText(n.name, ...p);
    }
    cx.globalAlpha = 1;
  }
  function flow() { // short pipes: from the slabs on the ground up to the user's view, and from there to the objects
    const g = Math.min(lay.view.a, lay.collect.a), z = LAYERS.view.z + lay.view.dz;
    if (g > 0.02) { cx.globalAlpha = g; for (const [x, y, c, dx, dy] of [[-5.6, 6.2, LAYERS.collect.color, 1, 0], [6.2, -5.6, LAYERS.store.color, 0, 1], [3, 6.2, LAYERS.learn.color, 1, 0]] as [number, number, string, number, number][]) for (let i = 0; i < 5; i++) { const w = [P(x + i * 0.7 * dx, y + i * 0.7 * dy, 1), P(x + i * 0.7 * dx, y + i * 0.7 * dy, z)]; path(w, mix(c, 0.35), 1.2); dot(w, c, i * 0.21); } }
    cx.globalAlpha = 1;
  }
  function pipes() { const al = Math.min(lay.view.a, lay.graph.a); if (al < 0.02) return; cx.globalAlpha = al; const a = topOf("view"), b = LAYERS.graph.z + lay.graph.dz; for (let i = 0; i < 8; i++) for (const [x, y] of [[-6.3 + i * 1.7, 6.6], [6.6, -6.3 + i * 1.7]]) { const w = [P(x, y, a), P(x, y, b)]; path(w, "#c4c0b9", 1); dot(w, LAYERS.graph.color, i * 0.29); } cx.globalAlpha = 1; }
  function pages() {
    const al = lay.apps.a, c = LAYERS.apps.color; if (al < 0.02) return; const zg = topOf("graph"), z = topOf("apps"), ns = kids("apps").sort((a, b) => depth(a) - depth(b));
    if (lay.graph.a > 0.02) ns.forEach((n, i) => { for (const u of USES[n.k]) { const on = lit(n) || linked(n) || st.sel === u || v.hover === u, w = [P(n.x, n.y, z), P(N.get(u)!.x, N.get(u)!.y, zg + 0.6)]; cx.globalAlpha = al * lay.graph.a * (on ? 1 : N.has(st.sel ?? "") ? 0.2 : 0.45); path(w, on ? c : mix(c, 0.35), on ? 1.8 : 1); dot([w[1], w[0]], c, i * 0.19); } });
    cx.globalAlpha = al;
    for (const n of ns) { const w = 2.2, d = 1.6; box(n.x - w, n.y - d, n.x + w, n.y + d, z, 0.18, null, lit(n) || linked(n) ? c : EDGE); onTop(n.x - w, n.y - d, z + 0.19, () => { cx.save(); cx.scale(1, 0.9); A[n.shape](c); cx.restore(); text(n.name, 2.2, 2.72, 0.5, INK, "center"); }); hits.push({ k: n.k, poly: [P(n.x - w, n.y - d, z), P(n.x + w, n.y - d, z), P(n.x + w, n.y + d, z), P(n.x - w, n.y + d, z)] }); }
    cx.globalAlpha = 1;
  }
  function draw() {
    const dpr = Math.min(devicePixelRatio || 1, 2), W = Math.round(v.w * dpr), H = Math.round(v.h * dpr); if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    cx.setTransform(dpr, 0, 0, dpr, 0, 0); cx.clearRect(0, 0, v.w, v.h); hits = [];
    const mid = (k: LayerKey) => { const b = LAYERS[k].box!; return depth({ x: (b[0] + b[2]) / 2, y: (b[1] + b[3]) / 2 }); };
    ground(); (["store", "collect", "learn"] as LayerKey[]).sort((a, b) => mid(a) - mid(b)).forEach(layer); flow(); layer("view"); pipes(); layer("graph"); pages();
  }
  function tick(now: number) {
    v.raf = requestAnimationFrame(tick); if (now - v.last < 30) return; // 30 frames a second at most
    const dt = Math.min(0.1, (now - v.last) / 1000), k = still.matches ? 1 : 1 - Math.exp(-dt * 7); v.last = now; let move = false;
    for (const id of ORDER) { const [dz, a] = goal(id), l = lay[id]; if (Math.abs(l.dz - dz) + Math.abs(l.a - a) > 0.004) { l.dz += (dz - l.dz) * k; l.a += (a - l.a) * k; move = true; } else { l.dz = dz; l.a = a; } }
    const [s, x, y] = aim(); if (!v.s) { v.s = s; v.x = x; v.y = y; move = true; }
    if (Math.abs(v.s - s) > 0.02 || Math.hypot(v.x - x, v.y - y) > 0.004) { v.s += (s - v.s) * k; v.x += (x - v.x) * k; v.y += (y - v.y) * k; move = true; }
    const idle = still.matches || now - v.seen > 45000; if (!idle) v.t += dt; // the dots rest when nobody has touched the page for a while
    if (move || v.dirty || !idle) { v.dirty = false; draw(); }
  }
  const wake = () => { v.seen = performance.now(); v.dirty = true; };

  /* ---------- pointer */
  const inside = (p: P2, q: P2[]) => { let c = false; for (let i = 0, j = q.length - 1; i < q.length; j = i++) if (q[i][1] > p[1] !== q[j][1] > p[1] && p[0] < ((q[j][0] - q[i][0]) * (p[1] - q[i][1])) / (q[j][1] - q[i][1]) + q[i][0]) c = !c; return c; };
  function at(e: PointerEvent) {
    const r = cv.getBoundingClientRect(), p: P2 = [e.clientX - r.left, e.clientY - r.top];
    for (let i = hits.length - 1; i >= 0; i--) { const h = hits[i]; if (lay[layerOf(h.k)!].a < 0.2) continue; if (h.b ? p[0] >= h.b[0] && p[0] <= h.b[0] + h.b[2] && p[1] >= h.b[1] && p[1] <= h.b[1] + h.b[3] : h.poly ? inside(p, h.poly) : Math.hypot(p[0] - h.c![0], (p[1] - h.c![1]) * 1.3) < h.r!) return h.k; }
    return null;
  }
  const ptr = new Map<number, P2>(), stop = new AbortController(), on = { signal: stop.signal }; let down: { x: number; y: number; moved: boolean; pan: boolean } | null = null, pinch = 0;
  const hover = (k: string | null) => { if (k !== v.hover) { v.hover = k; cv.classList.toggle("hit", !!k); wake(); } };
  cv.addEventListener("pointerdown", (e) => { cv.setPointerCapture(e.pointerId); ptr.set(e.pointerId, [e.clientX, e.clientY]); down = { x: e.clientX, y: e.clientY, moved: ptr.size > 1, pan: e.shiftKey || e.button === 2 }; pinch = 0; wake(); }, on);
  cv.addEventListener("pointermove", (e) => {
    wake(); const q = ptr.get(e.pointerId); if (!q) { hover(at(e)); return; }
    const dx = e.clientX - q[0], dy = e.clientY - q[1]; ptr.set(e.pointerId, [e.clientX, e.clientY]);
    if (ptr.size === 2) { const [a, b] = [...ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) v.zoom = clamp((v.zoom * d) / pinch, 0.5, 4); pinch = d; if (down) down.moved = true; return; }
    if (!down || (!down.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5)) return; down.moved = true; cv.classList.add("grab");
    if (down.pan) { v.px += dx; v.py += dy; } else { v.yaw = clamp(v.yaw - dx * 0.004, 0.3, 1.27); v.pitch = clamp(v.pitch + dy * 0.004, 0.32, 1.05); }
  }, on);
  const up = (e: PointerEvent) => { const had = ptr.delete(e.pointerId); cv.classList.remove("grab"); if (had && !ptr.size && down && !down.moved && e.type === "pointerup") { const h = at(e); if (h || st.sel) onPick(h); } if (e.pointerType === "touch") hover(null); };
  cv.addEventListener("pointerup", up, on); cv.addEventListener("pointercancel", up, on); cv.addEventListener("pointerleave", () => hover(null), on); cv.addEventListener("contextmenu", (e) => e.preventDefault(), on);
  cv.addEventListener("wheel", (e) => { e.preventDefault(); wake(); v.zoom = clamp(v.zoom * Math.exp(-e.deltaY * 0.0016), 0.5, 4); }, { passive: false, signal: stop.signal });
  addEventListener("resize", wake, on); document.fonts?.ready.then(wake);
  v.raf = requestAnimationFrame(tick);

  return {
    hover,
    set(next: StackState) { if (next.sel !== st.sel) { v.zoom = 1; v.px = v.py = 0; } st = next; wake(); },
    destroy() { cancelAnimationFrame(v.raf); stop.abort(); },
  };
}
