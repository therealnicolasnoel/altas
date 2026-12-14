#!/usr/bin/env node
/**
 * Industry research: groups every company into main industries, measures trends from the scraped
 * data (funding rounds, patents, grants, research, contracts, news) and pulls fresh industry
 * headlines from Google News RSS. Writes public/data/industries.json.
 *
 *   npm run industries            (add --no-news to skip the web fetch)
 *
 * Everything in the report is computed from data; the "takeaways" are templated from the numbers.
 */
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = resolve(ROOT, "public/data/industries.json");
const FETCH_NEWS = !process.argv.includes("--no-news");

// id, name, pattern over industry/tags/summary, Google News query
const TAXONOMY = [
  ["ai", "AI & data", /\b(ai|artificial intelligence|machine learning|ml|llm|genai|generative|deep learning|computer vision|nlp|data analytics|data platform|big data)\b/, "artificial intelligence startup Europe"],
  ["fintech", "Fintech & insurtech", /\b(fintech|payments?|banking|neobank|lending|insurtech|insurance|crypto|blockchain|wealth|trading|accounting|regtech)\b/, "fintech startup Europe funding"],
  ["health", "Health & medtech", /\b(health ?tech|healthcare|medtech|medical|digital health|diagnostics?|telemedicine|mental health|hospital|patient|health)\b/, "healthtech medtech startup Europe"],
  ["bio", "Biotech & pharma", /\b(biotech|pharma|drug|therapeutics?|life sciences?|genomics|antibod|vaccine|biolog|molecul|clinical)\b/, "biotech startup Europe financing"],
  ["climate", "Climate & cleantech", /\b(clean ?tech|climate ?tech|climate|carbon|sustainab|circular|recycl|emission|green)\b/, "climate tech startup Europe funding"],
  ["energy", "Energy & batteries", /\b(energy|battery|batteries|solar|wind|hydrogen|grid|nuclear|fusion|electri|power|charging)\b/, "energy storage hydrogen startup Europe"],
  ["mobility", "Mobility & transport", /\b(mobility|transport|automotive|electric vehicle|ev|logistics|shipping|maritime|aviation|drone delivery|fleet)\b/, "mobility logistics startup Europe"],
  ["robotics", "Robotics & automation", /\b(robot|robotics|automation|drones?|autonomous|industrial automation)\b/, "robotics startup Europe"],
  ["hardware", "Deep tech & hardware", /\b(deep ?tech|hardware|semiconductor|chips?|photonic|quantum|sensor|electronics|materials?|nanotech|laser)\b/, "deep tech semiconductor quantum startup Europe"],
  ["space", "Space & defence", /\b(space|satellite|aerospace|defen[cs]e|security tech|dual.use|military)\b/, "space defence startup Europe"],
  ["cyber", "Cybersecurity", /\b(cyber|security|identity|privacy|encryption|fraud)\b/, "cybersecurity startup Europe"],
  ["devtools", "Software & developer tools", /\b(software|saas|developer tools?|devtools|cloud|infrastructure|api|open source|b2b software|it services?|enterprise)\b/, "SaaS startup Europe funding"],
  ["gaming", "Gaming & media", /\b(gaming|games?|video games?|esports|media|music|entertainment|streaming|content)\b/, "games studio Europe funding"],
  ["commerce", "Commerce & consumer", /\b(e-?commerce|retail|marketplace|consumer|fashion|d2c|delivery|travel|real estate|proptech)\b/, "ecommerce startup Europe"],
  ["food", "Food & agritech", /\b(food ?tech|food|agri ?tech|agriculture|farming|alt protein|plant.based|aquaculture)\b/, "food tech startup"],
  ["edtech", "Education & work", /\b(ed ?tech|education|learning|hr ?tech|recruit|future of work|talent|productivity)\b/, "edtech startup"],
];

