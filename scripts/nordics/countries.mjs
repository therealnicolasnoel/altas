// Per-country settings for the dedicated country scrapers (scripts/nordics/build.mjs).
// Adding a country = a register adapter in ./registers (optional) + an entry here + a research file.
//
// Register adapter interface (see registers/brreg.mjs):
//   label, companyUrl(bid), vatToBid(vat), fmtBid(str), loadBase({since}) → [{bid, name, aux, former, reg,
//   tol (NACE digits), tolDesc, web, city, employees?}], events(b) → [{date, text}] (funding seen in the register)

// NACE Rev. 2.1 (TOL 2025 / SN2025 / SNI 2025 / DB25 all follow it). Strong: product / R&D activity.
// Weak: also full of consultancies and agencies, so a second sign is needed.
const STRONG = /^(5821|5829|6310|7210|26|2110|2120|3250[02]|2711|2720|3030)/;
const WEAK = /^(6210|6220|6290|6391|6392|7220|2790|2899|7112|7120)/;
const ENGLISH = /\b(technolog(y|ies)|tech|labs?|robotics|analytics|software|ai|bio\w*|therapeutics|diagnostics|ventures?\s+ltd|systems|solutions|ltd|limited|inc)\b/i;

export const COUNTRIES = {
  NO: {
    code: "NO", name: "Norway", capital: [59.91, 10.75],
    register: () => import("./registers/brreg.mjs"),
    roundSource: "Brønnøysund register",
    strong: STRONG, weak: WEAK, english: ENGLISH,
    notStartup: /\b(holding|eiendom\w*|konsult\w*|consulting|regnskap\w*|r[åa]dgivning|bygg\w*|entrepren\w*|tannleg\w*|advokat\w*|invest(ments?|ering)?|capital|kapital|management|forvaltning|eiendomsutvikling|transport|restaurant|frisør|shipping)\b/i,
  },
  SE: {
    code: "SE", name: "Sweden", capital: [59.33, 18.07],
    register: () => import("./registers/bolagsverket.mjs"),
    roundSource: "Bolagsverket",
    strong: STRONG, weak: WEAK, english: ENGLISH,
    notStartup: /\b(holding|fastighet\w*|konsult\w*|consulting|redovisning|bygg\w*|advokat\w*|tandläk\w*|invest(ments?)?|capital|kapital|management|förvaltning)\b/i,
  },
  DK: {
    code: "DK", name: "Denmark", capital: [55.68, 12.57],
    register: () => import("./registers/cvr.mjs"), // needs CVR_USER / CVR_PASSWORD
    roundSource: "CVR register",
    strong: STRONG, weak: WEAK, english: ENGLISH,
    notStartup: /\b(holding|ejendom\w*|konsulent\w*|consulting|revision|regnskab|byg\w*|advokat\w*|tandlæge\w*|invest(ments?|ering)?|capital|kapital|management|forvaltning)\b/i,
  },
};

export function industryOf(tol, desc) {
  if (!tol) return null;
  if (/^5821/.test(tol)) return "Gaming";
  if (/^(5829|62|631|639)/.test(tol)) return "Software";
  if (/^72/.test(tol)) return "Deep tech / R&D";
  if (/^26/.test(tol)) return "Electronics & hardware";
  if (/^21/.test(tol)) return "Pharma & biotech";
  if (/^325/.test(tol)) return "Medtech";
  if (/^27/.test(tol)) return "Energy & electrical";
  if (/^303/.test(tol)) return "Space & aerospace";
  return desc ?? null;
}
