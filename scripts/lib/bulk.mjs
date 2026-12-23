// Helpers for the large national register files (downloaded to .scrape-cache, read line by line).
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, rename, stat } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { UA } from "./util.mjs";

export const CACHE = resolve(dirname(fileURLToPath(import.meta.url)), "../../.scrape-cache");

/** Download to .scrape-cache unless a copy younger than `days` is there (written to .part first). */
export async function download(url, name, days = 6) {
  const file = resolve(CACHE, name);
  if (existsSync(file) && Date.now() - (await stat(file)).mtimeMs < days * 864e5) return file;
  await mkdir(dirname(file), { recursive: true });
  const code = await new Promise((ok) => spawn("curl", ["-sfL", "--retry", "2", "-A", UA, "-o", `${file}.part`, url]).on("close", ok));
  if (code !== 0) { if (existsSync(file)) return file; throw new Error(`download failed: ${url}`); }
  await rename(`${file}.part`, file);
  return file;
}
export const lines = (cmd, args) => createInterface({ input: spawn(cmd, args).stdout, crlfDelay: Infinity });
export const cells = (line, d) => {
  const out = []; let cur = "", q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true; else if (c === d) { out.push(cur); cur = ""; } else cur += c;
  }
  out.push(cur); return out;
};

export const FILES = {
  async uk() {
    const page = await (await fetch("https://download.companieshouse.gov.uk/en_output.html", { headers: { "User-Agent": UA } })).text();
    const name = page.match(/BasicCompanyDataAsOneFile-[\d-]+\.zip/)?.[0];
    if (!name) throw new Error("Companies House file not found");
    return download(`https://download.companieshouse.gov.uk/${name}`, `companies-house/${name}`, 40);
  },
  sweden: () => download("https://vardefulla-datamangder.bolagsverket.se/bolagsverket/bolagsverket_bulkfil.zip", "bolagsverket/bulkfil.zip", 20),
  norway: () => download("https://data.brreg.no/enhetsregisteret/api/enheter/lastned/csv", "brreg/enheter.csv.gz", 20),
  finland: () => download("https://avoindata.prh.fi/opendata-ytj-api/v3/all_companies", "prh/all_companies.zip", 20),
};
export const ukNumber = (x) => { const v = String(x).replace(/\s/g, "").toUpperCase(); return /^\d+$/.test(v) ? v.padStart(8, "0") : v; };
