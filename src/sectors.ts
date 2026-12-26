// Wikipedia/YC industry labels are free text; bucket them into a fixed taxonomy shown on profiles.
// Order matters: first match wins.
export const SECTORS = [
  { key: "Fintech", color: "#5B8FB8", match: /fin|bank|pay|insur|crypto|block|lend|trading|invest|wealth|money|accounting/i },
  { key: "AI", color: "#D9784E", match: /artificial|\bai\b|machine learn|robot|autonom/i },
  { key: "Health", color: "#4E9C8B", match: /health|bio|med(?!ia)|pharma|life science|wellness|dental|therap/i },
  { key: "Mobility", color: "#C4574F", match: /mobil|transport|auto|vehicle|logist|delivery|travel|aero|space|drone|defen[cs]e/i },
  { key: "Climate", color: "#8AA05A", match: /energy|climate|battery|solar|green|clean|sustain|agri|food/i },
  { key: "Commerce", color: "#E0AD45", match: /commerce|retail|marketplace|consumer|fashion|real estate|proptech|gaming|edtech|education|media|\bhr\b|recruit/i },
  { key: "Software", color: "#9A6FB0", match: /software|saas|cloud|data|cyber|security|developer|internet|tech|\bit\b|analytics|b2b|infrastructure/i },
  { key: "Industrial", color: "#8C6D62", match: /electronic|hardware|semiconduct|material|chemic|manufactur|machinery|industrial|construction|textile|engineering/i },
] as const;

export const OTHER = { key: "Other", color: "#A39D94" } as const;
export type SectorKey = (typeof SECTORS)[number]["key"] | "Other";

export function sectorOf(industry: string | null): { key: SectorKey; color: string } {
  if (industry) for (const s of SECTORS) if (s.match.test(industry)) return s;
  return OTHER;
}
