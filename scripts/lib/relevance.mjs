/**
 * Which companies are startups? Puts every company in one group and gives a 0-100 evidence score.
 *
 *   startup      has outside validation (investor, priced round, competitive award, accelerator, spinout …)
 *   registered   may be a startup, but all we have is a register entry or an ordinary grant
 *   other        established company, consultancy, research / public body, exited or dormant: removed from the
 *                dataset by scripts/relevance.mjs on every scrape
 *
 * The score adds up public, dated evidence. It says how much there is to see, not how good an investment is.
 * Every point comes with a reason that the company panel shows.
 */
export const GROUPS = ["startup", "registered", "other"];

const YEAR = 365.25 * 864e5;
// Rounds that are not a sale of shares to investors at a price, or that a register reports without naming what they are.
const REGISTER = /^(share issue|share capital)/i, GRANT = /^(grant|eic accelerator|debt)/i;
// Public bodies and award programmes in the investor field are awards, not backers.
const PUBLIC = /european innovation council|innovate uk|^eic\b|business finland|innovation norway|vinnova|bpifrance|european commission|horizon/i;
const ACCELERATOR = /y combinator|antler|kiuas|sting\b|techstars|startup wise guys|preseed ventures|seedcamp|entrepreneur first/i;
const INCUBATED = /spinout|spin-out|research-based startup|DTU startup|incubat|cohort|accelerator|alumni|ventures|Sting|KTH Innovation|Innovation Centre|LaunchPad|ESA BIC|Venture Hub|Kjeller|Uminova|MedTech Growth|Top 100|early-stage/i;
const CERTIFIED = /^(Certified startup|Research startup|Puglia StartupHouse)$/;
const BODY = /\b(universit\w*|institut\w*|foundation|stiftung|stichting|fondazione|fundaci[oó]n?|associa\w*|verein|e\.? ?v\.?|cluster|council|hospital|trust(?!-)|cic|c\.i\.c|competence cent\w+|research cent\w+|technology cent\w+|centro tecnol\w+|chamber|museum|federation|charity|community interest)\b/i;
const CONSULT = /consult|advis(o|e)r|beratung|conseil|ingenieurb|architect|solicitor|\blegal\b|\blaw\b|accountan|recruit|translation|event management|marketing agency|\bagency$/i;
// Activity codes are often wrong for startups (Exscientia is filed under finance), so a service or trade code only
// counts when the industry says the same and nothing else says startup.
const SERVICE_CODES = /^(41|42|43|45|46|47|49|55|56|68|69|70|73|77|78|79|80|81|84|87|88|90|91|93|94|95|96)/;
const SERVICE_INDUSTRY = /^(Retail & commerce|Consulting & business services|Real estate|Hotels & restaurants|Construction|Transport & logistics|Marketing & market research|Recruitment|Travel|Arts & entertainment|Membership organisation|Public administration)$/;

const years = (date, now) => { const m = /^(\d{4})(?:-(\d\d))?/.exec(date ?? ""); return m ? Math.max(0, (now - Date.UTC(+m[1], m[2] ? +m[2] - 1 : 5, 15)) / YEAR) : null; };
const ago = (y) => (y == null ? "" : y < 1 ? "in the last 12 months" : `${Math.round(y)} year${Math.round(y) === 1 ? "" : "s"} ago`);

/**
 * @param s company record
 * @param x { keep: added or edited by hand, never "other"; now, signals: Signal[] of this company, trend: trends.json entry, eu: scripts/data/cordis-activity.json entry }
 */
