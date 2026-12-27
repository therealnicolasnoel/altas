// What the AI scraper reads, asks and accepts (scripts/describe.mjs).
export const VERSION = 2;
export const INDUSTRIES = ["Software", "Artificial intelligence & data", "Financial services", "Insurance", "Healthcare & medical", "Pharma & biotech", "Medical devices", "Energy", "Climate & environment", "Agriculture & food", "Food & drink", "Materials & chemicals", "Manufacturing", "Industrial machinery", "Robotics", "Electronics & hardware", "Automotive & mobility", "Transport & logistics", "Aerospace", "Defence & security", "Cybersecurity", "Construction", "Real estate", "Retail & commerce", "Fashion", "Media", "Gaming", "Marketing & market research", "Recruitment", "Education", "Travel", "Telecoms & internet", "Legal", "Sports & wellness", "Consulting & business services"];
export const PROMPT = `You read numbered lines from one company's website and fill in facts about that company. Always answer in English: translate French, German and other languages.
product: what the company makes or offers, as a noun phrase of 3 to 12 words that names a concrete thing: a kind of software, device, drug, material or service. Someone who never heard of the company must understand it. Not the company name, not a slogan. Page titles are often slogans: look further down.
customer: who buys or uses it, 1 to 8 words.
problem: what goes wrong or is hard for the customer today, 3 to 14 words. A benefit or a feature is not a problem: then answer "".
how: the technology or method that makes it work, 2 to 12 words.
After each, the number of the line that says it.
Use only what the lines say. If the lines do not say it, answer "" and 0. Never guess. No praise such as "leading" or "innovative".
industry: the closest one.

Example 1
Company: Mirval
1. Mirval | Pompes à chaleur connectées
2. Nous fabriquons des pompes à chaleur pour les hôpitaux. Leur facture de gaz ne cesse d'augmenter.
3. Un capteur mesure chaque pièce et un algorithme règle la température.
{"product":"connected heat pumps","product_line":1,"customer":"hospitals","customer_line":2,"problem":"rising gas bills","problem_line":2,"how":"sensors in each room and an algorithm that sets the temperature","how_line":3,"industry":"Energy"}

Example 2
Company: Tessa
1. Tessa | The engine of human intelligence
2. Payroll, reinvented. Pay staff faster and drive value. The leading payroll app for restaurants.
{"product":"payroll app for restaurant staff","product_line":2,"customer":"restaurants","customer_line":2,"problem":"","problem_line":0,"how":"","how_line":0,"industry":"Software"}`;
const part = { type: "string" }, line = { type: "integer" };
export const SCHEMA = { type: "object", properties: { product: part, product_line: line, customer: part, customer_line: line, problem: part, problem_line: line, how: part, how_line: line, industry: { type: "string", enum: INDUSTRIES } }, required: ["product", "product_line", "customer", "customer_line", "problem", "problem_line", "how", "how_line", "industry"] };

