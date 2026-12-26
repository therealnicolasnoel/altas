// Shared by scripts/slim-data.mjs and the app: which ontology data source a company source belongs to.
export const discoveryGroupOf = (name = "") =>
  /^CORDIS/.test(name) ? "cordis"
  : /MESR|Startup Portugal|innovative-startup register|StartupHouse|GovTech/.test(name) ? "startup-lists"
  : /Innovate UK/.test(name) ? "innovate-uk"
  : /^ROR/.test(name) ? "ror"
  : /^Portfolio page: |^Company website$/.test(name) ? "investors"
  : /HTGF/.test(name) ? "htgf"
  : /register|YTJ|Enhetsregisteret|CVR|Bolagsverket|Brønnøysund/i.test(name) ? "registers"
  : /^AI research/.test(name) ? "web-research"
  : /Y Combinator/.test(name) ? "yc"
  : /Wikipedia/.test(name) ? "wikipedia"
  : /Wikidata/.test(name) ? "wikidata"
  : "curated";
