import { useEffect, useRef } from "react";
import * as maplibregl from "maplibre-gl";
import type { GeoJSONSource, Map as MLMap } from "maplibre-gl";
// Bundling rewrites MapLibre's internal worker path, so ship the worker as a static asset and point at it.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

maplibregl.setWorkerUrl(workerUrl);
import type { Signal, Startup } from "../types";
import { categoryOf } from "../signals";
import { roundColor } from "../buckets";
import { esc, fmtUsdB } from "../format";
import { COVERAGE_COLOR } from "../coverage";
import type { Investor } from "../investors";
import { CHALLENGER_DEEP, TRENCH_ARC, WRECKS } from "../graveyard";

interface Props {
  startups: Startup[];
  selectedId: string | null;
  hoverId: string | null;
  onSelect: (id: string | null) => void;
  onHover: (id: string | null) => void;
  onCursor: (c: [number, number]) => void;
  signals: Signal[]; // geolocated signals to draw
  selectedSignalId: string | null;
  onSelectSignal: (id: string | null) => void;
  highlightIds?: string[]; // curated picks: gold ring
  coveredIsos?: string[]; // countries highlighted as actively covered
  heat?: GeoJSON.FeatureCollection | null; // trend heatmap points (weight in properties.w)
  investors?: Investor[]; // tracked VC firms, drawn at their HQ
  onSelectInvestor?: (id: string) => void;
}

/** Investor HQs; firms sharing a city fan out on a small ring so each stays clickable. */
const investorsGeoJSON = (list: Investor[]): GeoJSON.FeatureCollection => {
  const byCity = new Map<string, Investor[]>();
  for (const i of list) if (i.lat != null && i.lon != null) byCity.set(i.hqCity, [...(byCity.get(i.hqCity) ?? []), i]);
  const features: GeoJSON.Feature[] = [];
  for (const group of byCity.values()) group.forEach((i, k) => {
    const n = group.length, r = n > 1 ? 0.05 + 0.012 * n : 0, a = (2 * Math.PI * k) / n;
    features.push({ type: "Feature", geometry: { type: "Point", coordinates: [i.lon! + (r * Math.cos(a)) / Math.cos((i.lat! * Math.PI) / 180), i.lat! + r * Math.sin(a)] },
      properties: { id: i.id, name: i.name } });
  });
  return { type: "FeatureCollection", features };
};

const STYLE = "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";
const FONT = ["Open Sans Regular"];

const toGeoJSON = (list: Startup[]): GeoJSON.FeatureCollection => ({
  type: "FeatureCollection",
  features: list.map((s) => ({
    type: "Feature",
    id: s.id,
    geometry: { type: "Point", coordinates: [s.lon, s.lat] },
    // Unknown valuations draw at the minimum size.
    properties: { id: s.id, name: s.name, v: s.valuationUsdB ?? 0.3, color: roundColor(s), approx: s.geoPrecision === "country" },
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

// Faint lat/lon graticule for the "ops console" feel.
const graticule = (): GeoJSON.FeatureCollection => {
  const f: GeoJSON.Feature[] = [];
  for (let lon = -30; lon <= 50; lon += 5) f.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [[lon, 30], [lon, 75]] } });
  for (let lat = 30; lat <= 75; lat += 5) f.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: [[-30, lat], [50, lat]] } });
  return { type: "FeatureCollection", features: f };
};

