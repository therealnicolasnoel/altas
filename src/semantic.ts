import { useEffect, useMemo, useState } from "react";

/**
 * Startups as vectors (scripts/vectors.mjs): where each one sits by meaning, its topic cluster, and search by meaning.
 * There is no server, so a search is not sent anywhere: the vectors of its words are added up here in the browser.
 */
interface File { model: string; dim: number; small: number; at: string; ids: string[]; clusters: { label: string; size: number }[]; cl: number[]; pos: number[]; links: number[]; vectors: string }
export interface Semantic extends Omit<File, "vectors"> { row: Map<string, number>; raw: Int8Array; unit: Float32Array }
interface Words { at: Map<string, number>; raw: Int8Array; scale: number[] }
export interface Answer { scores: Map<string, number>; unknown: string[] } // best match first; unknown: words left out of the search

export const CLUSTER_COLORS = ["#4f5d59", "#d9784e", "#7c87e2", "#e0ad45", "#d77c9c", "#4e9c8b", "#9a6fb0", "#8aa05a", "#c4574f", "#5b8fb8", "#b08d57", "#3d4fa8", "#8f3f62", "#1f6f5c", "#a3a14e", "#8c6d62"];
const bytes = (b64: string) => Int8Array.from(atob(b64), (c) => c.charCodeAt(0));
const get = <T,>(f: string): Promise<T> => fetch(`${import.meta.env.BASE_URL}data/${f}`, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))));

let main: Promise<Semantic> | null = null, words: Promise<Words> | null = null;
const loadMain = () => (main ??= get<File>("semantic.json").then(({ vectors, ...d }) => {
  const raw = bytes(vectors), k = d.small, unit = new Float32Array(raw.length);
  for (let i = 0; i < d.ids.length; i++) { let n = 0; for (let j = 0; j < k; j++) n += raw[i * k + j] ** 2; n = Math.sqrt(n) || 1; for (let j = 0; j < k; j++) unit[i * k + j] = raw[i * k + j] / n; }
  return { ...d, raw, unit, row: new Map(d.ids.map((id, i) => [id, i])) };
}).catch((e) => { main = null; throw e; }));
const loadWords = () => (words ??= get<{ words: string[]; vectors: string; scale: number[] }>("semantic-words.json").then((d) => ({ at: new Map(d.words.map((w, i) => [w, i])), raw: bytes(d.vectors), scale: d.scale })).catch((e) => { words = null; throw e; }));

/** The numbers of one startup, -127 to 127. */
export const vectorOf = (d: Semantic, id: string, n = d.small) => { const i = d.row.get(id); return i == null ? null : d.raw.subarray(i * d.small, i * d.small + n); };
/** Orange is positive, blue is negative, white is zero. */
export const vectorColor = (x: number) => { const a = Math.sqrt(Math.min(1, Math.abs(x) / 127)), c = x >= 0 ? [217, 120, 78] : [78, 127, 168]; return `rgb(${c.map((v) => Math.round(255 - (255 - v) * a)).join(",")})`; };

const SKIP = new Set("a an and are as at be by for from has have in into is it its of on or our that the their them these they this to we which who with startup startups company companies firm firms find show me i want looking".split(" "));
const MOST = 60;
function answer(d: Semantic, w: Words, text: string): Answer {
  const k = d.small, q = new Float32Array(k), unknown: string[] = [];
  const find = (x: string) => [x, x.replace(/ies$/, "y"), x.replace(/es$/, ""), x.replace(/s$/, ""), `${x}s`, x.replace(/ing$/, ""), x.replace(/ing$/, "e"), x.replace(/-/g, "")].map((v) => w.at.get(v)).find((v) => v != null);
  for (const x of text.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}-]*/gu) ?? []) {
    if (SKIP.has(x)) continue;
    const parts = find(x) == null && x.includes("-") ? x.split("-") : [x];
    for (const p of parts) { const i = find(p); if (i == null) unknown.push(p); else for (let j = 0; j < k; j++) q[j] += (w.raw[i * k + j] / 127) * w.scale[i]; }
  }
  const n = Math.hypot(...q); if (!n) return { scores: new Map(), unknown };
  const s = d.ids.map((id, i) => { let c = 0; for (let j = 0; j < k; j++) c += q[j] * d.unit[i * k + j]; return [id, c / n] as [string, number]; }).sort((a, b) => b[1] - a[1]);
  const least = Math.max(0.25, s[0][1] * 0.55); // well below the best match, results are about something else
  return { scores: new Map(s.filter(([, c]) => c >= least).slice(0, MOST)), unknown };
}

/** The vectors, fetched once something needs them, and the answer to a search by meaning. */
export function useSemantic(need: boolean, text: string) {
  const [sem, setSem] = useState<Semantic | null>(null), [w, setW] = useState<Words | null>(null), [failed, setFailed] = useState(false);
  const asking = !!text.trim();
  useEffect(() => { if (need && !sem) loadMain().then((d) => { setSem(d); setFailed(false); }).catch(() => setFailed(true)); }, [need, sem]);
  useEffect(() => { if (need && asking && !w) loadWords().then(setW).catch(() => setFailed(true)); }, [need, asking, w]);
  return { sem, failed, answer: useMemo(() => (sem && w && asking ? answer(sem, w, text) : null), [sem, w, asking, text]) };
}
