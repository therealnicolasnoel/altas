import type { Startup, StartupGroup } from "./types";

/** Company groups; the rules are in scripts/lib/relevance.mjs. */
export const GROUPS: { key: StartupGroup; label: string; color: string; help: string }[] = [
  { key: "promising", label: "Promising", color: "#72CA9B", help: "Startups with outside validation (an investor, a round or a competitive award) and strong public evidence from the last three years." },
  { key: "startup", label: "Startups", color: "#4C90F0", help: "Startups with outside validation, such as an investor, accelerator, award or spinout listing, but less or older evidence." },
  { key: "unproven", label: "Unproven", color: "#C5CBD3", help: "May be startups, but the only public trace is a register entry or an ordinary grant." },
  { key: "other", label: "Not a startup", color: "#8F99A8", help: "Established companies, consultancies, research and public bodies, exited or dormant companies." },
];
export const groupOf = (s: Startup): StartupGroup => s.group ?? "startup"; // companies added by hand have no group
const KEY = "atlas.groups";
export function loadGroups(): Set<StartupGroup> {
  try {
    const v = (JSON.parse(localStorage.getItem(KEY) ?? "null") as string[] | null)?.filter((k): k is StartupGroup => GROUPS.some((g) => g.key === k));
    if (v?.length) return new Set(v);
  } catch { /* use the default */ }
  return new Set(["promising", "startup"]);
}
export function saveGroups(g: Set<StartupGroup>) { try { localStorage.setItem(KEY, JSON.stringify([...g])); } catch { /* private mode */ } }
