# European Startup Map

A map of European startups in a light, paper-white style: the map fills the screen and the controls float over it in small cards (own styles in `src/styles.css` on top of Blueprint; shared pieces in `src/components/ui.tsx`). Live: https://therealnicolasnoel.github.io/altas/

- **Map**: MapLibre GL on CARTO's light Positron basemap, as a globe (3D) or flat (2D). One colour each for startups, signals and places. The icon rail on the left opens four lists: trends, signal types, investors and map layers; what you pick opens in a card on the right.
- **Filters**: latest round, valuation band, country, search (`/`) across names, founders, cities, tags and lead investors.
- **Everything shown**: every scraped company is on the map from the start, whatever its source or how complete its profile is.
- **Profile**: properties (incl. sector/industry), latest round, extracted funding history with source sentences, lead investors, provenance; linked **Signals**.
- **Table**: every startup and investor in a sortable grid with filters, a column picker and CSV export of the rows shown. It follows the search box and the company filters.
- **Signals**: research commercialisation, pre-inception and early-traction signals drawn as rings on the map (toggle per type and period). The rail's second icon lists the signal types: picking one shows its records, newest first, and plots them with the companies they are linked to.

## Curation (edited in the repo)

Curation is plain JSON in the repo, applied on top of the scraped data:

| File | What it holds |
| --- | --- |
| `public/data/overrides.json` | Company corrections, added companies, hidden / reviewed flags (survives re-scrapes) |
| `public/data/coverage.json` | Countries **actively covered** vs **scraped**, with a public note and start date |

## Data pipeline: one scraper per country

`npm run scrape` runs [`scripts/scrape-europe.mjs`](scripts/scrape-europe.mjs) over every European country listed in [`scripts/countries.mjs`](scripts/countries.mjs) (44+ countries):

1. **Shared pipeline per country** ([`scripts/scrape.mjs`](scripts/scrape.mjs)), sources below filtered to that country.
2. **Dedicated register scrapers** where a national register adapter exists: Finland (PRH), Norway (Brønnøysund), Sweden (Bolagsverket), Denmark (CVR). These replace the generic EU-project candidates with register-checked ones.
3. **Coverage step** ([`scripts/expand.mjs`](scripts/expand.mjs), `npm run expand`): official startup lists and Europe-wide datasets for every country, see below.
4. A **per-country report** (`countries` in `startups.json`: confirmed vs candidate companies, and which source covers it).
4. **Signals** linked to the companies.

```bash
npm run scrape                     # all countries
npm run scrape -- PL CZ EE         # only these; the rest of the map is kept
npm run scrape:country -- DE       # one country, without re-running signals
```

