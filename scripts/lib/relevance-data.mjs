// Loads what the grouping rules need besides the company record: signals, trend records and EU award dates.
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
const json = (f) => readFile(f, "utf8").then(JSON.parse).catch(() => null);
export async function relevanceOf(ROOT) {
  const [sig, trends, eu, edits] = await Promise.all(["public/data/signals.json", "public/data/trends.json", "scripts/data/cordis-activity.json", "public/data/overrides.json"].map((f) => json(resolve(ROOT, f))));
  const by = new Map(), now = Date.now();
  for (const g of sig?.signals ?? []) for (const id of g.startupIds ?? []) by.set(id, [...(by.get(id) ?? []), g]);
  const ctx = (s) => ({ now, keep: !!s.manual || !!s.reviewed || !!edits?.companies?.[s.id], signals: by.get(s.id) ?? [], trend: trends?.byCompany?.[s.id], eu: eu?.[s.cordisOrgId] });
  ctx.complete = !!(sig?.signals?.length && trends?.byCompany && eu && edits); // false when an input is missing: do not remove anything
  return ctx;
}
