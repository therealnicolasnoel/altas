// Founding year, team size and money raised, read from a company's own pages by rule (no AI): a fact counts only when the sentence is
// clearly about the company itself. Each keeps the page it is on.
const esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const NUM = "(\\d{1,3}(?:[.,’' ]\\d{3})+|\\d{1,5})", YEAR = "((?:19[5-9]|20[0-2])\\d)";
const V = "(?:founded|established|launched|created|started|gegründet|fondée?|créée|fundada|fondata|grundat|grundades|grundlagt|stiftet|perustettu|opgericht)";
const UNIT = "(?:full[- ]time )?(?:employees|people|team members|experts|specialists|professionals|colleagues|engineers|staff|Mitarbeit\\w+|Mitarbeitende\\w*|Menschen|Köpfe\\w*|collaborateurs|salariés|personnes|personas|empleados|persone|dipendenti|medarbetare|anställda|medarbejdere|ansatte|medewerkers|collega's|työntekijää|osaajaa)";
const HASV = new RegExp(`\\b${V}\\b`, "i"), HASU = new RegExp(`\\d\\+?\\s+(?:[\\p{L}-]+\\s+){0,2}?${UNIT}`, "iu");
// "Acme raises €4 million", not "is raising", grants, or another company's round.
const RAISED = /\b(raise[sd]|secure[sd]?|close[sd]|land(?:s|ed)|lève|levé|sammelt|erhält|haalt|backed by|with)\b[^.]{0,60}?((?:[€$£]|EUR |USD |GBP |CHF |SEK )\s?\d+(?:[.,]\d+)?\s?\+?(?:m(?:illion|n|io)?|b(?:illion|n)?|k)\b)/i;
export function facts(raw, s) {
  const out = {}, pages = (raw?.pages ?? []).filter((p) => ["home", "about", "team", "careers", "investor"].includes(p.kind)), now = new Date().getFullYear();
  const word = s.name.replace(/\b(gmbh|ab|oy|as|ltd|sas|bv|inc|ag)\b\.?/gi, "").trim(); if (word.length < 3) return out;
  const N = esc(word), own = "(?:we|our company|the company|wir|unser unternehmen|nous|la société|l'entreprise|nosotros|noi|vi|bolaget|selskabet|selskapet)";
  const founded = [new RegExp(`\\b${V}\\s+${N}\\b[^.!?\\n]{0,20}?\\b(?:in|en|i|im Jahr)\\s+${YEAR}\\b`, "i"), new RegExp(`(?:${N}|\\b${own})(?:\\s+(?:GmbH|AB|Oy|AS|A\\/S|Ltd|SAS|B\\.?V\\.?|AG))?,?\\s+(?:(?:was|were|has been|is|a été|est|wurde|wurden|blev|ble|on|fue|è stata|werd|is a \\w+ company)\\s+)?(?:im Jahr\\w*\\s+|in\\s+|en\\s+)?(?:${YEAR}\\s+)?(?:[\\p{L}-]+\\s+){0,3}?${V}\\b(?:[^.!?\\n]{0,30}?\\b(?:in|en|i|vuonna|im Jahre?)\\s+${YEAR}\\b)?`, "iu"), new RegExp(`(?:^|[.!?\\n]\\s*)${V}\\s+(?:in|en|i|im Jahre?)\\s+${YEAR},\\s+(?:${N}|${own})\\b`, "i")];
  const team = new RegExp(`(?:\\b(?:our|a|the|international|diverse|growing) team of|\\bwe(?:'re| are)(?: now)?(?: a team of)?|\\bwe (?:have|employ)|\\b(?:${N}) (?:employs|has)|\\bgrown to|\\bteam von|\\bwir sind|\\bwir beschäftigen|\\bnous sommes|\\béquipe de|\\bequipo de|\\bsomos|\\bteam di|\\bvi är|\\bvi er)\\s+(?:(?:now|a team of|more than|over|around|about|approximately|nearly|almost|some|~|ein Team von|über|rund|mehr als|plus de|environ|más de|oltre|över|ca\\.?)\\s+)*${NUM}\\+?\\s+(?:[\\p{L}-]+\\s+){0,2}?${UNIT}`, "iu");
  if (raw?.founded >= 1950 && raw.founded <= now) out.founded = { v: raw.founded, url: raw.site };
  if (raw?.employees >= 2 && raw.employees <= 50000) out.employees = { v: raw.employees, url: raw.site };
  for (const p of pages) for (const x of p.sections) {
    if (!out.founded && HASV.test(x.t) && /\b(19[5-9]|20[0-2])\d\b/.test(x.t)) for (const re of founded) { const m = re.exec(x.t), y = m?.slice(1).find(Boolean); if (y && +y <= now && !/\b(his|her|he|she|previous|former|before)\b/i.test(m[0])) { out.founded = { v: +y, url: p.url, t: m[0].trim() }; break; } }
    if (!out.employees && p.kind !== "investor" && HASU.test(x.t)) { const m = team.exec(x.t), n = m && +m[1].replace(/\D/g, ""); if (n >= 2 && n <= 50000 && !(n >= 1950 && n <= now + 1)) out.employees = { v: n, url: p.url, t: m[0].trim() }; }
  }
  for (const r of raw?.metrics ?? []) {
    if (r.type !== "funding" || r.about !== "company" || /\bgrants?\b|\bbacks\b|valuation|revenue|transaction|assets under/i.test(r.quote)) continue;
    const m = RAISED.exec(r.quote); if (!m) continue;
    const near = r.quote.slice(0, m.index + m[0].length), us = new RegExp(`\\b${N}\\b`, "i").test(near) || (/\b(we|we've|our)\b/i.test(near) && /^(raised|secured|closed|backed by)$/i.test(m[1]));
    if (us) { out.raised = { v: m[2].replace(/\s+/g, " "), url: r.url, t: r.quote.slice(0, 220) }; break; }
  }
  return out;
}
