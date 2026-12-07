# ATLAS — European Startup Intelligence

A Palantir-style (Blueprint dark theme) map of European startups. Live: https://therealnicolasnoel.github.io/altas/

- **Map**: MapLibre GL on a CARTO dark basemap; points coloured by **latest funding round**, sized by valuation.
- **Filters**: latest round, valuation band, country, search (`/`) across names, founders, tags and investors.
- **Data quality**: profiles missing fields are flagged *incomplete*; *sparse* profiles (≤3 of 9 key fields and no valuation) are hidden by default — toggle them in the left panel.
- **Profile**: properties (incl. sector/industry), latest round, extracted funding history with source sentences, lead investors, provenance; tabs reserved for **Signals** and **Memos**.

## Data pipeline

`npm run scrape` runs [`scripts/scrape.mjs`](scripts/scrape.mjs). All sources are free and need no API keys:

| Source | Module | What it adds |
| --- | --- | --- |
| Wikipedia *List of unicorn startup companies* | `scripts/sources/unicorns.mjs` | Unicorns, valuation, founders |
| Y Combinator directory ([yc-oss](https://github.com/yc-oss/api)) | `scripts/sources/yc.mjs` | Active YC companies with a European HQ, city, team size, batch |
| Wikidata "startup company" items | `scripts/sources/wikidata.mjs` | Smaller European startups |

Then:

1. Link records to Wikidata/Wikipedia (validated by country or website domain) and enrich HQ, website, founding year, headcount, industry.
2. Merge duplicates across sources (same domain, or same name + country).
3. Read full Wikipedia articles and extract funding rounds, amounts, dates, lead investors and valuations (`scripts/lib/rounds.mjs`). YC companies get their YC seed round as a floor.
4. Geocode: Wikidata coordinates → HQ city (built-in hubs, then Open-Meteo geocoder, cached in `scripts/data/geocache.json`) → city named in text → country capital (flagged).
5. Score completeness over 9 fields and drop records that are little more than a name.

Round extraction is heuristic: every extracted round keeps the sentence it came from (hover the source in the profile).

## Develop

```bash
npm install
npm run scrape
npm run dev
```

## Deploy (GitHub Pages)

`.github/workflows/deploy.yml` scrapes, builds and deploys on every push to `main`, and refreshes the data every Monday.

## Roadmap

- **Signals** — hiring velocity, funding news, web traffic, press.
- **Memos** — per-company investment memos.
- **Investors** — investor entities linked to companies (lead investors are already extracted per round).
