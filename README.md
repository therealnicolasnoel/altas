# ATLAS — European Startup Intelligence

A Palantir-style (Blueprint dark theme) map of European startups. Live: https://therealnicolasnoel.github.io/altas/

- **Map**: MapLibre GL on a CARTO dark basemap; points coloured by **latest funding round**, sized by valuation.
- **Filters**: latest round, valuation band, country, search (`/`) across names, founders, tags and investors.
- **Data quality**: profiles missing fields are flagged *incomplete*; *sparse* profiles (≤3 of 9 key fields and no valuation) are hidden by default — toggle them in the left panel.
- **Profile**: properties (incl. sector/industry), latest round, extracted funding history with source sentences, lead investors, provenance; linked **Signals**; tab reserved for **Memos**.
- **Signals**: research commercialisation, pre-inception and early-traction signals drawn as rings on the map (toggle per type and period), plus a **Signals** feed with startup, funding and fund news.

## Fund views

Visitors are asked **which VC fund they represent** on arrival and get a view curated for that fund: a brief (thesis note, hand-picked companies with notes, their portfolio found in the data, the latest signals in their focus and the fund in the news), and the map opens with the fund's focus applied as filters, with picks ringed in gold. Each fund has a direct link, `?fund=<id>`, which skips the question.

Curate in **`#/admin`** (link in the status bar): create a view per fund, set its focus (rounds, valuation, countries, signals, keywords), aliases for matching, a thesis note and picks. Drafts are kept in your browser; **Publish to site** commits `public/data/funds.json` through the GitHub API with a fine-grained token (Contents: read & write on this repo), which triggers a redeploy. `funds.json` is public, so curations are readable by anyone who looks for the file.

## Data pipeline

`npm run scrape` runs [`scripts/scrape.mjs`](scripts/scrape.mjs). All sources are free and need no API keys:

| Source | Module | What it adds |
| --- | --- | --- |
| Wikipedia *List of unicorn startup companies* | `scripts/sources/unicorns.mjs` | Unicorns, valuation, founders |
| Y Combinator directory ([yc-oss](https://github.com/yc-oss/api)) | `scripts/sources/yc.mjs` | Active YC companies with a European HQ, city, team size, batch |
| Wikidata "startup company" items | `scripts/sources/wikidata.mjs` | Smaller European startups |
| CORDIS Horizon Europe (EIC Accelerator) | `scripts/sources/eic.mjs` | Deep-tech SMEs funded by the EIC, with exact address and grant |

Then:

1. Link records to Wikidata/Wikipedia (validated by country or website domain) and enrich HQ, website, founding year, headcount, industry.
2. Merge duplicates across sources (same domain, or same name + country).
3. Read full Wikipedia articles and extract funding rounds, amounts, dates, lead investors and valuations (`scripts/lib/rounds.mjs`). YC companies get their YC seed round as a floor.
4. Geocode: Wikidata coordinates → HQ city (built-in hubs, then Open-Meteo geocoder, cached in `scripts/data/geocache.json`) → city named in text → country capital (flagged).
5. Score completeness over 9 fields and drop records that are little more than a name.

Round extraction is heuristic: every extracted round keeps the sentence it came from (hover the source in the profile).

## Signals pipeline

`npm run signals` runs [`scripts/build-signals.mjs`](scripts/build-signals.mjs) after the startup scrape and writes `public/data/signals.json`:

| Category | Source | What it means |
| --- | --- | --- |
| Pre-inception | CORDIS: ERC Proof of Concept grants | Academic research being taken toward a product, often before a company exists |
| Research commercialisation | CORDIS: EIC Pathfinder / Transition | Lab-to-market deep-tech projects and their spin-out partners |
| Grant | CORDIS: EIC Accelerator | Non-dilutive grant (and EIC Fund equity) to a startup |
| Patent | EPO Linked Data (SPARQL) | European patent applications and grants by tracked startups |
| Public contract | TED (EU tenders) API | Public procurement contracts awarded to tracked startups |
| News | Sifted, EU-Startups, Tech.eu, TechCrunch, Google News | Startup, funding round and fund news (feed only, not on the map) |

Patents and contracts are matched on exact legal-name variants; grants on CORDIS organisation id, domain or name; news on case-sensitive company names in headlines. If a source is unreachable the previous signals for it are kept.

## Develop

```bash
npm install
npm run scrape
npm run signals
npm run dev
```

## Deploy (GitHub Pages)

`.github/workflows/deploy.yml` builds and deploys the committed dataset on every push to `main`; every Monday (or on manual dispatch) it re-scrapes startups and signals (about an hour, mostly the EPO patent queries), commits the refreshed data and redeploys. `SIGNALS_ONLY=cordis,news npm run signals` reruns only selected signal steps.

## Roadmap

- **Signals** — add hiring velocity and web traffic.
- **Memos** — per-company investment memos.
- **Investors** — investor entities linked to companies (lead investors are already extracted per round).