const fold = (t) => (t ?? "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
const clean = (t) => (t ?? "").replace(/&#?\w+;/g, " ").replace(/\s+/g, " ").trim();
const SKIP = /cookie|privacy|datenschutz|all rights reserved|javascript|subscribe|newsletter|terms (of|and)|log ?in|sign ?up|©|consent|impressum/i, PROJECT = /(took|takes) part in \d+ Horizon/;

/** About 2,400 characters that say most about the company, each with its page. */
export function lines(s, raw) {
  const out = [], seen = new Set(); let total = 0;
  const add = (t, url, room) => { t = clean(t); const k = fold(t).slice(0, 80); if (t.length < 25 || SKIP.test(t) || seen.has(k) || total > 2400) return 0; seen.add(k); t = t.slice(0, Math.min(320, Math.max(60, room))); out.push({ t, url }); total += t.length; return t.length; };
  if (s.summary && !PROJECT.test(s.summary)) add(s.summary, s.wikipedia ?? s.website, 320);
  if (raw) { add(raw.title, raw.site, 160); add(raw.description, raw.site, 320); }
  for (const [kinds, max] of [[["home"], 900], [["about"], 600], [["product", "technology"], 500], [["investor"], 320]]) {
    let room = max; for (const p of (raw?.pages ?? []).filter((x) => kinds.includes(x.kind))) for (const x of p.sections) { if (room < 40) break; room -= add(x.h && !x.t.startsWith(x.h) ? `${x.h}. ${x.t}` : x.t, p.url, room); }
  }
  return total >= 40 ? out : [];
}

const STOP = new Set("the and for with that from into their they them this these those using used use based which who what more than such other others can its it's are is was be by of to in on at an a or as via not all any new high low make makes making made help helps provide provides offer offers platform software solution solutions system systems service services tool tools technology product products company companies business businesses customer customers user users people".split(" "));
const words = (t) => fold(t).match(/[a-z0-9]{3,}/g)?.filter((w) => !STOP.has(w)) ?? [], stem = (w) => w.slice(0, Math.max(4, Math.min(6, w.length - 1)));
const EMPTY = /^(n\/?a|none|no (information|data|details?)|not (stated|mentioned|specified|available|clear)|unknown|unclear|unspecified|empty|null|no .{0,25}(stated|mentioned)|customers?|users?|businesses|companies|people|everyone|software|platform|products?|services?|solutions?|technology|company|website)\.?$/i;
const PRAISE = /\b(world'?s? )?(leading|innovative|cutting[- ]edge|state[- ]of[- ]the[- ]art|revolutionary|next[- ]generation|best[- ]in[- ]class|world[- ]class|most advanced|unique|seamless|groundbreaking)\b,?\s*/gi;
const english = (t) => (fold(t).match(/\b(the|and|for|with|of|to|is|your|our|in)\b/g)?.length ?? 0) / Math.max(1, t.split(" ").length) > 0.07;

// A small model often picks a neighbouring industry, so its choice counts only when the answers themselves use words of that industry.
const SIGNS = { "Artificial intelligence & data": /\b(ai|artificial intelligence|machine learning|llm|data|analytics)\b/, "Financial services": /financ|bank|payment|credit|loan|invest|crypto|accounting|invoice|tax|wealth|lending|treasury|money/, Insurance: /insur/, "Healthcare & medical": /health|patient|clinic|hospital|medic|care\b|therap|diagnos|doctor/, "Pharma & biotech": /drug|therap|pharma|biotech|antibod|protein|cell|gene|vaccin|molecul|clinical/, "Medical devices": /device|implant|surg|imaging|catheter|patient|wearable|monitor/, Energy: /energy|solar|batter|power|electric|grid|hydrogen|fuel|heat|wind|nuclear|charg/, "Climate & environment": /climat|carbon|emission|co2|environment|recycl|waste|water|sustainab|biodivers/, "Agriculture & food": /farm|agricul|crop|food|livestock|soil|plant|greenhouse/, "Food & drink": /food|drink|beverage|meal|protein|coffee|snack|wine|beer|restaurant/, "Materials & chemicals": /material|chemi|polymer|coating|catalyst|plastic|steel|metal|textile/, Manufacturing: /manufactur|factor|production|machin|3d print|industrial/, "Industrial machinery": /machin|equipment|industrial|laser|pump|compressor/, Robotics: /robot|autonomous|drone/, "Electronics & hardware": /sensor|chip|semiconductor|electronic|hardware|photonic|circuit|battery/, "Automotive & mobility": /vehicle|car\b|cars|automotive|mobility|bike|scooter|driv|charging|ev\b/, "Transport & logistics": /logisti|transport|freight|deliver|shipping|fleet|warehouse|parcel|luggage/, Aerospace: /space|satellite|aircraft|aerospace|drone|aviation|rocket|launch/, "Defence & security": /defen[cs]e|military|security|surveillance|armed/, Cybersecurity: /cyber|security|threat|vulnerab|encrypt|phishing|fraud|identity/, Construction: /construct|building|architect|contractor|concrete/, "Real estate": /real estate|property|propert|rent|tenant|landlord|housing|home/, "Retail & commerce": /retail|e-?commerce|shop|store|marketplace|merchant|brand/, Fashion: /fashion|cloth|apparel|jewel|shoe|textile|wear\b/, Media: /media|video|content|publish|podcast|music|news|film|creator/, Gaming: /gam(e|ing)/, "Marketing & market research": /marketing|advert|campaign|customer engagement|seo|influencer|survey|brand/, Recruitment: /recruit|hiring|talent|candidate|job|staffing/, Education: /educat|learn|student|school|teach|training|course|tutor/, Travel: /travel|hotel|tour|trip|booking|luggage|holiday|flight/, "Telecoms & internet": /telecom|network|connectiv|5g|internet|sim\b|mobile operator/, Legal: /legal|law|contract|compliance|patent/, "Sports & wellness": /sport|fitness|wellness|wellbeing|athlet|gym|yoga|sleep/, "Consulting & business services": /consult|agency|advis|outsourc/ };
const industryOf = (guess, parts) => {
  const t = fold(Object.values(parts).join(" ")), what = fold(parts.product); if (guess !== "Software" && SIGNS[guess]?.test(t)) return guess;
  if (/robot|chip|semiconductor|sensor|device|machine\b|hardware|material|drug|vehicle|drone/.test(what) && !/software|platform/.test(what)) return null;
  return /software|platform|\bapps?\b|saas|\bapi\b/.test(what) || (guess === "Software" && /\btool|digital|online|\bai\b|\bdata\b/.test(t)) ? "Software" : null;
};

// "Forest Management Software" → "Forest management software"; names such as Amazon or SolidWorks keep their capitals.
const tidy = (v, text) => { const t = v.split(" ").map((w) => (/^\p{Lu}\p{Ll}+[,;]?$/u.test(w) && new RegExp(`(^|[^\\p{L}])${w.toLowerCase().replace(/[,;]$/, "")}`, "u").test(text) ? w.toLowerCase() : w)).join(" "); return /^\p{Ll}+\p{Lu}/u.test(t) ? t : t[0].toUpperCase() + t.slice(1); };

/** Keeps an answer only when the text supports it. */
export function check(a, L, s) {
  const text = L.map((l) => l.t).join(" "), stems = new Set(words(text).map(stem)), isEn = english(text), parts = {}, from = {}, dropped = {}, own = fold(s.name);
  for (const k of ["product", "customer", "problem", "how"]) {
    let v = clean(a[k]).replace(PRAISE, "").replace(/[."]+$/, "").trim(); if (!v || EMPTY.test(v)) { dropped[k] = "empty"; continue; }
    if (fold(v) === own || v.split(" ").length > 22 || /[<>{}]|https?:/.test(v)) { dropped[k] = `form: ${v}`; continue; }
    if (!isEn && v.split(" ").some((x) => /^\p{Ll}*[à-öø-ÿ]\p{Ll}*$/u.test(x.toLowerCase()) && text.toLowerCase().includes(x.toLowerCase()))) { dropped[k] = `not translated: ${v}`; continue; }
    if (k === "customer" && /^(artificial intelligence|ai|machine learning|data|cloud|internet)$/i.test(v)) { dropped[k] = `not a customer: ${v}`; continue; }
    const w = words(v).filter((x) => !own.includes(x)), found = w.filter((x) => stems.has(stem(x)));
    // English text: most words of the answer must be in it. Other languages: the cited line must exist and names and numbers must match.
    const score = w.length ? found.length / w.length : 1, cited = L[a[`${k}_line`] - 1];
    const best = L.map((l, i) => [i, words(l.t).filter((x) => w.some((y) => stem(y) === stem(x))).length + (l === cited ? 0.5 : 0)]).sort((x, y) => y[1] - x[1])[0];
    if (isEn ? score < (k === "problem" ? 0.75 : 0.6) : !cited || (v.match(/\d[\d.,]*/g) ?? []).some((d) => !text.includes(d))) { dropped[k] = `not in text: ${v}`; continue; }
    if (Object.values(parts).some((o) => fold(o) === fold(v))) { dropped[k] = `repeats: ${v}`; continue; }
    parts[k] = tidy(v, text); from[k] = isEn ? best[0] : a[`${k}_line`] - 1;
  }
  return { parts, from, dropped, url: L[from.product]?.url ?? null, industry: parts.product ? industryOf(a.industry, parts) : null, en: isEn };
}

