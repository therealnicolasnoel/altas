import { useMemo } from "react";
import type { Startup, StartupGroup } from "../types";
import { GROUPS, groupOf } from "../groups";

/** Top of the sidebar: which groups of companies are shown. At least one stays on. */
export default function GroupTabs({ list, on, onToggle }: { list: Startup[]; on: Set<StartupGroup>; onToggle: (k: StartupGroup) => void }) {
  const { counts, shown } = useMemo(() => {
    const counts = new Map<StartupGroup, number>();
    for (const s of list) counts.set(groupOf(s), (counts.get(groupOf(s)) ?? 0) + 1);
    return { counts, shown: GROUPS.reduce((n, g) => n + (on.has(g.key) ? counts.get(g.key) ?? 0 : 0), 0) };
  }, [list, on]);
  return (
    <>
      <div className="panel-header"><span>Companies</span><span className="mono dim">{shown.toLocaleString("en-US")} SHOWN</span></div>
      <div className="trend-tabs">
        {GROUPS.map((g) => (
          <button key={g.key} title={g.help} aria-pressed={on.has(g.key)} className={`trend-tab group-tab ${on.has(g.key) ? "on" : ""}`} onClick={() => onToggle(g.key)} style={{ ["--c" as string]: g.color }}>
            <i /><span>{g.label}</span><span className="mono dim">{(counts.get(g.key) ?? 0).toLocaleString("en-US")}</span>
          </button>
        ))}
      </div>
    </>
  );
}