Adding depth for a country = a dedicated script next to `scripts/finland` / `scripts/nordics` and an entry in `scripts/countries.mjs`. All sources are free and need no API keys (Denmark's CVR needs free credentials):

| Source | Module | What it adds |
| --- | --- | --- |
| Wikipedia *List of unicorn startup companies* | `scripts/sources/unicorns.mjs` | Unicorns, valuation, founders |
| Y Combinator directory ([yc-oss](https://github.com/yc-oss/api)) | `scripts/sources/yc.mjs` | Active YC companies with a European HQ, city, team size, batch |
| Wikidata "startup company" items | `scripts/sources/wikidata.mjs` | Smaller European startups |
| CORDIS Horizon Europe (EIC Accelerator) | `scripts/sources/eic.mjs` | Deep-tech SMEs funded by the EIC, with exact address and grant |
| CORDIS Horizon Europe SME participants | `scripts/sources/cordis-sme.mjs` | R&D-active small companies in every EU/associated country, with their EU projects as evidence; consultancies, associations and similar are filtered out |

Then:

1. Link records to Wikidata/Wikipedia (validated by country or website domain) and enrich HQ, website, founding year, headcount, industry.
2. Merge duplicates across sources (same domain, or same name + country).
3. Read full Wikipedia articles and extract funding rounds, amounts, dates, lead investors and valuations (`scripts/lib/rounds.mjs`). YC companies get their YC seed round as a floor.
4. Geocode: Wikidata coordinates → HQ city (built-in hubs, then Open-Meteo geocoder, cached in `scripts/data/geocache.json`) → city named in text → country capital (flagged).
5. Score completeness over 9 fields and drop records that are little more than a name.

Round extraction is heuristic: every extracted round keeps the sentence it came from (hover the source in the profile).

## Open-data enrichment (no API keys)

`npm run enrich` (also run by `npm run scrape`) adds traction data (shown in the traction map layer and the company panel) to every company it can match, using only keyless open data. Each step caches what it fetched in `scripts/data/enrich/`, so reruns are incremental and a failing source keeps its previous results. `ENRICH_ONLY=tranco,jobs npm run enrich` reruns selected steps.

| Step | Source | Adds |
|---|---|---|
| `tranco` | [Tranco](https://tranco-list.eu) top-1M list | web popularity rank of the company domain |
| `wayback` | Internet Archive CDX | date of the first archived capture of the website |
| `jobs` | public job boards: Greenhouse, Lever, Ashby, Workable, Recruitee | open roles (titles, locations, links) |
| `uk` | Companies House free bulk company file | company number, incorporation date, status, SIC activity |
| `france` | recherche-entreprises.api.gouv.fr (SIRENE / RNE) | SIREN, creation date, headcount band, officers' names and roles, published revenue and net result |
| `openalex` | [OpenAlex](https://openalex.org) | publications, citations and research topics |
| `ukri` | UKRI Gateway to Research | UK public R&D grants (Innovate UK, research councils) |

Matching is on the company's own domain first, then its name (and city for registers). Shared platforms (LinkedIn, Twitter, Gmail, …) never count as a company domain, and a domain or research institution claimed by more than one company is dropped. Directors' birth dates from the French register are not stored. The list can be sorted by web traffic, open roles or research.

## Ontology

The **Ontology** tab shows the whole system as a 3D stack: open sources on the ground, then Collect, Store and Understand, the user's view, the connected objects (company, investor, round, founder, signal, topic, country, place) and the pages on top. Clicking a part explains it with live figures; "Follow one startup" walks through all of them. All controls are here too: every source is a switch, and **Your view** holds the presets (Everything, Official records only, Traction scout, Deep-tech / research), the visible properties, the company filters and the map layers.

Texts and controls are in `src/components/OntologyView.tsx`, the drawing and the layout of the layers in `src/ontologyStack.ts`. To add a part, add it to `FIXED` and give it a text in `DOC`; a new entry in `SOURCES` (`src/ontology.ts`) gets its own cube. The map's rail holds the trends, signal types, investors and quick switches for the map layers.

## Traction layer

A map overlay like the signals layer: one translucent bubble per company and raw feed (hiring, web traffic, research output, UK R&D grants, register record, website age), sized by the value within that feed. Clicking a bubble opens the raw data behind it.

## Physical world

The **Physical world** panel (left) adds real-world context. Everything is keyless open data:

| Layer | Source |
|---|---|
| Dark terrain basemap: relief shading always on, 3D elevation when tilted | CARTO Dark Matter + AWS Terrain Tiles (Mapzen) |
| 3D buildings (street zoom) | OpenFreeMap |
| Tilted 3D globe (default; toggle in Physical world), free rotation by right-drag / Ctrl+drag or two-finger twist and tilt on phones | MapLibre |
| Power grid, telecom and subsea cables | OpenInfraMap vector tiles |
| Universities, research institutes, incubators and science parks, coworking, data centres, cable landing stations, battery / hydrogen / chip works, power plants, ports, airports, main rail stations, public webcams | OpenStreetMap via Overpass (`npm run places`, cached per country for 30 days) |
| Tech-event venues (with usual month) | curated list, geocoded with Nominatim |
| GDP per inhabitant, R&D spend, high-tech employment by NUTS 2 region | Eurostat + GISCO boundaries |

Webcam points open the camera page, or show the still image when the link is an image (many OSM webcam links are stale). All physical-world sources also appear in the Ontology, where they can be switched off.

Not included (need an API key, a server-side proxy or raise privacy concerns): Windy webcams, live ship positions (AIS), live air traffic (the open ADS-B feeds block browser requests), and business-jet tracking.

## Strategic infrastructure and investor network

`npm run infra` builds `public/data/infra.json` from keyless sources, shown under Physical world:

| Layer | Source |
|---|---|
| Colocation data centres (operator; size = connected networks) | PeeringDB |
| Internet exchanges (DE-CIX, AMS-IX, LINX…; size = member networks) | PeeringDB |
| Large power plants, 100 MW+ (fuel colour, capacity, owner, year) | WRI Global Power Plant Database (CC BY 4.0) |

**Investor network:** with the switch on (default), selecting a company draws arcs to other companies on the map backed by the same investors, one colour per investor (specialist investors first, at most 25 companies each so EIC and Y Combinator don't swamp it). Hover an arc to see the investor. Built only from the round data already in the dataset.

## Map rendering

Every dot on the map is the same size, in one colour per object class: blue for startups (and traction), pink for signals, amber for infrastructure and places. Startups keep three brightness levels: faint with no data, medium with data, bright when funded in the last 24 months or valued. Labels are progressive: valued companies get small uppercase callouts from country zoom, every company with data is named from city zoom, and the rest at street level.

## Gap filling

`npm run fill` ([`scripts/fill.mjs`](scripts/fill.mjs)) fills empty founding years, industries, company numbers, websites and staff counts, and never overwrites a value. `filled` on each company records the source of each value. Sources: VAT numbers, websites and project topics in the CORDIS grant files; Companies House, Bolagsverket, Brønnøysund and PRH bulk files; SIRENE. A founding year from a register is the registration year. It also merges records with the same company number and marks UK companies that file dormant accounts (`dormant`).

`npm run founders` ([`scripts/founders.mjs`](scripts/founders.mjs)) adds founders named on the company's own team or about page, or on its investor's page. Only the name is shown, with a link to that page. A name is left out when it could be a quoted customer, an investor's partner or someone who founded another firm. The names are in `scripts/data/founders.json`; to remove someone, delete them there; to correct a company, set `founders` in `public/data/overrides.json`.

`npm run describe` ([`scripts/describe.mjs`](scripts/describe.mjs)) gives every startup the same four parts: product, customer, problem and how it works. With `DESCRIBE_RUN=1` a free AI model on your own computer ([Ollama](https://ollama.com), `llama3.2:3b`) reads the text collected by `scripts/profiles.mjs`; no key or account is needed and nothing is sent to an AI company. It continues where it stopped. Code then checks each answer against the text ([`scripts/lib/describe.mjs`](scripts/lib/describe.mjs)) and leaves out what is not there. Founding year, team size and money raised are read by rule, without AI ([`scripts/lib/facts.mjs`](scripts/lib/facts.mjs)). Results are in `scripts/data/descriptions.json`.

`npm run vectors` ([`scripts/vectors.mjs`](scripts/vectors.mjs)) turns those descriptions and the website text into vectors with a free model (`nomic-embed-text`) and saves the five closest startups of each in `scripts/data/similar.json`, shown as "Similar startups" in the table. The full vectors stay on your computer. A compressed copy (128 of 768 dimensions) with topic clusters, map positions and about 3,400 search words goes to `public/data/semantic.json` and `semantic-words.json`. The site uses them for the Vector and Topic cluster columns, the "Semantic" network map and search by meaning, which runs in the browser: a search is the sum of its words' vectors, and nothing is sent to a server.

Investors are handled in three steps: the list is refreshed weekly, the portfolio pages daily (each page about once a week). They follow robots.txt and use no accounts or keys.

1. `npm run investors` ([`scripts/investors.mjs`](scripts/investors.mjs)) builds the investor list from the EU register of venture fund managers (ESMA EuVECA), Wikidata, member directories of the national venture capital associations, investors named in funding rounds, and a seed list of well-known firms ([`scripts/data/investors-seed.json`](scripts/data/investors-seed.json)).
2. `npm run portfolio-crawl` ([`scripts/portfolio-crawl.mjs`](scripts/portfolio-crawl.mjs)) finds and reads each investor's portfolio page, then reads the websites of companies the map does not have to see where they are based. `CRAWL_MINUTES` limits a run and the next one continues; `CRAWL_SAMPLE=60` tries a few.
3. `npm run portfolios` ([`scripts/portfolios.mjs`](scripts/portfolios.mjs)) makes no requests. It links investors to companies by website, or by exact name in the right country, and adds the missing companies. A company is added only from a venture investor's portfolio and only when its own website shows a European location. The others stay in `scripts/data/portfolio-companies.json` with the reason. Investors outside Europe are listed when they back at least two companies on the map.

## Startup text for vectorising

Two steps collect what startups say about themselves and make files ready to embed. Run them by hand; they are not part of the weekly scrape. The output in `corpus/` stays on the computer that ran them: the text belongs to the companies and names people.

1. `npm run profiles` ([`scripts/profiles.mjs`](scripts/profiles.mjs)) reads up to 10 pages of each startup's site (home, about, team, product, customers, technology, pricing, news, careers), its three latest posts on funding or growth, and what its investors write about it. It keeps founders, leadership, customers, stated figures with their sentence and page, news and clean text. It follows robots.txt, removes e-mail addresses and phone numbers, and continues where it stopped. `PROFILE_MINUTES`, `PROFILE_MAX`, `PROFILE_GROUPS=startup,registered` and `PROFILE_SAMPLE` limit a run.
2. `npm run corpus` ([`scripts/corpus.mjs`](scripts/corpus.mjs)) makes no requests. It adds rounds, investors, signals, EU project descriptions, trials and open roles, then writes:
   - `corpus/companies.jsonl`: one structured record per company.
   - `corpus/chunks.jsonl`: passages of up to 1,200 characters with topic, source link, date, country, industry and evidence score. Topics: overview, problem, vision, market, product, technology, business_model, traction, growth, funding, team, impact, hiring, news, investor_view, signals, company.
   - `corpus/coverage.json`: how many companies have each kind of information.

Each company gets a `text_level`: `ready` (300 words or more, covering what it sells and how or why), `partial` (100 words or more) or `thin`. `PROFILE_RETRY=1 npm run profiles` reads sites again that did not answer.

Figures count as the company's own only when the sentence is about the company. The rest are kept in `other_figures`. Founders and figures are read by rules, not checked by hand, so follow the source link before relying on one.

## Startup filter

`npm run relevance` ([`scripts/relevance.mjs`](scripts/relevance.mjs)) runs in every scrape and removes companies that are not startups. The rest are split in two, chosen in the menu next to the tabs; Startups is on by default and a search always covers both.

| Group | Rule |
|---|---|
| Startups | Outside validation: an investor, priced round, competitive award from the last seven years, accelerator, spinout or incubator listing, or two separate signs of traction |
| Registered entities | Only a register entry or an ordinary grant |
| Removed | Over 15 years old without recent funding, consultancies and services, research and public bodies, exited, dormant |

Removed companies are listed with the reason in `scripts/data/not-startups.json`. They are judged again at every scrape, so one that raises money comes back. Companies edited by hand are never removed, and nothing is removed when an input file is missing or more than 35% of the dataset would go. `RELEVANCE_DRY=1` removes nothing, `RELEVANCE_TEST=1` tests the rules.

Each company has an evidence score (0-100) that adds up public, dated evidence: rounds, investors, EIC Accelerator and national awards, patents, public contracts, clinical studies, web traffic and age. It measures how much evidence is public, not how good an investment is, and it is lower where funding data is thin (outside the Nordics). The company page lists the points and reasons. Rules: [`scripts/lib/relevance.mjs`](scripts/lib/relevance.mjs).

## Website finder

`npm run websites` ([`scripts/websites.mjs`](scripts/websites.mjs)) looks for the website of companies that have none. It tries likely addresses built from the company name and accepts one only when the site itself shows the company or VAT number, or the company name together with its town. It follows robots.txt, leaves the field empty when nothing is proven, and never overwrites a website. Results are kept in `scripts/data/websites.json`; companies without a match are tried again after 180 days. `WEBSITES_MINUTES` limits a run, and the next one continues. `WEBSITES_SAMPLE=150 WEBSITES_KNOWN=1` measures accuracy against companies whose website is already known.

`WEBSITES_GROUP=startup` limits a run to startups and `WEBSITES_KNOWN=1` tests accuracy on companies whose site is already on record. Weaker proofs (same name and country, matching description) are also accepted for startups, so some matches can belong to a namesake: list a wrong site under `no` for that company in `websites.json` and it is never used again.

## Closed companies

`npm run closed` ([`scripts/closed.mjs`](scripts/closed.mjs)) removes companies that an official register lists as dissolved, bankrupt or in liquidation: Companies House, BODACC and SIRENE (France), Bolagsverket, Brønnøysund, PRH, CRO (Ireland), and the Latvian and Estonian registers; GLEIF elsewhere. Each verdict, with its date and register link, is kept in `scripts/data/closed/`, so a removed company stays out when the sources are scraped again. `CLOSED_DRY=1` reports without changing anything.

Matching is by company number. A name-only match needs the exact legal name, no live company with that name, and a second sign (same town, or the website's domain is gone). Kept: companies in administration or restructuring, strike-off proposals, mergers the register identifies, and companies that raised money after the closing date. Germany, Spain, the Netherlands, Italy and most of Eastern Europe have no open register with status, so only the few closures in GLEIF are found there.

## Coverage step

`npm run expand` adds companies the other scrapers miss. It is additive: existing companies only get missing fields and extra sources, and duplicates are merged by website, company number, CORDIS / Wikidata id, or name + country. Companies that exist only because of this step carry `via` in `startups.json`. If a source fails, its companies are kept from the last run. `EXPAND_ONLY=ror,htgf` refreshes selected sources, `EXPAND_DRY=1` writes nothing.

| Source | Countries | Tier |
|---|---|---|
| Horizon 2020 SMEs (CORDIS) | all | candidate; SME Instrument / EIC winners confirmed |
| Wikidata companies founded since 2008 with a website (optional and slow, not in the dataset: `EXPAND_ONLY=wikidata`) | all | candidate |
| ROR research-active companies founded since 2008 | all | candidate |
| EU GovTech catalogue (European Commission) | all | confirmed |
| Innovate UK funded micro / small companies since 2016/17 | UK | candidate |
| French research startups, i-Lab (since 2012), i-Nov | France | confirmed (i-Nov: candidate) |
| Startup Portugal certified companies | Portugal (no address published) | confirmed |
| Innovative-startup lists from chambers of commerce, Puglia StartupHouse | Italy, some provinces only | confirmed |
| HTGF portfolio | Germany | confirmed |

Not covered: Italy's national startup register and the EU-Startups directory block automated access, Spain's certified list and the Baltic databases have no open download, and Dealroom-based directories are licensed data. *Candidate* means the company is real and innovation-active, not that it is venture-scale.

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
- **Register candidate:** found only in the register. It is a young company in a tech or R&D business line with a website or an English trade name ("… Ltd"), or a Horizon Europe SME.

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

Patents and contracts are matched on exact legal-name variants; grants on CORDIS organisation id, domain or name. If a source is unreachable the previous signals for it are kept.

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
npm run dev
```

## Deploy (GitHub Pages)

`.github/workflows/deploy.yml` builds and deploys the committed dataset on every push to `main`.

## Regular updates

`.github/workflows/update.yml` keeps the data current and starts a deploy when it has saved something.

| When (UTC, GitHub may start hours later) | What |
| --- | --- |
| Monday to Saturday, 02:17 | `npm run update` ([`scripts/update.mjs`](scripts/update.mjs)): re-reads the oldest seventh of the investor portfolio pages, adds companies that are new on them and drops links that are gone, looks up websites, checks open jobs (as many as fit in 8 minutes, oldest first) and public contracts |
| Sunday, 01:17 | `npm run scrape`: full rebuild from every source and register, investor list, closed companies, signals |

- **By hand**: *Actions → Update data → Run workflow*, or push a change to `.github/run-update` containing `daily` or `weekly`.
- **Safety check**: [`scripts/check-update.mjs`](scripts/check-update.mjs) compares every update with the last commit. If far too many companies, investors, links, rounds or signals disappeared, the published files stay as they were and the run is marked as failed.
- **Log**: `public/data/updates.json` lists the last 60 updates: what was added and removed, how long each step took, and which steps failed. The site shows the time of the last one, checks for a newer one every 15 minutes and offers to load it.
- Each step has a time limit. `SIGNALS_ONLY=cordis,patents npm run signals` reruns only selected signal steps.

## Roadmap

- **More national registers** — dedicated scrapers for the largest ecosystems (UK Companies House, France SIRENE, Germany Handelsregister, Netherlands KvK, Estonia e-Business Register).
- **Signals** — hiring velocity and web traffic.

Country boundaries (`public/data/countries.geojson`) are Natural Earth 1:50m admin-0 countries (public domain), cut to Europe.

Finnish company data © Finnish Patent and Registration Office (PRH), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Norwegian company data © Brønnøysund Register Centre, [NLOD 2.0](https://data.norge.no/nlod/en/2.0). Swedish company data from Bolagsverket (EU high-value dataset).
