import type { Signal, SignalCategory } from "./types";

export const SIGNAL_CATEGORIES: { key: SignalCategory; label: string; color: string; help: string; onMap: boolean }[] = [
  { key: "pre-inception", label: "Pre-inception", color: "#2EE6D6", onMap: true,
    help: "ERC Proof of Concept grants: researchers funded to test the commercial potential of their work, usually before a company exists." },
  { key: "research", label: "Research commercialisation", color: "#68C1EE", onMap: true,
    help: "EIC Pathfinder / Transition projects: deep-tech research consortia moving technology towards market." },
  { key: "grant", label: "EIC Accelerator win", color: "#D1F26D", onMap: true,
    help: "Startups selected by the European Innovation Council for grant (+ equity) funding." },
  { key: "funding", label: "Share issue", color: "#C87619", onMap: true,
    help: "New shares issued, as registered in a national trade register (Finland: PRH). Young companies issue shares when they raise equity, so this is an early, official funding signal; the amount isn't published." },
  { key: "patent", label: "Patent / IP", color: "#FF66A1", onMap: true,
    help: "European patent applications and grants where a tracked startup is the applicant." },
  { key: "contract", label: "Public contract", color: "#FFC940", onMap: true,
    help: "EU public-procurement contract awards won by a tracked startup." },
  { key: "news", label: "News", color: "#ABB3BF", onMap: false,
    help: "Startup, funding and VC fund news from European tech press and Google News." },
];
export const MAP_CATEGORIES = SIGNAL_CATEGORIES.filter((c) => c.onMap).map((c) => c.key);
export const categoryOf = (k: SignalCategory) => SIGNAL_CATEGORIES.find((c) => c.key === k)!;

export const NEWS_TYPES = [
  { key: "funding", label: "Funding" },
  { key: "fund", label: "Funds / VC" },
  { key: "startup", label: "Startups" },
] as const;

export const PERIODS = [
  { key: "90d", label: "Last 90 days", days: 90 },
  { key: "1y", label: "Last 12 months", days: 365 },
  { key: "all", label: "Since 2023", days: Infinity },
] as const;
export type PeriodKey = (typeof PERIODS)[number]["key"];

export function withinPeriod(s: Signal, period: PeriodKey, now = Date.now()) {
  const days = PERIODS.find((p) => p.key === period)!.days;
  return days === Infinity || now - Date.parse(s.date) <= days * 86400e3;
}
