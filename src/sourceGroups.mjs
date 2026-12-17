// Shared by scripts/slim-data.mjs and the app: which ontology data source a company source belongs to.
export const discoveryGroupOf = (name = "") =>
  /^CORDIS/.test(name) ? "cordis"
  : /register|YTJ|Enhetsregisteret|CVR|Bolagsverket|Brønnøysund/i.test(name) ? "registers"
  : /^AI research/.test(name) ? "web-research"
  : /Y Combinator/.test(name) ? "yc"
  : /Wikipedia/.test(name) ? "wikipedia"
  : /Wikidata/.test(name) ? "wikidata"
  : "curated";
