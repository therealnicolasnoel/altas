// Source: Y Combinator company directory via the open yc-oss dataset (no API key).
// Keeps active companies whose primary (first-listed) location is in Europe.
import { europeanCountry, getJson } from "../lib/util.mjs";

const URL_ALL = "https://yc-oss.github.io/api/companies/all.json";
const SEASON_MONTH = { winter: "01", spring: "04", summer: "06", fall: "09", autumn: "09" };

/** "Winter 2024" -> "2024-01"; "W24"/"S21" style also handled. */
function batchDate(batch) {
  if (!batch) return null;
  let m = batch.match(/(winter|spring|summer|fall|autumn)\s+(\d{4})/i);
  if (m) return `${m[2]}-${SEASON_MONTH[m[1].toLowerCase()]}`;
  m = batch.match(/^([WSFX])(\d{2})$/i);
  if (m) return `20${m[2]}-${{ W: "01", X: "04", S: "06", F: "09" }[m[1].toUpperCase()]}`;
  return null;
}

const list = (v) => {
  if (Array.isArray(v)) return v;
  try { return JSON.parse(String(v).replace(/'/g, '"')); } catch { return []; }
};

export async function fromYC() {
  const all = await getJson(URL_ALL);
  const records = [];
  for (const c of all) {
    if (c.status !== "Active" || c.nonprofit === "True" || c.nonprofit === true) continue;
    const locs = (c.all_locations ?? "").split(";").map((s) => s.trim()).filter((s) => s && s !== "Remote");
    if (!locs.length) continue;
    const parts = locs[0].split(",").map((s) => s.trim());
    const country = europeanCountry(parts[parts.length - 1]);
    if (!country) continue;
    const date = batchDate(c.batch);
    const sub = String(c.subindustry ?? "").split("->").map((s) => s.trim()).filter(Boolean);
    records.push({
      name: c.name,
      country,
      hqCity: parts.length > 1 ? parts[0] : null,
      website: c.website || null,
      summary: c.long_description?.trim() || c.one_liner?.trim() || null,
      oneLiner: c.one_liner?.trim() || null,
      industry: sub[sub.length - 1] ?? c.industry ?? null,
      employees: c.team_size ? parseInt(c.team_size, 10) || null : null,
      tags: ["Y Combinator", ...list(c.tags).slice(0, 5)],
      yc: { batch: c.batch, stage: c.stage ?? null, url: c.url },
      // YC's standard deal is a seed investment; real later rounds come from article text when available.
      ycRound: date ? {
        stage: "Seed", date, amountText: null, amountUsdM: null, leadInvestors: ["Y Combinator"],
        source: `Y Combinator ${c.batch}`, evidence: `Accepted into Y Combinator ${c.batch}.`,
      } : null,
      sources: [{ name: "Y Combinator directory (yc-oss)", url: c.url }],
    });
  }
  return { records };
}
