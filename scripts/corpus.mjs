#!/usr/bin/env node
/**
 * Makes the files to vectorise from the crawled profiles, the dataset and the open records we already hold.
 *
 *   npm run corpus     → corpus/companies.jsonl   one structured record per company
 *                        corpus/chunks.jsonl      passages of 200-1,200 characters to embed, each with topic, source and filters
 *                        corpus/coverage.json     how many companies have each kind of information
 *
 * Every chunk starts with the company name and topic so it makes sense on its own. Topics come from the page and its heading
 * or wording; text is never rewritten. No requests. The files stay on this computer (corpus/ is not committed).
 */
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { readFile, readdir, writeFile } from "node:fs/promises";
import { finished } from "node:stream/promises";
import { resolve } from "node:path";
import AdmZip from "adm-zip";
import { ROOT } from "./enrich/lib.mjs";
import { csv } from "./expand/lib.mjs";
import { classify } from "./lib/relevance.mjs";
import { fold, scrub } from "./lib/profile.mjs";
import { relevanceOf } from "./lib/relevance-data.mjs";

const json = async (f, d) => JSON.parse(await readFile(resolve(ROOT, f), "utf8").catch(() => JSON.stringify(d)));
const S = (await json("public/data/startups.json")).startups, ctx = await relevanceOf(ROOT), INV = new Map((await json("public/data/investors.json", { investors: [] })).investors.map((v) => [v.id, v]));
const signals = new Map(); for (const g of (await json("public/data/signals.json", { signals: [] })).signals) for (const id of g.startupIds) signals.set(id, [...(signals.get(id) ?? []), g]);
const trends = (await json("public/data/trends.json", { byCompany: {} })).byCompany, raw = new Set((await readdir(resolve(ROOT, "corpus/raw")).catch(() => [])).map((f) => f.slice(0, -5)));

// EU project descriptions (CORDIS, CC BY 4.0): often the clearest account of a deep-tech company's thesis.
const projects = new Map(); // organisation id → [{ title, objective, date, id, role }]
for (const [file, pre] of [[".scrape-cache/cordis-horizon.zip", ""], [".scrape-cache/expand/h2020.zip", ""]]) try {
  const z = new AdmZip(resolve(ROOT, file)), read = (n) => csv(z.readAsText(z.getEntries().find((e) => e.entryName.endsWith(n)), "utf8"), ";"), want = new Set(S.map((s) => String(s.cordisOrgId ?? "")).filter(Boolean)), by = new Map();
  for (const o of read("organization.csv")) if (want.has(o.organisationID)) by.set(o.projectID, [...(by.get(o.projectID) ?? []), o]);
  for (const p of read("project.csv")) for (const o of by.get(p.id) ?? []) projects.set(o.organisationID, [...(projects.get(o.organisationID) ?? []), { id: p.id, title: p.title, objective: p.objective?.replace(/\s+/g, " ").trim(), date: p.startDate, scheme: p.fundingScheme, role: o.role }]);
} catch (e) { console.warn(`  ! ${file}: ${e.message}`); }

/** Founders of this company only: people quoted on its site carry their own company in the role ("Founder, Newly"), its founders do not. */
const TITLE = /founder|gründer|fondat|fundador|chief|officer|c[a-z]o\b|director|president|chair|head|lead|advis|board|product|engineer|scien|tech|sales|market|operat|research|manag|partner|psycholog|cardiolog|content|develop|design|finance|growth|strateg|business|legal|ph\.?d/i;
const spell = (n) => fold(n).replace(/(a|o|u)e/g, "$1").replace(/ß/g, "ss").split(" "), key = (n) => { const w = spell(n); return `${w[0]} ${w.at(-1)}`; };
function founderList(l, company) {
  l = l.map((x) => ({ ...x, name: x.name.replace(/^(AB|SL|SA|AS|OY|GmbH)\s+/, "") })).filter((x) => !/founder'?s?['’]s?\s+(associate|office|assistant)|assistant to/i.test(x.role ?? ""));
  const guest = (x) => { const m = /(?:founder|gründer|fondateur)[^,]*,\s*([^,]+)$/i.exec(x.role ?? "") ?? /^([\w-]+\.(?:so|ai|io|com|co|app|dev)),/i.exec(x.role ?? ""); return !!m && !TITLE.test(m[1]) && !fold(m[1]).includes(fold(company).split(" ")[0]); };
  if (l.some((x) => !guest(x))) l = l.filter((x) => !guest(x));
  const m = new Map(); for (const x of l) { const k = key(x.name), o = m.get(k); if (!o || (x.role ?? "").length > (o.role ?? "").length) m.set(k, o ? { ...x, name: o.name } : x); } return [...m.values()];
}

