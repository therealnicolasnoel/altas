import type { Signal, SignalCategory, Startup } from "./types";
import type { RoundBucket, ValuationBucket } from "./buckets";

/** Curated, per-fund view of the atlas. Edited in #/admin, published to public/data/funds.json. */
export interface FundFocus {
  rounds: RoundBucket[];
  valuations: ValuationBucket[];
  countries: string[];
  signalCategories: SignalCategory[]; // "companies with these signals"
  keywords: string[]; // matched against name, industry, tags, summary
}
export interface FundPick { startupId: string; note: string; }
export interface FundView {
  id: string;
  name: string;
  aliases: string[]; // names the fund appears under in round / news data (portfolio + news matching)
  tagline: string;
  thesis: string;
  focus: FundFocus;
  picks: FundPick[];
  updatedAt: string;
}
export interface FundsFile { updatedAt: string; funds: FundView[]; }

export const emptyFocus = (): FundFocus => ({ rounds: [], valuations: [], countries: [], signalCategories: [], keywords: [] });
export const newFund = (name = "New fund"): FundView => ({
  id: slugify(name), name, aliases: [], tagline: "", thesis: "", focus: emptyFocus(), picks: [], updatedAt: new Date().toISOString(),
});
export const slugify = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").slice(0, 48) || "fund";

// ── Visitor choice ──────────────────────────────────────────────
const CHOICE_KEY = "atlas.fund";
export const NO_FUND = "__none__";
/** null = not asked yet; NO_FUND = general view; otherwise a fund id. `?fund=<id>` links override. */
export function readFundChoice(): string | null {
  const q = new URLSearchParams(location.search).get("fund");
  if (q) { localStorage.setItem(CHOICE_KEY, q); return q; }
  return localStorage.getItem(CHOICE_KEY);
}
export function saveFundChoice(id: string | null) {
  if (id == null) localStorage.removeItem(CHOICE_KEY); else localStorage.setItem(CHOICE_KEY, id);
  const u = new URL(location.href);
  if (u.searchParams.has("fund")) { u.searchParams.delete("fund"); history.replaceState(null, "", u); }
}
export const shareLink = (id: string) => `${location.origin}${import.meta.env.BASE_URL}?fund=${encodeURIComponent(id)}`;

// ── Matching helpers ────────────────────────────────────────────
export function matchesKeywords(s: Startup, keywords: string[]) {
  if (!keywords.length) return true;
  const hay = [s.name, s.industry ?? "", s.summary ?? "", ...s.tags].join(" ").toLowerCase();
  return keywords.some((k) => hay.includes(k.toLowerCase()));
}
const fundNames = (f: FundView) => [f.name, ...f.aliases].map((n) => n.trim().toLowerCase()).filter((n) => n.length > 2);
export function portfolioOf(f: FundView, startups: Startup[]) {
  const names = fundNames(f);
  return startups.filter((s) => {
    const inv = [...s.investors.map((i) => i.name), ...s.rounds.flatMap((r) => r.leadInvestors)].map((n) => n.toLowerCase());
    return inv.some((n) => names.some((f) => n === f || n.includes(f)));
  });
}
export function fundNews(f: FundView, signals: Signal[]) {
  const names = fundNames(f);
  if (!names.length) return [];
  const re = new RegExp(`\\b(${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`, "i");
  return signals.filter((s) => s.category === "news" && (re.test(s.fund ?? "") || re.test(s.title)));
}

// ── Admin drafts + publishing ───────────────────────────────────
const DRAFT_KEY = "atlas.admin.drafts";
const GH_KEY = "atlas.admin.github";
export const loadDrafts = (): FundView[] | null => { try { return JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "null"); } catch { return null; } };
export const saveDrafts = (f: FundView[] | null) => (f ? localStorage.setItem(DRAFT_KEY, JSON.stringify(f)) : localStorage.removeItem(DRAFT_KEY));

export interface GitHubTarget { repo: string; branch: string; token: string; }
export function loadGitHub(): GitHubTarget {
  const saved = (() => { try { return JSON.parse(localStorage.getItem(GH_KEY) ?? "{}"); } catch { return {}; } })();
  // Default from the Pages URL: <owner>.github.io/<repo>/
  const owner = location.hostname.endsWith(".github.io") ? location.hostname.split(".")[0] : "";
  const repo = import.meta.env.BASE_URL.replace(/\//g, "");
  return { repo: owner && repo ? `${owner}/${repo}` : "", branch: "main", token: "", ...saved };
}
export const saveGitHub = (t: GitHubTarget) => localStorage.setItem(GH_KEY, JSON.stringify(t));

export const FUNDS_PATH = "public/data/funds.json";
const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));

/** Commit funds.json to the repo; the push triggers the Pages deploy. */
export async function publishFunds(file: FundsFile, gh: GitHubTarget) {
  if (!gh.repo || !gh.token) throw new Error("Set the repository and a GitHub token first.");
  const url = `https://api.github.com/repos/${gh.repo}/contents/${FUNDS_PATH}`;
  const headers = { Authorization: `Bearer ${gh.token}`, Accept: "application/vnd.github+json" };
  const cur = await fetch(`${url}?ref=${encodeURIComponent(gh.branch)}`, { headers, cache: "no-store" });
  if (!cur.ok && cur.status !== 404) throw new Error(`GitHub ${cur.status}: ${(await cur.json().catch(() => ({}))).message ?? "read failed"}`);
  const sha = cur.ok ? (await cur.json()).sha : undefined;
  const res = await fetch(url, {
    method: "PUT",
    headers,
    body: JSON.stringify({ message: `funds: update curated fund views (${file.funds.length})`, content: b64(JSON.stringify(file, null, 2) + "\n"), branch: gh.branch, sha }),
  });
  if (!res.ok) throw new Error(`GitHub ${res.status}: ${(await res.json().catch(() => ({}))).message ?? "write failed"}`);
  return (await res.json()).commit?.html_url as string | undefined;
}
