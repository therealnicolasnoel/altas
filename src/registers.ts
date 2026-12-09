// National company registers of the actively covered countries: ID label and public company page.
const REGISTERS: Record<string, { label: string; url: (id: string) => string }> = {
  FI: { label: "Y-tunnus", url: (id) => `https://tietopalvelu.ytj.fi/yritys/${id}` },
  NO: { label: "Org.nr", url: (id) => `https://virksomhet.brreg.no/nb/oppslag/enheter/${id}` },
  SE: { label: "Org.nr", url: (id) => `https://www.allabolag.se/${id.replace("-", "")}` },
  DK: { label: "CVR", url: (id) => `https://datacvr.virk.dk/enhed/virksomhed/${id}` },
};
export const registerOf = (cc: string) => REGISTERS[cc] ?? null;

/** Round sources that are trade-register filings (share issues / capital changes). */
export const REGISTER_ROUND_SOURCES = new Set(["PRH trade register", "Brønnøysund register"]);
