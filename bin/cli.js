#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { REQUEST, render, results } from "../src/report.js";
import { defaultPlaces, scan } from "../src/scan.js";

const { version } = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));

const HELP = `claude-tracker-check ${version}
See what trackers in the Claude desktop app recorded about you.
Read-only. Nothing leaves your computer.

Usage: npx claude-tracker-check [options]

  --details          List every item that was sent
  --show-values      Show your own values too (IDs stay hidden). Don't share this
  --request          Print a message asking Anthropic for your data
  --json             Print the results as JSON
  --out <file>       Also save the report to a new file
  --data-dir <dir>   Where Claude keeps its data
  --app-dir <dir>    The folder with Claude's .asar files
  --log-dir <dir>    Where Claude keeps its logs. Add this if you use --data-dir
                     and the logs are not in a "logs" folder inside it
  --code-dir <dir>   Where Claude Code keeps unsent usage events
  --version          Show the version
  --help             Show this help`;

async function main() {
  const flag = { type: "boolean", default: false };
  const text = { type: "string" };
  let options;
  try {
    ({ values: options } = parseArgs({ options: {
      details: flag, "show-values": flag, request: flag, json: flag, version: flag, help: flag,
      out: text, "data-dir": text, "app-dir": text, "log-dir": text, "code-dir": text,
    } }));
  } catch (error) {
    console.error(`${error.message}\nSee npx claude-tracker-check --help`);
    return 2;
  }
  if (options.help) return console.log(HELP);
  if (options.version) return console.log(version);
  if (options.request) return console.log(REQUEST);

  const places = defaultPlaces();
  if (options["data-dir"]) {
    const dir = path.resolve(options["data-dir"]);
    if (!places.data.includes(dir)) places.logs = [path.join(dir, "logs")];
    places.data = [dir];
  }
  if (options["app-dir"]) Object.assign(places, { app: [options["app-dir"]], windowsApps: null });
  if (options["log-dir"]) places.logs = [options["log-dir"]];
  if (options["code-dir"]) places.telemetry = options["code-dir"];

  process.removeAllListeners("warning");
  const showValues = options["show-values"];
  if (process.stderr.isTTY) console.error("Checking Claude's files. This can take up to a minute...\n");
  const found = await scan(places, { showValues });
  const report = (onScreen) => (options.json
    ? JSON.stringify({ tool: "claude-tracker-check", version, contains_personal_values: showValues, results: results(found), ...found }, null, 2)
    : render(found, { version, details: options.details, showValues, color: onScreen && process.stdout.isTTY && !process.env.NO_COLOR, width: (onScreen && process.stdout.columns) || 80 }));
  console.log(report(true));
  if (options.out) {
    try {
      fs.writeFileSync(options.out, `${report(false)}\n`, { flag: "wx", mode: 0o600 });
    } catch (error) {
      console.error(error.code === "EEXIST" ? "That report file already exists, so it was not replaced." : `The report was not saved: ${error.message}`);
      return 1;
    }
  }
  return 0;
}

process.exitCode = (await main()) ?? 0;
