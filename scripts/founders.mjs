#!/usr/bin/env node
/**
 * Founders named on the company's own website (or on its investor's page about it).
 *
 *   npm run founders                  add the founders in scripts/data/founders.json to companies that have none
 *   FOUNDERS_COLLECT=1 npm run founders   first rebuild that file from the local text collection (corpus/, see scripts/profiles.mjs)
 *
 * Only names, job titles and the page they are on. Naming the wrong person is worse than an empty field, so a name is left out when it
 * could be a quoted customer, an investor's partner or a line of text. Founders are applied only while the company has the same website.
 */
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { ROOT, registrable } from "./enrich/lib.mjs";
import { completeness } from "./lib/quality.mjs";

const OUT = resolve(ROOT, "public/data/startups.json"), FILE = resolve(ROOT, "scripts/data/founders.json"), CORPUS = resolve(ROOT, "corpus/companies.jsonl");
const data = JSON.parse(await readFile(OUT, "utf8")), S = data.startups;

if (process.env.FOUNDERS_COLLECT && existsSync(CORPUS)) {
  const json = async (f) => JSON.parse(await readFile(resolve(ROOT, f), "utf8"));
  const investors = (await json("public/data/investors.json")).investors, sites = await json("scripts/data/websites.json"), byId = new Map(S.map((s) => [s.id, s]));
  const fold = (t) => (t ?? "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const orgs = new Set([...S.map((s) => s.name), ...investors.map((v) => v.name)].map(fold)), invSites = new Set(investors.map((v) => registrable(v.website)).filter(Boolean));
  const rows = (await readFile(CORPUS, "utf8")).trim().split("\n").map((l) => JSON.parse(l)).filter((x) => x.founders?.length);
  const firms = new Map(); for (const x of rows) for (const d of new Set(x.founders.map((f) => fold(f.name)))) firms.set(d, (firms.get(d) ?? 0) + 1);
  // What may stand next to "founder" in a job title. Anything else is usually another company's name.
  const TITLE = new Set("co cofounder cofounders founder founders founding ceo cto coo cfo cpo cso cmo cco cro cio cdo cbo clo chro cxo md phd dr prof msc mba bsc dphil md mr mrs ms chief executive technology technical operating operations operational financial finance product products scientific science sciences marketing commercial revenue information innovation data business strategy strategic growth people medical legal research development engineering engineer design creative content customer customers success experience brand communications partnerships sales security sustainability impact quality regulatory clinical digital software hardware ai ml officer officers director directors managing general manager management head president vice vp svp evp chair chairman chairwoman chairperson chairperson board member of and the our for in at with a an group global former ex partner owner shareholder advisor adviser lead leader leadership principal senior architect scientist professor inventor investor inc deputy joint interim r d bizdev bd it hr ux ui ip gtm geschaftsfuhrer geschaftsfuhrerin geschaftsfuhrender gesellschafter grunder grunderin mitgrunder mitgrunderin und co fondateur fondatrice cofondateur cofondatrice president presidente directeur directrice general generale technique scientifique commercial commerciale produit des du de la le et operations associe associee fundador fundadora cofundador cofundadora director directora socio y consejero delegado fondatore fondatrice cofondatore amministratore delegato e direttore tecnico grundare medgrundare vd och grundlaegger medgrundlaegger grunder daglig leder oprichter medeoprichter en perustaja toimitusjohtaja ja osakas hallituksen puheenjohtaja zalozyciel wspolzalozyciel prezes i".split(" "));
  const NOT_NAME = /\b(message|story|bigger|goals|together|transition|solutions?|systems?|group|capital|ventures|technolog\w+|manager|director|officer|chairman|president|founders?|company|university|institute|our|the|meet|about|contact|read|more|team|with|from|for|and|your|how|why|new|general|executive|chief|board|head|science|research|energy|health|green|digital|software|labs?|studio|media|news|berlin|london|paris|stockholm|helsinki|munich|amsterdam|copenhagen|oslo|europe|germany|france|sweden|linkedin|twitter|join|learn|award|business|marketing|sales|product|design|partners?|consulting|academy|school|college|hospital|foundation|global|international|limited|gmbh|professor|experiences?|charit[eé]|services?|associates|restaurant|agency|clinic)\b/i;
  const KNOWN = /^(paul graham|jessica livingston|garry tan|sam altman|elon musk|jeff bezos|bill gates|steve jobs|mark zuckerberg|xavier niel|niklas zennstrom|reid hoffman|marc andreessen|ben horowitz|peter thiel)$/;
  const TEAM = /team|people|about|founder|leadership|management|who-we|our-story|story|company|mission|a-propos|qui-sommes|equipe|equipo|uber-uns|ueber-uns|unternehmen|chi-siamo|quienes|nosotros|sobre|om-oss|om-os|meista|tiimi|over-ons|o-nas/i, NEWS = /news|blog|press|podcast|article|insight|event|case|customer|stories|testimonial|webinar|career|jobs|presse|aktuell/i;
  // Home pages quote customers, who are often founders themselves. A name found only there needs a second sign: it is on the company's
  // team or about page or on its investor's page, or the company's own name stands right next to it.
  const confirmed = (raw, f, s, own) => (raw.pages ?? []).some((p) => {
    const text = p.sections.map((x) => `${x.h ?? ""}\n${x.t}`).join("\n"), url = (() => { try { return new URL(p.url).pathname; } catch { return ""; } })();
    if (!text.includes(f.name)) return false;
    if (p.kind === "investor" || (TEAM.test(url) && !NEWS.test(url))) return true;
    if (NEWS.test(url) || fold(s.name).length < 4) return false;
    for (let i = text.indexOf(f.name); i >= 0; i = text.indexOf(f.name, i + 1)) if (fold(text.slice(i, i + f.name.length + 60)).includes(` ${fold(s.name)}`) && /found|fond|gr[uü]nd/i.test(text.slice(i, i + f.name.length + 60))) return true;
    return false;
  });
  // "Jane Doe, Founder of Another Firm": a founder, but not of this company.
  const elsewhere = (raw, f, s, own) => (raw.pages ?? []).some((p) => p.sections.some((x) => {
    const text = `${x.h ?? ""}\n${x.t}`;
    for (let i = text.indexOf(f.name); i >= 0; i = text.indexOf(f.name, i + 1)) {
      const m = /^[\s,–—|·:()-]*(?:[\p{L}&/ +-]{0,40}?)\b(?:co-?\s?)?found(?:er|ing partner)s?\b(?:\s*(?:&|and|,|\/)\s*(?:CEO|CTO|COO|CPO|partner))?\s*(?:of|at|@|,|\||–|-)\s*(?:the\s+)?(\p{Lu}[\p{L}\p{N}.&-]+(?:\s\p{Lu}[\p{L}\p{N}]+)?)/u.exec(text.slice(i + f.name.length, i + f.name.length + 110));
      if (m && !fold(m[1]).split(" ").some((y) => own.has(y) || TITLE.has(y)) && !fold(m[1]).replace(/ /g, "").includes(fold(s.name).replace(/ /g, "").slice(0, 5))) return true;
    }
    return false;
  }));
  const why = {}, no = (k) => { why[k] = (why[k] ?? 0) + 1; return false; }, out = {}; let n = 0;
  for (const x of rows) {
    const s = byId.get(x.id), site = registrable(s?.website); if (!s || !site) continue;
    if (s.filled?.website === "Website finder" && /^(same name and country|same full name)$/.test(sites[s.id]?.how ?? "")) { no("website only matched by name"); continue; }
    const listing = new Set(s.sources.filter((y) => y.name.startsWith("Portfolio page: ")).map((y) => registrable(y.url)));
    const own = new Set([...fold(s.name).split(" "), ...site.split(/[.-]/)]);
    const raw = await readFile(resolve(ROOT, `corpus/raw/${x.id}.json`), "utf8").then(JSON.parse).catch(() => ({}));
    const ok = x.founders.filter((f) => {
      const d = registrable(f.source), url = (() => { try { return new URL(f.source).pathname; } catch { return ""; } })(), name = f.name.trim(), w = name.split(/\s+/), k = fold(name), mine = d === site;
      if (!mine && !(listing.has(d) && invSites.has(d) && url.length > 1)) return no("page of another site");
      if (NEWS.test(url)) return no("news, blog or customer page");
      if (w.length < 2 || w.length > 5 || name.length > 45 || /\d|[|@:;!?/&"“”]/.test(name) || NOT_NAME.test(name) || w.filter((y) => /^\p{Lu}/u.test(y)).length < 2 || (w.some((y) => /^\p{Lu}{4,}$/u.test(y)) && name !== name.toUpperCase() && !/^\p{Lu}{4,}$/u.test(w.at(-1)))) return no("not a person's name");
      if (KNOWN.test(k)) return no("well-known founder of another firm");
      if (orgs.has(k)) return no("name of a company or investor");
      if (firms.get(k) >= (mine ? 4 : 2)) return no("same person at many companies");
      const extra = fold(f.role).split(" ").filter((y) => y && y.length > 1 && !TITLE.has(y) && !own.has(y));
      if (extra.length) return no("title names something else");
      if (!mine && !fold(f.role).includes("found") && !/fond|grund|fund/.test(fold(f.role))) return no("no founder title");
      if (mine && !TEAM.test(url) && url.length > 4) return no("other page");
      if (elsewhere(raw, f, s, own)) { if (process.env.FOUNDERS_DEBUG) console.log("   elsewhere:", s.name, "|", f.name, "|", f.role); return no("founder of another firm"); }
      if (mine && !TEAM.test(url) && !confirmed(raw, f, s, own)) return no("home page only, could be a quoted customer");
      return true;
    });
    if (ok.length > 7) { no("too many to be founders"); continue; }
    if (ok.length) { out[s.id] = { site, people: ok.map((f) => ({ name: f.name.trim(), role: f.role.replace(/^[\s&,|–-]+/, "").trim(), url: f.source })) }; n += ok.length; }
  }
  await writeFile(FILE, JSON.stringify(out));
  console.log(`  ${rows.length} companies with names → ${Object.keys(out).length} kept, ${n} founders; left out:`, why);
}

const saved = JSON.parse(await readFile(FILE, "utf8").catch(() => "{}"));
let added = 0;
for (const s of S) {
  if (s.filled?.founders || !s.founders) { s.founders = []; if (s.filled) delete s.filled.founders; }
  const f = saved[s.id]; if (s.founders.length || !f || registrable(s.website) !== f.site) continue;
  s.founders = f.people.map((p) => p.name); (s.filled ??= {}).founders = f.people[0].url; s.completeness = completeness(s); added++;
}
await writeFile(OUT, JSON.stringify(data));
console.log(`✓ founders added to ${added} companies · ${S.filter((s) => s.founders.length).length} companies have founders`);
