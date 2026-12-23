// PRH (Finnish Patent and Registration Office) open data — the full Finnish trade register.
//   Bulk file: https://avoindata.prh.fi/opendata-ytj-api/v3/all_companies (≈100 MB zip, ≈1.5 GB JSON, CC BY 4.0)
//   Per-company notices (share issues etc.): https://avoindata.prh.fi/opendata-registerednotices-api/v3/<businessId>
import { createWriteStream } from "node:fs";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { UA, sleep } from "../lib/util.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const CACHE = resolve(ROOT, ".scrape-cache/prh");
const ZIP = resolve(CACHE, "all_companies.zip");
const BASE = resolve(CACHE, "base.json"); // young active limited companies, compact
const NOTICES = resolve(CACHE, "notices.json"); // businessId -> notices (cached between runs)
const BULK_URL = "https://avoindata.prh.fi/opendata-ytj-api/v3/all_companies";

const fresh = async (p, days) => { try { return Date.now() - (await stat(p)).mtimeMs < days * 864e5; } catch { return false; } };
const en = (descs) => descs?.find((d) => d.languageCode === "3")?.description ?? descs?.[0]?.description ?? null;
const current = (list) => (list ?? []).filter((x) => !x.endDate);

async function download() {
  await mkdir(CACHE, { recursive: true });
  if (await fresh(ZIP, 6)) return;
  console.log("  downloading PRH bulk register (≈100 MB)…");
  const res = await fetch(BULK_URL, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`PRH bulk HTTP ${res.status}`);
  await pipeline(Readable.fromWeb(res.body), createWriteStream(ZIP));
}

/** Stream the 1.5 GB array without loading it: yield each top-level object's JSON text. */
export async function* objects(file = ZIP) {
  const proc = spawn("unzip", ["-p", file]);
  let depth = 0, inStr = false, esc = false, start = -1, carry = "";
  for await (const chunk of proc.stdout) {
    const s = carry + chunk.toString("utf8");
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      if (inStr) { if (esc) esc = false; else if (c === 92) esc = true; else if (c === 34) inStr = false; continue; }
      if (c === 34) inStr = true;
      else if (c === 123) { if (depth === 1) start = i; depth++; }
      else if (c === 125) { depth--; if (depth === 1 && start >= 0) { yield s.slice(start, i + 1); start = -1; } }
      else if (c === 91 && depth === 0) depth = 1;
    }
    // Keep the unfinished object and rescan it from its first brace with the next chunk.
    if (start >= 0) { carry = s.slice(start); depth = 1; inStr = false; esc = false; start = -1; } else carry = "";
  }
}

const DEAD = new Set(["KONK", "SELTILA", "LOPPU", "PURK", "SULAU"]); // bankruptcy, liquidation, deregistration…

/**
 * Every active Finnish limited company (Oy / Oyj) registered since `since`, in compact form.
 * Cached as base.json; rebuilt when the bulk file is refreshed.
 */
export async function loadPrhBase({ since = "2008-01-01" } = {}) {
  await download();
  if ((await fresh(BASE, 6)) && (await stat(BASE)).mtimeMs > (await stat(ZIP)).mtimeMs) return JSON.parse(await readFile(BASE, "utf8"));
  console.log("  scanning the full register (1.5 GB)…");
  const out = [];
  let n = 0;
  for await (const text of objects()) {
    n++;
    // Cheap pre-filters before JSON.parse: limited company (Oy 16 / Oyj 17) still registered.
    if (!(text.includes('"type":"16"') || text.includes('"type":"17"')) || !text.includes('"tradeRegisterStatus":"1"')) continue;
    const o = JSON.parse(text);
    const reg = o.businessId?.registrationDate ?? o.registrationDate;
    if (!reg || reg < since) continue;
    // Oyj: startups that went public-limited (often ahead of an IPO or large round) — keep them.
    if (!current(o.companyForms).some((f) => f.type === "16" || f.type === "17")) continue;
    if (current(o.companySituations).some((s) => DEAD.has(s.type))) continue;
    const name = current(o.names).find((x) => x.type === "1")?.name ?? o.names?.[0]?.name;
    const aux = current(o.names).filter((x) => x.type !== "1").map((x) => x.name);
    const addr = (o.addresses ?? []).find((a) => a.type === 1) ?? (o.addresses ?? [])[0];
    out.push({
      bid: o.businessId.value,
      name,
      aux,
      former: (o.names ?? []).filter((x) => x.endDate && x.type === "1").map((x) => x.name),
      reg,
      tol: o.mainBusinessLine?.type ?? null,
      tolDesc: en(o.mainBusinessLine?.descriptions),
      web: o.website?.url ?? null,
      city: addr?.postOffices?.find((p) => p.languageCode === "1")?.city ?? null,
      post: addr?.postCode ?? null,
      street: addr ? [addr.street, addr.buildingNumber].filter(Boolean).join(" ") : null,
    });
  }
  console.log(`  ${n.toLocaleString()} register entries → ${out.length.toLocaleString()} active Oy since ${since}`);
  await writeFile(BASE, JSON.stringify(out));
  return out;
}

/**
 * Trade-register notices per company (share issues, renames…), cached between runs.
 * PRH throttles hard (429, then refused connections), so this is paced, time-boxed and
 * stops early when the service pushes back; whatever is cached is still used.
 */
export async function loadNotices(bids, { maxAgeDays = 30, minutes = 15, paceMs = 1100 } = {}) {
  let cache = {};
  try { cache = JSON.parse(await readFile(NOTICES, "utf8")); } catch { /* first run */ }
  const now = Date.now(), deadline = now + minutes * 60e3;
  const todo = bids.filter((b) => !cache[b] || now - cache[b].t > maxAgeDays * 864e5);
  console.log(`  notices: ${bids.length - todo.length} cached, ${todo.length} to fetch (budget ${minutes} min)`);
  let done = 0, fails = 0;
  for (const b of todo) {
    if (Date.now() > deadline || fails >= 5) break;
    try {
      const res = await fetch(`https://avoindata.prh.fi/opendata-registerednotices-api/v3/${b}`, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(20000) });
      if (res.status === 404) cache[b] = { t: now, n: [] };
      else if (!res.ok) throw new Error(String(res.status));
      else {
        const d = await res.json();
        cache[b] = { t: now, n: (d.publicNotices ?? []).map((x) => [x.registrationDate, x.recordNumber, x.entryCodes ?? []]) };
      }
      fails = 0;
      if (++done % 100 === 0) { console.log(`    ${done}/${todo.length}`); await writeFile(NOTICES, JSON.stringify(cache)); }
      await sleep(paceMs);
    } catch (err) {
      fails++;
      console.warn(`    ! ${b}: ${err.cause?.code ?? err.message} (retry pause ${fails * 10}s)`);
      await sleep(paceMs * 10 * fails); // back off; give up after 5 in a row
    }
  }
  if (fails >= 5) console.warn(`  ! PRH notices API is refusing requests; stopped after ${done} (cached data still used)`);
  await mkdir(CACHE, { recursive: true });
  await writeFile(NOTICES, JSON.stringify(cache));
  return cache;
}

/** Share issues registered for a company: one per record number, newest first. */
export function shareIssues(entry) {
  const seen = new Map();
  for (const [date, rec, codes] of entry?.n ?? []) if (codes.includes("ANTIP") && !seen.has(rec)) seen.set(rec, { date, rec, capital: codes.includes("KOROI") });
  return [...seen.values()].sort((a, b) => b.date.localeCompare(a.date));
}
