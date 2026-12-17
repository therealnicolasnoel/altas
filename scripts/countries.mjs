// One scraper per European country. Every country runs the shared pipeline (scripts/scrape.mjs):
//   unicorn list · Y Combinator · Wikidata startups · EIC Accelerator · Horizon Europe SMEs (CORDIS)
// filtered to that country. Countries with a national business register adapter also run a
// dedicated scraper afterwards that replaces the generic CORDIS candidates with register-checked ones.
//
// Adding depth for a country = add a `dedicated` script (see scripts/finland, scripts/nordics).
import { EUROPE } from "./lib/util.mjs";

const DEDICATED = {
  FI: { script: "scripts/finland/build.mjs", args: [], register: "PRH (Finnish trade register)" },
  NO: { script: "scripts/nordics/build.mjs", args: ["NO"], register: "Brønnøysund register" },
  SE: { script: "scripts/nordics/build.mjs", args: ["SE"], register: "Bolagsverket" },
  DK: { script: "scripts/nordics/build.mjs", args: ["DK"], register: "CVR (needs CVR_USER / CVR_PASSWORD)" },
};

export const COUNTRIES = Object.entries(EUROPE)
  .map(([name, [iso, lat, lon]]) => ({ iso, name, capital: [lat, lon], dedicated: DEDICATED[iso] ?? null }))
  .sort((a, b) => a.name.localeCompare(b.name));

export const byIso = new Map(COUNTRIES.map((c) => [c.iso, c]));

/** Parse CLI country args ("FR DE" / "all" / none) into ISO codes. */
export function pickCountries(args) {
  const codes = args.filter((a) => !a.startsWith("-")).map((a) => a.toUpperCase());
  if (!codes.length || codes.includes("ALL")) return COUNTRIES.map((c) => c.iso);
  const bad = codes.filter((c) => !byIso.has(c));
  if (bad.length) throw new Error(`Unknown country code(s): ${bad.join(", ")}. Known: ${COUNTRIES.map((c) => c.iso).join(" ")}`);
  return codes;
}
