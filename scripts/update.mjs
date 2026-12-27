#!/usr/bin/env node
/**
 * Daily update (about half an hour), on top of the committed dataset. The weekly full rebuild is scripts/scrape-europe.mjs.
 *
 *   npm run update
 *
 *   1. investors: portfolio pages, oldest first, so that every page is read again within CRAWL_DAYS days;
 *      companies new on a portfolio are looked up on their own site and added, links that are gone are dropped
 *   2. closed companies and companies that are not startups removed, websites looked up for new companies
 *   3. open jobs, public contracts
 *
 * Run scripts/check-update.mjs afterwards: it compares the result with the last commit.
 */
import { step } from "./lib/steps.mjs";

step("scripts/portfolio-crawl.mjs", [], { minutes: 30, env: { CRAWL_DAYS: process.env.CRAWL_DAYS ?? "7", CRAWL_MINUTES: process.env.CRAWL_MINUTES ?? "20" } });
step("scripts/portfolios.mjs", [], { minutes: 10 });
step("scripts/closed.mjs", [], { minutes: 10, env: { CLOSED_APPLY: "1" } }); // register verdicts are refreshed weekly
step("scripts/relevance.mjs", [], { minutes: 10, env: { RELEVANCE_OFFLINE: "1" } });
step("scripts/websites.mjs", [], { minutes: 20, env: { WEBSITES_MINUTES: process.env.WEBSITES_MINUTES ?? "8" } });
step("scripts/founders.mjs", [], { minutes: 5 });
step("scripts/describe.mjs", [], { minutes: 5 });
step("scripts/enrich.mjs", [], { minutes: 20, env: { ENRICH_ONLY: "jobs", ENRICH_MINUTES: process.env.ENRICH_MINUTES ?? "8" } });
step("scripts/build-signals.mjs", [], { minutes: 25, env: { SIGNALS_ONLY: "contracts,funding" } });
