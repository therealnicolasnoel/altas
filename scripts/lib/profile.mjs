// Turns a company's web pages into facts and clean text. Nothing is inferred: every fact keeps the sentence and page it came from.
import { load } from "cheerio";

const tidy = (s) => (s ?? "").replace(/[\u200b-\u200d\ufeff\u00ad]/g, "").replace(/\s+/g, " ").trim();
export const fold = (s) => tidy(s).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
/** Contact details are not needed and are personal data: taken out everywhere. */
export const scrub = (s) => s.replace(/[\w.+-]+\s?(@|\[at\]|\(at\))\s?[\w-]+(\.[\w-]+)+/gi, "[email]").replace(/(?<![\w.])(\+|00)\d[\d\s().-]{7,}\d/g, "[phone]");

// ---------- which pages to read ----------
export const KINDS = [
  ["team", /team|people|founders?|leadership|management|who-we-are|equipe|equipo|squadra|uber-uns|ueber-uns|tiimi|teamet/i], ["about", /about|company|our-story|story|mission|vision|manifesto|a-propos|qui-sommes|chi-siamo|quienes|sobre|om-oss|om-os|meista|over-ons|unternehmen|o-nas/i],
  ["customers", /customers?$|case-stud|success-stor|clients?$|references?$|referenz|kunden|testimonial|use-cases?$/i], ["product", /product|platform|solution|how-it-works|features|produkt|produit|producto|prodotto|soluzion|losung|loesung|why-/i],
  ["technology", /technolog|science|research$|pipeline|innovation|approach|publications|tech$/i], ["pricing", /pricing|prices|plans$|tarif|preise|precios|prezzi/i],
  ["traction", /impact|results|traction|investors?$|sustainability|numbers/i], ["news", /news|press|blog|media$|newsroom|aktuell|actualit|noticias|presse|stories$|announcements|insights$/i], ["careers", /career|jobs|join-us|hiring|karriere|carriere|work-with-us|lavora|empleo|vacatures/i],
];
const WANT = { about: 2, team: 1, product: 2, customers: 1, technology: 1, pricing: 1, traction: 1, news: 1, careers: 1 };
const SKIP = /privacy|terms|cookie|legal|imprint|impressum|login|signin|signup|sign-up|register|cart|checkout|account|wp-|\/tag|\/category|\/author|support|help|docs|status|download|\.(pdf|jpe?g|png|zip|xml|mp4)$/i;
export function pick(home, own, max = 9) {
  const seen = new Map();
  for (const a of home.$("a[href]").get()) {
    let u; try { u = new URL(home.$(a).attr("href"), home.url); } catch { continue; }
    if (u.host.replace(/^www\./, "") !== own || !/^http/.test(u.protocol)) continue;
    const path = u.pathname.replace(/\/$/, ""), seg = path.split("/").filter(Boolean); if (!seg.length || seg.length > 3 || SKIP.test(path) || seen.has(path)) continue;
    const text = tidy(home.$(a).text()).slice(0, 40), last = seg.at(-1), kind = KINDS.find(([, re]) => re.test(last))?.[0] ?? KINDS.find(([, re]) => text.length < 25 && re.test(text.replace(/\s/g, "-")))?.[0] ?? (seg.length > 1 ? KINDS.find(([, re]) => re.test(seg.at(-2)))?.[0] : null);
    if (kind) seen.set(path, { url: u.origin + u.pathname, kind, r: seg.length + (last.length > 25 ? 2 : 0) });
  }
  const out = []; for (const [kind, n] of Object.entries(WANT)) out.push(...[...seen.values()].filter((x) => x.kind === kind).sort((a, b) => a.r - b.r).slice(0, n));
  return out.slice(0, max);
}

