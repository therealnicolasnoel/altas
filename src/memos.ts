import { marked } from "marked";
import DOMPurify from "dompurify";

/**
 * Memos are Markdown files in content/memos/<slug>.md with a small front-matter block:
 *
 *   ---
 *   title: "Mollie — Q4 note"
 *   date: 2026-12-07
 *   author: "Nicolas"
 *   companies: ["mollie", "pleo"]    # startup ids
 *   funds: []                        # fund-view ids; empty = visible to everyone
 *   ---
 *   Markdown body…
 *
 * `npm run memos` (also run before dev/build) bundles them into public/data/memos.json.
 */
export interface Memo {
  slug: string;
  title: string;
  date: string;
  author: string;
  companies: string[];
  funds: string[];
  body: string;
}
export interface MemosFile { generatedAt: string; memos: Memo[]; }

export const MEMO_DIR = "content/memos";
export const memoPath = (slug: string) => `${MEMO_DIR}/${slug}.md`;

export function serializeMemo(m: Memo) {
  const fm = [
    `title: ${JSON.stringify(m.title)}`,
    `date: ${m.date}`,
    `author: ${JSON.stringify(m.author)}`,
    `companies: ${JSON.stringify(m.companies)}`,
    `funds: ${JSON.stringify(m.funds)}`,
  ];
  return `---\n${fm.join("\n")}\n---\n\n${m.body.trim()}\n`;
}

/** Parse a .md file (same rules as scripts/build-memos.mjs). */
export function parseMemo(text: string, slug: string): Memo {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  const meta: Record<string, unknown> = {};
  if (m) for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^(\w+):\s*(.*)$/);
    if (!kv) continue;
    const raw = kv[2].trim();
    try { meta[kv[1]] = JSON.parse(raw); } catch {
      meta[kv[1]] = raw.startsWith("[") ? raw.slice(1, -1).split(",").map((x) => x.trim().replace(/^["']|["']$/g, "")).filter(Boolean) : raw.replace(/^["']|["']$/g, "");
    }
  }
  const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : typeof v === "string" && v ? [v] : []);
  return {
    slug,
    title: String(meta.title ?? slug),
    date: String(meta.date ?? new Date().toISOString().slice(0, 10)),
    author: String(meta.author ?? ""),
    companies: list(meta.companies),
    funds: list(meta.funds),
    body: (m ? m[2] : text).trim(),
  };
}

export const renderMarkdown = (md: string) => DOMPurify.sanitize(marked.parse(md, { async: false }) as string);

/** Memos a visitor may see: open memos, plus those addressed to their fund. */
export const visibleMemos = (memos: Memo[], fundId: string | null) =>
  memos.filter((m) => !m.funds.length || (fundId != null && m.funds.includes(fundId)));
