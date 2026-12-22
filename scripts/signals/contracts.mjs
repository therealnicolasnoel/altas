// Traction signals: EU public-procurement contract awards won by tracked startups.
// TED (Tenders Electronic Daily) search API v3 — anonymous access, exact winner-name matching.
import { chunk, sleep, UA } from "../lib/util.mjs";
import { variantsFor } from "../lib/match.mjs";

const API = "https://api.ted.europa.eu/v3/notices/search";
const SINCE = "20230101";
const FIELDS = ["publication-number", "notice-title", "winner-name", "publication-date", "buyer-name", "buyer-country", "total-value", "total-value-cur", "notice-type"];

const pickLang = (v) => {
  if (!v) return null;
  if (typeof v === "string") return v;
  const val = v.eng ?? v.ENG ?? Object.values(v)[0];
  return Array.isArray(val) ? val[0] : val;
};
// "Luxembourg – IT services: … – Mise en place d'une plateforme" -> last, most specific segment.
const shortTitle = (t) => (t ? t.split(" – ").slice(-1)[0].trim() : null);
const fmtMoney = (v, cur) => {
  if (!v) return null;
  const n = Array.isArray(v) ? Number(v[0]) : Number(v);
  if (!Number.isFinite(n) || n <= 0) return null;
  const sym = { EUR: "€", GBP: "£", USD: "$" }[(Array.isArray(cur) ? cur[0] : cur) ?? "EUR"] ?? "€";
  return n >= 1e6 ? `${sym}${+(n / 1e6).toFixed(1)}M` : `${sym}${Math.round(n / 1e3)}K`;
};

async function search(names) {
  const q = `(${names.map((n) => `winner-name = "${n.replace(/"/g, "")}"`).join(" OR ")}) AND publication-date >= ${SINCE}`;
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(API, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": UA },
      body: JSON.stringify({ query: q, fields: FIELDS, limit: 100, paginationMode: "PAGE_NUMBER", page: 1 }),
    }).catch(() => null);
    if (res?.ok) return (await res.json()).notices ?? [];
    if (res && res.status < 500 && res.status !== 429) throw new Error(`TED ${res.status}: ${(await res.text()).slice(0, 200)}`);
    await sleep(2000 * 2 ** attempt);
  }
  return [];
}

export async function contractSignals(startups, index) {
  const byId = new Map(startups.map((s) => [s.id, s]));
  // One query per batch of names: limited to companies from the core scrapers, not the wider coverage step.
  const names = [...new Set(startups.filter((s) => !s.via).flatMap(variantsFor))];
  const out = new Map();
  for (const batch of chunk(names, 60)) {
    let notices = [];
    try { notices = await search(batch); } catch (err) { console.warn(`  ! TED batch failed: ${err.message}`); }
    for (const n of notices) {
      if (!String(n["notice-type"] ?? "").startsWith("can")) continue; // contract award notices only
      const winners = Object.values(n["winner-name"] ?? {}).flat();
      const ids = [...new Set(winners.map((w) => index.legal(w)).filter(Boolean))];
      if (!ids.length) continue;
      const s = byId.get(ids[0]);
      const pub = n["publication-number"];
      out.set(pub, {
        id: `ted-${pub}`,
        category: "contract",
        type: "Public contract award",
        title: `${s.name} wins public contract: ${shortTitle(pickLang(n["notice-title"])) ?? "contract award"}`,
        summary: `Buyer: ${pickLang(n["buyer-name"]) ?? "—"} (${(n["buyer-country"] ?? []).join(", ")}).`,
        date: String(n["publication-date"]).slice(0, 10),
        url: `https://ted.europa.eu/en/notice/-/detail/${pub}`,
        source: "TED (EU procurement)",
        lat: s.lat, lon: s.lon,
        place: [s.hqCity, s.country].filter(Boolean).join(", "),
        countryCode: s.countryCode,
        org: s.name,
        // TED reports the notice's total value (all lots/winners), not this winner's share.
        amountText: fmtMoney(n["total-value"], n["total-value-cur"]),
        amountLabel: "Total notice value",
        startupIds: ids,
      });
    }
    await sleep(600);
  }
  // Cap per company so frequent public-sector suppliers don't flood the feed.
  const per = new Map();
  return [...out.values()].sort((a, b) => b.date.localeCompare(a.date)).filter((x) => {
    const n = (per.get(x.startupIds[0]) ?? 0) + 1;
    per.set(x.startupIds[0], n);
    return n <= 10;
  });
}
