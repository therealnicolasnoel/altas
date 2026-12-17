/** Physical-world layers: dark terrain basemap, 3D, infrastructure, places (OpenStreetMap) and regional economics (Eurostat). */

export type RegionMetric = "off" | "gdp" | "rd" | "ht";

export interface Place { c: string; n: string | null; lat: number; lon: number; cc?: string; url?: string; op?: string; src?: string | null; mw?: string | null;
  iata?: string; product?: string; wd?: string; venue?: string; month?: string;
  nets?: number; ixs?: number; facs?: number; city?: string; mwN?: number; year?: number }

export interface World {
  relief?: boolean; // terrain relief + elevation (set from the ontology; default on)
  terrain: boolean; // tilted 3D view (the dark basemap always has terrain relief)
  buildings: boolean;
  globe: boolean;
  power: boolean; // OpenInfraMap power grid
  telecom: boolean; // OpenInfraMap telecom lines and submarine cables
  places: string[]; // enabled place categories
  region: RegionMetric;
  links: boolean; // investor network arcs from the selected company
}
export const DEFAULT_WORLD: World = {
  terrain: true, buildings: false, globe: true,
  power: false, telecom: false, places: [], region: "off", links: true,
};
const KEY = "world.view.v2"; // v2: tilted globe is the default
export const loadWorld = (): World => { try { return { ...DEFAULT_WORLD, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { return DEFAULT_WORLD; } };
export const saveWorld = (w: World) => localStorage.setItem(KEY, JSON.stringify(w));


export const PLACE_CATS: { key: string; label: string; color: string; group: string; help: string; src?: string }[] = [
  { key: "university", label: "Universities", color: "#4C90F0", group: "Talent & research", help: "Universities (OpenStreetMap). Where spinouts and talent come from." },
  { key: "research", label: "Research institutes", color: "#8ABBFF", group: "Talent & research", help: "Research institutes and research offices." },
  { key: "incubator", label: "Incubators & science parks", color: "#D1F26D", group: "Startup infrastructure", help: "Incubators, accelerators, innovation hubs, science and technology parks." },
  { key: "coworking", label: "Coworking spaces", color: "#72CA9B", group: "Startup infrastructure", help: "Coworking spaces: where very early teams sit." },
  { key: "event", label: "Tech events", color: "#FF66A1", group: "Startup infrastructure", help: "Major European tech conferences: venue and usual month." },
  { key: "dc", label: "Colocation data centres", color: "#FF9D4D", group: "Compute & connectivity", src: "peeringdb", help: "PeeringDB: carrier-neutral and operator data centres with operator name; size = networks connected there." },
  { key: "ix", label: "Internet exchanges", color: "#3FE0FF", group: "Compute & connectivity", src: "peeringdb", help: "PeeringDB: where networks interconnect (DE-CIX, AMS-IX, LINX…); size = member networks." },
  { key: "datacenter", label: "Data centres (OSM)", color: "#C87619", group: "Compute & connectivity", help: "Data centres mapped in OpenStreetMap (includes many without PeeringDB entries)." },
  { key: "cable", label: "Cable landing stations", color: "#E76A6E", group: "Compute & connectivity", help: "Where submarine telecom cables come ashore." },
  { key: "industry", label: "Battery, hydrogen & chip works", color: "#F0B726", group: "Industry & energy", help: "Factories named or tagged for batteries, hydrogen, electrolysers, semiconductors or solar." },
  { key: "plant", label: "Large power plants (100 MW+)", color: "#FFC940", group: "Industry & energy", src: "wri", help: "WRI Global Power Plant Database: plants of 100 MW or more by fuel, capacity, owner and year; size = capacity." },
  { key: "power", label: "Power plants (OSM)", color: "#FBD065", group: "Industry & energy", help: "Named power plants with their source (solar, wind, hydro, nuclear, gas…)." },
  { key: "port", label: "Ports", color: "#68C1EE", group: "Logistics", help: "Seaports and inland ports." },
  { key: "airport", label: "Airports", color: "#BDADFF", group: "Logistics", help: "Airports with an IATA code." },
  { key: "rail", label: "Main rail stations", color: "#9D3F9D", group: "Logistics", help: "Passenger rail stations with an international station code (UIC)." },
  { key: "webcam", label: "Public webcams", color: "#2EE6D6", group: "Live view", help: "Public webcams recorded in OpenStreetMap; opens the camera page or image." },
];
export const placeCat = (k: string) => PLACE_CATS.find((c) => c.key === k);
/** Ontology source of a place category (default OpenStreetMap). */
export const placeSource = (k: string) => placeCat(k)?.src ?? "osm";
// Fuel colours for large power plants.
export const FUEL_COLORS: Record<string, string> = { Nuclear: "#D1F26D", Wind: "#3FE0FF", Solar: "#FFC940", Hydro: "#4C90F0", Gas: "#FF9D4D", Coal: "#8F99A8", Oil: "#C87619", Biomass: "#72CA9B", Geothermal: "#FF66A1", Waste: "#A984E8" };

export const REGION_METRICS: { key: RegionMetric; label: string; unit: string; help: string }[] = [
  { key: "off", label: "Off", unit: "", help: "" },
  { key: "gdp", label: "GDP per inhabitant", unit: "PPS", help: "Eurostat nama_10r_2gdp, purchasing-power standard per inhabitant." },
  { key: "rd", label: "R&D spend", unit: "% of GDP", help: "Eurostat rd_e_gerdreg: gross domestic R&D expenditure, all sectors." },
  { key: "ht", label: "High-tech employment", unit: "% of jobs", help: "Eurostat htec_emp_reg2: employment in high-tech sectors." },
];
