#!/usr/bin/env node
// Bundle content/memos/*.md into public/data/memos.json (runs before dev and build).
// Front-matter rules match parseMemo() in src/memos.ts.
import { readdir, readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = resolve(ROOT, "content/memos");
const OUT = resolve(ROOT, "public/data/memos.json");

function parse(text, slug) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  const meta = {};
  if (m) for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^(\w+):\s*(.*)$/);
    if (!kv) continue;
    const raw = kv[2].trim();
    try { meta[kv[1]] = JSON.parse(raw); } catch {
      meta[kv[1]] = raw.startsWith("[") ? raw.slice(1, -1).split(",").map((x) => x.trim().replace(/^["']|["']$/g, "")).filter(Boolean) : raw.replace(/^["']|["']$/g, "");
    }
  }
  const list = (v) => (Array.isArray(v) ? v.map(String) : typeof v === "string" && v ? [v] : []);
  return {
    slug,
    title: String(meta.title ?? slug),
    date: String(meta.date ?? ""),
    author: String(meta.author ?? ""),
    companies: list(meta.companies),
    funds: list(meta.funds),
    body: (m ? m[2] : text).trim(),
  };
}

const files = (await readdir(DIR).catch(() => [])).filter((f) => f.endsWith(".md") && !f.startsWith("_"));
const memos = [];
for (const f of files) memos.push(parse(await readFile(resolve(DIR, f), "utf8"), f.replace(/\.md$/, "")));
memos.sort((a, b) => b.date.localeCompare(a.date));
await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), memos }));
console.log(`✓ ${memos.length} memos → public/data/memos.json`);
