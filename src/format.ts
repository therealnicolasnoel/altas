export const fmtUsdB = (v: number | null) =>
  v == null ? "—" : v >= 1 ? `$${v.toFixed(v >= 10 ? 0 : 1)}B` : `$${Math.round(v * 1000)}M`;
export const fmtNum = (v: number | null) => (v == null ? "—" : v.toLocaleString("en-US"));
export const flag = (iso: string) =>
  iso.toUpperCase().replace(/./g, (c) => String.fromCodePoint(127397 + c.charCodeAt(0))) + (iso ? "\u2005" : ""); // flags draw wider than they measure
export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export const fmtCoord = (lat: number, lon: number) =>
  `${Math.abs(lat).toFixed(4)}°${lat >= 0 ? "N" : "S"}  ${Math.abs(lon).toFixed(4)}°${lon >= 0 ? "E" : "W"}`;
