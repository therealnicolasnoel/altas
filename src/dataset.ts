import type { Dataset, Startup } from "./types";
import { completeness } from "./overrides";

/**
 * The site loads the slim dataset written by scripts/slim-data.mjs. This restores what it dropped
 * (null fields, latestRound, completeness) and fetches the heavy per-company details (sources,
 * evidence) one country at a time, only when a company panel is opened.
 */
const NULLABLE = ["legalName", "summary", "industry", "hqCity", "valuationUsdB", "valuationDate", "valuationSource",
  "founded", "employees", "website", "yc", "wikidata", "wikipedia"] as const;

export function hydrate(d: Dataset): Dataset {
  for (const s of d.startups) {
    const r = s as unknown as Record<string, unknown>;
    for (const k of NULLABLE) if (r[k] === undefined) r[k] = null;
    s.tags ??= []; s.founders ??= []; s.investors ??= []; s.rounds ??= []; s.sources ??= [];
    s.latestRound = s.rounds[0] ?? null;
    s.completeness = completeness(s);
  }
  return d;
}

interface Detail { sources: Startup["sources"]; evidence: string[]; roundEvidence: Record<string, string>; traction?: Startup["tractionDetail"]; filled?: Record<string, string>; profile?: Startup["profile"]; why?: string[]; kind?: string }
const roundKey = (r: Startup["rounds"][number]) => `${r.date ?? ""}|${r.stage ?? ""}|${r.amountText ?? ""}`;
const cache = new Map<string, Promise<Record<string, Detail>>>();

function countryDetails(cc: string): Promise<Record<string, Detail>> {
  if (!cache.has(cc)) cache.set(cc, fetch(`${import.meta.env.BASE_URL}data/app/details/${cc}.json`).then((r) => (r.ok ? r.json() : {})).catch(() => ({})));
  return cache.get(cc)!;
}

/** The startup with sources, "why listed" evidence and per-round evidence filled in. */
export async function withDetails(s: Startup): Promise<Startup> {
  const d = (await countryDetails(s.countryCode || "XX"))[s.id];
  if (!d) return s;
  // Manual edits (overrides) may have added a source; keep it alongside the scraped ones.
  const extra = s.sources.filter((x) => !d.sources.some((y) => y.name === x.name && y.url === x.url));
  return {
    ...s,
    sources: [...d.sources, ...extra],
    evidence: d.evidence.length ? d.evidence : s.evidence,
    tractionDetail: d.traction ?? null,
    filled: d.filled,
    profile: d.profile,
    groupWhy: d.why,
    groupKind: d.kind,
    rounds: s.rounds.map((r) => ({ ...r, evidence: r.evidence ?? d.roundEvidence[roundKey(r)] ?? "" })),
  };
}
