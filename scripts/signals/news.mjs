// News signals: European startup & VC fund news from publisher RSS feeds and Google News RSS.
// Headlines are linked to tracked startups by exact (case-sensitive) name mention.
import { load } from "cheerio";
import { sleep } from "../lib/util.mjs";

const DAYS = 60;
const BROWSER_UA = "Mozilla/5.0 (compatible; atlas-startup-map/0.3)";

const FEEDS = [
  { name: "Sifted", url: "https://sifted.eu/feed" },
  { name: "EU-Startups", url: "https://www.eu-startups.com/feed/" },
  { name: "Tech.eu", url: "https://tech.eu/feed/" },
  { name: "TechCrunch Europe", url: "https://techcrunch.com/tag/europe/feed/" },
  { name: "ArcticStartup", url: "https://arcticstartup.com/feed/" },
  { name: "Breakit", url: "https://www.breakit.se/feed/artiklar" },
  { name: "Techsavvy", url: "https://techsavvy.media/feed/" },
];
// Google News editions for the actively covered countries' local-language press.
const LOCALES = { fi: ["fi", "FI"], sv: ["sv", "SE"], no: ["no", "NO"], da: ["da", "DK"] };
const gnews = (q, loc = null) => {
  const [hl, gl] = LOCALES[loc] ?? ["en-GB", "GB"];
  return `https://news.google.com/rss/search?${new URLSearchParams({ q: `${q} when:${DAYS}d`, hl, gl, ceid: `${gl}:${hl.split("-")[0]}` })}`;
};
const TOPIC_QUERIES = [
  { q: "European startup raises seed round", kind: "funding" },
  { q: "European startup Series A funding", kind: "funding" },
  { q: "European startup Series B OR Series C funding", kind: "funding" },
  { q: "venture capital fund closes Europe", kind: "fund" },
  { q: "VC firm launches new fund Europe", kind: "fund" },
  { q: "European startup acquired", kind: "startup" },
  { q: "university spinout raises", kind: "funding" },
  // Finland (actively covered): English and Finnish-language press.
  { q: "Finnish startup raises", kind: "funding" },
  { q: "Helsinki startup funding", kind: "funding" },
  { q: "suomalainen startup keräsi rahoitusta", kind: "funding", loc: "fi" },
  { q: "suomalainen kasvuyritys rahoituskierros", kind: "funding", loc: "fi" },
  { q: "suomalainen pääomasijoittaja rahasto", kind: "fund", loc: "fi" },
  // Sweden, Norway, Denmark (actively covered).
  { q: "Swedish startup raises", kind: "funding" },
  { q: "Norwegian startup raises", kind: "funding" },
  { q: "Danish startup raises", kind: "funding" },
  { q: "svenskt startup tar in miljoner", kind: "funding", loc: "sv" },
  { q: "startupbolag nyemission riskkapital", kind: "funding", loc: "sv" },
  { q: "norsk oppstartsselskap henter millioner", kind: "funding", loc: "no" },
  { q: "gründerselskap emisjon investorer", kind: "funding", loc: "no" },
  { q: "dansk startup rejser millioner", kind: "funding", loc: "da" },
  { q: "iværksættervirksomhed kapitalrejsning investorer", kind: "funding", loc: "da" },
];
// Local-language funding words (fi, sv, no, da).
const FI_FUNDING = /\b(keräsi|kerää|rahoitus\w*|sijoitus\w*|miljoonan|tar in|nyemission|riskkapital|henter|emisjon|rejser|kapitalrejsning|investering\w*)\b/i;

const FUND_RE = /\b(closes?|closed|launch(?:es|ed)?|raises?|raised|hits|announces?|unveils?|debuts?)\b[^.]{0,60}\b(fund|funds|vehicle)\b|\b(fund (?:I{1,3}|IV|V|VI{0,3}|\d))\b|\bfirst close\b|\bfinal close\b/i;
const FUNDING_RE = /\b(raises?|raised|secures?|secured|lands?|bags?|funding|investment|Series [A-H]|seed round|pre-seed)\b/i;

const strip = (s) => (s ? load(`<x>${s}</x>`, null, false)("x").text().replace(/\s+/g, " ").trim() : "");

async function fetchFeed(url) {
  const res = await fetch(url, { headers: { "User-Agent": BROWSER_UA, Accept: "application/rss+xml, application/xml" } });
  if (!res.ok) throw new Error(`${res.status}`);
  const $ = load(await res.text(), { xmlMode: true });
  return $("item").map((_, el) => {
    const i = $(el);
    return {
      title: strip(i.find("title").first().text()),
      url: i.find("link").first().text().trim(),
      date: i.find("pubDate").first().text().trim(),
      source: i.find("source").first().text().trim() || null,
      description: strip(i.find("description").first().text()).slice(0, 300),
    };
  }).get();
}

function classify(title, hint) {
  if (FUND_RE.test(title)) return "fund";
  if (hint === "fund" && /\bfund\b/i.test(title)) return "fund";
  if (FUNDING_RE.test(title) || FI_FUNDING.test(title)) return "funding";
  return hint === "funding" ? "startup" : hint ?? "startup";
}

/**
 * @param companyQueries  names of tracked startups to search individually (top companies)
 * @param fundQueries     names of investors/funds to search individually
 */
export async function newsSignals(index, { companyQueries = [], fundQueries = [] } = {}) {
  const jobs = [
    ...FEEDS.map((f) => ({ url: f.url, label: f.name, kind: null })),
    ...TOPIC_QUERIES.map((t) => ({ url: gnews(t.q, t.loc), label: "Google News", kind: t.kind })),
    ...companyQueries.map((n) => ({ url: gnews(`"${n}"`), label: "Google News", kind: "startup", must: n })),
    ...fundQueries.map((n) => ({ url: gnews(`"${n}" fund OR invests OR portfolio`), label: "Google News", kind: "fund", must: n })),
  ];
  const cutoff = Date.now() - DAYS * 86400e3;
  const seen = new Map();
  for (const job of jobs) {
    let items = [];
    try { items = await fetchFeed(job.url); } catch (err) { console.warn(`  ! ${job.label} ${job.must ?? ""}: ${err.message}`); }
    for (const it of items) {
      const t = Date.parse(it.date);
      if (!it.title || !Number.isFinite(t) || t < cutoff) continue;
      // Google News titles end with " - Publisher".
      const source = it.source ?? (job.label === "Google News" ? it.title.split(" - ").pop() : job.label);
      const title = job.label === "Google News" ? it.title.replace(/\s+-\s+[^-]+$/, "") : it.title;
      // Per-entity queries: keep only headlines that actually name the entity.
      if (job.must && !title.includes(job.must)) continue;
      const key = title.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 80);
      if (seen.has(key)) continue;
      const newsType = classify(title, job.kind);
      seen.set(key, {
        id: `news-${key.slice(0, 40)}-${t}`,
        category: "news",
        type: { fund: "Fund news", funding: "Funding news", startup: "Startup news" }[newsType],
        newsType,
        title,
        summary: it.description && !it.description.startsWith(title.slice(0, 30)) ? it.description : null,
        date: new Date(t).toISOString().slice(0, 10),
        url: it.url,
        source,
        fund: newsType === "fund" ? job.kind === "fund" && job.must ? job.must : null : null,
        startupIds: index.text(title),
      });
    }
    await sleep(job.label === "Google News" ? 900 : 300);
  }
  return [...seen.values()];
}
