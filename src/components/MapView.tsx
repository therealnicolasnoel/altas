import { useEffect, useMemo, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, Map as MLMap } from "maplibre-gl";
// Bundling rewrites MapLibre's internal worker path, so ship the worker as a static asset and point at it.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

maplibregl.setWorkerUrl(workerUrl);
import type { Signal, Startup } from "../types";
import { categoryOf } from "../signals";
import { roundColor } from "../buckets";
import { esc, fmtUsdB } from "../format";
import { cursorStore, hoverStore } from "../live";
import { CHALLENGER_DEEP, TRENCH_ARC, WRECKS } from "../graveyard";
import { addPlaceIcons, placeIconId } from "../placeIcons";
import { DEFAULT_WORLD, FUEL_COLORS, REGION_METRICS, placeCat, type Place, type World } from "../world";

interface Props {
  startups: Startup[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  signals: Signal[]; // geolocated signals to draw
  selectedSignalId: string | null;
  onSelectSignal: (id: string | null) => void;
  highlightIds?: string[]; // curated picks: gold ring
  traction?: TracPoint[]; // traction overlay: proportional symbols per raw feed
  onSelectTraction?: (companyId: string, layer: string) => void;
  world?: World;
  links?: GeoJSON.FeatureCollection | null; // investor network arcs
  places?: Place[]; // physical-world points to draw (already filtered to enabled categories)
  regions?: GeoJSON.FeatureCollection | null; // Eurostat NUTS 2 regions
  regionStops?: number[]; // 5 quantile breaks for the chosen metric
}

const placesGeoJSON = (list: Place[]): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection",
  features: list.map((p, i) => ({ type: "Feature", geometry: { type: "Point", coordinates: [p.lon, p.lat] },
    properties: { i, c: p.c, n: p.n ?? "", icon: placeIconId(p.c), color: (p.c === "plant" && FUEL_COLORS[p.src ?? ""]) || placeCat(p.c)?.color || "#BDADFF",
      // Size weight 0–1: connected networks for data centres and exchanges, capacity for large plants.
      w: p.nets != null ? Math.min(1, Math.sqrt(p.nets) / 28) : p.mwN != null ? Math.min(1, Math.sqrt(p.mwN) / 70) : 0 } })),
});
const REGION_RAMP = ["#14233B", "#184A90", "#2D72D2", "#4C90F0", "#8ABBFF", "#D1F26D"];
const placeHtml = (p: Place, full: boolean) => {
  const cat = placeCat(p.c);
  const rows = [
    p.venue && `${esc(p.venue)}${p.month ? ` · usually ${esc(p.month)}` : ""}`,
    p.c === "power" && [p.src, p.mw].filter(Boolean).map((x) => esc(String(x))).join(" · "),
    p.c === "plant" && [p.src, p.mwN != null && `${p.mwN.toLocaleString("en-US")} MW`, p.year && `since ${p.year}`].filter(Boolean).map((x) => esc(String(x))).join(" · "),
    (p.c === "dc" || p.c === "ix") && [p.city, p.nets != null && `${p.nets} networks`, p.ixs ? `${p.ixs} exchanges` : "", p.facs ? `${p.facs} facilities` : ""].filter(Boolean).map((x) => esc(String(x))).join(" · "),
    p.c === "airport" && p.iata && `IATA ${esc(p.iata)}`,
    p.product && `Product: ${esc(p.product)}`,
    p.op && `Operator: ${esc(p.op)}`,
  ].filter(Boolean);
  const img = full && p.c === "webcam" && p.url && /\.(jpe?g|png|gif|webp)(\?|$)/i.test(p.url) ? `<img class="cam-img" src="${esc(p.url)}" alt="" referrerpolicy="no-referrer" onerror="this.outerHTML='<em>Live image unavailable (camera offline)</em>'" />` : "";
  const link = full && p.url ? `<a href="${esc(p.url)}" target="_blank" rel="noreferrer">${p.c === "webcam" ? "Open webcam ↗" : "Website ↗"}</a>` : "";
  const osm = full ? `<a href="https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lon}#map=16/${p.lat}/${p.lon}" target="_blank" rel="noreferrer">OSM ↗</a>` : "";
  return `<b style="color:${cat?.color}">${esc(p.n || cat?.label || p.c)}</b><span>${esc(cat?.label ?? p.c)}${p.cc ? ` · ${esc(p.cc)}` : ""}</span>${rows.map((x) => `<em>${x}</em>`).join("")}${img}${link || osm ? `<div class="pop-links">${link} ${osm}</div>` : ""}`;
};
export interface TracPoint { id: string; layer: string; lon: number; lat: number; color: string; r: number; label: string; name: string }

const tracGeoJSON = (list: TracPoint[]): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection",
  features: list.map((p) => ({ type: "Feature", geometry: { type: "Point", coordinates: [p.lon, p.lat] },
    properties: { id: p.id, layer: p.layer, color: p.color, r: p.r, label: p.label, name: p.name } })),
});