const THEMES = [
  ["Generative AI", /\b(?:generative ai|genai|llms?|large language models?)\b/],
  ["AI agents", /\b(?:ai agents?|agentic)\b/],
  ["Computer vision", /\b(?:computer vision)\b/],
  ["AI compute & data centres", /\b(?:gpus?|data ?cent(?:er|re)s?|ai infrastructure)\b/],
  ["Quantum", /\b(?:quantum)\b/],
  ["Semiconductors", /\b(?:semiconductors?|chips?)\b/],
  ["Photonics", /\b(?:photonics?)\b/],
  ["Humanoids", /\b(?:humanoids?)\b/],
  ["Drones", /\b(?:drones?|uavs?)\b/],
  ["Autonomy", /\b(?:autonomous)\b/],
  ["Defence", /\b(?:defen[cs]e|dual-use|military)\b/],
  ["Space", /\b(?:satellites?|space)\b/],
  ["Cybersecurity", /\b(?:cyber ?security)\b/],
  ["Stablecoins & crypto", /\b(?:stablecoins?|crypto)\b/],
  ["Payments", /\b(?:payments?)\b/],
  ["Hydrogen", /\b(?:hydrogen|electroly[sz]ers?)\b/],
  ["Batteries & storage", /\b(?:batter(?:y|ies)|energy storage)\b/],
  ["Fusion", /\b(?:fusion)\b/],
  ["Nuclear & SMRs", /\b(?:nuclear|smrs?)\b/],
  ["Heat pumps", /\b(?:heat pumps?)\b/],
  ["Wind", /\b(?:offshore wind|wind power|wind turbines?)\b/],
  ["Solar", /\b(?:solar|photovoltaics?)\b/],
  ["Carbon capture", /\b(?:carbon capture|direct air capture)\b/],
  ["Green steel & e-fuels", /\b(?:green steel|e-?fuels?|sustainable aviation fuel)\b/],
  ["Recycling & circularity", /\b(?:recycl\w*|circular)\b/],
  ["EVs & charging", /\b(?:ev charging|electric vehicles?)\b/],
  ["Gene & cell therapy", /\b(?:gene therap\w*|crispr|cell therap\w*)\b/],
  ["Antibodies", /\b(?:antibod\w*)\b/],
  ["mRNA & vaccines", /\b(?:mrna|vaccines?)\b/],
  ["Diagnostics", /\b(?:diagnostics?)\b/],
  ["Wearables", /\b(?:wearables?)\b/],
  ["Mental health", /\b(?:mental health)\b/],
  ["Medical devices", /\b(?:medical devices?)\b/],
  ["Alt protein", /\b(?:precision fermentation|alternative proteins?|plant-based)\b/],
  ["Robotics", /\b(?:robots?|robotics)\b/],
  ["Digital twins", /\b(?:digital twins?)\b/],
  ["IoT", /\b(?:iot|internet of things)\b/],
  ["Games", /\b(?:games?|gaming)\b/],
];

const norm = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
const STOP = new Set("the a an and or of for to in on at by with from as is are was were be been its it this that new startup startups company companies ab oy as ltd gmbh aps oyj asa abp inc limited group plc into over will has have their our europe european million eur usd sek nok dkk m mn bn round funding raises raised raise invests investment investor investors seed series 2023 2024 2025 2026 notice award contract patent granted public procurement based helsinki stockholm oslo copenhagen london berlin paris".split(" "));

function classify(text, weights) {
  const scores = {};
  for (const [part, w] of weights) {
    const t = norm(text[part]);
    if (!t) continue;
    for (const [id, , re] of TAXONOMY) if (re.test(t)) scores[id] = (scores[id] ?? 0) + w;
  }
  return Object.entries(scores).sort((a, b) => b[1] - a[1]);
}

const yearOf = (d) => (d ? Number(String(d).slice(0, 4)) : null);
const monthsAgo = (d, ref) => (d ? (ref - new Date(`${String(d).slice(0, 7)}-01`).getTime()) / 2.63e9 : Infinity);
const quarter = (d) => `${d.slice(0, 4)}-Q${Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1}`;
const pct = (a, b) => (b ? Math.round(((a - b) / b) * 100) : a ? 100 : 0);

