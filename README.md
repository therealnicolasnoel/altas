# ATLAS — European Startup Intelligence

A Palantir-style (Blueprint dark theme) map of Europe's top startups.

- **Map**: MapLibre GL on a CARTO dark basemap; points coloured by sector, sized by valuation.
- **Object explorer**: search (`/`), sector and country facets, sortable list.
- **Inspector**: properties, provenance, and tabs reserved for **Signals**, **Memos** and **Investors**.

## Data pipeline

`npm run scrape` runs [`scripts/scrape.mjs`](scripts/scrape.mjs):

1. Scrapes Wikipedia's *List of unicorn startup companies* (current unicorns).
2. Keeps companies whose primary country is European.
3. Resolves each article to Wikidata and pulls HQ city + coordinates, website, founding year, headcount.
4. Falls back to the country capital (flagged `geoPrecision: "country"`) when no HQ is known.
5. Writes `public/data/startups.json`.

Every company object already carries empty `signals`, `memos` and `investors` arrays (see `src/types.ts`), so new pipelines can fill them without schema changes.

## Develop

```bash
npm install
npm run scrape
npm run dev
```

## Deploy (GitHub Pages)

1. Push to a GitHub repo on `main`.
2. In **Settings → Pages**, set *Source* to **GitHub Actions**.
3. `.github/workflows/deploy.yml` scrapes, builds and deploys on every push, and refreshes the data every Monday.

## Roadmap

- **Signals** — hiring velocity, funding news, web traffic, press.
- **Memos** — per-company investment memos.
- **Investors** — cap-table/investor nodes linked to companies and plotted as a second map layer.