export default function MapView({ startups, selectedId, hoverId, onSelect, onHover, onCursor, signals, selectedSignalId, onSelectSignal, highlightIds = [], coveredIsos = [], heat = null, investors = [], onSelectInvestor }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const readyRef = useRef(false);
  const latest = useRef({ startups, onSelect, onHover, onCursor, signals, onSelectSignal, investors, onSelectInvestor });
  latest.current = { startups, onSelect, onHover, onCursor, signals, onSelectSignal, investors, onSelectInvestor };
  const prevHover = useRef<string | null>(null);

  useEffect(() => {
    const map = new maplibregl.Map({
      container: container.current!,
      style: STYLE,
      center: [10, 51],
      zoom: 3.5,
      minZoom: 1.5,
      maxZoom: 14,
      attributionControl: { compact: true },
      dragRotate: false,
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-right");

    const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 12, className: "app-popup" });

    map.on("load", () => {
      map.addSource("graticule", { type: "geojson", data: graticule() });
      map.addLayer({ id: "graticule", type: "line", source: "graticule", paint: { "line-color": "#2D72D2", "line-opacity": 0.08, "line-width": 1 } });

      // Country coverage: actively covered countries get a tinted fill and a bright border.
      map.addSource("countries", { type: "geojson", data: `${import.meta.env.BASE_URL}data/countries.geojson` });
      const none: maplibregl.FilterSpecification = ["in", ["get", "iso"], ["literal", []]];
      map.addLayer({ id: "coverage-fill", type: "fill", source: "countries", filter: none,
        paint: { "fill-color": COVERAGE_COLOR, "fill-opacity": ["interpolate", ["linear"], ["zoom"], 3, 0.1, 7, 0.05] } });
      map.addLayer({ id: "coverage-glow", type: "line", source: "countries", filter: none,
        paint: { "line-color": COVERAGE_COLOR, "line-width": 6, "line-opacity": 0.12, "line-blur": 4 } });
      map.addLayer({ id: "coverage-line", type: "line", source: "countries", filter: none,
        paint: { "line-color": COVERAGE_COLOR, "line-width": 1.2, "line-opacity": 0.85 } });

      // Trend heatmap: under signals and companies so dots stay readable and clickable.
      map.addSource("heat", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      map.addLayer({
        id: "heat", type: "heatmap", source: "heat", layout: { visibility: "none" },
        paint: {
          "heatmap-weight": ["get", "w"],
          "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 3, 1, 6, 1.6, 10, 2.5],
          "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 3, 16, 5, 26, 7, 40, 10, 60],
          "heatmap-opacity": 0.9,
          "heatmap-color": ["interpolate", ["linear"], ["heatmap-density"],
            0, "rgba(0,0,0,0)", 0.1, "rgba(45,114,210,0.35)", 0.3, "rgba(46,230,214,0.6)",
            0.55, "rgba(209,242,109,0.75)", 0.8, "rgba(255,201,64,0.85)", 1, "rgba(255,102,90,0.95)"],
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
          "circle-stroke-opacity": 0.85,
        },
      });
      map.addLayer({
        id: "signals-selected", type: "circle", source: "signals", filter: ["==", ["get", "id"], ""],
        paint: { "circle-color": "transparent", "circle-radius": ["interpolate", ["linear"], ["zoom"], 3, 7, 8, 11], "circle-stroke-color": "#FFFFFF", "circle-stroke-width": 1.5 },
      });

      map.addSource("startups", { type: "geojson", data: toGeoJSON(latest.current.startups), promoteId: "id" });
      // Zoom must be the outermost interpolate, so scale/offset are baked into each stop.
      const sized = (k = 1, add = 0): maplibregl.ExpressionSpecification => [
        "interpolate", ["linear"], ["zoom"],
        3, ["interpolate", ["linear"], ["sqrt", ["get", "v"]], 0.5, 2.5 * k + add, 1, 3.5 * k + add, 11, 16 * k + add],
        8, ["interpolate", ["linear"], ["sqrt", ["get", "v"]], 0.5, 5 * k + add, 1, 7 * k + add, 11, 30 * k + add],
      ];
      const radius = sized();
      map.addLayer({
        id: "startups-glow", type: "circle", source: "startups",
        paint: { "circle-color": ["get", "color"], "circle-radius": sized(2.2), "circle-opacity": 0.12, "circle-blur": 1 },
      });
      map.addLayer({
        id: "startups", type: "circle", source: "startups",
        paint: {
          "circle-color": ["get", "color"],
          "circle-radius": radius,
          "circle-opacity": ["case", ["boolean", ["feature-state", "hover"], false], 0.95, 0.7],
          "circle-stroke-color": ["case", ["boolean", ["feature-state", "hover"], false], "#FFFFFF", ["get", "color"]],
          "circle-stroke-width": ["case", ["boolean", ["feature-state", "hover"], false], 2, 1],
          "circle-stroke-opacity": 0.9,
        },
      });
      map.addLayer({
        id: "startups-picked", type: "circle", source: "startups", filter: ["in", ["get", "id"], ["literal", []]],
        paint: { "circle-color": "transparent", "circle-radius": sized(1, 4), "circle-stroke-color": "#FBB360", "circle-stroke-width": 2, "circle-stroke-opacity": 0.95 },
      });
      map.addLayer({
        id: "startups-selected", type: "circle", source: "startups", filter: ["==", ["get", "id"], ""],
        paint: { "circle-color": "transparent", "circle-radius": sized(1, 6), "circle-stroke-color": "#FFFFFF", "circle-stroke-width": 1.5, "circle-stroke-opacity": 0.9 },
      });
      map.addLayer({
        id: "startups-labels", type: "symbol", source: "startups", minzoom: 5,
        layout: { "text-field": ["get", "name"], "text-font": FONT, "text-size": 11, "text-offset": [0, 1.4], "text-anchor": "top", "text-optional": true },
        paint: { "text-color": "#C5CBD3", "text-halo-color": "#111418", "text-halo-width": 1.5 },
      });
      // Investor HQs: white squares-in-spirit (white dot, dark ring) above companies.
      map.addSource("investors", { type: "geojson", data: investorsGeoJSON(latest.current.investors) });
      map.addLayer({ id: "investors", type: "circle", source: "investors",
        paint: { "circle-color": "#F6F7F9", "circle-radius": ["interpolate", ["linear"], ["zoom"], 3, 3.5, 8, 6.5],
          "circle-stroke-color": "#2D72D2", "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 3, 1.5, 8, 2.5] } });
      map.addLayer({ id: "investors-labels", type: "symbol", source: "investors", minzoom: 6,
        layout: { "text-field": ["get", "name"], "text-font": FONT, "text-size": 11, "text-offset": [0, -1.3], "text-anchor": "bottom", "text-optional": true },
        paint: { "text-color": "#F6F7F9", "text-halo-color": "#111418", "text-halo-width": 1.5 } });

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

    map.on("mousemove", (e) => latest.current.onCursor([e.lngLat.lng, e.lngLat.lat]));
    map.on("mousemove", "startups", (e) => {
      const f = e.features?.[0];
      if (!f) return;
      map.getCanvas().style.cursor = "pointer";
      const id = f.properties.id as string;
      latest.current.onHover(id);
      const s = latest.current.startups.find((x) => x.id === id);
      if (s) {
        popup.setLngLat([s.lon, s.lat])
          .setHTML(`<b>${esc(s.name)}</b><span>${esc(s.hqCity ?? s.country)}${s.geoPrecision === "country" ? " (approx.)" : ""}</span><em>${s.valuationUsdB != null ? fmtUsdB(s.valuationUsdB) : "Valuation n/a"} · ${esc(s.latestRound ? `${s.latestRound.stage}${s.latestRound.amountText ? " " + s.latestRound.amountText : ""}` : "No round data")}</em>`)
          .addTo(map);
      }
    });
    map.on("mousemove", "signals", (e) => {
      if (map.queryRenderedFeatures(e.point, { layers: ["startups"] }).length) return; // company dot wins
      const f = e.features?.[0];
      const s = f && latest.current.signals.find((x) => x.id === f.properties.id);
      if (!s) return;
      map.getCanvas().style.cursor = "pointer";
      const cat = categoryOf(s.category);
      popup.setLngLat([s.lon!, s.lat!])
        .setHTML(`<b style="color:${cat.color}">${esc(s.type)}</b><span>${esc(s.title.length > 110 ? s.title.slice(0, 110) + "…" : s.title)}</span><em>${esc(s.date)}${s.amountText ? " · " + esc(s.amountText) : ""}${s.place ? " · " + esc(s.place) : ""}</em>`)
        .addTo(map);
    });
    map.on("mousemove", "investors", (e) => {
      const f = e.features?.[0];
      const inv = f && latest.current.investors.find((x) => x.id === f.properties.id);
      if (!inv) return;
      map.getCanvas().style.cursor = "pointer";
      const n = inv.portfolio.filter((c) => c.startupId).length;
      popup.setLngLat((f!.geometry as GeoJSON.Point).coordinates as [number, number])
        .setHTML(`<b>${esc(inv.name)}</b><span>Investor · ${esc(inv.hq)} · ${esc(inv.fundStatus)}</span><em>${inv.portfolio.length} portfolio companies · ${n} on the map</em>`)
        .addTo(map);
    });
    map.on("mouseleave", "investors", () => { map.getCanvas().style.cursor = ""; popup.remove(); });
    map.on("mousemove", "deep", () => {
      map.getCanvas().style.cursor = "pointer";
      popup.setLngLat(CHALLENGER_DEEP).setHTML(`<b>Challenger Deep</b><span>10,935 m below sea level</span><em>Something rests down here…</em>`).addTo(map);
    });
    map.on("mouseleave", "deep", () => { map.getCanvas().style.cursor = ""; popup.remove(); });
    map.on("mouseleave", "signals", () => { map.getCanvas().style.cursor = ""; popup.remove(); });
    map.on("mouseleave", "startups", () => {
      map.getCanvas().style.cursor = "";
      latest.current.onHover(null);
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
      const firm = map.getLayer("investors") && map.queryRenderedFeatures(e.point, { layers: ["investors"] })[0];
      if (firm) { popup.remove(); return latest.current.onSelectInvestor?.(firm.properties.id as string); }
      const hit = map.queryRenderedFeatures(e.point, { layers: ["startups"] })[0];
      if (hit) return latest.current.onSelect(hit.properties.id as string);
      const sig = map.getLayer("signals") && map.queryRenderedFeatures(e.point, { layers: ["signals"] })[0];
      if (sig) return latest.current.onSelectSignal(sig.properties.id as string);
      latest.current.onSelect(null);
      latest.current.onSelectSignal(null);
    });

    const toGraveyard = () => map.flyTo({ center: CHALLENGER_DEEP, zoom: 3.5, speed: 1.6 });
    window.addEventListener("fly-graveyard", toGraveyard);
    const toInvestor = (e: Event) => {
      const i = latest.current.investors.find((x) => x.id === (e as CustomEvent<string>).detail);
      if (i?.lat != null) map.flyTo({ center: [i.lon!, i.lat], zoom: 9, speed: 1.6 });
    };
    window.addEventListener("fly-investor", toInvestor);
    return () => { window.removeEventListener("fly-graveyard", toGraveyard); window.removeEventListener("fly-investor", toInvestor); readyRef.current = false; map.remove(); };
  }, []);

  // Keep data in sync with filters.
  useEffect(() => {
    const map = mapRef.current;
    const apply = () => (map?.getSource("startups") as GeoJSONSource | undefined)?.setData(toGeoJSON(startups));
    if (readyRef.current) apply(); else map?.once("load", apply);
  }, [startups]);

  useEffect(() => {
    const map = mapRef.current;
    const apply = () => (map?.getSource("investors") as GeoJSONSource | undefined)?.setData(investorsGeoJSON(investors));
    if (readyRef.current) apply(); else map?.once("load", apply);
  }, [investors]);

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
      const s = latest.current.signals.find((x) => x.id === selectedSignalId);
      if (s?.lat != null) map.flyTo({ center: [s.lon!, s.lat], zoom: Math.max(map.getZoom(), 6.5), speed: 1.4 });
    };
    if (readyRef.current) apply(); else map.once("load", apply);
  }, [selectedSignalId]);

  // Heatmap data; zoom to it when it is switched on.
  const heatOn = heat != null;
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => { try {
      (map.getSource("heat") as GeoJSONSource | undefined)?.setData(heat ?? { type: "FeatureCollection", features: [] });
      map.setLayoutProperty("heat", "visibility", heat ? "visible" : "none");
      // With a heatmap on, companies and signals step back so the trend reads first.
      map.setPaintProperty("startups", "circle-opacity", ["case", ["boolean", ["feature-state", "hover"], false], 0.95, heat ? 0.35 : 0.7]);
      map.setPaintProperty("startups", "circle-stroke-opacity", heat ? 0.4 : 0.9);
      map.setPaintProperty("startups-glow", "circle-opacity", heat ? 0 : 0.12);
      map.setPaintProperty("signals", "circle-stroke-opacity", heat ? 0.25 : 0.85);
      map.setPaintProperty("signals", "circle-opacity", heat ? 0.2 : 0.6);
    } catch (e) { console.error("heat apply", e); } };
    if (readyRef.current) apply(); else map.once("load", apply);
  }, [heat]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !heat?.features.length) return;
    const b = new maplibregl.LngLatBounds();
    for (const f of heat.features) b.extend((f.geometry as GeoJSON.Point).coordinates as [number, number]);
    const fit = () => map.fitBounds(b, { padding: 60, maxZoom: 6.5, duration: 900 });
    if (readyRef.current) fit(); else map.once("load", fit);
  }, [heatOn]); // eslint-disable-line react-hooks/exhaustive-deps

  const coveredKey = coveredIsos.join("|");
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => {
      const f: maplibregl.FilterSpecification = ["in", ["get", "iso"], ["literal", coveredIsos]];
      for (const id of ["coverage-fill", "coverage-glow", "coverage-line"]) map.setFilter(id, f);
    };
    if (readyRef.current) apply(); else map.once("load", apply);
  }, [coveredKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const highlightKey = highlightIds.join("|");
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => map.setFilter("startups-picked", ["in", ["get", "id"], ["literal", highlightIds]]);
    if (readyRef.current) apply(); else map.once("load", apply);
  }, [highlightKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Hover highlight (driven from both map and list).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !readyRef.current) return;
    if (prevHover.current) map.setFeatureState({ source: "startups", id: prevHover.current }, { hover: false });
    if (hoverId) map.setFeatureState({ source: "startups", id: hoverId }, { hover: true });
    prevHover.current = hoverId;
  }, [hoverId]);

  // Selection ring + fly-to.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => {
      map.setFilter("startups-selected", ["==", ["get", "id"], selectedId ?? ""]);
      const s = latest.current.startups.find((x) => x.id === selectedId);
      if (s) map.flyTo({ center: [s.lon, s.lat], zoom: Math.max(map.getZoom(), 6), speed: 1.4 });
    };
    if (readyRef.current) apply(); else map.once("load", apply);
  }, [selectedId]);

  return <div ref={container} className="map" />;
}
