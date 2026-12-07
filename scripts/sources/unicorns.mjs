// Source: Wikipedia "List of unicorn startup companies" (current unicorns), European HQs only.
import { load } from "cheerio";
import { api, clean, europeanCountry, sleep, WIKI } from "../lib/util.mjs";
import { enrichFromWikidata, resolveTitles, searchEntity } from "../lib/wikidata.mjs";

const PAGE = "List_of_unicorn_startup_companies";

export async function fromUnicornList() {
  const { parse } = await api(WIKI, { action: "parse", page: PAGE, prop: "text|revid" });
  const $ = load(parse.text);
  const table = $("table.wikitable").filter((_, t) => {
    const head = $(t).find("tr").first().text();
    return /Company/.test(head) && /Industry/.test(head) && !/Exit/.test(head);
  }).first();
  if (!table.length) throw new Error("Unicorn table not found — Wikipedia layout changed?");

  const source = { name: "Wikipedia — List of unicorn startup companies", url: `https://en.wikipedia.org/wiki/${PAGE}?oldid=${parse.revid}` };
  const rows = [];
  table.find("tr").slice(1).each((_, tr) => {
    const cells = $(tr).find("td, th");
    if (cells.length < 5) return;
    const nameCell = $(cells[0]);
    const name = clean(nameCell.text());
    const link = nameCell.find("a").first().attr("href");
    const countryText = clean($(cells[4]).text());
    // Primary country = first listed ("Germany / Russia" -> Germany); skip non-European-first rows.
    const country = europeanCountry(countryText.split(/\/|,| and |\(/)[0]);
    if (!country || !name) return;
    const linked = Boolean(link?.startsWith("/wiki/"));
    const valuation = parseFloat(clean($(cells[1]).text()).replace(/,/g, ""));
    rows.push({
      name,
      country,
      linked,
      // Unlinked rows: try the company name as an article title; validated below.
      wikiTitle: linked ? decodeURIComponent(link.slice(6)).replace(/_/g, " ") : name,
      valuationUsdB: Number.isFinite(valuation) ? valuation : null,
      valuationDate: clean($(cells[2]).text()).replace(/\s*\(.*$/, "") || null,
      valuationSource: "Unicorn list",
      industry: clean($(cells[3]).text()) || null,
      founders: (cells.length > 5 ? clean($(cells[5]).text()) : "").split(/,\s*|\s+and\s+/).filter(Boolean),
      sources: [source],
      tags: ["Unicorn"],
    });
  });

  // Resolve to Wikidata. Name-guessed titles can hit namesakes ("Pleo" the toy), so a guess
  // is kept only if the Wikidata item's country matches the listed country.
  const { qid, intro } = await resolveTitles(rows.map((r) => r.wikiTitle));
  const info = await enrichFromWikidata(Object.values(qid));
  const countryOk = (q, c) => europeanCountry(info[q]?.countryLabel ?? "") === c;
  const pending = [];
  for (const r of rows) {
    const q = qid[r.wikiTitle];
    if (r.linked || (q && countryOk(q, r.country) && !/may refer to/.test(intro[r.wikiTitle] ?? ""))) {
      r.qid = q ?? null;
      r.summary = intro[r.wikiTitle] ?? null;
    } else {
      r.wikiTitle = null;
      pending.push(r);
    }
  }
  // Fallback 1: disambiguated article title ("Pleo (company)"), validated the same way.
  const alt = await resolveTitles(pending.map((r) => `${r.name} (company)`));
  Object.assign(info, await enrichFromWikidata(Object.values(alt.qid)));
  for (const r of pending) {
    const t = `${r.name} (company)`;
    const q = alt.qid[t];
    if (q && countryOk(q, r.country)) { r.qid = q; r.wikiTitle = t; r.summary = alt.intro[t] ?? null; }
  }
  pending.splice(0, pending.length, ...pending.filter((r) => !r.qid));
  // Fallback 2: Wikidata search by name, validated the same way.
  const candidates = {};
  for (const r of pending) { candidates[r.name] = await searchEntity(r.name); await sleep(350); }
  Object.assign(info, await enrichFromWikidata(Object.values(candidates).flat()));
  for (const r of pending) {
    const hit = candidates[r.name].find((id) => countryOk(id, r.country) && (info[id]?.lat != null || info[id]?.website));
    if (hit) { r.qid = hit; r.wikiTitle = info[hit].enwiki; }
  }
  for (const r of rows) delete r.linked;
  return { records: rows, wikidataInfo: info, revid: parse.revid };
}
