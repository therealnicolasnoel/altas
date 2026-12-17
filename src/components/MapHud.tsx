import { useEffect } from "react";
import { Button, Slider, Tooltip } from "@blueprintjs/core";

/** Bottom-of-map HUD: timeline replay (founding years) and track mode (fly through the list). */
export default function MapHud({ year, minYear, maxYear, onYear, playing, onPlaying, shown, tracking, onTracking, trackLabel }: {
  year: number | null; minYear: number; maxYear: number; onYear: (y: number | null) => void;
  playing: boolean; onPlaying: (v: boolean) => void; shown: number;
  tracking: boolean; onTracking: (v: boolean) => void; trackLabel: string | null;
}) {
  useEffect(() => {
    if (!playing || year == null) return;
    const t = setTimeout(() => (year >= maxYear ? onPlaying(false) : onYear(year + 1)), 700);
    return () => clearTimeout(t);
  }, [playing, year, maxYear, onYear, onPlaying]);
  return (
    <div className="map-hud">
      {year == null ? (
        <Tooltip content="Replay the map year by year by founding date (companies) and date (signals)">
          <Button small minimal icon="history" text="Timeline" onClick={() => { onYear(minYear); onPlaying(true); }} />
        </Tooltip>
      ) : (
        <div className="hud-timeline">
          <Button small minimal icon={playing ? "pause" : "play"} onClick={() => { if (!playing && year >= maxYear) onYear(minYear); onPlaying(!playing); }} />
          <span className="mono hud-year">{year}</span>
          <Slider min={minYear} max={maxYear} stepSize={1} labelRenderer={false} value={year} onChange={(v) => { onPlaying(false); onYear(v); }} />
          <span className="mono dim hud-count">{shown.toLocaleString("en-US")} cos</span>
          <Button small minimal icon="cross" onClick={() => { onPlaying(false); onYear(null); }} />
        </div>
      )}
      <Tooltip content="Fly through the top 20 companies of the current list">
        <Button small minimal icon={tracking ? "stop" : "send-to-map"} text={tracking ? (trackLabel ?? "Tracking") : "Track"} active={tracking} onClick={() => onTracking(!tracking)} />
      </Tooltip>
    </div>
  );
}