const STYLE = "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";
// "Recently funded" = latest round in the last 24 months ("YYYY-MM" or "YYYY" dates compare as strings).
const RECENT = (() => { const d = new Date(); d.setMonth(d.getMonth() - 24); return d.toISOString().slice(0, 7); })();
// Signal rings fade in with zoom so the zoomed-out view reads as clusters.
const SIG_OPACITY: maplibregl.ExpressionSpecification = ["interpolate", ["linear"], ["zoom"], 3, 0.15, 5.5, 0.5, 7, 0.85];
// Star field: every company is always a crisp point, so the scale of the data shows at any zoom.
// Tiers: no data at all (faint speck) < has data < recently funded or valued (bright). Size grows with zoom and valuation.
const HOVER: maplibregl.ExpressionSpecification = ["boolean", ["feature-state", "hover"], false];
const TIER: maplibregl.ExpressionSpecification = ["case", ["==", ["get", "nd"], 1], 0, ["any", ["==", ["get", "r"], 1], [">=", ["get", "vb"], 1]], 2, 1];
const DOT_OPACITY: maplibregl.ExpressionSpecification = ["interpolate", ["linear"], ["zoom"],
  3, ["case", HOVER, 1, ["match", TIER, 0, 0.22, 1, 0.55, 0.9]],
  7, ["case", HOVER, 1, ["match", TIER, 0, 0.3, 1, 0.65, 0.9]],
  11, ["case", HOVER, 1, ["match", TIER, 0, 0.5, 1, 0.8, 0.95]]];
const DOT_RADIUS: maplibregl.ExpressionSpecification = ["interpolate", ["linear"], ["zoom"],
  3, ["case", ["==", ["get", "nd"], 1], 0.7, ["interpolate", ["linear"], ["sqrt", ["get", "vb"]], 0, 1.3, 1, 2.6, 11, 9]],
  7, ["case", ["==", ["get", "nd"], 1], 1.4, ["interpolate", ["linear"], ["sqrt", ["get", "vb"]], 0, 2.6, 1, 5, 11, 22]],
  12, ["case", ["==", ["get", "nd"], 1], 4, ["interpolate", ["linear"], ["sqrt", ["get", "vb"]], 0, 6, 1, 9, 11, 34]]];
// Thin outlines only once points are big enough to read as nodes.
const DOT_STROKE: maplibregl.ExpressionSpecification = ["interpolate", ["linear"], ["zoom"], 6, 0, 8, ["case", HOVER, 1, 0.6]];
const FONT = ["Open Sans Regular"];

const toGeoJSON = (list: Startup[]): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection",
  features: list.map((s) => ({
    type: "Feature",
    id: s.id,
    geometry: { type: "Point", coordinates: [s.lon, s.lat] },
    // Unknown valuations draw at the minimum size.
    properties: {
      id: s.id, name: s.name, v: s.valuationUsdB ?? 0.3, color: roundColor(s), approx: s.geoPrecision === "country",
      // Cluster aggregates (VC lens): known valuation, has any round, funded in the last 24 months, hiring, no data at all.
      vb: s.valuationUsdB ?? 0,
      f: s.latestRound ? 1 : 0,
      r: s.latestRound?.date && s.latestRound.date >= RECENT ? 1 : 0,
      h: s.traction?.openRoles ? 1 : 0,
      nd: !s.latestRound && s.valuationUsdB == null && !s.traction ? 1 : 0,
    },
  })),
});

const signalsGeoJSON = (list: Signal[]): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection",
  features: list.filter((s) => s.lat != null && s.lon != null).map((s) => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [s.lon!, s.lat!] },
    properties: { id: s.id, color: categoryOf(s.category).color },
  })),
});



