# European Startup Map

A dark-themed (Blueprint) map of European startups. Live: https://therealnicolasnoel.github.io/altas/

- **Map**: MapLibre GL on a CARTO dark basemap; points coloured by **latest funding round**, sized by valuation.
- **Filters**: latest round, valuation band, country, search (`/`) across names, founders, tags and investors.
- **Data quality**: profiles missing fields are flagged *incomplete*; *sparse* profiles (≤3 of 9 key fields and no valuation) are hidden by default — toggle them in the left panel.
- **Profile**: properties (incl. sector/industry), latest round, extracted funding history with source sentences, lead investors, provenance; linked **Signals**; tab reserved for **Memos**.
- **Signals**: research commercialisation, pre-inception and early-traction signals drawn as rings on the map (toggle per type and period), plus a **Signals** feed with startup, funding and fund news.

## Fund views

Visitors are asked **which VC fund they represent** on arrival and get a view curated for that fund: a brief (thesis note, hand-picked companies with notes, their portfolio found in the data, the latest signals in their focus and the fund in the news), and the map opens with the fund's focus applied as filters, with picks ringed in gold. Each fund has a direct link, `?fund=<id>`, which skips the question.

## Curation (edited in the repo)

The public site has no admin: curation is plain JSON and Markdown in the repo, applied on top of the scraped data. A locally hosted admin connected to the repo is planned.

| File | What it holds |
| --- | --- |
| `public/data/funds.json` | Fund views: focus, aliases, thesis note, curated companies with notes |
| `public/data/overrides.json` | Company corrections, added companies, hidden / reviewed flags (survives re-scrapes) |
| `public/data/coverage.json` | Countries **actively covered** vs **scraped**, with a public note and start date |
| `content/memos/<slug>.md` | Memos |

Memos are plain Markdown with a front-matter block (`title`, `date`, `author`, `companies`, `funds`) and can also be written in any editor and pushed; `npm run memos` (run automatically before `dev` and `build`) bundles them into `public/data/memos.json`. Files starting with `_` are ignored.

Everything published is public (repo and site), including notes addressed to a specific fund.

## Investors

The **Investors** tab holds 50 VC firms most active in the Nordics (14 Finland, 15 Sweden, 8 other Nordics, 13 pan-European), from the *Top 50 European VCs – Nordic focus (Dec 2026)* shortlist plus AI research of each firm's own site and deal press. Each firm has its fund status, current fund, stage and ticket, a "what they look for" deep-dive, its partners with the companies each one leads or sits on the board of (only where a source says so), and its full reported portfolio.

- **Network** (toggle at the top of the tab): a force graph of the selected firm, its partners and portfolio, and the tracked firms that co-invest in the same companies; or all firms linked through shared companies. Scroll to zoom, drag to pan, click a node to open it.
- **Scouted startups** (network option): companies linked from memos join the graph, with solid links to firms that already back them and dashed links to firms whose thesis covers their sector and to same-sector portfolio companies.
- **Show portfolio on map** filters the map and list to the firm's companies that have a profile; profiles list their tracked investors and the partner on the deal.
- Data: `scripts/data/investors/firms.json` (edit by hand) → `npm run investors` ([`scripts/build-investors.mjs`](scripts/build-investors.mjs)) → `public/data/investors.json`. Portfolio companies are matched to profiles by website domain, then name; companies whose funding rounds name a firm are added as "round data".
- Partner links come mostly from firms' team pages (Northzone, Index, Accel, Earlybird, Tesi, Industrifonden, Inventure publish them); many firms publish none, so those lists stay empty rather than guessed. Each firm's caveats note what could not be verified.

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

## Trend heatmap

The **Trend heatmap** section at the top of the left panel draws a heatmap over every **actively covered** country. Finland, Norway, Sweden and Denmark are active; marking another country active in `coverage.json` adds it automatically. Each lens ([`src/heatmap.ts`](src/heatmap.ts)) turns a company into a weight:

| Lens | Weight | Trend readout |
| --- | --- | --- |
| Startup density | 1 per company | — |
| Funding momentum | Rounds and registered share issues in the last 24 months, scaled up by round size | Last 12 months vs the 12 before, overall and per city |
| New companies | Founded in the last 4 years | Last 2 years vs the 2 before |
| IP & EU research | Patents, EU research and EIC grants linked to the company (3 years) | — |
| Deep tech, Software & AI, Gaming, Health, Climate & energy | Sector match on industry / tags / description | The sector's share of companies founded in the last 4 years vs older ones |

The panel lists the cities that concentrate each trend. Companies located only to country level are left out, so they don't create a fake hotspot on the capital. Register candidates can be included or excluded. To add a lens, add an entry to `TREND_LENSES`.

## Finland scraper (actively covered)

`npm run finland` runs [`scripts/finland/build.mjs`](scripts/finland/build.mjs) after the main scrape and adds every Finnish startup it can find to `startups.json`:

