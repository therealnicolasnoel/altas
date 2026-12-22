// Shared helpers for the coverage sources (scripts/expand.mjs).
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import AdmZip from "adm-zip";
import { parse } from "csv-parse/sync";
import { UA } from "../lib/util.mjs";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const CACHE_DIR = resolve(ROOT, ".scrape-cache/expand");

// Service firms, public bodies and similar: in the datasets, but not startups.
export const NOT_STARTUP = /\b(consult\w*|beratung\w*|association|asociaci[oó]n|associa\w+|verein|f[eé]d[eé]ration|foundation|fundaci[oó]n|stiftung|chamber|cluster|institut[eo]?|university|universit\w*|academy|school|college|hospital|clinic|municipal\w*|council|holding|law|legal|advoca\w*|avocats?|accounting|audit|insurance|bank|communications?|events?|travel|translation|training|management|partners|network|catapult|farms?|charity|trust|church|museum|theatre|housing)\b/i;

/** Download with an on-disk cache (default 5 days). Returns the file as a Buffer. */
export async function download(url, file, { days = 5, timeout = 180000 } = {}) {
  const path = resolve(CACHE_DIR, file);
  try { if (Date.now() - (await stat(path)).mtimeMs < days * 864e5) return await readFile(path); } catch { /* not cached */ }
  let err;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(timeout) });
      if (!r.ok) throw new Error(`${r.status} from ${new URL(url).host}`);
      const buf = Buffer.from(await r.arrayBuffer());
      await mkdir(CACHE_DIR, { recursive: true });
      await writeFile(path, buf);
      return buf;
    } catch (e) { err = e; await new Promise((ok) => setTimeout(ok, 1500 * 2 ** i)); }
  }
  throw err;
}

export const csv = (text, delimiter = ",") => parse(text, { delimiter, columns: true, bom: true, relax_quotes: true, relax_column_count: true, skip_empty_lines: true });
export const zipText = (buf, test) => { const z = new AdmZip(buf); return z.readAsText(z.getEntries().find((e) => test.test(e.entryName)), "utf8"); };

const unxml = (s) => s.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, "&");
/** First sheet of an .xlsx as objects keyed by the header row (no dependency; strings and numbers only). */
export function* xlsxRows(buf) {
  const z = new AdmZip(buf);
  const strings = [...z.readAsText("xl/sharedStrings.xml", "utf8").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => unxml(m[1]));
  let head = null;
  for (const row of z.readAsText("xl/worksheets/sheet1.xml", "utf8").matchAll(/<row[\s\S]*?<\/row>/g)) {
    const cells = {};
    for (const [, col, attrs, body] of row[0].matchAll(/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const v = body?.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      cells[col] = /t="s"/.test(attrs) ? strings[+v] : v ?? (body ? unxml(body) : null);
    }
    if (!head) { head = cells; continue; }
    yield Object.fromEntries(Object.entries(head).map(([c, h]) => [h, cells[c] ?? null]));
  }
}

export const short = (t, n = 220) => {
  const s = (t ?? "").replace(/\s+/g, " ").trim();
  return !s ? null : s.length <= n ? s : `${s.slice(0, n).replace(/\s+\S*$/, "")}…`;
};
export const year = (v) => { const y = parseInt(String(v ?? "").match(/\b(19|20)\d{2}\b/)?.[0], 10); return y || null; };
export const site = (u) => (u && /\w\.\w/.test(u) && !/@|\s/.test(u.trim()) ? (/^https?:/i.test(u.trim()) ? u.trim() : `https://${u.trim()}`) : null);
