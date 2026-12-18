import { HTMLSelect, Switch, Tooltip } from "@blueprintjs/core";
import { PLACE_CATS, REGION_METRICS, type RegionMetric, type World } from "../world";

/** Physical-world controls, split into sections so each ontology layer can embed its own part. */
type P = { world: World; onWorld: (w: World) => void };
const setter = ({ world, onWorld }: P) => <K extends keyof World>(k: K, v: World[K]) => onWorld({ ...world, [k]: v });

export function WorldView(p: P) {
  const set = setter(p);
  return (
    <>
      <div className="world-switches">
        <Switch checked={p.world.terrain} label="3D view (tilt)" onChange={(e) => set("terrain", e.currentTarget.checked)} />
        <Tooltip content="Extruded buildings from street zoom (13+)" placement="right"><Switch checked={p.world.buildings} label="3D buildings" onChange={(e) => set("buildings", e.currentTarget.checked)} /></Tooltip>
        <Switch checked={p.world.globe} label="Globe" onChange={(e) => set("globe", e.currentTarget.checked)} />
      </div>
      <div className="dim heat-note">The dark map always shows terrain relief; 3D elevation loads from regional zoom. Rotate and tilt by dragging with the right mouse button or Ctrl + drag; on a phone, twist or slide two fingers.</div>
    </>
  );
}

export function WorldNetwork(p: P) {
  const set = setter(p);
  return (
    <>
      <div className="world-switches">
        <Switch checked={p.world.links} label="Investor network (on select)" onChange={(e) => set("links", e.currentTarget.checked)} />
      </div>
      <div className="dim heat-note">Select a company on the map to draw arcs to other companies backed by the same investors (from our round data). Specialist investors first, at most 25 companies each.</div>
    </>
  );
}

export function WorldInfra({ counts, ...p }: P & { counts: Record<string, number> | null }) {
  const set = setter(p);
  const togglePlace = (k: string) => set("places", p.world.places.includes(k) ? p.world.places.filter((x) => x !== k) : [...p.world.places, k]);
  const groups = [...new Set(PLACE_CATS.map((c) => c.group))];
  return (
    <>
      <div className="world-sub">Grid &amp; cables (OpenInfraMap)</div>
      <div className="world-switches">
        <Switch checked={p.world.power} label="Power grid" onChange={(e) => set("power", e.currentTarget.checked)} />
        <Switch checked={p.world.telecom} label="Telecom & subsea cables" onChange={(e) => set("telecom", e.currentTarget.checked)} />
      </div>
      {groups.map((g) => (
        <div key={g}>
          <div className="world-sub">{g}</div>
          {PLACE_CATS.filter((c) => c.group === g).map((c) => (
            <Tooltip key={c.key} content={<div className="evidence">{c.help}</div>} placement="right">
              <div className={`slp-row ${p.world.places.includes(c.key) ? "" : "off"}`} onClick={() => togglePlace(c.key)}>
                <i className="trac-swatch" />
                <span>{c.label}</span>
                <span className="mono dim">{counts ? (counts[c.key] ?? 0).toLocaleString("en-US") : "·"}</span>
              </div>
            </Tooltip>
          ))}
        </div>
      ))}
    </>
  );
}

export function WorldRegions(p: P) {
  const set = setter(p);
  return (
    <>
      <HTMLSelect fill minimal value={p.world.region} onChange={(e) => set("region", e.target.value as RegionMetric)}
        options={REGION_METRICS.map((m) => ({ value: m.key, label: m.key === "off" ? "Off" : `${m.label} (${m.unit})` }))} />
      {p.world.region !== "off" && <div className="dim heat-note">{REGION_METRICS.find((m) => m.key === p.world.region)?.help} By NUTS 2 region, latest year available.</div>}
    </>
  );
}