async function googleNews(query) {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(`${query} when:60d`)}&hl=en-GB&gl=GB&ceid=GB:en`;
  const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (research script)" }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const xml = await r.text();
  const pick = (block, tag) => (block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`)) ?? [])[1]?.replace(/<!\[CDATA\[|\]\]>/g, "").trim() ?? "";
  const unesc = (s) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 12).map(([, b]) => ({
    title: unesc(pick(b, "title")), url: pick(b, "link"), source: unesc(pick(b, "source")),
    date: (() => { const d = new Date(pick(b, "pubDate")); return isNaN(d) ? "" : d.toISOString().slice(0, 10); })(),
  }));
}

const { startups } = JSON.parse(await readFile(resolve(ROOT, "public/data/startups.json"), "utf8"));
const { signals } = JSON.parse(await readFile(resolve(ROOT, "public/data/signals.json"), "utf8"));
const REF = Date.now();
const nowYear = new Date().getFullYear();

// 1) Companies → industries (primary + secondary)
const ind = Object.fromEntries(TAXONOMY.map(([id, name, , query]) => [id, { id, name, query, primary: [], all: new Set() }]));
const primaryOf = new Map();
for (const s of startups) {
  const ranked = classify({ industry: s.industry, tags: s.tags.join(" "), summary: s.summary }, [["industry", 3], ["tags", 2], ["summary", 1]]);
  if (!ranked.length) continue;
  primaryOf.set(s.id, ranked[0][0]);
  ind[ranked[0][0]].primary.push(s);
  for (const [id, sc] of ranked) if (id === ranked[0][0] || sc >= 2) ind[id].all.add(s.id);
}
const byId = new Map(startups.map((s) => [s.id, s]));

// 2) Signals → industries: via linked companies, else by text
const sigInd = new Map();
for (const g of signals) {
  const ids = new Set(g.startupIds.map((id) => primaryOf.get(id)).filter(Boolean));
  if (!ids.size) for (const [id, sc] of classify({ t: `${g.title} ${g.summary ?? ""}` }, [["t", 1]])) if (sc) { ids.add(id); if (ids.size >= 2) break; }
  sigInd.set(g.id, ids);
}

