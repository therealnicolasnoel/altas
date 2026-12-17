import { ButtonGroup, Button, HTMLSelect, Icon, Switch, Tooltip } from "@blueprintjs/core";
import { PLACE_CATS, REGION_METRICS, type RegionMetric, type World } from "../world";

/** Left-panel control for the physical-world layers. */
export default function WorldPanel({ open, onOpen, world, onWorld, counts }: {
  open: boolean; onOpen: (v: boolean) => void; world: World; onWorld: (w: World) => void; counts: Record<string, number> | null;
}) {
  const set = <K extends keyof World>(k: K, v: World[K]) => onWorld({ ...world, [k]: v });
  const togglePlace = (k: string) => set("places", world.places.includes(k) ? world.places.filter((x) => x !== k) : [...world.places, k]);
  const active = [world.terrain, world.buildings, world.globe, world.power, world.telecom, world.region !== "off"].filter(Boolean).length + world.places.length;
  const groups = [...new Set(PLACE_CATS.map((c) => c.group))];
  return (
    <div className={`signal-layer-panel world-panel ${open ? "" : "collapsed"}`}>
      <div className="panel-header slp-toggle" onClick={() => onOpen(!open)}>
        <span><Icon icon={open ? "chevron-down" : "chevron-right"} size={12} /> Physical world</span>
        <span className="mono dim">{active ? `${active} on` : "off"}</span>
      </div>
      {open && (
        <div className="slp-body">

          <div className="world-sub">3D &amp; view</div>
          <div className="world-switches">
            <Switch checked={world.terrain} label="3D view (tilt)" onChange={(e) => set("terrain", e.currentTarget.checked)} />
            <Tooltip content="Extruded buildings from street zoom (13+)" placement="right"><Switch checked={world.buildings} label="3D buildings" onChange={(e) => set("buildings", e.currentTarget.checked)} /></Tooltip>
            <Switch checked={world.globe} label="Globe" onChange={(e) => set("globe", e.currentTarget.checked)} />
          </div>
          <div className="dim heat-note">Rotate and tilt by dragging with the right mouse button or Ctrl + drag; on a phone, twist or slide two fingers.</div>

          <div className="world-sub">Networks</div>
          <div className="world-switches">
            <Tooltip content="Select a company to draw arcs to other companies backed by the same investors (from our round data)." placement="right">
              <Switch checked={world.links} label="Investor network (on select)" onChange={(e) => set("links", e.currentTarget.checked)} />
            </Tooltip>
          </div>

          <div className="world-sub">Infrastructure (OpenInfraMap)</div>
          <div className="world-switches">
            <Switch checked={world.power} label="Power grid" onChange={(e) => set("power", e.currentTarget.checked)} />
            <Switch checked={world.telecom} label="Telecom & subsea cables" onChange={(e) => set("telecom", e.currentTarget.checked)} />
          </div>

          {groups.map((g) => (
            <div key={g}>
              <div className="world-sub">{g}</div>
              {PLACE_CATS.filter((c) => c.group === g).map((c) => (
                <Tooltip key={c.key} content={<div className="evidence">{c.help}</div>} placement="right">
                  <div className={`slp-row ${world.places.includes(c.key) ? "" : "off"}`} onClick={() => togglePlace(c.key)}>
                    <i className="trac-swatch" style={{ background: c.color }} />
                    <span>{c.label}</span>
                    <span className="mono dim">{counts ? (counts[c.key] ?? 0).toLocaleString("en-US") : "·"}</span>
                  </div>
                </Tooltip>
              ))}
            </div>
          ))}

          <div className="world-sub">Regional economy (Eurostat)</div>
          <HTMLSelect fill minimal value={world.region} onChange={(e) => set("region", e.target.value as RegionMetric)}
            options={REGION_METRICS.map((m) => ({ value: m.key, label: m.key === "off" ? "Off" : `${m.label} (${m.unit})` }))} />
          {world.region !== "off" && <div className="dim heat-note">{REGION_METRICS.find((m) => m.key === world.region)?.help} By NUTS 2 region, latest year available.</div>}
        </div>
      )}
    </div>
  );
}
