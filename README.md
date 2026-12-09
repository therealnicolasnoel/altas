# European Startup Map

A dark-themed (Blueprint) map of European startups. Live: https://therealnicolasnoel.github.io/altas/

- **Map**: MapLibre GL on a CARTO dark basemap; points coloured by **latest funding round**, sized by valuation.
- **Filters**: latest round, valuation band, country, search (`/`) across names, founders, tags and investors.
- **Data quality**: profiles missing fields are flagged *incomplete*; *sparse* profiles (≤3 of 9 key fields and no valuation) are hidden by default — toggle them in the left panel.
- **Profile**: properties (incl. sector/industry), latest round, extracted funding history with source sentences, lead investors, provenance; linked **Signals**; tab reserved for **Memos**.
- **Signals**: research commercialisation, pre-inception and early-traction signals drawn as rings on the map (toggle per type and period), plus a **Signals** feed with startup, funding and fund news.

## Fund views

Visitors are asked **which VC fund they represent** on arrival and get a view curated for that fund: a brief (thesis note, hand-picked companies with notes, their portfolio found in the data, the latest signals in their focus and the fund in the news), and the map opens with the fund's focus applied as filters, with picks ringed in gold. Each fund has a direct link, `?fund=<id>`, which skips the question.

## Admin (`#/admin`)

Linked from the status bar. Three sections share one **Publish to site** button, which commits every change in a single commit through the GitHub API (fine-grained token with *Contents: read & write* on this repo, pasted in Publishing settings; stored only in that browser). The push redeploys the site in about 2 minutes. Until then, drafts live in your browser and are previewed live on the map ("Previewing N unpublished admin changes").

| Section | What you do | Stored in |
| --- | --- | --- |
| Fund views | Focus, aliases, thesis note, curated list of companies with notes; preview as the fund; copy its share link | `public/data/funds.json` |
| Companies | Correct any field (description, HQ + geocoding, round, valuation, founders, investors…), add rounds, hide a company, or add one the scrapers missed | `public/data/overrides.json` (applied on top of the scraped data, so re-scrapes never overwrite it) |
| Coverage | Toggle each country between **Actively covered** (dedicated scrapers / AI analysis) and **Scraped** (Europe-wide sources only), with a public note and start date. Covered countries are outlined on the map, pinned in the country filter (with an "Actively covered only" switch) and tagged on profiles | `public/data/coverage.json` |
| Memos | Write Markdown with live preview, link companies, optionally limit to specific funds; import or download `.md` | `content/memos/<slug>.md` |

Memos are plain Markdown with a front-matter block (`title`, `date`, `author`, `companies`, `funds`) and can also be written in any editor and pushed; `npm run memos` (run automatically before `dev` and `build`) bundles them into `public/data/memos.json`. Files starting with `_` are ignored.

Everything published is public (repo and site), including notes addressed to a specific fund.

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

The **Trend heatmap** section at the top of the left panel draws a heatmap over every **actively covered** country. Finland, Norway, Sweden and Denmark are active; marking another country active in Admin → Coverage adds it automatically. Each lens ([`src/heatmap.ts`](src/heatmap.ts)) turns a company into a weight:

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

Clean-up happens in **Admin → Companies**:

- Filter by country, tier, review status, quality, missing field and source.
- Select rows, or act on everything shown, to confirm, mark reviewed, hide or unhide.
- Review state lives in `overrides.json` like any other edit, so it survives re-scrapes.

## Norway, Sweden and Denmark scrapers (actively covered)

`npm run nordics` runs [`scripts/nordics/build.mjs`](scripts/nordics/build.mjs) (`NO SE DK`, or any subset) with the same method as Finland: tiers, evidence and admin clean-up work identically. Per-country settings live in [`scripts/nordics/countries.mjs`](scripts/nordics/countries.mjs); each register is an adapter in [`scripts/nordics/registers/`](scripts/nordics/registers/), so adding a country means one adapter, one config entry and a research file.

| Country | Register (backbone) | Funding from the register | AI research |
| --- | --- | --- | --- |
| Norway | [Brønnøysund Enhetsregisteret](https://data.brreg.no/enhetsregisteret/api/docs/index.html) bulk CSV (NLOD): org number, NACE, website, employees, purpose | Latest share-capital change, shown as a *Share issue* round and a funding signal | [`scripts/data/norway/research.json`](scripts/data/norway/research.json): tech.eu rounds, Investinor, Sarsia, Nysnø, Inven2, SINTEF, Kjeller / ESA BIC, clusters |
| Sweden | [Bolagsverket](https://vardefulla-datamangder.bolagsverket.se/) high-value-dataset bulk file: org number, registration date, business description (no industry codes, so the description is keyword-classified) | Not in the free file | [`scripts/data/sweden/research.json`](scripts/data/sweden/research.json): tech.eu rounds, Industrifonden, Sting, KTH, Chalmers, UIC, Uminova, SmiLe, GU Ventures, game studios, EIC |
| Denmark | CVR via system-til-system Elasticsearch, **only when `CVR_USER` / `CVR_PASSWORD` are set** (free; request access at cvrselvbetjening@erst.dk) | — | [`scripts/data/denmark/research.json`](scripts/data/denmark/research.json): tech.eu rounds and investor pages, DTU / BII / SDU spinouts, DTU Science Park programmes, Odense Robotics, EIC |

Without CVR credentials Denmark runs on research, CORDIS and the main scraper, so Danish companies have no CVR number and fewer register candidates. Research entries that could not be matched to the register keep the *confirmed* tier but have no org number; filter on status "Not matched to a register" in Admin → Companies to check them.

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