export default function MapView({ startups, selectedId, onSelect, signals, selectedSignalId, onSelectSignal, highlightIds = [], traction = [], onSelectTraction, world = DEFAULT_WORLD, places = [], regions = null, regionStops = [], links = null }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const readyRef = useRef(false);
  const byId = useMemo(() => new Map(startups.map((s) => [s.id, s])), [startups]);
  const sigById = useMemo(() => new Map(signals.map((s) => [s.id, s])), [signals]);
  const latest = useRef({ startups, onSelect, signals, onSelectSignal, byId, sigById, traction, onSelectTraction, places, world });
  latest.current = { startups, onSelect, signals, onSelectSignal, byId, sigById, traction, onSelectTraction, places, world };
  const prevHover = useRef<string | null>(null);

  useEffect(() => {
    const map = new maplibregl.Map({
      container: container.current!,
      style: STYLE,
      center: [10, 51],
      zoom: 3.5,
      minZoom: 1.5,
      maxZoom: 17,
      attributionControl: { compact: true },
      maxPitch: 75,
      // Default view: tilted 3D globe. Rotation is free (no snapping back to north) and smooth.
      pitch: latest.current.world.terrain ? 45 : 0,
      bearing: latest.current.world.terrain ? -8 : 0,
      bearingSnap: 0,
      pitchWithRotate: true,
      dragRotate: true,
      touchPitch: true,
      touchZoomRotate: true,
    });
    // Phones: twist two fingers to rotate, slide two fingers up/down to tilt.
    map.touchZoomRotate.enableRotation();
    map.touchPitch.enable();
    // Desktop: right-drag or Ctrl+drag rotates and tilts; keyboard arrows with Shift too.
    map.keyboard.enable();
    mapRef.current = map;
    if (import.meta.env.DEV) (window as unknown as { __map: MLMap }).__map = map; // debugging only
    map.addControl(new maplibregl.NavigationControl({ showCompass: true, visualizePitch: true }), "top-right");
    map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-right");

    const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 12, className: "app-popup" });

    map.on("load", () => {
      // ---- Physical world: terrain relief, 3D, infrastructure, regions (under labels and our data) ----
      const firstLabel = map.getStyle().layers.find((l) => l.type === "symbol")?.id;
      map.addSource("dem", { type: "raster-dem", tiles: ["https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png"], encoding: "terrarium", tileSize: 256, maxzoom: 14, attribution: "Terrain: Mapzen / AWS Open Data" });
      map.addSource("dem-shade", { type: "raster-dem", tiles: ["https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png"], encoding: "terrarium", tileSize: 256, maxzoom: 14 });
      // The dark basemap is a dark terrain map: subtle relief shading under the labels.
      map.addLayer({ id: "hillshade", type: "hillshade", source: "dem-shade",
        paint: { "hillshade-shadow-color": "#05070A", "hillshade-highlight-color": "#2A3542", "hillshade-accent-color": "#0B0F14",
          "hillshade-exaggeration": ["interpolate", ["linear"], ["zoom"], 3, 0.35, 8, 0.5, 12, 0.6] } }, firstLabel);
      map.addSource("regions", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({ id: "regions-fill", type: "fill", source: "regions", layout: { visibility: "none" }, paint: { "fill-color": "#000", "fill-opacity": ["interpolate", ["linear"], ["zoom"], 4, 0.55, 8, 0.25, 11, 0] } }, firstLabel);
      map.addLayer({ id: "regions-line", type: "line", source: "regions", layout: { visibility: "none" }, paint: { "line-color": "#5F6B7C", "line-width": 0.5, "line-opacity": 0.6 } }, firstLabel);
      map.addSource("oim-power", { type: "vector", tiles: ["https://openinframap.org/map/power/{z}/{x}/{y}.pbf"], minzoom: 2, maxzoom: 17, attribution: "<a href='https://openinframap.org'>OpenInfraMap</a>" });
      map.addLayer({ id: "power-lines", type: "line", source: "oim-power", "source-layer": "power_line", layout: { visibility: "none" },
        filter: ["any", [">=", ["zoom"], 7], [">=", ["to-number", ["get", "voltage"], 0], 220000]],
        paint: { "line-color": ["step", ["to-number", ["get", "voltage"], 0], "#7A6F57", 110000, "#B8913A", 220000, "#E0A526", 380000, "#FBD065"],
          "line-width": ["interpolate", ["linear"], ["zoom"], 3, 0.4, 8, 1.4, 12, 2.5], "line-opacity": 0.75 } });
      map.addSource("oim-telecom", { type: "vector", tiles: ["https://openinframap.org/map/telecoms/{z}/{x}/{y}.pbf"], minzoom: 2, maxzoom: 17 });
      map.addLayer({ id: "telecom-lines", type: "line", source: "oim-telecom", "source-layer": "telecoms_communication_line", layout: { visibility: "none" },
        paint: { "line-color": "#E76A6E", "line-width": ["interpolate", ["linear"], ["zoom"], 3, 0.6, 8, 1.5], "line-opacity": 0.7, "line-dasharray": [2, 1] } });



      // 3D buildings (OpenFreeMap vector tiles), visible from street zoom.
      map.addSource("ofm", { type: "vector", url: "https://tiles.openfreemap.org/planet", attribution: "<a href='https://openfreemap.org'>OpenFreeMap</a>" });
      map.addLayer({ id: "buildings-3d", type: "fill-extrusion", source: "ofm", "source-layer": "building", minzoom: 12.5, layout: { visibility: "none" },
        paint: { "fill-extrusion-color": ["interpolate", ["linear"], ["coalesce", ["get", "render_height"], 5], 0, "#1C2127", 40, "#2F343C", 150, "#404854"],
          "fill-extrusion-height": ["coalesce", ["get", "render_height"], 5], "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0], "fill-extrusion-opacity": 0.85 } });


      // Traction overlay: translucent proportional bubbles (size = value within the feed), under signals and companies.
      map.addSource("traction", { type: "geojson", data: tracGeoJSON(latest.current.traction) });
      map.addLayer({
        id: "traction", type: "circle", source: "traction",
        paint: {
          "circle-color": ["get", "color"],
          "circle-opacity": 0.28,
          "circle-radius": ["interpolate", ["linear"], ["zoom"],
            3, ["+", 2, ["*", 14, ["get", "r"]]],
            8, ["+", 4, ["*", 34, ["get", "r"]]],
            12, ["+", 6, ["*", 50, ["get", "r"]]]],
          "circle-stroke-color": ["get", "color"],
          "circle-stroke-width": 1,
          "circle-stroke-opacity": 0.8,
        },
      });

      // Signals: hollow rings beneath the company dots, so companies stay clickable.
      map.addSource("signals", { type: "geojson", data: signalsGeoJSON(latest.current.signals) });
      map.addLayer({
        id: "signals", type: "circle", source: "signals",
        paint: {
          "circle-color": "#111418",
          "circle-opacity": 0.6,
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 3, 2.2, 8, 5, 12, 7],
          "circle-stroke-color": ["get", "color"],
          "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 3, 1, 8, 2],
          "circle-stroke-opacity": SIG_OPACITY,
        },
      });
      map.addLayer({
        id: "signals-selected", type: "circle", source: "signals", filter: ["==", ["get", "id"], ""],
        paint: { "circle-color": "transparent", "circle-radius": ["interpolate", ["linear"], ["zoom"], 3, 7, 8, 11], "circle-stroke-color": "#FFFFFF", "circle-stroke-width": 1.5 },
      });

      // Physical-world places: small squares-ish dots under the companies.
      map.addSource("places", { type: "geojson", data: placesGeoJSON(latest.current.places) });
      addPlaceIcons(map);
      // Buildings that contain a marker are lit up in the marker's colour at street zoom (filled from OpenFreeMap footprints).
      map.addSource("place-bld", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({ id: "bld-probe", type: "fill", source: "ofm", "source-layer": "building", minzoom: 14, paint: { "fill-opacity": 0 } });
      map.addLayer({ id: "place-bld-fill", type: "fill-extrusion", source: "place-bld",
        paint: { "fill-extrusion-color": ["get", "color"], "fill-extrusion-opacity": 0.55,
          "fill-extrusion-height": ["coalesce", ["get", "h"], 8], "fill-extrusion-base": 0 } });
      map.addLayer({ id: "place-bld-line", type: "line", source: "place-bld", paint: { "line-color": ["get", "color"], "line-width": 1.5, "line-opacity": 0.9 } });
      // Markers: a dark badge ringed in the category colour, with a category pictogram. Size grows with zoom and importance.
      const badge: maplibregl.ExpressionSpecification = ["interpolate", ["linear"], ["zoom"], 3, ["+", 4, ["*", 5, ["get", "w"]]], 8, ["+", 8, ["*", 8, ["get", "w"]]], 13, ["+", 11, ["*", 9, ["get", "w"]]]];
      map.addLayer({ id: "places-bg", type: "circle", source: "places",
        paint: { "circle-color": "#0E1217", "circle-opacity": 0.9, "circle-radius": badge, "circle-stroke-color": ["get", "color"], "circle-stroke-width": 1.2, "circle-stroke-opacity": 0.9 } });
      map.addLayer({ id: "places", type: "symbol", source: "places",
        layout: { "icon-image": ["get", "icon"], "icon-allow-overlap": true, "icon-ignore-placement": true,
          "icon-size": ["interpolate", ["linear"], ["zoom"], 3, ["+", 0.28, ["*", 0.35, ["get", "w"]]], 8, ["+", 0.55, ["*", 0.5, ["get", "w"]]], 13, ["+", 0.8, ["*", 0.55, ["get", "w"]]]] },
        paint: { "icon-color": ["get", "color"] } });
      map.addLayer({ id: "places-labels", type: "symbol", source: "places", minzoom: 9,
        layout: { "text-field": ["get", "n"], "text-font": FONT, "text-size": 10, "text-offset": [0, 1.1], "text-anchor": "top", "text-optional": true },
        paint: { "text-color": ["get", "color"], "text-halo-color": "#111418", "text-halo-width": 1.2 } });

      // Investor network arcs (selected company → other portfolio companies of the same investors).
      map.addSource("links", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({ id: "links-glow", type: "line", source: "links", filter: ["==", ["geometry-type"], "LineString"],
        layout: { "line-cap": "round" }, paint: { "line-color": ["get", "color"], "line-width": 5, "line-opacity": 0.12, "line-blur": 3 } });
      map.addLayer({ id: "links", type: "line", source: "links", filter: ["==", ["geometry-type"], "LineString"],
        layout: { "line-cap": "round" }, paint: { "line-color": ["get", "color"], "line-width": 1.2, "line-opacity": 0.75 } });
      map.addLayer({ id: "links-end", type: "circle", source: "links", filter: ["==", ["geometry-type"], "Point"],
        paint: { "circle-color": "transparent", "circle-radius": 5, "circle-stroke-color": ["get", "color"], "circle-stroke-width": 1.2, "circle-stroke-opacity": 0.9 } });
      map.addSource("startups", { type: "geojson", data: toGeoJSON(latest.current.startups), promoteId: "id" });
      // The selection ring uses its own source, so a selected company inside a cluster still shows.
      map.addSource("focus", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      // Zoom must be the outermost interpolate, so scale/offset are baked into each stop.
      const sized = (k = 1, add = 0): maplibregl.ExpressionSpecification => [
        "interpolate", ["linear"], ["zoom"],
        3, ["interpolate", ["linear"], ["sqrt", ["get", "v"]], 0.5, 2.5 * k + add, 1, 3.5 * k + add, 11, 16 * k + add],
        8, ["interpolate", ["linear"], ["sqrt", ["get", "v"]], 0.5, 5 * k + add, 1, 7 * k + add, 11, 30 * k + add],
      ];
      map.addLayer({
        // Soft glow only on the bright tier (recently funded or valued), so hot spots read without a heat map.
        id: "startups-glow", type: "circle", source: "startups", filter: ["any", ["==", ["get", "r"], 1], [">=", ["get", "vb"], 1]],
        paint: { "circle-color": ["get", "color"], "circle-radius": ["interpolate", ["linear"], ["zoom"], 3, 4, 7, 9, 12, 20], "circle-opacity": ["interpolate", ["linear"], ["zoom"], 3, 0.1, 8, 0.12, 12, 0.08], "circle-blur": 1 },
      });
      map.addLayer({
        id: "startups", type: "circle", source: "startups",
        paint: {
          "circle-color": ["get", "color"],
          "circle-radius": DOT_RADIUS,
          "circle-opacity": DOT_OPACITY,
          "circle-stroke-color": ["case", ["boolean", ["feature-state", "hover"], false], "#FFFFFF", ["get", "color"]],
          "circle-stroke-width": ["case", HOVER, 2, 0.8],
          "circle-stroke-opacity": DOT_STROKE,
        },
      });
      map.addLayer({
        id: "startups-picked", type: "circle", source: "focus", filter: ["in", ["get", "id"], ["literal", []]],
        paint: { "circle-color": "transparent", "circle-radius": sized(1, 4), "circle-stroke-color": "#FBB360", "circle-stroke-width": 2, "circle-stroke-opacity": 0.95 },
      });
      map.addLayer({
        id: "startups-selected", type: "circle", source: "focus",
        paint: { "circle-color": "transparent", "circle-radius": sized(1, 6), "circle-stroke-color": "#FFFFFF", "circle-stroke-width": 1.5, "circle-stroke-opacity": 0.9 },
      });
      map.addLayer({
        id: "startups-labels-top", type: "symbol", source: "startups", minzoom: 4.5, maxzoom: 8, filter: [">=", ["get", "vb"], 1],
        layout: { "text-field": ["upcase", ["get", "name"]], "text-font": FONT, "text-size": 9, "text-letter-spacing": 0.08, "text-offset": [0, 1], "text-anchor": "top",
          "text-optional": true, "symbol-sort-key": ["-", 0, ["get", "vb"]] },
        paint: { "text-color": "#8ABBFF", "text-halo-color": "#0B0E12", "text-halo-width": 1.2, "text-opacity": 0.85 },
      });
      map.addLayer({
        id: "startups-labels", type: "symbol", source: "startups", minzoom: 8, filter: ["==", ["get", "nd"], 0],
        layout: { "text-field": ["get", "name"], "text-font": FONT, "text-size": 11, "text-offset": [0, 1.2], "text-anchor": "top", "text-optional": true,
          "symbol-sort-key": ["-", 0, ["+", ["get", "vb"], ["*", 0.5, ["get", "r"]]]] },
        paint: { "text-color": "#C5CBD3", "text-halo-color": "#111418", "text-halo-width": 1.5 },
      });
      // Details on zoom: names of companies without data appear only at street level.
      map.addLayer({
        id: "startups-labels-minor", type: "symbol", source: "startups", minzoom: 11, filter: ["==", ["get", "nd"], 1],
        layout: { "text-field": ["get", "name"], "text-font": FONT, "text-size": 10, "text-offset": [0, 1.1], "text-anchor": "top", "text-optional": true },
        paint: { "text-color": "#8F99A8", "text-halo-color": "#111418", "text-halo-width": 1.2 },
      });
      // Easter egg: the Mariana Trench, barely visible, where the biggest startup bankruptcies rest.
      map.addSource("trench", { type: "geojson", data: { type: "FeatureCollection", features: [
        { type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: TRENCH_ARC } },
      ] } });
      map.addSource("deep", { type: "geojson", data: { type: "FeatureCollection", features: [
        { type: "Feature", properties: { name: "Challenger Deep" }, geometry: { type: "Point", coordinates: CHALLENGER_DEEP } },
      ] } });
      map.addLayer({ id: "trench", type: "line", source: "trench",
        paint: { "line-color": "#FA999C", "line-opacity": 0.55, "line-width": 1.5, "line-dasharray": [2, 2] } });
      map.addLayer({ id: "deep-glow", type: "circle", source: "deep",
        paint: { "circle-color": "#E76A6E", "circle-radius": 22, "circle-opacity": 0.25, "circle-blur": 1 } });
      map.addLayer({ id: "deep", type: "circle", source: "deep",
        paint: { "circle-color": "#111418", "circle-radius": 7, "circle-stroke-color": "#FA999C", "circle-stroke-width": 2 } });
      map.addLayer({ id: "deep-label", type: "symbol", source: "deep",
        layout: { "text-field": "Startup Graveyard", "text-font": FONT, "text-size": 12, "text-offset": [0, 1.5], "text-anchor": "top", "text-allow-overlap": true },
        paint: { "text-color": "#FA999C", "text-halo-color": "#111418", "text-halo-width": 1.5 } });
      // Slow pulse so it catches the eye from afar.
      const t0 = performance.now();
      const pulse = () => {
        if (!map.getLayer("deep-glow")) return;
        const k = ((performance.now() - t0) % 2400) / 2400;
        map.setPaintProperty("deep-glow", "circle-radius", 14 + 22 * k);
        map.setPaintProperty("deep-glow", "circle-opacity", 0.35 * (1 - k));
        requestAnimationFrame(pulse);
      };
      pulse();
      readyRef.current = true;
    });

    map.on("mousemove", (e) => cursorStore.set([e.lngLat.lng, e.lngLat.lat]));

    map.on("mousemove", "startups", (e) => {
      const f = e.features?.[0];
      if (!f) return;
      map.getCanvas().style.cursor = "pointer";
      const id = f.properties.id as string;
      hoverStore.set(id);
      const s = latest.current.byId.get(id);
      if (s) {
        popup.setLngLat([s.lon, s.lat])
          .setHTML(`<b>${esc(s.name)}</b><span>${esc(s.hqCity ?? s.country)}${s.geoPrecision === "country" ? " (approx.)" : ""}</span><em>${s.valuationUsdB != null ? fmtUsdB(s.valuationUsdB) : "Valuation n/a"} · ${esc(s.latestRound ? `${s.latestRound.stage}${s.latestRound.amountText ? " " + s.latestRound.amountText : ""}` : "No round data")}</em>`)
          .addTo(map);
      }
    });
    map.on("mousemove", "signals", (e) => {
      if (map.queryRenderedFeatures(e.point, { layers: ["startups"] }).length) return; // company dot wins
      const f = e.features?.[0];
      const s = f && latest.current.sigById.get(f.properties.id);
      if (!s) return;
      map.getCanvas().style.cursor = "pointer";
      const cat = categoryOf(s.category);
      popup.setLngLat([s.lon!, s.lat!])
        .setHTML(`<b style="color:${cat.color}">${esc(s.type)}</b><span>${esc(s.title.length > 110 ? s.title.slice(0, 110) + "…" : s.title)}</span><em>${esc(s.date)}${s.amountText ? " · " + esc(s.amountText) : ""}${s.place ? " · " + esc(s.place) : ""}</em>`)
        .addTo(map);
    });
    map.on("mousemove", "deep", () => {
      map.getCanvas().style.cursor = "pointer";
      popup.setLngLat(CHALLENGER_DEEP).setHTML(`<b>Challenger Deep</b><span>10,935 m below sea level</span><em>Something rests down here…</em>`).addTo(map);
    });
    map.on("mouseleave", "deep", () => { map.getCanvas().style.cursor = ""; popup.remove(); });
    map.on("mousemove", "places", (e) => {
      if (map.queryRenderedFeatures(e.point, { layers: ["startups"] }).length) return;
      const f = e.features?.[0];
      const p = f && latest.current.places[f.properties.i as number];
      if (!p) return;
      map.getCanvas().style.cursor = "pointer";
      popup.setLngLat([p.lon, p.lat]).setHTML(placeHtml(p, false) + "<em>Click for details</em>").addTo(map);
    });
    map.on("mousemove", "links", (e) => {
      if (map.queryRenderedFeatures(e.point, { layers: ["startups", "places"] }).length) return;
      const f = e.features?.[0];
      if (!f) return;
      popup.setLngLat(e.lngLat).setHTML(`<b style="color:${f.properties.color}">${esc(f.properties.inv)}</b><span>also backs ${esc(f.properties.to)}</span><em>${f.properties.total} portfolio companies on the map</em>`).addTo(map);
    });
    map.on("mouseleave", "links", () => popup.remove());
    map.on("mouseleave", "places", () => { map.getCanvas().style.cursor = ""; popup.remove(); });
    map.on("mousemove", "regions-fill", (e) => {
      if (map.queryRenderedFeatures(e.point, { layers: ["startups", "places", "signals", "traction"] }).length) return;
      const f = e.features?.[0];
      const m = REGION_METRICS.find((x) => x.key === latest.current.world.region);
      if (!f || !m || m.key === "off") return;
      const v = f.properties[m.key], y = f.properties[`${m.key}Y`];
      popup.setLngLat(e.lngLat).setHTML(`<b>${esc(f.properties.name)}</b><span>${esc(m.label)}</span><em>${v == null || v === "null" ? "no data" : `${Number(v).toLocaleString("en-US")} ${esc(m.unit)} (${esc(String(y))})`}</em>`).addTo(map);
    });
    map.on("mouseleave", "regions-fill", () => popup.remove());
    const pinned = new maplibregl.Popup({ closeButton: true, closeOnClick: true, offset: 10, maxWidth: "320px", className: "app-popup" });
    map.on("mousemove", "traction", (e) => {
      if (map.queryRenderedFeatures(e.point, { layers: ["startups", "signals"] }).length) return;
      const f = e.features?.[0];
      if (!f) return;
      map.getCanvas().style.cursor = "pointer";
      const p = f.properties as { name: string; label: string; color: string };
      popup.setLngLat(e.lngLat).setHTML(`<b>${esc(p.name)}</b><span style="color:${p.color}">${esc(p.label)}</span><em>Click for the raw data</em>`).addTo(map);
    });
    map.on("mouseleave", "traction", () => { map.getCanvas().style.cursor = ""; popup.remove(); });
    map.on("mouseleave", "signals", () => { map.getCanvas().style.cursor = ""; popup.remove(); });
    map.on("mouseleave", "startups", () => {
      map.getCanvas().style.cursor = "";
      hoverStore.set(null);
      popup.remove();
    });
    const graveyard = new maplibregl.Popup({ closeButton: true, closeOnClick: true, offset: 14, maxWidth: "340px", className: "app-popup graveyard-popup" });
    map.on("click", (e) => {
      if (map.queryRenderedFeatures(e.point, { layers: ["deep"] }).length) {
        popup.remove();
        const rows = WRECKS.map((w, i) => `<li><i>${i + 1}</i><b>${esc(w.name)}</b><small>${esc(w.country)} · ${w.year}</small><u>$${w.peakUsdB}B</u><p>${esc(w.note)}</p></li>`).join("");
        graveyard.setLngLat(CHALLENGER_DEEP)
          .setHTML(`<b>☠ The Startup Graveyard</b><span>Challenger Deep, Mariana Trench · 20 of the largest startup bankruptcies by peak valuation (approx.)</span><ol>${rows}</ol>`)
          .addTo(map);
        return;
      }
      const hit = map.queryRenderedFeatures(e.point, { layers: ["startups"] })[0];
      if (hit) return latest.current.onSelect(hit.properties.id as string);
      const sig = map.getLayer("signals") && map.queryRenderedFeatures(e.point, { layers: ["signals"] })[0];
      if (sig) return latest.current.onSelectSignal(sig.properties.id as string);
      const pl = map.queryRenderedFeatures(e.point, { layers: ["places"] })[0];
      const place = pl && latest.current.places[pl.properties.i as number];
      if (place) { popup.remove(); pinned.setLngLat([place.lon, place.lat]).setHTML(placeHtml(place, true)).addTo(map); return; }
      const tr = map.getLayer("traction") && map.queryRenderedFeatures(e.point, { layers: ["traction"] })[0];
      if (tr) { popup.remove(); return latest.current.onSelectTraction?.(tr.properties.id as string, tr.properties.layer as string); }
      latest.current.onSelect(null);
      latest.current.onSelectSignal(null);
    });

    const toGraveyard = () => map.flyTo({ center: CHALLENGER_DEEP, zoom: 3.5, speed: 1.6 });
    window.addEventListener("fly-graveyard", toGraveyard);
    return () => { window.removeEventListener("fly-graveyard", toGraveyard); readyRef.current = false; map.remove(); };
  }, []);

  // Keep data in sync with filters.
  useEffect(() => {
    const map = mapRef.current;
    const apply = () => (map?.getSource("startups") as GeoJSONSource | undefined)?.setData(toGeoJSON(startups));
    if (readyRef.current) apply(); else map?.once("load", apply);
  }, [startups]);

  useEffect(() => {
    const map = mapRef.current;
    const apply = () => (map?.getSource("signals") as GeoJSONSource | undefined)?.setData(signalsGeoJSON(signals));
    if (readyRef.current) apply(); else map?.once("load", apply);
  }, [signals]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => {
      map.setFilter("signals-selected", ["==", ["get", "id"], selectedSignalId ?? ""]);
      const s = latest.current.sigById.get(selectedSignalId ?? "");
      if (s?.lat != null) map.flyTo({ center: [s.lon!, s.lat], zoom: Math.max(map.getZoom(), 6.5), speed: 1.4 });
    };
    if (readyRef.current) apply(); else map.once("load", apply);
  }, [selectedSignalId]);

  useEffect(() => {
    const map = mapRef.current;
    const apply = () => (map?.getSource("traction") as GeoJSONSource | undefined)?.setData(tracGeoJSON(traction));
    if (readyRef.current) apply(); else map?.once("load", apply);
  }, [traction]);

  useEffect(() => {
    const map = mapRef.current;
    const apply = () => (map?.getSource("links") as GeoJSONSource | undefined)?.setData(links ?? { type: "FeatureCollection", features: [] });
    if (readyRef.current) apply(); else map?.once("load", apply);
  }, [links]);

  useEffect(() => {
    const map = mapRef.current;
    const apply = () => (map?.getSource("places") as GeoJSONSource | undefined)?.setData(placesGeoJSON(places));
    if (readyRef.current) apply(); else map?.once("load", apply);
  }, [places]);

  // Light up the building footprint under each visible marker once zoomed to street level.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    let last = "";
    const set = (src: GeoJSONSource, feats: GeoJSON.Feature[], sig: string) => { if (sig !== last) { last = sig; src.setData({ type: "FeatureCollection", features: feats }); } };
    const update = () => {
      const src = map.getSource("place-bld") as GeoJSONSource | undefined;
      if (!src) return;
      if (map.getZoom() < 14 || !places.length) { set(src, [], ""); return; }
      const feats: GeoJSON.Feature[] = [];
      const seen = new Set<string>();
      for (const f of map.queryRenderedFeatures({ layers: ["places"] })) {
        const [lon, lat] = (f.geometry as GeoJSON.Point).coordinates;
        // Registry coordinates are often a few metres off the footprint: take the building under the marker, else the nearest one close by.
        const pt = map.project([lon, lat]);
        const r = Math.max(10, Math.min(40, (map.getZoom() - 13) * 10));
        const near = map.queryRenderedFeatures([[pt.x - r, pt.y - r], [pt.x + r, pt.y + r]], { layers: ["bld-probe"] });
        // Footprints can come merged into one multipolygon per tile: split and keep the single nearest polygon.
        const polys: number[][][][] = [];
        for (const f of near) {
          const g = f.geometry;
          if (g.type === "Polygon") polys.push(g.coordinates);
          else if (g.type === "MultiPolygon") polys.push(...g.coordinates);
        }
        const inside = (ring: number[][], x: number, y: number) => {
          let c = false;
          for (let a = 0, z = ring.length - 1; a < ring.length; z = a++) {
            const [xa, ya] = ring[a], [xz, yz] = ring[z];
            if ((ya > y) !== (yz > y) && x < ((xz - xa) * (y - ya)) / (yz - ya) + xa) c = !c;
          }
          return c;
        };
        const dist = (poly: number[][][]) => {
          if (inside(poly[0], lon, lat)) return -1;
          const ring = poly[0];
          const cx = ring.reduce((a, q) => a + q[0], 0) / ring.length, cy = ring.reduce((a, q) => a + q[1], 0) / ring.length;
          const c = map.project([cx, cy]);
          return Math.hypot(c.x - pt.x, c.y - pt.y);
        };
        const best = polys.map((q) => ({ q, d: dist(q) })).filter((x) => x.d <= r * 1.5).sort((x, y) => x.d - y.d)[0];
        const b = best && { geometry: { type: "Polygon", coordinates: best.q } as GeoJSON.Polygon, properties: (near[0]?.properties ?? {}) as Record<string, number> };
        if (!b) continue;
        const key = JSON.stringify((b.geometry as GeoJSON.Polygon).coordinates?.[0]?.[0]);
        if (seen.has(key)) continue;
        seen.add(key);
        feats.push({ type: "Feature", geometry: b.geometry, properties: { color: f.properties.color, h: 14 } });
      }
      set(src, feats, [...seen].sort().join("|"));
    };
    // The map rarely goes fully idle (animated layers), so re-check at most every 400 ms while it renders at street zoom.
    let lastRun = 0, t = 0;
    const tick = () => {
      if (map.getZoom() < 14 && !last) return;
      const now = performance.now();
      if (now - lastRun < 400) { clearTimeout(t); t = window.setTimeout(tick, 420); return; }
      lastRun = now; update();
    };
    map.on("render", tick);
    if (readyRef.current) tick();
    return () => { clearTimeout(t); map.off("render", tick); };
  }, [places]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => {
      (map.getSource("regions") as GeoJSONSource | undefined)?.setData(regions ?? { type: "FeatureCollection", features: [] });
      const on = !!regions && world.region !== "off" && regionStops.length === 5;
      for (const id of ["regions-fill", "regions-line"]) map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
      if (on) map.setPaintProperty("regions-fill", "fill-color", ["case", ["==", ["get", world.region], null], "#1C2127",
        ["step", ["get", world.region], REGION_RAMP[0], regionStops[0], REGION_RAMP[1], regionStops[1], REGION_RAMP[2], regionStops[2], REGION_RAMP[3], regionStops[3], REGION_RAMP[4], regionStops[4], REGION_RAMP[5]]]);
    };
    if (readyRef.current) apply(); else map.once("load", apply);
  }, [regions, world.region, regionStops.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps

  // Basemap, 3D, projection, infrastructure, grid.
  const prev3d = useRef(world.terrain || world.buildings);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => { try {
      const vis = (id: string, on: boolean) => map.getLayer(id) && map.setLayoutProperty(id, "visibility", on ? "visible" : "none");
      vis("hillshade", world.relief !== false);
      vis("buildings-3d", world.buildings);
      vis("power-lines", world.power);
      vis("telecom-lines", world.telecom);
      // Elevation is part of the dark map; it shows as 3D whenever the view is tilted.
      map.setTerrain(world.relief !== false ? { source: "dem", exaggeration: 1.4 } : null);
      map.setProjection({ type: world.globe ? "globe" : "mercator" });
      const is3d = world.terrain || world.buildings;
      if (is3d && !prev3d.current) map.easeTo({ pitch: 45, duration: 900 });
      if (!is3d && prev3d.current) map.easeTo({ pitch: 0, bearing: 0, duration: 700 });
      prev3d.current = is3d;
    } catch (e) { console.error("world apply", e); } };
    if (readyRef.current) apply(); else map.once("load", apply);
  }, [world.relief, world.terrain, world.buildings, world.globe, world.power, world.telecom]); // eslint-disable-line react-hooks/exhaustive-deps




  const highlightKey = highlightIds.join("|");
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => map.setFilter("startups-picked", ["in", ["get", "id"], ["literal", highlightIds]]);
    if (readyRef.current) apply(); else map.once("load", apply);
  }, [highlightKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Hover highlight (driven from both map and list).
  // Subscribes directly to the hover store, so hovering never re-renders React.
  useEffect(() => hoverStore.subscribe(() => {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;
    const id = hoverStore.get();
    if (prevHover.current) map.setFeatureState({ source: "startups", id: prevHover.current }, { hover: false });
    if (id) map.setFeatureState({ source: "startups", id }, { hover: true });
    prevHover.current = id;
  }), []);

  // Selection ring + fly-to.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => {
      const s = latest.current.byId.get(selectedId ?? "");
      (map.getSource("focus") as GeoJSONSource | undefined)?.setData(toGeoJSON(s ? [s] : []));
      if (s) map.flyTo({ center: [s.lon, s.lat], zoom: Math.max(map.getZoom(), 6), speed: 1.4 });
    };
    if (readyRef.current) apply(); else map.once("load", apply);
  }, [selectedId]);

  return (
    <>
      <div ref={container} className="map" />
    </>
  );
}
