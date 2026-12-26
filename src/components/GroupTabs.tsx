import { useMemo } from "react";
import type { Startup, StartupGroup } from "../types";
import { GROUPS, groupOf } from "../groups";
import { ChipMenu } from "./ui";

/** Which groups of companies are shown, next to the tabs. At least one stays on. */
export default function GroupMenu({ list, on, onToggle }: { list: Startup[]; on: Set<StartupGroup>; onToggle: (k: StartupGroup) => void }) {
  const counts = useMemo(() => {
    const m = new Map<StartupGroup, number>();
    for (const s of list) m.set(groupOf(s), (m.get(groupOf(s)) ?? 0) + 1);
    return m;
  }, [list]);
  return (
    <ChipMenu solid width={290} label={on.size === GROUPS.length ? "All companies" : GROUPS.find((g) => on.has(g.key))?.label}>
      <div className="lbl">Companies shown</div>
      {GROUPS.map((g) => (
        <label key={g.key} title={g.help}>
          <input type="checkbox" checked={on.has(g.key)} disabled={on.size === 1 && on.has(g.key)} onChange={() => onToggle(g.key)} />
          {g.label}<span className="sub">{(counts.get(g.key) ?? 0).toLocaleString("en-US")}</span>
        </label>
      ))}
    </ChipMenu>
  );
}
