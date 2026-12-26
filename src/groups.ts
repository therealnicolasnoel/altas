import type { Startup, StartupGroup } from "./types";

/** Company groups; the rules are in scripts/lib/relevance.mjs. */
export const GROUPS: { key: StartupGroup; label: string; one: string; color: string; help: string }[] = [
  { key: "startup", label: "Startups", one: "Startup", color: "#5B8FB8", help: "Companies with outside validation, such as an investor, funding round, award, accelerator or spinout listing." },
  { key: "registered", label: "Registered entities", one: "Registered entity", color: "#A39D94", help: "May be startups, but the only public trace is a register entry or an ordinary grant." },
];
export const groupOf = (s: Startup): StartupGroup => s.group === "registered" ? "registered" : "startup"; // companies added by hand have no group
const KEY = "atlas.groups.v2";
export function loadGroups(): Set<StartupGroup> {
  try {
    const v = (JSON.parse(localStorage.getItem(KEY) ?? "null") as string[] | null)?.filter((k): k is StartupGroup => GROUPS.some((g) => g.key === k));
    if (v?.length) return new Set(v);
  } catch { /* use the default */ }
  return new Set(["startup"]);
}
export function saveGroups(g: Set<StartupGroup>) { try { localStorage.setItem(KEY, JSON.stringify([...g])); } catch { /* private mode */ } }
