import { useEffect, useMemo, useState } from "react";
import type { FundView } from "../funds";
import { memoPath, serializeMemo, type Memo } from "../memos";
import { OVERRIDES_PATH, type Overrides } from "../overrides";
import { COVERAGE_PATH, emptyCoverage, type Coverage } from "../coverage";
import type { FileChange } from "./github";

/** What is live on the site (loaded from public/data). */
export interface Published { funds: FundView[]; overrides: Overrides; memos: Memo[]; coverage: Coverage; }

const KEYS = { funds: "atlas.admin.drafts", overrides: "atlas.admin.overrides", memos: "atlas.admin.memos", coverage: "atlas.admin.coverage" } as const;
const read = <T,>(k: string): T | null => { try { return JSON.parse(localStorage.getItem(k) ?? "null"); } catch { return null; } };
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Admin drafts for all three sections, kept in this browser until published.
 * A section with no draft simply mirrors what is published.
 */
export function useAdminStore(pub: Published | null) {
  const [funds, setFundsRaw] = useState<FundView[] | null>(() => read(KEYS.funds));
  const [overrides, setOverridesRaw] = useState<Overrides | null>(() => read(KEYS.overrides));
  const [memos, setMemosRaw] = useState<Memo[] | null>(() => read(KEYS.memos));
  const [coverage, setCoverageRaw] = useState<Coverage | null>(() => read(KEYS.coverage));

  // Drop drafts that already match the site (e.g. after a publish has deployed).
  useEffect(() => {
    if (!pub) return;
    if (funds && same(funds, pub.funds)) setFundsRaw(null);
    if (overrides && same(overrides.companies, pub.overrides.companies)) setOverridesRaw(null);
    if (memos && same(memos, pub.memos)) setMemosRaw(null);
    if (coverage && same(coverage.countries, pub.coverage.countries)) setCoverageRaw(null);
  }, [pub]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { funds ? localStorage.setItem(KEYS.funds, JSON.stringify(funds)) : localStorage.removeItem(KEYS.funds); }, [funds]);
  useEffect(() => { overrides ? localStorage.setItem(KEYS.overrides, JSON.stringify(overrides)) : localStorage.removeItem(KEYS.overrides); }, [overrides]);
  useEffect(() => { coverage ? localStorage.setItem(KEYS.coverage, JSON.stringify(coverage)) : localStorage.removeItem(KEYS.coverage); }, [coverage]);
  useEffect(() => { memos ? localStorage.setItem(KEYS.memos, JSON.stringify(memos)) : localStorage.removeItem(KEYS.memos); }, [memos]);

  const cur = {
    funds: funds ?? pub?.funds ?? [],
    overrides: overrides ?? pub?.overrides ?? { updatedAt: "", companies: {} },
    memos: memos ?? pub?.memos ?? [],
    coverage: coverage ?? pub?.coverage ?? emptyCoverage(),
  };
  const setFunds = (f: (x: FundView[]) => FundView[]) => setFundsRaw((d) => f(d ?? pub?.funds ?? []));
  const setOverrides = (f: (x: Overrides) => Overrides) => setOverridesRaw((d) => f(d ?? pub?.overrides ?? { updatedAt: "", companies: {} }));
  const setMemos = (f: (x: Memo[]) => Memo[]) => setMemosRaw((d) => f(d ?? pub?.memos ?? []));
  const setCoverage = (f: (x: Coverage) => Coverage) => setCoverageRaw((d) => f(d ?? pub?.coverage ?? emptyCoverage()));

  /** Files to commit, one entry per changed file. */
  const changes = useMemo((): (FileChange & { label: string })[] => {
    if (!pub) return [];
    const out: (FileChange & { label: string })[] = [];
    if (funds && !same(funds, pub.funds))
      out.push({ path: "public/data/funds.json", content: JSON.stringify({ updatedAt: new Date().toISOString(), funds }, null, 2) + "\n", label: "Fund views" });
    if (overrides && !same(overrides.companies, pub.overrides.companies))
      out.push({ path: OVERRIDES_PATH, content: JSON.stringify({ ...overrides, updatedAt: new Date().toISOString() }, null, 2) + "\n", label: "Company edits" });
    if (coverage && !same(coverage.countries, pub.coverage.countries))
      out.push({ path: COVERAGE_PATH, content: JSON.stringify({ ...coverage, updatedAt: new Date().toISOString() }, null, 2) + "\n", label: "Country coverage" });
    if (memos) {
      const before = new Map(pub.memos.map((m) => [m.slug, m]));
      const after = new Map(memos.map((m) => [m.slug, m]));
      for (const m of memos) if (!same(m, before.get(m.slug))) out.push({ path: memoPath(m.slug), content: serializeMemo(m), label: `Memo: ${m.title}` });
      for (const m of pub.memos) if (!after.has(m.slug)) out.push({ path: memoPath(m.slug), content: null, label: `Delete memo: ${m.title}` });
    }
    return out;
  }, [pub, funds, overrides, memos, coverage]);

  const discard = () => { setFundsRaw(null); setOverridesRaw(null); setMemosRaw(null); setCoverageRaw(null); };
  return { ...cur, setFunds, setOverrides, setMemos, setCoverage, changes, discard, hasDrafts: changes.length > 0 };
}
export type AdminStore = ReturnType<typeof useAdminStore>;
