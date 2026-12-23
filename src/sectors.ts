// Wikipedia/YC industry labels are free text; bucket them into a fixed taxonomy shown on profiles.
// Order matters: first match wins.
export const SECTORS = [
  { key: "Fintech", color: "#4C90F0", match: /fin|bank|pay|insur|crypto|block|lend|trading|invest|wealth|money|accounting/i },
  { key: "AI", color: "#EC9A3C", match: /artificial|\bai\b|machine learn|robot|autonom/i },
  { key: "Health", color: "#32A467", match: /health|bio|med(?!ia)|pharma|life science|wellness|dental|therap/i },
  { key: "Mobility", color: "#E76A6E", match: /mobil|transport|auto|vehicle|logist|delivery|travel|aero|space|drone|defen[cs]e/i },
  { key: "Climate", color: "#72CA9B", match: /energy|climate|battery|solar|green|clean|sustain|agri|food/i },
  { key: "Commerce", color: "#F0B726", match: /commerce|retail|marketplace|consumer|fashion|real estate|proptech|gaming|edtech|education|media|\bhr\b|recruit/i },
  { key: "Software", color: "#BD6BBD", match: /software|saas|cloud|data|cyber|security|developer|internet|tech|\bit\b|analytics|b2b|infrastructure/i },
  { key: "Industrial", color: "#C87619", match: /electronic|hardware|semiconduct|material|chemic|manufactur|machinery|industrial|construction|textile|engineering/i },
] as const;

export const OTHER = { key: "Other", color: "#8F99A8" } as const;
export type SectorKey = (typeof SECTORS)[number]["key"] | "Other";

export function sectorOf(industry: string | null): { key: SectorKey; color: string } {
  if (industry) for (const s of SECTORS) if (s.match.test(industry)) return s;
  return OTHER;
}