// ---------- text ----------
/** Page → [{ h: heading, t: text }], without menus, footers, cookie notices and repeated lines. */
export function sections($, drop = new Set()) {
  $("script,style,noscript,svg,iframe,form,nav,footer,template,[aria-hidden=true],[class*=cookie i],[id*=cookie i],[class*=consent i],[class*=breadcrumb i],[role=navigation],[role=dialog]").remove();
  const out = []; let cur = { h: null, t: [] }; const seen = new Set();
  const flush = () => { const t = cur.t.join(" "); if (t.length >= 40) out.push({ h: cur.h, t }); };
  $("h1,h2,h3,h4,p,li,blockquote,dd,td,figcaption,div,span").each((_, e) => {
    const tag = e.tagName;
    if (/^(div|span)$/.test(tag) && ($(e).children().length || $(e).closest("p,li,h1,h2,h3,h4,blockquote").length)) return; // only text that sits directly in a box
    if (tag === "li" && $(e).find("p,h2,h3,h4,li").length) return;
    const t = scrub(tidy($(e).text())), k = fold(t); if (!t || seen.has(k) || drop.has(k)) return; seen.add(k);
    if (/^h[1-4]$/.test(tag)) { flush(); cur = { h: t.slice(0, 160), t: [] }; } else if (t.length > 2 && !/^(read more|learn more|book a demo|contact us|get started|sign up|log ?in|accept|menu|close|next|previous|subscribe|all rights reserved)/i.test(t)) cur.t.push(/[.!?:]$/.test(t) ? t : `${t}.`);
  });
  flush(); return out;
}