export function classify(s, x = {}) {
  const now = x.now ?? Date.now(), year = new Date(now).getUTCFullYear(), why = [];
  let score = 0, proof = false, recent = false;
  const add = (n, text, o = {}) => { score += n; why.push([Math.round(n), text]); if (o.proof) proof = true; if (o.recent) recent = true; };

  // ---- funding ----
  const real = (s.rounds ?? []).filter((r) => r.date && !REGISTER.test(r.stage ?? "") && !GRANT.test(r.stage ?? ""));
  const last = real.map((r) => ({ r, y: years(r.date, now) })).sort((a, b) => a.y - b.y)[0];
  if (last) {
    const what = [last.r.stage === "Other" || last.r.stage === "Undisclosed" ? "Funding round" : last.r.stage, last.r.amountText].filter(Boolean).join(", ");
    add(last.y <= 2 ? 30 : last.y <= 3.5 ? 20 : 8, `${what}, ${last.r.date}`, { proof: true, recent: last.y <= 3 });
    const usd = Math.max(0, ...real.filter((r) => years(r.date, now) <= 3.5).map((r) => r.amountUsdM ?? 0));
    if (usd >= 1) add(usd >= 50 ? 20 : usd >= 10 ? 15 : usd >= 3 ? 8 : 4, `Largest recent round about $${Math.round(usd)}M`);
  }
  if (s.valuationUsdB) add(45, `Valued at $${s.valuationUsdB}B`, { proof: true, recent: true });
  const issues = (x.signals ?? []).filter((g) => g.category === "funding").map((g) => years(g.date, now)).concat((s.rounds ?? []).filter((r) => REGISTER.test(r.stage ?? "")).map((r) => years(r.date, now))).filter((y) => y != null);
  const repeat = (s.evidence ?? []).some((e) => /^Repeated share issues/.test(e));
  if (issues.length && Math.min(...issues) <= 2) add(repeat ? 14 : 8, `New shares registered ${ago(Math.min(...issues))}${repeat ? ", several times" : ""}`, { proof: repeat, recent: true });

  // ---- investors ----
  const backers = [...new Set([...(s.investors ?? []).map((i) => i.name)].filter((n) => n && !PUBLIC.test(n)))];
  if (s.tags?.includes("HTGF") && !backers.some((b) => /gründerfonds|HTGF/i.test(b))) backers.push("High-Tech Gründerfonds");
  if (backers.length) add(backers.length >= 3 ? 26 : backers.length === 2 ? 22 : 16, `Backed by ${backers.slice(0, 3).join(", ")}${backers.length > 3 ? ` and ${backers.length - 3} more` : ""}`, { proof: true });
  // An investment year stated on the investor's own page, or a recent accelerator batch.
  const joined = [(s.evidence ?? []).map((e) => /invested (\d{4})/.exec(e)?.[1]).filter(Boolean).sort().at(-1), /(\d{4})/.exec(s.yc?.batch ?? "")?.[1], (s.tags ?? []).map((t) => /cohort (\d{4})/.exec(t)?.[1]).filter(Boolean).sort().at(-1)].filter(Boolean).sort().at(-1);
  if (joined && year - joined <= 3) add(12, `${s.yc ? "Y Combinator batch" : "Investment or programme intake"} ${joined}`, { proof: true, recent: true });
  else if (backers.some((b) => ACCELERATOR.test(b))) add(4, "Accelerator or pre-seed programme");

  // ---- competitive awards ----
  const eu = x.eu ?? {}; // { acc: last EIC Accelerator / SME-2 year, sme1: year, last: year of any project }
  const acc = eu.acc ?? (s.tags?.includes("EIC Accelerator") ? +(s.rounds ?? []).find((r) => /EIC/.test(r.stage ?? ""))?.date?.slice(0, 4) || 2022 : null);
  // A recent EIC Accelerator win (grant plus equity, after a jury) is enough on its own. After seven years an award proves little.
  if (acc) add(year - acc <= 3 ? 45 : year - acc <= 6 ? 14 : 4, `EIC Accelerator or SME Instrument phase 2 winner, ${acc}`, { proof: year - acc <= 7, recent: year - acc <= 3 });
  else if (eu.sme1) add(3, `SME Instrument phase 1 grant, ${eu.sme1}`);
  const fr = (s.evidence ?? []).map((e) => /^i-(?:Lab|Nov)\D*(\d{4})/.exec(e)?.[1]).filter(Boolean).sort().at(-1);
  if (fr) add(year - fr <= 3 ? 20 : year - fr <= 6 ? 10 : 5, `French innovation award (i-Lab / i-Nov), ${fr}`, { proof: year - fr <= 7, recent: year - fr <= 3 });
  const iuk = (s.evidence ?? []).map((e) => /^(\d+) Innovate UK projects?, £([\d,]+)K offered, latest (\d{4})/.exec(e)).find(Boolean);
  if (iuk) {
    const k = +iuk[2].replace(/,/g, ""), live = year - iuk[3] <= 2;
    if (k >= 1000 && +iuk[1] >= 2) add(live ? 12 : 5, `${iuk[1]} UK innovation grants, £${(k / 1000).toFixed(1)}M`, { proof: live && +iuk[1] >= 3, recent: live });
    else if (live && k >= 200) add(6, `Recent UK innovation grant, £${k}K offered`, { recent: true });
  }
  if (eu.last && year - eu.last <= 2 && !acc) add(4, `EU research project started ${eu.last}`, { recent: true });

  // ---- origin ----
  const plain = (s.evidence ?? []).map((e) => e.replace(/^AI research \([^)]*\):? ?/, ""));
  const origin = (s.tags ?? []).find((t) => INCUBATED.test(t) && !/robotics cluster|^EIC|game/i.test(t)) ?? plain.find((e) => /spinout|\((Agoranov|Incuballiance|Quest for change|Semia|Pulsalys|Eurasanté|Busi)/i.test(e));
  if (origin) add(8, `Spinout, incubator or accelerator: ${origin.slice(0, 60)}`, { proof: true });
  else if (s.tags?.some((t) => CERTIFIED.test(t))) add(4, "On an official startup list");

  // ---- traction ----
  const sig = (c) => (x.signals ?? []).filter((g) => g.category === c && years(g.date, now) <= 3).length;
  const pat = sig("patent"), con = sig("contract") || (x.trend?.ted?.length ?? 0), t = s.traction ?? {};
  if (pat) add(Math.min(12, 6 + pat), `${pat} recent patent publication${pat > 1 ? "s" : ""}`, { recent: true });
  if (con) add(Math.min(9, 5 + con), `${con} EU public contract award${con > 1 ? "s" : ""}`, { recent: true });
  if (x.trend?.trials?.length) add(9, `${x.trend.trials.length} registered clinical stud${x.trend.trials.length > 1 ? "ies" : "y"}`, { recent: true });
  if (x.trend?.sats?.length) add(8, "Satellites in orbit", { recent: true });
  if ((x.trend?.hf?.downloads ?? 0) >= 1000) add(6, "AI models in use on Hugging Face", { recent: true });
  if (t.webRank && t.webRank <= 500e3) add(6, `Website in the top ${Math.ceil(t.webRank / 1000)}k worldwide`);
  if (t.openRoles) add(Math.min(9, 4 + t.openRoles / 3), `${t.openRoles} open roles`, { recent: true });

  if (s.wikipedia || (s.sources ?? []).some((q) => /^Wikidata — startup/.test(q.name))) add(8, "Listed as a startup on Wikipedia or Wikidata", { proof: true });
  // Two separate signs of customers, technology or use count as outside proof too, even when no funding is on record.
  const signs = [pat >= 2, con > 0, !!x.trend?.trials?.length, !!x.trend?.sats?.length, (x.trend?.hf?.downloads ?? 0) >= 100 || (x.trend?.hf?.models ?? 0) >= 3, t.webRank <= 500e3, t.openRoles > 0].filter(Boolean).length;
  if (signs >= 2) proof = true;

  // ---- age ----
  const age = s.founded ? year - s.founded : null;
  if (age != null && age <= 10) add(age <= 5 ? 8 : 4, `Founded ${s.founded}`);

  // ---- what kind of company? ----
  const vc = !!last || backers.length > 0 || !!s.valuationUsdB, freshVc = last && last.y <= 3.5;
  // A founding year or dormant flag that came from a register can belong to a renamed shell or a namesake: not trusted against an investor.
  const old = age != null && age > 15 && !(vc && s.filled?.founded);
  const names = `${s.name} ${s.legalName ?? ""}`, code = String(s.nace ?? "").replace(/\D/g, "").slice(0, 2);
  // One investor selling, or an early founding year, does not outweigh an investor-backed company with plenty of recent evidence.
  // Two or more investors still listing it is the same kind of evidence.
  const listed = (s.investors ?? []).filter((i) => i.round === "Portfolio page").length >= 2 && age <= 20;
  const active = (vc && recent && score >= 30) || listed;
  let kind = null;
  if (x.keep) kind = null;
  else if (s.dormant && !vc && !(age != null && age <= 3)) kind = "Dormant in the official register";
  else if (s.tags?.includes("Exited") && !active && !s.valuationUsdB && !(last && last.y <= 3)) kind = "Exited: listed as sold or realised by an investor";
  else if (!vc && !(acc && year - acc <= 3) && BODY.test(names)) kind = "Research organisation, association or public body";
  else if (old && !active && !freshVc && !s.valuationUsdB && !(acc && year - acc <= 3)) kind = `Established company, founded ${s.founded}`;
  else if (s.employees > 500 && !vc) kind = `Established company, ${s.employees} employees`;
  else if (!proof && CONSULT.test(names)) kind = "Consultancy or service business";
  else if (!proof && score < 12 && SERVICE_CODES.test(code) && SERVICE_INDUSTRY.test(s.industry ?? "")) kind = "Service, trade or property business";

  score = Math.min(100, Math.round(score));
  // "Startup" without outside proof: a young company with several separate signs of activity.
  const several = age != null && age <= 8 && score >= 24;
  const group = kind ? "other" : proof || several || x.keep ? "startup" : "registered";
  return { group, score, why: why.sort((a, b) => b[0] - a[0]).map(([n, text]) => `${text} (+${n})`), ...(kind ? { kind } : {}) };
}
