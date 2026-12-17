import type { Map as MLMap } from "maplibre-gl";

/** Pictograms for physical-world categories, drawn on canvas as SDF icons (tinted with icon-color). */
const S = 48; // px, drawn at 2x for crispness
type Draw = (c: CanvasRenderingContext2D) => void;
const line = (c: CanvasRenderingContext2D, pts: number[][], close = false) => {
  c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); if (close) c.closePath();
};
const DRAW: Record<string, Draw> = {
  // Server rack: three stacked units with status LEDs.
  dc: (c) => { for (let i = 0; i < 3; i++) { c.strokeRect(11, 9 + i * 10.5, 26, 8.5); c.fillRect(14, 12 + i * 10.5, 3, 3); } },
  datacenter: (c) => DRAW.dc(c),
  // Exchange: hub with six spokes.
  ix: (c) => { for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; line(c, [[24, 24], [24 + 14 * Math.cos(a), 24 + 14 * Math.sin(a)]]); c.stroke();
    c.beginPath(); c.arc(24 + 14 * Math.cos(a), 24 + 14 * Math.sin(a), 3, 0, 7); c.fill(); } c.beginPath(); c.arc(24, 24, 5, 0, 7); c.fill(); },
  // Lightning bolt.
  plant: (c) => { line(c, [[27, 6], [13, 27], [23, 27], [20, 42], [35, 19], [25, 19], [27, 6]], true); c.fill(); },
  power: (c) => DRAW.plant(c),
  // Classical building (pediment + columns).
  university: (c) => { line(c, [[8, 18], [24, 8], [40, 18]], true); c.fill(); for (const x of [12, 20, 28, 36]) c.fillRect(x - 1.5, 21, 3, 14); c.fillRect(8, 37, 32, 3); },
  // Flask.
  research: (c) => { line(c, [[19, 8], [19, 20], [10, 38], [38, 38], [29, 20], [29, 8]]); c.stroke(); line(c, [[16, 8], [32, 8]]); c.stroke(); line(c, [[14, 31], [34, 31], [38, 38], [10, 38]], true); c.fill(); },
  // Rocket.
  incubator: (c) => { line(c, [[24, 6], [31, 18], [31, 32], [17, 32], [17, 18]], true); c.fill(); line(c, [[17, 26], [10, 36], [17, 33]], true); c.fill(); line(c, [[31, 26], [38, 36], [31, 33]], true); c.fill(); line(c, [[21, 35], [24, 42], [27, 35]], true); c.fill(); },
  // Desk with laptop.
  coworking: (c) => { c.strokeRect(14, 12, 20, 14); c.fillRect(9, 29, 30, 3); c.fillRect(12, 32, 3, 9); c.fillRect(33, 32, 3, 9); },
  // Star burst.
  event: (c) => { const p: number[][] = []; for (let i = 0; i < 10; i++) { const r = i % 2 ? 7 : 16, a = -Math.PI / 2 + (i * Math.PI) / 5; p.push([24 + r * Math.cos(a), 24 + r * Math.sin(a)]); } line(c, p, true); c.fill(); },
  // Wave over a line (cable landing).
  cable: (c) => { c.beginPath(); c.moveTo(6, 22); for (let x = 6; x <= 42; x++) c.lineTo(x, 22 + 5 * Math.sin((x - 6) / 4)); c.stroke(); c.fillRect(22, 26, 4, 14); c.beginPath(); c.arc(24, 40, 4, 0, 7); c.fill(); },
  // Factory with chimney.
  industry: (c) => { line(c, [[6, 40], [6, 22], [16, 28], [16, 22], [26, 28], [26, 22], [34, 28], [34, 8], [40, 8], [40, 40]], true); c.fill(); },
  // Anchor.
  port: (c) => { c.beginPath(); c.arc(24, 11, 4, 0, 7); c.stroke(); c.fillRect(22.5, 15, 3, 24); c.fillRect(15, 19, 18, 3); c.beginPath(); c.arc(24, 28, 13, 0.2, Math.PI - 0.2); c.stroke(); },
  // Plane.
  airport: (c) => { line(c, [[24, 5], [27, 18], [42, 26], [42, 30], [27, 26], [26, 37], [31, 41], [31, 43], [24, 41], [17, 43], [17, 41], [22, 37], [21, 26], [6, 30], [6, 26], [21, 18]], true); c.fill(); },
  // Train front.
  rail: (c) => { c.beginPath(); c.roundRect(12, 6, 24, 28, 6); c.stroke(); c.fillRect(15, 11, 18, 9); c.beginPath(); c.arc(18, 27, 2.5, 0, 7); c.arc(30, 27, 2.5, 0, 7); c.fill(); line(c, [[16, 36], [11, 43]]); c.stroke(); line(c, [[32, 36], [37, 43]]); c.stroke(); },
  // Camera.
  webcam: (c) => { c.beginPath(); c.roundRect(6, 14, 28, 20, 4); c.fill(); line(c, [[34, 20], [42, 15], [42, 33], [34, 28]], true); c.fill(); },
};

export const placeIconId = (cat: string) => `pi-${DRAW[cat] ? cat : "dot"}`;

export function addPlaceIcons(map: MLMap) {
  const make = (draw: Draw) => {
    const cv = document.createElement("canvas"); cv.width = cv.height = S;
    const c = cv.getContext("2d")!;
    c.fillStyle = c.strokeStyle = "#fff"; c.lineWidth = 3; c.lineJoin = c.lineCap = "round";
    draw(c);
    return c.getImageData(0, 0, S, S);
  };
  for (const [k, d] of Object.entries(DRAW)) if (!map.hasImage(`pi-${k}`)) map.addImage(`pi-${k}`, make(d), { pixelRatio: 2, sdf: true });
  if (!map.hasImage("pi-dot")) map.addImage("pi-dot", make((c) => { c.beginPath(); c.arc(24, 24, 9, 0, 7); c.fill(); }), { pixelRatio: 2, sdf: true });
}