// ---------- people ----------
const ROLE = /\b(co-?founder|founder|founding (partner|ceo|cto)|ceo|cto|coo|cfo|cpo|cso|cmo|cro|cco|chief \w+( \w+)? officer|managing director|general manager|president|chair(man|woman|person)?|head of \w+|vp|vice president|geschäftsführer(in)?|gründer(in)?|mitgründer(in)?|fondateur|fondatrice|co-?fondateur|directeur général|fundador[a]?|cofundador[a]?|fondatore|cofondatore|amministratore delegato|grundare|perustaja|toimitusjohtaja|vd|oprichter|založyciel|zakladatel)\b/i;
const FOUNDER = /founder|gründer|fondat|fundador|cofund|grundare|perustaja|oprichter|zakladatel|założyciel/i;
const NOT_NAME = /\b(the|our|we|team|company|about|chief|officer|head|director|manager|lead|board|advis|meet|join|read|more|product|platform|sales|marketing|engineer|developer|founder|partner|contact|group|university|institute|capital|ventures|technolog|solutions|science|development|business|operations|finance|customer|success|founding|story|life|health|energy|data|digital|global|general|product|president|investor|news|linkedin|get|see|all|view|how|why|what|your|new|for|and|with|from)\b/i;
const NAME = /^(?:(?:Dr|Prof|Ir|Ing|Mag|Dipl|Sir|MD|PhD)\.?,?\s+)*((?:\p{Lu}[\p{L}'’-]+|\p{Lu}\.)(?:\s+(?:van|von|de|der|den|di|da|del|la|le|ten|ter|zu|bin|af|av|dos|du|O'|\p{Lu}\.))*(?:\s+\p{Lu}[\p{L}'’-]+){1,3})(?:,?\s+(?:Ph\.?D\.?|MD|MBA|MSc|CFA|DPhil)\.?)*$/u;
export const person = (t) => { const m = NAME.exec(tidy(t).replace(/^(Award|Portrait|Photo|Image)\s+/, "").replace(/^(?:(?:our|the|founders?|co-?founders?|CEO|CTO|COO|CFO|CPO|CSO|CMO|CCO)[\s,:&]+)+/i, "")); return m && !/(\bCo|['’]s?|\b(GmbH|AB|Oy|Ltd|Inc|AS|ApS|Scientific|Advisor|Prize|Award|Street|Labs?|Summit|Week|Park|Founders?|Team))$/.test(m[1]) && !/\p{Ll}\p{Lu}\p{Ll}+\s/u.test(m[1].replace(/\b(Mc|Mac|De|Le|La|Di|Van)(?=\p{Lu})/gu, "")) && !NOT_NAME.test(m[1]) && m[1].length <= 40 && !(m[1] === m[1].toUpperCase() && m[1].split(" ").length > 3) ? m[1].replace(/(\p{Lu})(\p{Lu}+)/gu, (w, a, b) => (m[1] === m[1].toUpperCase() ? a + b.toLowerCase() : w)) : null; };
/** `own` is the company name: on pages about others (customers, articles) a person counts only next to it. */
export function people($, url, own = "", strict = false) {
  const mine = fold(own).split(" ")[0], all = strict ? fold($("body").text()) : "";
  const other = (role) => { const org = /(?:founder|CEO|CTO|COO|officer),?\s*[,@|–-]\s*(\p{Lu}[\p{L}.' ]{2,30})$/u.exec(role.trim()); if (org && !ROLE.test(org[1]) && !/advisor|expert|scien|engineer|product|sales|technolog|research|operations|marketing|board|architect|chair|lead|head/i.test(org[1]) && !fold(org[1]).includes(mine)) return true; const m = /\s(?:at|@|of|bei|chez|en|for)\s+(.{2,40})/i.exec(role); return m && !fold(m[1]).includes(mine) && /^\p{Lu}/u.test(m[1]) && !/^(Product|Engineering|Sales|Marketing|Research|Operations|Technology|Science|Growth|Finance|People|AI|Business|Staff|Data|Software|Design|the Board)/.test(m[1]); };
  const out = new Map(), put = (name, role, quote) => { const n = person(name); if (!n || other(` ${role}`) || (mine && fold(n) === fold(own))) return; if (strict) { const i = all.indexOf(fold(n)); if (i < 0 || !all.slice(Math.max(0, i - 120), i + 160).includes(mine)) return; } role = tidy(role).replace(/^[\s,|–—-]+|[\s,|–—-]+$/g, "").slice(0, 80); const o = out.get(fold(n)); if (!o || (!FOUNDER.test(o.role) && FOUNDER.test(role))) out.set(fold(n), { name: n, role, founder: FOUNDER.test(role), url, ...(quote ? { quote } : {}) }); };
  for (const el of $('script[type="application/ld+json"]').get()) try { const walk = (o) => { if (!o || typeof o !== "object") return; for (const k of ["founder", "founders"]) for (const f of [o[k]].flat()) if (f) put(typeof f === "string" ? f : f.name, "Founder"); if (o["@type"] === "Person" && ROLE.test(o.jobTitle ?? "")) put(o.name, o.jobTitle); Object.values(o).forEach(walk); }; walk(JSON.parse($(el).text())); } catch { /* invalid */ }
  // Team cards: a name, with the role in the next one or two pieces of text.
  const leaf = []; $("body *").each((_, e) => { if (/^(script|style|noscript|svg|nav|footer)$/.test(e.tagName) || $(e).closest("script,style,noscript,nav,footer").length) return; for (const n of e.children) if (n.type === "text") { const t = tidy(n.data); if (t.length > 1 && t !== leaf.at(-1)) leaf.push(t); } });
  leaf.forEach((t, i) => {
    if (t.length > 60) return;
    if (person(t)) { const r = [leaf[i + 1], leaf[i + 2]].find((x, k) => x && x.length <= 80 && ROLE.test(x) && !(k && person(leaf[i + 1]))); if (r) put(t, r); }
    const m = /^(.{4,40}?)\s*[,|–—-]\s*(.{2,60})$/.exec(t); if (m && ROLE.test(m[2]) && person(m[1])) put(m[1], m[2]); // "Ada Lovelace, CEO"
  });
  const text = tidy($("body").clone().find("script,style,noscript").remove().end().text()), N = "\\p{Lu}[\\p{L}'’-]+(?:\\s+(?:van|von|de|der|di|da))*(?:\\s+\\p{Lu}[\\p{L}'’-]+){1,2}";
  for (const m of text.matchAll(new RegExp(`(?:co-?)?founded (?:in \\d{4} )?by ((?:${N})(?:(?:, | and |, and | & )(?:${N}))*)`, "gu"))) for (const n of m[1].split(/, and |, | and | & /)) put(n, "Founder", m[0].slice(0, 200));
  for (const m of text.matchAll(new RegExp(`(${N}),? (?:our |the )?((?:CEO|CTO|COO)(?: (?:and|&) co-?founder)?|co-?founder(?: (?:and|&) (?:CEO|CTO|COO))?)\\b(?!-)`, "gu"))) put(m[1], m[2], m[0]);
  return [...out.values()];
}

// ---------- numbers ----------
const NUM = String.raw`(?<![\w.,])(?:[€$£]\s?)?\d[\d.,']*\s?(?:k|m|mn|bn|b|million|billion|thousand|%|x)?\+?(?:\s?(?:€|EUR|USD|GBP|SEK|NOK|DKK|CHF))?`;
const NUM_ = String.raw`(?<![\w.,])\d[\d.,' ]*\s?(?:k|m|mn|bn|million|billion|thousand)?\+?`; // counts: no currency, no percentages
const METRICS = [
  ["revenue", new RegExp(`(?:${NUM}[^.!?]{0,30}\\b(?:ARR|MRR|annual recurring revenue|revenues?|turnover)\\b|\\b(?:ARR|MRR|revenues?|turnover)\\b[^.!?]{0,30}(?:of|to|reached|:|is)\\s*${NUM})`, "i")],
  ["growth", new RegExp(`(?:(?:grew|grown|growth|growing|increased|doubled|tripled|quadrupled)[^.!?]{0,60}(?:\\d[\\d.,]*\\s?(?:%|x|times)|year[- ]over[- ]year|yoy|month[- ]over[- ]month)|\\d[\\d.,]*\\s?(?:%|x)[^.!?]{0,20}(?:growth|yoy|year[- ]over[- ]year))`, "i")],
  ["funding", new RegExp(`(?:rais(?:ed|es|ing)|secur(?:ed|es)|clos(?:ed|es)|funding|pre-seed|\\bseed\\b|series [a-f]\\b)[^.!?]{0,80}[€$£]\\s?\\d[\\d.,]*\\s?(?:k|m|mn|bn|million|billion)?\\b|[€$£]\\s?\\d[\\d.,]*\\s?(?:k|m|mn|bn|million|billion)[^.!?]{0,40}(?:funding|round|seed|series [a-f]\\b|raised|investment)`, "i")],
  ["customers", new RegExp(`(?!(?:19|20)\\d\\d\\b)${NUM_}\\s+(?:(?!for|and|with|works|our|to|of|in|the)\\w+\\s+){0,2}(?:customers|clients|companies|businesses|brands|organi[sz]ations|teams|enterprises|merchants|hospitals|clinics|restaurants|schools|stores|partners|kunden|clientes|clienti)\\b`, "i")],
  ["users", new RegExp(`(?!(?:19|20)\\d\\d\\b)${NUM_}\\s+(?:(?!for|and|with|our|to|of|in|the)\\w+\\s+){0,2}(?:users|downloads|members|patients|people|developers|students|drivers|farmers|subscribers|players|households|nutzer|usuarios|utilisateurs|utenti)\\b`, "i")],
  ["reach", new RegExp(`${NUM}\\s+(?:\\w+\\s+){0,1}(?:countries|markets|cities|languages|locations|länder|pays|países)\\b`, "i")],
  ["volume", new RegExp(`${NUM}\\s+(?:\\w+\\s+){0,3}(?:transactions|orders|payments|shipments|deliveries|trips|flights|installations|units|devices|samples|tonnes|tons|kwh|mwh|gwh|messages|documents|properties)\\b`, "i")],
  ["team", new RegExp(`(?:team of|over|more than|we are|with)\\s+\\d[\\d.,]*\\+?\\s+(?:\\w+\\s+){0,2}(?:employees|people|experts|engineers|colleagues|nationalities|team members)\\b|(?<![\\d.,])\\d[\\d.,]*\\+?\\s+(?:employees|team members|nationalities|mitarbeiter)\\b`, "i")],
  ["patents", new RegExp(`(?!(?:19|20)\\d\\d\\b)\\d+\\+?\\s+(?:\\w+\\s+){0,2}patents?\\b`, "i")], ["outcome", new RegExp(`(?:reduc\\w+|sav\\w+|cut\\w*|improv\\w+|increas\\w+|faster|less|lower|fewer)[^.!?]{0,60}\\d[\\d.,]*\\s?(?:%|x\\b)|\\d[\\d.,]*\\s?(?:%|x)\\s+(?:faster|less|lower|fewer|more|reduction|increase|savings)`, "i")],
];
// Whose figure is it? "company" only when the sentence names the company or speaks as "we", or is a short stated fact on its own
// home or about page. Figures about customers, markets, illnesses or plans are kept apart as "context".
const WE = /\b(we|we'?(?:ve|re)|our|us|wir|unsere?[nrms]?|nous|notre|nos|nuestr[oa]s?|noi|nostr[aio]|vi|vår[at]?|meidän|meillä|onze)\b/i, ELSE = /\b(worldwide live|around the world|globally|suffer|affect|die |deaths|market size|by 20(2[7-9]|[3-9]\d)|plans? to|aims? to|expected to|will (reach|be)|per year from|study|studies|according to|survey|previously|joined|years of experience|when i|he |she |his |her )/i;
export function subject(q, value, type, kind, name) {
  const n = fold(name).split(" ")[0], mine = n.length > 2 && fold(q).includes(n);
  if (ELSE.test(q) || (type === "users" && /\b(people|patients|members|households)\b/i.test(value) && !mine)) return "context";
  if (kind === "customers") return mine && type !== "funding" ? "company" : "context";
  if (mine || (WE.test(q) && !/[“”"]/.test(q))) return "company";
  return /^(home|about|traction)$/.test(kind) && q.length < 90 && !/[“”"]/.test(q) && type !== "outcome" && type !== "revenue" ? "company" : "context";
}
export function metrics(secs, url, kind = "home", name = "") {
  const out = [];
  for (const s of secs) for (const q of [s.h, ...s.t.split(/(?<=[.!?])\s+(?=\p{Lu}|\d|[€$£])/u)].filter((x) => x && /\d/.test(x) && x.length < 400)) for (const [type, re] of METRICS) { const m = re.exec(q); if (m && !/^0\d(?!\d*[.,%])/.test(tidy(m[0]))) { out.push({ type, about: subject(q, m[0], type, kind, name), value: tidy(m[0]).slice(0, 140), quote: q.slice(0, 300), url }); break; } }
  return out;
}

// ---------- customers named on the page ----------
export function customers($, url, own = "") {
  const out = new Map();
  $("section,div").each((_, e) => {
    const imgs = $(e).find("img[alt]"); if (imgs.length < 3 || imgs.length > 80) return;
    const head = tidy($(e).clone().find("img,script,style").remove().end().text()).slice(0, 200) || tidy($(e).prev().text()).slice(-200);
    const m = /trusted by|our (customers|clients)|customers include|used by|loved by|who (we )?work with|companies (that )?(trust|use)|vertrauen|unsere kunden|ils nous font confiance|nuestros clientes|i nostri clienti/i.exec(head); if (!m) return;
    imgs.each((_, i) => { const a = tidy($(i).attr("alt")).replace(/\b(logo ?\d*|logotype|transparent|dark|light|kale|green|blue|icon|image|png|svg|white|black|grey|colou?r|customer|client|company)\b/gi, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim(); if (a.length > 1 && a.length < 35 && !/^\d+$|^(test|premium|heart|question|handshake|walking|grit)$|heart|calendar|document|pencil|\bbed\b|\bicons?\b|marketing|report|share on|see how|→|people|person|woman|\bman\b|phone|chart|graph|example|smiling|team|building|laptop|\bof\b.*\ba\b|photo|avatar|portrait|arrow|illustration|screenshot|background|badge|star|quote|\.(webp|jpg)/i.test(a) && !person(a)) { const b = own ? a.replace(new RegExp(own.replace(/[^\p{L}\p{N} ]/gu, ".") + "( AI)?", "gi"), "").trim() : a; if (b.length > 1 && !/^(career )?\d+$/.test(b)) out.set(fold(b), { name: b, url }); } });
  });
  // Image descriptions are only kept when they look like a list of company names.
  const l = [...out.values()].map((c) => ({ ...c, name: c.name.replace(/\b\d{2,4}x\d{2,4}\b|\(\d+\)|\[.*?\]|[.,;:]+$|^P&C /gi, "").replace(/(\p{L}{3,})\d$/u, "$1").replace(/\s+/g, " ").trim() })).filter((c) => c.name.length > 1 && !/\b(slide\w*|mask group|career|location|case|map|vector|round|slider|integration|testimonial|menu|play|linkedin|system|digestion|compliant|introduction|analysis|recommendations?|award|certified|iso ?\d+|soc ?2|gdpr|shape|advisory|fig)\b/i.test(c.name) && c.name.split(" ").length <= 5);
  return l.length >= 3 && l.length >= out.size * 0.5 ? l.slice(0, 40) : [];
}

export function organisation($) {
  const o = {}, links = {};
  for (const el of $('script[type="application/ld+json"]').get()) try { const walk = (x) => { if (!x || typeof x !== "object") return; if (/Organization|Corporation|LocalBusiness/.test([x["@type"]].flat().join())) { const y = /\d{4}/.exec(x.foundingDate ?? "")?.[0]; if (y) o.founded = +y; const n = x.numberOfEmployees?.value ?? x.numberOfEmployees; if (/^\d+$/.test(n ?? "")) o.employees = +n; if (typeof x.description === "string") o.description = tidy(x.description).slice(0, 600); if (typeof x.slogan === "string") o.slogan = tidy(x.slogan); } Object.values(x).forEach(walk); }; walk(JSON.parse($(el).text())); } catch { /* invalid */ }
  for (const a of $("a[href^='http']").get()) { const h = $(a).attr("href"); for (const [k, re] of [["linkedin", /linkedin\.com\/company\/[^/?#]+/i], ["github", /github\.com\/[\w-]+\/?$/i], ["x", /(?:twitter|x)\.com\/(?!share|intent)[\w]+\/?$/i], ["youtube", /youtube\.com\/(@|c\/|channel\/)[^/?#]+/i], ["appstore", /apps\.apple\.com\/[^?#]+/i], ["googleplay", /play\.google\.com\/store\/apps\/details\?id=[\w.]+/i]]) if (!links[k] && re.test(h)) links[k] = `https://${re.exec(h)[0]}`; }
  return { ...o, ...(Object.keys(links).length ? { links } : {}) };
}

/** News and blog posts linked from a page, with a date where one is shown. */
export function articles($, base, own) {
  const out = new Map(); const D = /\b(20[12]\d)[-/.](\d{1,2})[-/.](\d{1,2})\b|\b(\d{1,2})\.?\s+(jan|feb|m[aä]r|apr|may|mai|jun|jul|aug|sep|o[ck]t|nov|de[cz])\w*\.?,?\s+(20[12]\d)\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*\.?\s+(\d{1,2}),?\s+(20[12]\d)\b/i, MM = { jan: 1, feb: 2, mar: 3, mär: 3, apr: 4, may: 5, mai: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, okt: 10, nov: 11, dec: 12, dez: 12 };
  const date = (t) => { const m = D.exec(t ?? ""); if (!m) return null; const p = (n) => String(n).padStart(2, "0"); return m[1] ? `${m[1]}-${p(m[2])}-${p(m[3])}` : m[6] ? `${m[6]}-${p(MM[m[5].toLowerCase()] ?? 1)}-${p(m[4])}` : `${m[9]}-${p(MM[m[7].toLowerCase()] ?? 1)}-${p(m[8])}`; };
  for (const a of $("a[href]").get()) { let u; try { u = new URL($(a).attr("href"), base); } catch { continue; } const seg = u.pathname.split("/").filter(Boolean); if (seg.length < 2 || SKIP.test(u.pathname) || seg.at(-1).length < 12) continue; const box = $(a).closest("article,li,.card,[class*=post],[class*=item]").first(), title = tidy($(a).find("h1,h2,h3,h4").first().text() || box.find("h1,h2,h3,h4").first().text() || $(a).text()).slice(0, 200); if (title.split(" ").length < 4) continue; const k = u.origin + u.pathname; if (!out.has(k)) out.set(k, { title: scrub(title), url: k, date: date(box.find("time").attr("datetime") ?? "") ?? date(tidy(box.text()).slice(0, 600)), own: u.host.replace(/^www\./, "") === own }); }
  return [...out.values()].slice(0, 30);
}
export const parse = (html) => load(html);
