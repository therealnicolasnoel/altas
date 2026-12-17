/** Physical-world layers: basemaps, 3D, infrastructure, places (OpenStreetMap) and regional economics (Eurostat). */

export type Basemap = "dark" | "satellite" | "night";
export type RegionMetric = "off" | "gdp" | "rd" | "ht";

export interface Place { c: string; n: string | null; lat: number; lon: number; cc?: string; url?: string; op?: string; src?: string | null; mw?: string | null;
  iata?: string; product?: string; wd?: string; venue?: string; month?: string }

export interface World {
  basemap: Basemap;
  satYear: number; // 2016–2025 (Sentinel-2 cloudless)
  terrain: boolean;
  buildings: boolean;
  globe: boolean;
  grid: boolean;
  minimap: boolean;
  power: boolean; // OpenInfraMap power grid
  telecom: boolean; // OpenInfraMap telecom lines and submarine cables
  places: string[]; // enabled place categories
  region: RegionMetric;
}
export const DEFAULT_WORLD: World = {
  basemap: "dark", satYear: 2024, terrain: false, buildings: false, globe: false, grid: true, minimap: false,
  power: false, telecom: false, places: [], region: "off",
};
const KEY = "world.view";
export const loadWorld = (): World => { try { return { ...DEFAULT_WORLD, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { return DEFAULT_WORLD; } };
export const saveWorld = (w: World) => localStorage.setItem(KEY, JSON.stringify(w));

export const SAT_YEARS = [2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025];
export const satTiles = (y: number) =>
  `https://tiles.maps.eox.at/wmts/1.0.0/${y === 2016 ? "s2cloudless" : `s2cloudless-${y}`}_3857/default/g/{z}/{y}/{x}.jpg`;
export const NIGHT_TILES = "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png";

export const PLACE_CATS: { key: string; label: string; color: string; group: string; help: string }[] = [
  { key: "university", label: "Universities", color: "#4C90F0", group: "Talent & research", help: "Universities (OpenStreetMap). Where spinouts and talent come from." },
  { key: "research", label: "Research institutes", color: "#8ABBFF", group: "Talent & research", help: "Research institutes and research offices." },
  { key: "incubator", label: "Incubators & science parks", color: "#D1F26D", group: "Startup infrastructure", help: "Incubators, accelerators, innovation hubs, science and technology parks." },
  { key: "coworking", label: "Coworking spaces", color: "#72CA9B", group: "Startup infrastructure", help: "Coworking spaces: where very early teams sit." },
  { key: "event", label: "Tech events", color: "#FF66A1", group: "Startup infrastructure", help: "Major European tech conferences: venue and usual month." },
  { key: "datacenter", label: "Data centres", color: "#C87619", group: "Compute & connectivity", help: "Data centres: AI and cloud capacity." },
  { key: "cable", label: "Cable landing stations", color: "#E76A6E", group: "Compute & connectivity", help: "Where submarine telecom cables come ashore." },
  { key: "industry", label: "Battery, hydrogen & chip works", color: "#F0B726", group: "Industry & energy", help: "Factories named or tagged for batteries, hydrogen, electrolysers, semiconductors or solar." },
  { key: "power", label: "Power plants", color: "#FBD065", group: "Industry & energy", help: "Named power plants with their source (solar, wind, hydro, nuclear, gas…)." },
  { key: "port", label: "Ports", color: "#68C1EE", group: "Logistics", help: "Seaports and inland ports." },
  { key: "airport", label: "Airports", color: "#ABB3BF", group: "Logistics", help: "Airports with an IATA code." },
  { key: "rail", label: "Main rail stations", color: "#9D3F9D", group: "Logistics", help: "Passenger rail stations with an international station code (UIC)." },
  { key: "webcam", label: "Public webcams", color: "#2EE6D6", group: "Live view", help: "Public webcams recorded in OpenStreetMap; opens the camera page or image." },
];
export const placeCat = (k: string) => PLACE_CATS.find((c) => c.key === k);

export const REGION_METRICS: { key: RegionMetric; label: string; unit: string; help: string }[] = [
  { key: "off", label: "Off", unit: "", help: "" },
  { key: "gdp", label: "GDP per inhabitant", unit: "PPS", help: "Eurostat nama_10r_2gdp, purchasing-power standard per inhabitant." },
  { key: "rd", label: "R&D spend", unit: "% of GDP", help: "Eurostat rd_e_gerdreg: gross domestic R&D expenditure, all sectors." },
  { key: "ht", label: "High-tech employment", unit: "% of jobs", help: "Eurostat htec_emp_reg2: employment in high-tech sectors." },
];
