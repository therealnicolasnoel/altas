// Data-completeness score shared by the scrapers (mirrors src/overrides.ts for admin edits).
const empty = (v) => v == null || v === "" || (Array.isArray(v) && v.length === 0);

export function completeness(s) {
  const checks = {
    "HQ location": s.geoPrecision !== "country",
    Website: !empty(s.website),
    Description: !empty(s.summary),
    Founded: s.founded != null,
    Industry: !empty(s.industry),
    "Latest round": s.latestRound != null,
    Valuation: s.valuationUsdB != null,
    "Team size": s.employees != null,
    Founders: !empty(s.founders),
  };
  const missing = Object.keys(checks).filter((k) => !checks[k]);
  const have = Object.keys(checks).length - missing.length;
  const score = +(have / Object.keys(checks).length).toFixed(2);
  // complete: ≥7/9 fields; sparse (hidden by default in the UI): ≤3/9 and no valuation.
  // A known valuation (curated list or article) is enough to never count as "sparse".
  const quality = have >= 7 ? "complete" : have >= 4 || checks.Valuation ? "partial" : "sparse";
  return { score, quality, missing };
}