| Source | What it adds |
| --- | --- |
| [PRH open data](https://avoindata.prh.fi/) bulk register (CC BY 4.0) | Backbone: every active Oy/Oyj, with business ID (Y-tunnus), legal name, address, website, business line and registration date |
| AI research ([`scripts/data/finland/research.json`](scripts/data/finland/research.json)) | About 1,000 companies compiled by web research. Sources: funding trackers (tech.eu, Dealroom, FVCA), VC portfolios, VTT and university spinout lists, and sector directories (Neogames, Healthtech Finland, Helsinki Fintech, Education Finland, Sitra). Every entry cites its source page |
| CORDIS Horizon Europe | Finnish SMEs in any Horizon Europe project, joined to the register by VAT number |
| PRH registered notices | Share issues (`ANTIP`), shown as *Share issue* rounds and funding signals. The notices API is throttled, so it is time-boxed and cached in `.scrape-cache/prh` |

Each company gets a **tier** and a list of **evidence** (shown on the profile as *Why listed*):

- **Confirmed:** found by the main scraper or by the research list.
- **Register candidate:** found only in the register. It is a young company in a tech or R&D business line with a website or an English trade name ("… Ltd"), or a Horizon Europe SME. Candidates are hidden on the map until *Show register candidates* is switched on.

Clean-up (confirming, reviewing, hiding) is stored in `overrides.json`, so it survives re-scrapes.

## Norway, Sweden and Denmark scrapers (actively covered)

`npm run nordics` runs [`scripts/nordics/build.mjs`](scripts/nordics/build.mjs) (`NO SE DK`, or any subset) with the same method as Finland: tiers, evidence and clean-up work identically. Per-country settings live in [`scripts/nordics/countries.mjs`](scripts/nordics/countries.mjs); each register is an adapter in [`scripts/nordics/registers/`](scripts/nordics/registers/), so adding a country means one adapter, one config entry and a research file.

| Country | Register (backbone) | Funding from the register | AI research |
| --- | --- | --- | --- |
| Norway | [Brønnøysund Enhetsregisteret](https://data.brreg.no/enhetsregisteret/api/docs/index.html) bulk CSV (NLOD): org number, NACE, website, employees, purpose | Latest share-capital change, shown as a *Share issue* round and a funding signal | [`scripts/data/norway/research.json`](scripts/data/norway/research.json): tech.eu rounds, Investinor, Sarsia, Nysnø, Inven2, SINTEF, Kjeller / ESA BIC, clusters |
| Sweden | [Bolagsverket](https://vardefulla-datamangder.bolagsverket.se/) high-value-dataset bulk file: org number, registration date, business description (no industry codes, so the description is keyword-classified) | Not in the free file | [`scripts/data/sweden/research.json`](scripts/data/sweden/research.json): tech.eu rounds, Industrifonden, Sting, KTH, Chalmers, UIC, Uminova, SmiLe, GU Ventures, game studios, EIC |
| Denmark | CVR via system-til-system Elasticsearch, **only when `CVR_USER` / `CVR_PASSWORD` are set** (free; request access at cvrselvbetjening@erst.dk) | — | [`scripts/data/denmark/research.json`](scripts/data/denmark/research.json): tech.eu rounds and investor pages, DTU / BII / SDU spinouts, DTU Science Park programmes, Odense Robotics, EIC |

Without CVR credentials Denmark runs on research, CORDIS and the main scraper, so Danish companies have no CVR number and fewer register candidates. Research entries that could not be matched to the register keep the *confirmed* tier but have no org number (no `businessId`).

## Signals pipeline

`npm run signals` runs [`scripts/build-signals.mjs`](scripts/build-signals.mjs) after the startup scrape and writes `public/data/signals.json`:

| Category | Source | What it means |
| --- | --- | --- |
| Pre-inception | CORDIS: ERC Proof of Concept grants | Academic research being taken toward a product, often before a company exists |
| Research commercialisation | CORDIS: EIC Pathfinder / Transition | Lab-to-market deep-tech projects and their spin-out partners |
| Grant | CORDIS: EIC Accelerator | Non-dilutive grant (and EIC Fund equity) to a startup |
| Share issue | PRH trade register (Finland), Brønnøysund register (Norway) | New shares or a share-capital change registered, usually an equity round; amounts are not public |
| Patent | EPO Linked Data (SPARQL) | European patent applications and grants by tracked startups |
| Public contract | TED (EU tenders) API | Public procurement contracts awarded to tracked startups |
| News | Sifted, EU-Startups, Tech.eu, TechCrunch, ArcticStartup, Breakit, Techsavvy, Google News (incl. Finnish, Swedish, Norwegian and Danish) | Startup, funding round and fund news (feed only, not on the map) |

Patents and contracts are matched on exact legal-name variants; grants on CORDIS organisation id, domain or name; news on case-sensitive company names in headlines. If a source is unreachable the previous signals for it are kept.

## Performance

Built to stay smooth as coverage grows to the whole of Europe:

- **Slim browser data.** `public/data/startups.json` is the full file the scrapers use; before `dev`/`build`, [`scripts/slim-data.mjs`](scripts/slim-data.mjs) writes `public/data/app/startups.json` (no sources, evidence or empty fields: 5 MB instead of 12 MB) plus `details/<country>.json`, which loads only when a company from that country is opened ([`src/dataset.ts`](src/dataset.ts)).
- **Virtualised company list.** Only the rows on screen are rendered ([`ResultList`](src/components/ResultList.tsx)), so the list costs the same at 3,000 or 300,000 companies.
- **No app-wide re-renders on mouse move.** Cursor position and hover live in tiny stores ([`src/live.ts`](src/live.ts)); only the status-bar readout, the two affected rows and the map react.
- **Search** uses a prebuilt lower-case index and React's deferred value, so typing never waits for the map and list.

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

Country boundaries (`public/data/countries.geojson`) are Natural Earth 1:50m admin-0 countries (public domain), cut to Europe.

Finnish company data © Finnish Patent and Registration Office (PRH), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Norwegian company data © Brønnøysund Register Centre, [NLOD 2.0](https://data.norge.no/nlod/en/2.0). Swedish company data from Bolagsverket (EU high-value dataset).