const TOPIC = [
  ["problem", /\b(problem|challenge|pain|struggl|inefficien|broken|today'?s|status quo|costly|herausforderung|problème|sfida|reto)/i], ["vision", /\b(mission|vision|we believe|our purpose|manifesto|values|future of|unsere mission|notre mission)/i], ["market", /\b(market size|billion market|\bTAM\b|industry is|sector|competitor|unlike|alternative to|compared (to|with))/i],
  ["technology", /\b(technology|patent|algorithm|proprietary|architecture|science|scientific|research|clinical|mechanism|models?|technologie)/i], ["business_model", /\b(pricing|per month|per user|subscription|licen[cs]e|free trial|plans?|enterprise plan|preis)/i], ["funding", /\b(rais(ed|es|ing)|series [a-f]\b|seed round|pre-seed|investors?|funding|finanzierung|levée)/i],
  ["traction", /\b(customers? (include|trust)|trusted by|users|case study|testimonial|deployed|countries|partnership|partnered)/i], ["growth", /\b(grew|growth|growing|doubled|tripled|expan(d|sion)|milestone|launch(ed|es)?)/i], ["team", /\b(founder|founded by|co-founded|our team|leadership|ceo|cto|board|advisor)/i], ["impact", /\b(impact|sustainab|carbon|emission|climate|circular)/i], ["hiring", /\b(we'?re hiring|join (us|our team)|open positions|benefits|perks)/i],
];
const BASE = { home: "product", about: "company", team: "team", product: "product", customers: "traction", technology: "technology", pricing: "business_model", traction: "traction", news: "news", article: "news", careers: "hiring", investor: "investor_view" };
const topicOf = (kind, h, t) => { if (kind === "investor") return "investor_view"; const byHead = h && TOPIC.find(([, re]) => re.test(h)); if (byHead) return byHead[0]; if (/^(team|pricing|careers|customers|technology)$/.test(kind)) return BASE[kind]; const n = TOPIC.map(([k, re]) => [k, (t.match(new RegExp(re.source, "gi")) ?? []).length]).sort((a, b) => b[1] - a[1])[0]; return n[1] >= 2 ? n[0] : BASE[kind] ?? "company"; };
/** Splits on sentences into passages of at most 1,200 characters, with the last sentence repeated for context. */
function split(t, max = 1200) { if (t.length <= max) return [t]; const out = []; let cur = "", last = ""; for (const q of t.split(/(?<=[.!?])\s+/).flatMap((x) => x.match(/.{1,1100}(\s|$)|.{1,1100}/g) ?? [])) { if (cur && cur.length + q.length > max) { out.push(cur.trim()); cur = last.length < 250 ? `${last} ` : ""; } cur += `${q} `; last = q; } if (cur.trim()) out.push(cur.trim()); return out; }

const A = createWriteStream(resolve(ROOT, "corpus/companies.jsonl")), B = createWriteStream(resolve(ROOT, "corpus/chunks.jsonl")), put = (s, o) => (s.write(JSON.stringify(o) + "\n") ? null : new Promise((ok) => s.once("drain", ok)));
const cover = {}, startupCover = {}, levels = {}, topics = {}; let n = 0, chunks = 0; const all = process.env.CORPUS_ALL !== "0";
for (const s of S) {
  const rel = classify(s, ctx(s)); if (rel.group === "other") continue;
  const p = raw.has(s.id) ? await json(`corpus/raw/${s.id}.json`, {}) : {}, tr = trends[s.id] ?? {}, sig = signals.get(s.id) ?? [], eu = projects.get(String(s.cordisOrgId ?? "")) ?? [], t = s.tractionDetail ?? {};
  if (!all && !p.pages) continue;
  const founders = founderList([...new Map([...(s.founders ?? []).map((x) => [x.toLowerCase(), { name: x, role: "Founder", source: s.sources[0]?.url ?? null }]), ...(p.people ?? []).filter((x) => x.founder).map((x) => [x.name.toLowerCase(), { name: x.name, role: x.role, source: x.url }])]).values()], s.name);
  const metric = (k) => (p.metrics ?? []).filter((m) => m.type === k && m.about === "company").map(({ value, quote, url, date }) => ({ value, quote, source: url, ...(date ? { date } : {}) }));
  const rec = {
    id: s.id, name: s.name, legal_name: s.legalName, website: s.website, country: s.countryCode, city: s.hqCity, lat: s.lat, lon: s.lon, industry: s.industry, tags: s.tags, founded: s.founded ?? p.founded ?? null, group: rel.group, evidence_score: rel.score,
    one_liner: scrub(p.description ?? s.summary ?? "") || null, summary: s.summary ? scrub(s.summary) : null, language: p.lang ?? null, links: p.links ?? {}, founders, leadership: (p.people ?? []).filter((x) => !x.founder).map(({ name, role, url }) => ({ name, role, source: url })),
    employees: s.employees ?? p.employees ?? null, funding: { rounds: (s.rounds ?? []).map((r) => ({ stage: r.stage, date: r.date, amount: r.amountText, usd_m: r.amountUsdM, leads: r.leadInvestors, source: r.source })), valuation_usd_b: s.valuationUsdB, statements: metric("funding") },
    investors: (s.investors ?? []).map((i) => ({ id: i.id, name: i.name, country: INV.get(i.id)?.cc ?? null, basis: i.round ?? i.type ?? null })), customers: (p.customers ?? []).map((c) => ({ name: c.name, source: c.url })),
    traction: { revenue: metric("revenue"), growth: metric("growth"), customers: metric("customers"), users: metric("users"), reach: metric("reach"), volume: metric("volume"), team: metric("team"), outcomes: metric("outcome"), patents: metric("patents"), web_rank: s.traction?.webRank ?? null, open_roles: t.jobs?.open ?? null, papers: t.research?.works ?? null, citations: t.research?.citations ?? null, uk_grants: t.grants?.count ?? null, public_contracts: tr.ted?.length ?? 0, clinical_trials: tr.trials?.length ?? 0, hf_downloads: tr.hf?.downloads ?? null },
    other_figures: (p.metrics ?? []).filter((m) => m.about !== "company").map(({ type, value, quote, url }) => ({ type, value, quote, source: url })), // about customers, markets or plans, not the company
    news: (p.news ?? []).map(({ title, url, date }) => ({ title, url, date })), signals: sig.map((g) => ({ type: g.type, title: g.title, date: g.date, url: g.url })), eu_projects: eu.map((x) => ({ title: x.title, date: x.date, id: x.id, role: x.role })), sources: s.sources, crawled: p.pages ? p.at : null,
  };
  const has = { founders: founders.length, leadership: rec.leadership.length, summary: rec.one_liner, website_text: p.pages?.length, customers: rec.customers.length, revenue: rec.traction.revenue.length, growth: rec.traction.growth.length, users_or_customers: rec.traction.users.length + rec.traction.customers.length, funding: rec.funding.rounds.length + rec.funding.statements.length, investors: rec.investors.length, news: rec.news.length, eu_projects: eu.length, employees: rec.employees };
  for (const k in has) if (has[k]) cover[k] = (cover[k] ?? 0) + 1;
  rec.topics = [];
  const meta = { company_id: s.id, company: s.name, country: s.countryCode, city: s.hqCity, industry: s.industry, founded: rec.founded, group: rel.group, score: rel.score }, seen = new Set(), out = [];
  const chunk = (topic, body, src, o = {}) => { for (const x of split(scrub(body))) { const k = x.toLowerCase().replace(/\W/g, "").slice(0, 300); if (x.length < 40 || seen.has(k)) continue; seen.add(k); const text = `${s.name} · ${topic.replace(/_/g, " ")}${o.heading ? ` · ${o.heading}` : ""}\n${x}`; out.push({ id: `${s.id}#${createHash("sha1").update(text).digest("hex").slice(0, 12)}`, ...meta, topic, text, source: src ?? null, source_type: o.type ?? "company website", date: o.date ?? null }); if (!rec.topics.includes(topic)) rec.topics.push(topic); } };
  // One overview passage per company from the facts, so every company can be found.
  const f = [rec.one_liner, [s.industry, [s.hqCity, s.country].filter(Boolean).join(", "), rec.founded && `founded ${rec.founded}`].filter(Boolean).join(" · "), founders.length && `Founders: ${founders.slice(0, 5).map((x) => x.name).join(", ")}`, rec.funding.rounds.length && `Rounds: ${rec.funding.rounds.slice(0, 4).map((r) => [r.stage, r.amount, r.date].filter(Boolean).join(" ")).join("; ")}`, rec.investors.length && `Investors: ${rec.investors.slice(0, 10).map((i) => i.name).join(", ")}`, rec.customers.length && `Customers shown on its site: ${rec.customers.slice(0, 10).map((c) => c.name).join(", ")}`].filter(Boolean).map((x) => x.replace(/\.?$/, "."));
  chunk("overview", f.join(" "), s.website ?? s.sources[0]?.url, { type: "dataset" });
  if (p.metrics?.some((m) => m.about === "company")) chunk("traction", p.metrics.filter((m) => m.about === "company" && m.type !== "outcome").map((m) => m.quote).join(" "), p.site, { heading: "figures the company states" });
  for (const pg of p.pages ?? []) {
    // Short sections of a page are joined under one topic, long ones are split.
    let cur = null; const flush = () => { if (cur) chunk(cur.topic, cur.t, pg.url, { heading: cur.h, type: pg.kind === "investor" ? `investor: ${pg.by}` : pg.kind === "article" ? "company news" : "company website", date: pg.kind === "article" ? (p.news ?? []).find((a) => a.url === pg.url)?.date ?? null : null }); cur = null; };
    for (const x of pg.sections) { const topic = topicOf(pg.kind, x.h, x.t), piece = cur && x.h ? `${x.h}: ${x.t}` : x.t; if (cur && cur.topic === topic && cur.t.length + piece.length < 1000) cur.t += ` ${piece}`; else { flush(); cur = { topic, h: x.h, t: x.t }; } } flush();
  }
  for (const x of eu.slice(0, 6)) if (x.objective) chunk("technology", `${x.title}. ${x.objective}`, `https://cordis.europa.eu/project/id/${x.id}`, { heading: `EU project (${x.role})`, type: "CORDIS", date: x.date });
  for (const g of sig.slice(0, 12)) chunk("signals", [g.type, g.title, g.summary, g.amountText].filter(Boolean).join(". "), g.url, { type: g.source, date: g.date });
  if (tr.trials?.length) chunk("traction", tr.trials.slice(0, 8).map((x) => `${x.title} (${[x.phase, x.status, x.start].filter(Boolean).join(", ")})`).join(". "), tr.trials[0].url, { heading: "clinical studies", type: "ClinicalTrials.gov" });
  if (t.jobs?.jobs?.length) chunk("hiring", `Open roles: ${t.jobs.jobs.slice(0, 30).map((j) => `${j.title}${j.location ? ` (${j.location})` : ""}`).join("; ")}`, t.jobs.jobs[0].url, { type: "job board" });
  if (rec.news.length) chunk("news", rec.news.slice(0, 15).map((a) => `${a.date ? `${a.date}: ` : ""}${a.title}`).join(". "), p.site, { heading: "headlines" });
  // Enough to compare companies by meaning: what it sells, plus how it works or why, in 300 words or more. Headlines, signals and job ads do not count.
  const own = out.filter((c) => !["signals", "news", "hiring", "overview"].includes(c.topic)), is = (...t) => own.some((c) => t.includes(c.topic));
  rec.text_words = own.reduce((n, c) => n + c.text.slice(c.text.indexOf("\n") + 1).split(/\s+/).length, 0);
  rec.text_level = rec.text_words >= 300 && is("product", "problem", "traction", "business_model", "company") && is("technology", "vision", "problem", "market", "investor_view") ? "ready" : rec.text_words >= 100 ? "partial" : "thin";
  (levels[rel.group] ??= { ready: 0, partial: 0, thin: 0 })[rec.text_level]++; if (rel.group === "startup") for (const k in has) if (has[k]) startupCover[k] = (startupCover[k] ?? 0) + 1;
  await put(A, rec); for (const c of out) { topics[c.topic] = (topics[c.topic] ?? 0) + 1; await put(B, c); } n++; chunks += out.length;
}
A.end(); B.end(); await Promise.all([finished(A), finished(B)]);
await writeFile(resolve(ROOT, "corpus/coverage.json"), JSON.stringify({ at: new Date().toISOString(), companies: n, chunks, text_level: levels, coverage: cover, startups: startupCover, topics }, null, 1));
console.log(`✓ ${n} companies, ${chunks} passages`, levels, startupCover, topics);
