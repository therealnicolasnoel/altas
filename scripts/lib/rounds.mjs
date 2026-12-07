// Extract funding rounds (and valuation mentions) from Wikipedia article plaintext.
// Heuristic by design: every result keeps the sentence it came from as evidence.

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const CUR = { "$": "USD", "us$": "USD", "usd": "USD", "€": "EUR", "eur": "EUR", "£": "GBP", "gbp": "GBP", "chf": "CHF", "sek": "SEK" };
const TO_USD = { USD: 1, EUR: 1.08, GBP: 1.27, CHF: 1.12, SEK: 0.095 };
const SYMBOL = { USD: "$", EUR: "€", GBP: "£", CHF: "CHF ", SEK: "SEK " };

// A sentence counts as a round only with a raise verb or an explicit round phrase
// ("plans to invest $1bn in France" is the company spending, not raising).
const RAISE = /\b(rais(?:ed|es|ing)|secur(?:ed|es|ing)|clos(?:ed|es|ing)|landed|(?:funding|financing|investment|equity) round|series [a-h]\b|seed round)/i;
const NOT_FUNDING = /^.{0,40}?\b(revenue|ARR|sales|turnover|loss|profit|fine|acquisition|acquired|bought|paid|deal|contract)\b/i;
const AMOUNT = /(US\$|\$|€|£|USD|EUR|GBP|CHF|SEK)\s?(\d+(?:[.,]\d+)?)\s*(billion|million|bn|mn|m|b)\b|(\d+(?:[.,]\d+)?)\s*(billion|million)\s*(US dollars|dollars|euros?|pounds|Swiss francs)/gi;

/** Stage label + rank (higher = later). */
function stageOf(s) {
  let m;
  if (/\bpre[- ]?seed\b/i.test(s)) return ["Pre-seed", 0];
  if ((m = s.match(/\bseries\s+([a-h])(\d?)\b(?![a-z])/i))) {
    const letter = m[1].toUpperCase();
    return [`Series ${letter}${m[2] ?? ""}`, 2 + letter.charCodeAt(0) - 65];
  }
  if (/\bseed\b/i.test(s)) return ["Seed", 1];
  if (/\b(pre-IPO|late[- ]stage|growth (?:round|equity|funding)|mezzanine|crossover)\b/i.test(s)) return ["Growth", 11];
  if (/\b(debt|loan|credit facility|venture debt)\b/i.test(s)) return ["Debt", -1];
  if (/\b(IPO|initial public offering)\b/i.test(s)) return ["IPO", 12];
  return ["Undisclosed", -2];
}

function parseAmount(m) {
  const sym = (m[1] ?? m[6] ?? "").toLowerCase();
  const cur = CUR[sym] ?? (/euro/.test(sym) ? "EUR" : /pound/.test(sym) ? "GBP" : /franc/.test(sym) ? "CHF" : "USD");
  const n = parseFloat((m[2] ?? m[4]).replace(/,/g, "."));
  const unit = (m[3] ?? m[5]).toLowerCase();
  const millions = /^b/.test(unit) ? n * 1000 : n;
  if (!Number.isFinite(millions) || millions <= 0) return null;
  const text = millions >= 1000 ? `${SYMBOL[cur]}${+(millions / 1000).toFixed(2)}B` : `${SYMBOL[cur]}${+millions.toFixed(1)}M`;
  return { amountText: text, amountUsdM: Math.round(millions * TO_USD[cur]), index: m.index };
}

function dateOf(s) {
  const y = s.match(/\b(20[0-3]\d|19[89]\d)\b/g);
  if (!y) return null;
  const year = Math.max(...y.map(Number));
  const mm = s.toLowerCase().match(new RegExp(`\\b(${MONTHS.join("|")})\\s+(?:\\d{1,2},?\\s+)?${year}`));
  const month = mm ? MONTHS.indexOf(mm[1]) + 1 : null;
  return { year, month, text: month ? `${year}-${String(month).padStart(2, "0")}` : String(year) };
}

function leadInvestors(s) {
  const m = s.match(/\b(?:led|co-led) by ([^.;]+?)(?:,? (?:with|at|valuing|bringing|which|that|to|for|in|alongside)\b|[.;(]|$)/);
  if (!m) return [];
  return m[1].split(/,\s*|\s+and\s+|\s*&\s*(?=[A-Z])/).map((x) => x.replace(/^the\s+/i, "").trim())
    .filter((x) => /^[A-Z0-9]/.test(x) && x.length < 60).slice(0, 4);
}

const sentences = (text) =>
  text.replace(/\n+/g, " ").replace(/=+[^=]+=+/g, " ").split(/(?<=[.!?])\s+(?=[A-Z“"])/);

/** Returns { rounds: [...latest first], valuation: { usdB, date, evidence } | null } */
export function extractFunding(text) {
  if (!text) return { rounds: [], valuation: null };
  const rounds = [];
  let valuation = null;
  sentences(text).forEach((s, pos) => {
    if (s.length > 600) return;
    const date = dateOf(s);
    const amounts = [...s.matchAll(AMOUNT)].map(parseAmount).filter(Boolean);

    // Valuation mentions ("valued at $2 billion", "valuation of €1.5 billion").
    const vm = s.match(/valu(?:ed|ation|ing)[^.]{0,50}?((?:US\$|\$|€|£|USD|EUR|GBP)\s?\d+(?:[.,]\d+)?\s*(?:billion|million|bn|mn|m|b)\b)/i);
    if (vm && date) {
      const vmAmount = [...vm[1].matchAll(AMOUNT)][0];
      const a = vmAmount && parseAmount(vmAmount);
      if (a && (!valuation || date.year >= valuation.year)) valuation = { usdB: +(a.amountUsdM / 1000).toFixed(2), year: date.year, date: date.text, evidence: s.trim() };
    }

    if (!RAISE.test(s) || !amounts.length || !date) return;
    // Talks and plans aren't completed rounds.
    if (/\b(in talks|close to|seeking|seeks|plans? to|aim(?:s|ing)? to|looking to|considering|could raise|would raise)\b/i.test(s)) return;
    const [stage, rank] = stageOf(s);
    if (stage === "IPO") return; // not a private round
    // Prefer the first amount that isn't the valuation figure.
    const vIdx = vm ? s.indexOf(vm[1]) : -1;
    const amount = amounts.find((a) => a.index !== vIdx && !NOT_FUNDING.test(s.slice(a.index))) ?? null;
    if (!amount) return;
    if (stage === "Undisclosed" && !/\b(rais|round|funding|financing)/i.test(s)) return;
    rounds.push({
      stage, rank, date: date.text, year: date.year, month: date.month ?? 0, pos,
      amountText: amount.amountText, amountUsdM: amount.amountUsdM,
      leadInvestors: leadInvestors(s), evidence: s.trim().slice(0, 400),
    });
  });
  rounds.sort((a, b) => b.year - a.year || b.month - a.month || b.rank - a.rank || b.pos - a.pos);
  return {
    rounds: rounds.map(({ rank, pos, year, month, ...r }) => r),
    valuation: valuation && { usdB: valuation.usdB, date: valuation.date, evidence: valuation.evidence.slice(0, 400) },
  };
}