// 3) Per-industry trends
const CATS = ["funding", "patent", "grant", "research", "pre-inception", "contract", "news"];
const quarters = []; { const d = new Date(); for (let i = 11; i >= 0; i--) { const q = new Date(d.getFullYear(), d.getMonth() - i * 3, 1); quarters.push(quarter(q.toISOString())); } }
const out = [];
for (const [id, I] of Object.entries(ind)) {
  const members = [...I.all].map((x) => byId.get(x));
  const sigs = signals.filter((g) => sigInd.get(g.id)?.has(id));
  const recent = sigs.filter((g) => monthsAgo(g.date, REF) <= 12), prior = sigs.filter((g) => { const m = monthsAgo(g.date, REF); return m > 12 && m <= 24; });

  const rounds = members.flatMap((s) => s.rounds.map((r) => ({ ...r, startupId: s.id })));
  const years = []; for (let y = nowYear - 6; y <= nowYear; y++) years.push(y);
  const fundingByYear = years.map((y) => { const rs = rounds.filter((r) => yearOf(r.date) === y); return { year: y, rounds: rs.length, usdM: Math.round(rs.reduce((a, r) => a + (r.amountUsdM ?? 0), 0)) }; });
  const signalsByQuarter = quarters.map((q) => ({ q, ...Object.fromEntries(CATS.map((c) => [c, sigs.filter((g) => g.category === c && g.date && quarter(g.date) === q).length])) }));

  // Emerging themes: curated technology terms whose share of signals grew in the last 12 months.
  const older = sigs.filter((g) => monthsAgo(g.date, REF) > 12);
  const share = (list, re) => list.filter((g) => re.test(norm(`${g.title} ${g.summary ?? ""}`))).length;
  const emerging = THEMES.map(([term, re]) => { const r = share(recent, re), b = share(older, re); return { term, recent: r, before: b, lift: (r / Math.max(1, recent.length)) / ((b + 1) / Math.max(1, older.length)) }; })
    .filter((e) => e.recent >= 3).sort((a, b) => b.lift - a.lift).slice(0, 10);

  // Company activity score: recent signals + recent rounds + scale.
  const sigCount = new Map(); for (const g of recent) for (const sid of g.startupIds) sigCount.set(sid, (sigCount.get(sid) ?? 0) + 1);
  const scored = members.map((s) => ({ s, score: (sigCount.get(s.id) ?? 0) * 2 + s.rounds.filter((r) => monthsAgo(r.date, REF) <= 18).length * 4 + Math.log10(1 + (s.valuationUsdB ?? 0) * 1000) }))
    .sort((a, b) => b.score - a.score);

  const countries = {}; for (const s of members) countries[s.countryCode] = (countries[s.countryCode] ?? 0) + 1;
  const thisY = fundingByYear.at(-1), lastY = fundingByYear.at(-2);
  const recentRounds = rounds.filter((r) => r.date).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 20)
    .map((r) => ({ startupId: r.startupId, stage: r.stage, date: r.date, amountText: r.amountText, amountUsdM: r.amountUsdM, leadInvestors: r.leadInvestors }));
  const pickSig = (cat, n) => sigs.filter((g) => g.category === cat).sort((a, b) => b.date.localeCompare(a.date)).slice(0, n).map((g) => g.id);
  const topCountry = Object.entries(countries).sort((a, b) => b[1] - a[1])[0];

  const takeaways = [
    `${members.length.toLocaleString("en-US")} companies in the database (${I.primary.length} with this as their main industry)${topCountry ? `; most in ${topCountry[0]} (${topCountry[1]})` : ""}.`,
    `Signal activity in the last 12 months: ${recent.length} vs ${prior.length} the year before (${pct(recent.length, prior.length) >= 0 ? "+" : ""}${pct(recent.length, prior.length)}%).`,
    lastY && (thisY.rounds || lastY.rounds) ? `Funding rounds: ${thisY.rounds} in ${thisY.year}${thisY.usdM ? ` ($${thisY.usdM.toLocaleString("en-US")}M disclosed)` : ""} vs ${lastY.rounds} in ${lastY.year}${lastY.usdM ? ` ($${lastY.usdM.toLocaleString("en-US")}M)` : ""}.` : null,
    recent.filter((g) => g.category === "patent").length ? `${recent.filter((g) => g.category === "patent").length} patent signals and ${recent.filter((g) => g.category === "grant" || g.category === "research").length} grant/research signals in the last 12 months.` : null,
    emerging.length ? `Rising themes in recent signals: ${emerging.slice(0, 5).map((e) => e.term).join(", ")}.` : null,
  ].filter(Boolean);

  let news = [], newsError = null;
  if (FETCH_NEWS) {
    for (let attempt = 0; attempt < 3 && !news.length; attempt++) {
      await new Promise((r) => setTimeout(r, attempt ? 8000 * attempt : 1500)); // be polite; back off on 429
      try { news = await googleNews(I.query); newsError = null; } catch (e) { newsError = String(e.message); }
    }
  }

  out.push({
    id, name: I.name, companyCount: members.length, primaryCount: I.primary.length,
    momentum: { recent: recent.length, prior: prior.length, changePct: pct(recent.length, prior.length) },
    takeaways, fundingByYear, signalsByQuarter, emerging,
    countries: Object.entries(countries).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([iso, n]) => ({ iso, n })),
    companyIds: [...I.all],
    topCompanies: scored.slice(0, 25).map(({ s, score }) => ({ id: s.id, score: Math.round(score * 10) / 10, recentSignals: sigCount.get(s.id) ?? 0 })),
    recentRounds,
    signalIds: { patent: pickSig("patent", 15), news: pickSig("news", 15), grant: [...pickSig("grant", 8), ...pickSig("research", 8)], contract: pickSig("contract", 8), funding: pickSig("funding", 12) },
    news, newsQuery: I.query, newsError,
  });
  process.stdout.write(`${I.name}: ${members.length} companies, ${sigs.length} signals, ${news.length} headlines${newsError ? ` (news: ${newsError})` : ""}\n`);
}
out.sort((a, b) => b.companyCount - a.companyCount);
const unclassified = startups.length - primaryOf.size;
await writeFile(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), unclassified, industries: out }));
console.log(`Wrote ${OUT} (${out.length} industries, ${unclassified} companies unclassified)`);
