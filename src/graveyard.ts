// Easter egg: the Mariana Trench, final resting place of the biggest startup bankruptcies.
// Peak valuations are approximate (last private round or peak market cap), in USD billions.

export interface Wreck { name: string; year: number; peakUsdB: number; country: string; note: string }

/** Challenger Deep, the deepest known point of the trench (~10,935 m). */
export const CHALLENGER_DEEP: [number, number] = [142.2, 11.35];

/** Rough trace of the trench's arc, east of the Mariana Islands and curving west south of Guam. */
export const TRENCH_ARC: [number, number][] = [
  [143.0, 24.5], [144.3, 21.5], [146.0, 18.5], [147.3, 15.5], [147.0, 13.2],
  [145.6, 11.9], [144.0, 11.4], [142.2, 11.35], [140.3, 11.0], [138.6, 10.2],
];

export const WRECKS: Wreck[] = [
  { name: "WeWork", year: 2023, peakUsdB: 47, country: "US", note: "Chapter 11 after a failed IPO and SPAC listing" },
  { name: "FTX", year: 2022, peakUsdB: 32, country: "BS", note: "Crypto exchange; collapsed within days, fraud convictions" },
  { name: "Nikola", year: 2025, peakUsdB: 30, country: "US", note: "Hydrogen trucks; peak market cap after SPAC" },
  { name: "Arrival", year: 2024, peakUsdB: 13, country: "GB", note: "Electric vans; SPAC peak, UK administration" },
  { name: "Northvolt", year: 2025, peakUsdB: 12, country: "SE", note: "Battery maker; Chapter 11 then Swedish bankruptcy" },
  { name: "Fisker", year: 2024, peakUsdB: 8, country: "US", note: "EV maker; Chapter 11" },
  { name: "Vice Media", year: 2023, peakUsdB: 5.7, country: "US", note: "Digital media; Chapter 11, sold to lenders" },
  { name: "Lordstown Motors", year: 2023, peakUsdB: 5, country: "US", note: "Electric pickups; Chapter 11" },
  { name: "Babylon Health", year: 2023, peakUsdB: 4.2, country: "GB", note: "Digital health; administration after SPAC" },
  { name: "Katerra", year: 2021, peakUsdB: 4, country: "US", note: "Construction tech; Chapter 11" },
  { name: "Lilium", year: 2024, peakUsdB: 3.3, country: "DE", note: "Electric air taxis; insolvency (twice)" },
  { name: "Celsius Network", year: 2022, peakUsdB: 3.25, country: "US", note: "Crypto lender; Chapter 11" },
  { name: "Voyager Digital", year: 2022, peakUsdB: 3, country: "US", note: "Crypto broker; Chapter 11" },
  { name: "BlockFi", year: 2022, peakUsdB: 3, country: "US", note: "Crypto lender; Chapter 11 after FTX" },
  { name: "Bird", year: 2023, peakUsdB: 2.5, country: "US", note: "E-scooters; Chapter 11" },
  { name: "Better Place", year: 2013, peakUsdB: 2.25, country: "IL", note: "EV battery swapping; liquidation" },
  { name: "Proterra", year: 2023, peakUsdB: 1.6, country: "US", note: "Electric buses; Chapter 11 after SPAC" },
  { name: "Builder.ai", year: 2025, peakUsdB: 1.5, country: "GB", note: "AI app builder; insolvency" },
  { name: "Electric Last Mile", year: 2022, peakUsdB: 1.4, country: "US", note: "Electric vans; Chapter 7 after SPAC" },
  { name: "Solyndra", year: 2011, peakUsdB: 1.2, country: "US", note: "Solar panels; Chapter 11 (capital raised)" },
];
