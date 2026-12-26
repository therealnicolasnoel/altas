// Shared by the portfolio crawler and the linking step: which investors and which entries on their pages to trust.
import { registrable } from "../enrich/lib.mjs";

const FUND = /ventur|capital|invest|partner|fund|equity|growth|angel|\bvc\b|kapital|participa|gestion|beteilig|seed|pääoma|sijoit|accelerat/i;
const SERVICE = /advis(o|e)r|consult|rechtsanw|advoka|avocat|abogad|\blaw\b|legal|lawyer|corporate finance|m&a|audit|accountan|investment bank|recruit|agency|agence|software|insurance|assuranc/i;
/** Members of an association are not all investors: a law firm's client list is not a portfolio. */
export function trusted(inv, p) {
  if (!inv) return false;
  if (inv.sources.some((s) => /well-known|EuVECA|Wikidata|Funding rounds|Investor portfolio/.test(s))) return true;
  const own = `${inv.name} ${inv.website ?? ""}`, all = `${own} ${p?.title ?? ""}`;
  return FUND.test(all) && !SERVICE.test(all);
}
/** Entries of one portfolio, without links that clearly are not the company's own site. */
export function entries(p) {
  const n = new Map(); for (const c of p.companies ?? []) { const d = registrable(c.website); if (d) n.set(d, (n.get(d) ?? 0) + 1); }
  // One address behind several companies is a footer link or a shared page.
  return (p.companies ?? []).map((c) => (c.website && n.get(registrable(c.website)) > 2 ? { ...c, website: null } : c));
}
export const NOT_SITE = /\.(vc|capital|fund|ventures|partners|legal|law)$|^(nature|statnews|gallup|stratechery|sciencedirect|biorxiv|arxiv|nih|who|un|unglobalcompact|theguardian|nytimes|wsj|economist|bbc|cnn|handelsblatt|lesechos|lefigaro|maddyness|frenchweb|gruenderszene|startupticker|breakit|di|arcticstartup|siliconcanals|venturebeat|theinformation|businessinsider|fortune|cbinsights|preqin|canva|figma|slack|zoom|dropbox|stripe|shopify|amazon|docsend|mailerlite|sendinblue|brevo|wpengine|strikingly|bamboohr|chambers|legal500|optionfinance|pemagazine)\./;
