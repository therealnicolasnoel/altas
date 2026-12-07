// Source: Wikidata items that are instances of "startup company" (Q129238) in European countries.
import { europeanCountry } from "../lib/util.mjs";
import { sparql } from "../lib/wikidata.mjs";

const QUERY = `
SELECT ?c ?cLabel ?countryLabel WHERE {
  ?c wdt:P31/wdt:P279* wd:Q129238 ;
     wdt:P17 ?country .
  ?country wdt:P30 wd:Q46 .
  FILTER NOT EXISTS { ?c wdt:P576 ?dissolved }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en" }
}`;

export async function fromWikidataStartups() {
  const rows = await sparql(QUERY);
  const seen = new Set();
  const records = [];
  for (const r of rows) {
    const qid = r.c.value.split("/").pop();
    const name = r.cLabel?.value;
    const country = europeanCountry(r.countryLabel?.value);
    // Items without an English label come back as their QID: unusable as a company name.
    if (seen.has(qid) || !name || /^Q\d+$/.test(name) || !country) continue;
    seen.add(qid);
    records.push({
      name, country, qid,
      sources: [{ name: "Wikidata — startup company", url: `https://www.wikidata.org/wiki/${qid}` }],
    });
  }
  return { records };
}
