import { ButtonGroup, Button, HTMLSelect, Icon, Switch, Tooltip } from "@blueprintjs/core";
import { PLACE_CATS, REGION_METRICS, SAT_YEARS, type RegionMetric, type World } from "../world";

/** Left-panel control for the physical-world layers. */
export default function WorldPanel({ open, onOpen, world, onWorld, counts }: {
  open: boolean; onOpen: (v: boolean) => void; world: World; onWorld: (w: World) => void; counts: Record<string, number> | null;
}) {
  const set = <K extends keyof World>(k: K, v: World[K]) => onWorld({ ...world, [k]: v });
  const togglePlace = (k: string) => set("places", world.places.includes(k) ? world.places.filter((x) => x !== k) : [...world.places, k]);
  const active = [world.basemap !== "dark", world.terrain, world.buildings, world.globe, world.power, world.telecom, world.region !== "off"].filter(Boolean).length + world.places.length;
  const groups = [...new Set(PLACE_CATS.map((c) => c.group))];
  return (
    <div className={`signal-layer-panel world-panel ${open ? "" : "collapsed"}`}>
      <div className="panel-header slp-toggle" onClick={() => onOpen(!open)}>
        <span><Icon icon={open ? "chevron-down" : "chevron-right"} size={12} /> Physical world</span>
        <span className="mono dim">{active ? `${active} on` : "off"}</span>
      </div>
      {open && (
        <div className="slp-body">
          <div className="world-sub">Basemap</div>
          <ButtonGroup fill className="world-basemap">
            <Button small text="Dark" active={world.basemap === "dark"} onClick={() => set("basemap", "dark")} />
            <Button small text="Satellite" active={world.basemap === "satellite"} onClick={() => set("basemap", "satellite")} />
            <Button small text="Night lights" active={world.basemap === "night"} onClick={() => set("basemap", "night")} />
          </ButtonGroup>
          {world.basemap === "satellite" && (
            <div className="world-row">
              <span className="dim">Imagery year</span>
              <HTMLSelect minimal value={world.satYear} onChange={(e) => set("satYear", Number(e.target.value))} options={SAT_YEARS.map((y) => ({ value: y, label: String(y) }))} />
            </div>
          )}
          {world.basemap === "night" && <div className="dim heat-note">NASA Black Marble: night-time lights, a proxy for economic activity.</div>}

          <div className="world-sub">3D &amp; view</div>
          <div className="world-switches">
            <Switch checked={world.terrain} label="3D terrain" onChange={(e) => set("terrain", e.currentTarget.checked)} />
            <Tooltip content="Extruded buildings from street zoom (13+)" placement="right"><Switch checked={world.buildings} label="3D buildings" onChange={(e) => set("buildings", e.currentTarget.checked)} /></Tooltip>
            <Switch checked={world.globe} label="Globe" onChange={(e) => set("globe", e.currentTarget.checked)} />
            <Switch checked={world.grid} label="Grid" onChange={(e) => set("grid", e.currentTarget.checked)} />
            <Switch checked={world.minimap} label="Minimap" onChange={(e) => set("minimap", e.currentTarget.checked)} />
          </div>
          <div className="dim heat-note">Right-drag (or two fingers) to tilt and rotate.</div>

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
