// Runs the update scripts one after the other. Each has a time limit, so one slow source cannot use up the whole run:
// a step that is stopped leaves the data as it was. Durations go to .scrape-cache/steps.json (see scripts/check-update.mjs).
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const FILE = resolve(ROOT, ".scrape-cache/steps.json"), log = [];

/** options: minutes = time limit, env = extra settings for this step. */
export function step(script, args = [], { minutes = 60, env = {} } = {}) {
  console.log(`\n━━ node ${script} ${args.join(" ")}`);
  const t = Date.now(), r = spawnSync(process.execPath, [resolve(ROOT, script), ...args], { cwd: ROOT, stdio: "inherit", env: { ...process.env, ...env }, timeout: minutes * 60e3 });
  const late = r.error?.code === "ETIMEDOUT", ok = r.status === 0;
  if (!ok) console.warn(`  ! ${script} ${late ? `stopped after ${minutes} min` : `exited with ${r.status}`}; continuing with the data it left`);
  log.push({ step: script.replace(/^scripts\/|\.mjs$/g, ""), seconds: Math.round((Date.now() - t) / 1000), ...(ok ? {} : { problem: late ? "time limit" : "failed" }) });
  mkdirSync(dirname(FILE), { recursive: true }); writeFileSync(FILE, JSON.stringify(log));
  return ok;
}
