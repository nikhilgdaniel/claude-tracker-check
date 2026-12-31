import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, afterEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { isAffected } from "../src/facts.js";
import { render, results } from "../src/report.js";
import { day, defaultPlaces, scan } from "../src/scan.js";

const CLI = fileURLToPath(new URL("../bin/cli.js", import.meta.url));
const ID = "11111111-2222-4333-8444-555555555555";
const SESSION = "a".repeat(32);
const CHAT = `https://s-cdn.anthropic.com/images/123.gif?bk=key&ui=${ID}&uu=${ID}&S=${SESSION}&t=Made-up%20chat%20-%20Claude`
  + `&u=https%3A%2F%2Fclaude.ai%2Fchat%2F${ID}&ft=Europe%2FParis&zz9=1&z=z`;
const LOGIN = `https://s-cdn.anthropic.com/images/456.gif?bk=key&uu=${ID}&t=Claude&u=https%3A%2F%2Fclaude.ai%2Flogin&z=z`;
const sqlite = await import("node:sqlite").catch(() => null);

let root, places;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "tracker check "));
  places = { data: [path.join(root, "data")], app: [path.join(root, "app")], logs: [path.join(root, "logs")], telemetry: path.join(root, "code") };
  for (const dir of [path.join(places.data[0], "Cache", "Cache_Data"), places.app[0], places.logs[0], places.telemetry]) fs.mkdirSync(dir, { recursive: true });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function cache(name, content) { fs.writeFileSync(path.join(places.data[0], "Cache", "Cache_Data", name), content); }
function simple(url) {
  const key = Buffer.from(`1/0/_dk_https://claude.ai https://claude.ai ${url}`);
  const head = Buffer.alloc(24);
  Buffer.from("305c72a71b6dfbfc", "hex").copy(head);
  head.writeUInt32LE(5, 8);
  head.writeUInt32LE(key.length, 12);
  return Buffer.concat([head, key, Buffer.from("GIF89a\x01")]);
}
function app(content, name = "app.asar") { fs.writeFileSync(path.join(places.app[0], name), content); }
function log({ first = "2026-12-14", last = "2026-12-28", version = "19.39161.4", extra = "" } = {}) {
  fs.writeFileSync(path.join(places.logs[0], "main.log"),
    `${first} 09:00:00 [info] hello\n2026-12-20 09:00:00 [info] Starting app {\n  appVersion: '${version}',\n${extra}${last} 09:00:00 [info] bye\n`);
}
const status = (found, name, today) => results(found, today).find((r) => r.name === name)?.status;
const args = () => ["--data-dir", places.data[0], "--app-dir", places.app[0], "--log-dir", places.logs[0], "--code-dir", places.telemetry];
const run = (...extra) => spawnSync(process.execPath, [CLI, ...args(), ...extra], { encoding: "utf8" });

test("reads Mac and Linux cache files", async () => {
  cache("a_0", simple(CHAT));
  cache("b_0", simple(LOGIN));
  cache("c_0", "unrelated");
  const { sift } = await scan(places);
  assert.deepEqual([sift.requests, sift.requests_with_user_id, sift.requests_from_specific_pages], [2, 1, 1]);
  assert.equal(sift.last_saved, day(new Date()));
  assert.equal(sift.items.find((i) => i.code === "zz9").group, "Unknown");
});

test("reads large Windows cache files, even where two pieces meet", async () => {
  const big = Buffer.alloc(9 * 1024 * 1024);
  big.write(CHAT, 8 * 1024 * 1024 - 40, "latin1");
  big.write(`${LOGIN}GIF89a\x01`, big.length - LOGIN.length - 7, "latin1");
  cache("data_3", big);
  const { sift } = await scan(places, { showValues: true });
  assert.equal(sift.requests, 2);
  assert.equal(sift.last_saved, null);
  assert.deepEqual(sift.items.find((i) => i.code === "z").values, ["z"]);
  assert.deepEqual(sift.items.find((i) => i.code === "ft").values, ["Europe/Paris"]);
});

test("hides everything personal by default", async () => {
  cache("a_0", simple(CHAT));
  const found = await scan(places);
  for (const text of [JSON.stringify(found), render(found, { version: "x", details: true })]) {
    for (const secret of [ID, SESSION, "Made-up", "Europe/Paris", root]) assert.ok(!text.includes(secret), secret);
  }
});

test("--show-values shows values but never IDs", () => {
  cache("a_0", simple(CHAT));
  const { stdout } = run("--show-values");
  assert.match(stdout, /Made-up chat/);
  assert.match(stdout, /Don't post it/);
  assert.ok(!stdout.includes(ID) && !stdout.includes(SESSION));
});

test("says whether the Sift tracker is still active", async () => {
  const later = new Date();
  later.setDate(later.getDate() + 30);
  assert.equal(status(await scan(places), "Sift tracker"), "CANNOT TELL");
  app("clean");
  cache("c_0", "unrelated");
  assert.equal(status(await scan(places), "Sift tracker"), "NOT FOUND");
  cache("a_0", simple(CHAT));
  assert.equal(status(await scan(places), "Sift tracker"), "STILL ACTIVE");
  assert.equal(status(await scan(places), "Sift tracker", later), "FOUND BEFORE");
  app("xx siftCdnHost xx", "ion-dist.asar");
  assert.equal(status(await scan(places), "Sift tracker"), "STILL ACTIVE");
  assert.equal(status(await scan(places), "Sift tracker", later), "LIKELY ACTIVE");
  fs.rmSync(path.join(places.data[0], "Cache"), { recursive: true });
  assert.equal(status(await scan(places), "Sift tracker"), "BUILT IN");
});

test("reports the hidden device check carefully", async () => {
  const check = async () => status(await scan(places), "Hidden device check");
  assert.equal(await check(), "CANNOT TELL");
  log({ first: "2026-12-18" });
  assert.equal(await check(), "CANNOT TELL");
  log();
  assert.equal(await check(), "NO TRACE");
  assert.deepEqual((await scan(places)).umber_finch.affected_versions_started, ["19.39161.4"]);
  log({ extra: "2026-12-21 09:00:00 [info] [umber-finch] example\n" });
  assert.equal(await check(), "TRACE FOUND");
  log();
  fs.writeFileSync(path.join(places.data[0], "umber-finch.json"), "{}");
  assert.equal(await check(), "TRACE FOUND");
});

test("recognizes a hidden check that likely ran", async () => {
  const check = async () => status(await scan(places), "Hidden device check");
  log({ extra: "2026-12-21 09:00:00 [info] [umber-finch] worker forked\n" });
  assert.equal(await check(), "LIKELY RAN");
  log();
  fs.writeFileSync(path.join(places.data[0], "umber-finch-3.json"), "{}");
  assert.equal(await check(), "LIKELY RAN");
});

test("knows which versions were affected", () => {
  for (const v of ["19.28495.1", "19.39161.0", "19.39161.7", "19.56994.1", "20.3155.1", "20.5529.0"]) assert.ok(isAffected(v), v);
  for (const v of ["19.9903.1", "19.39161.8", "20.3155.2", "20.9373.0", "20.10192.1"]) assert.ok(!isAffected(v), v);
});

test("doesn't mistake a downloaded update for the version in use", async () => {
  log({ extra: "2026-12-21 09:00:00 [info] [updater] Staged WindowsApps\\Claude_20.3155.1.0_x64__pzs8sxrjxfjjc\n" });
  assert.deepEqual(Object.keys((await scan(places)).logs.versions_started), ["19.39161.4"]);
});

test("an empty data folder isn't counted as checked", async () => {
  fs.rmSync(path.join(places.data[0], "Cache"), { recursive: true });
  log();
  const found = await scan(places);
  assert.equal(status(found, "Hidden device check"), "CANNOT TELL");
});

test("finds a Windows Store install and its moved data", async () => {
  const local = path.join(root, "Local [x]");
  const programs = path.join(root, "Program Files");
  const profile = path.join(local, "Claude-Data", "claude_pzs8sxrjxfjjc");
  const store = path.join(programs, "WindowsApps");
  const resources = (v) => path.join(store, `Claude_${v}.0_x64__pzs8sxrjxfjjc`, "app", "resources");
  const old = path.join(profile, "from-old-data-folder");
  for (const dir of [path.join(profile, "Cache", "Cache_Data"), old, path.join(local, "Claude", "Logs"), resources("20.3155.1"), resources("20.10192.1")]) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(profile, "Cache", "Cache_Data", "data_3"), `\0\0${CHAT}\0`);
  fs.writeFileSync(path.join(old, "umber-finch.json"), "{}");
  fs.writeFileSync(path.join(resources("20.3155.1"), "app.asar"), "umber-finch");
  fs.writeFileSync(path.join(resources("20.10192.1"), "app.asar"), "siftCdnHost");
  fs.writeFileSync(path.join(local, "Claude", "Logs", "main.log"),
    "2026-12-14 09:00:00 [info] C:\\Program Files\\WindowsApps\\Claude_20.3155.1.0_x64__pzs8sxrjxfjjc\\app\r\n"
    + "2026-12-30 09:00:00 [info] Starting app {\r\n  appVersion: '20.10192.1',\r\n");
  if (process.platform !== "win32") fs.chmodSync(store, 0o311);
  const found = await scan(defaultPlaces("win32", { LOCALAPPDATA: local, APPDATA: path.join(root, "Roaming"), ProgramFiles: programs, CLAUDE_CONFIG_DIR: root }, root))
    .finally(() => fs.chmodSync(store, 0o755));
  assert.equal(found.claude_found, true);
  assert.equal(found.sift.requests, 1);
  assert.deepEqual(found.umber_finch.marker_files, ["umber-finch.json"]);
  assert.deepEqual(found.installed_app.contains, { sift: true, umber_finch: false, glistening_summit: false });
  assert.equal(status(found, "Sift tracker"), "LIKELY ACTIVE");
});

test("checks only the newest version of a regular Windows install", () => {
  for (const v of ["app-19.9903.1", "app-19.39161.4", "app-20.3155.2"]) fs.mkdirSync(path.join(root, "AnthropicClaude", v), { recursive: true });
  const { app } = defaultPlaces("win32", { LOCALAPPDATA: root, APPDATA: root }, root);
  assert.deepEqual(app, [path.join(root, "AnthropicClaude", "app-20.3155.2", "resources")]);
});

test("finds Claude's files on Linux", async () => {
  const profile = path.join(root, ".config", "Claude");
  fs.mkdirSync(path.join(profile, "Cache", "Cache_Data"), { recursive: true });
  fs.mkdirSync(path.join(profile, "logs"));
  fs.writeFileSync(path.join(profile, "Cache", "Cache_Data", "a_0"), simple(CHAT));
  fs.writeFileSync(path.join(profile, "logs", "main.log"), "2026-12-20 09:00:00 [info] Starting app {\n  appVersion: '20.3155.1',\n");
  const found = await scan({ ...defaultPlaces("linux", {}, root), app: [] });
  assert.equal(found.sift.requests, 1);
  assert.deepEqual(found.umber_finch.affected_versions_started, ["20.3155.1"]);
});

test("checks the code in the installed version", async () => {
  const code = async () => status(await scan(places), "Hidden check code");
  assert.equal(await code(), "CANNOT TELL");
  app("clean");
  assert.equal(await code(), "REMOVED");
  app("xx umber-finch xx cai_glistening_summit");
  assert.equal(await code(), "UPDATE NOW");
  assert.equal(status(await scan(places), "Glistening Summit"), "PRESENT");
});

test("logs must cover the hidden check without a gap", async () => {
  const check = async () => status(await scan(places), "Hidden device check");
  const newer = path.join(root, "logs2");
  fs.mkdirSync(newer);
  places.logs.push(newer);
  const write = (dir, ...days) => fs.writeFileSync(path.join(dir, "main.log"), days.map((d) => `${d} 09:00:00 [info] hi\n`).join(""));
  write(places.logs[0], "2026-11-01");
  write(newer, "2026-12-30");
  assert.equal(await check(), "CANNOT TELL");
  write(places.logs[0], "2026-12-01", "2026-12-20");
  write(newer, "2026-12-21", "2026-12-30");
  assert.equal(await check(), "NO TRACE");
});

test("ignores log lines that only name the hidden check", async () => {
  log({ extra: "2026-12-21 09:00:00 [info] opened /code/[umber-finch] worker forked/Umber-Finch-check\n" });
  assert.equal(status(await scan(places), "Hidden device check"), "NO TRACE");
});

test("ignores web pages that only quote a tracker address", async () => {
  cache("data_3", "<p>https://s-cdn.anthropic.com/images/123.gif?example</p>");
  assert.equal((await scan(places)).sift.requests, 0);
});

test("shows a hidden check even when only the logs are left", async () => {
  fs.rmSync(places.data[0], { recursive: true });
  log({ extra: "2026-12-21 09:00:00 [info] [umber-finch] worker forked\n" });
  assert.match(render(await scan(places), { version: "x" }), /LIKELY RAN/);
});

const noBlocking = (process.platform === "win32" || process.getuid?.() === 0) && "can't block files here";
test("never calls something clean when it couldn't be read", { skip: noBlocking }, async () => {
  app("clean");
  cache("a_0", simple(CHAT));
  const folder = path.join(places.data[0], "Cache", "Cache_Data");
  fs.chmodSync(folder, 0);
  const blocked = await scan(places).finally(() => fs.chmodSync(folder, 0o755));
  assert.equal(status(blocked, "Sift tracker"), "CANNOT TELL");
  assert.match(render(blocked, { version: "x" }), /could not be opened/);
  fs.rmSync(path.join(folder, "a_0"));
  cache("c_0", "unrelated");
  app("siftCdnHost", "ion-dist.asar");
  fs.chmodSync(path.join(places.app[0], "ion-dist.asar"), 0);
  const partly = await scan(places);
  assert.deepEqual(["Sift tracker", "Hidden check code"].map((name) => status(partly, name)), ["CANNOT TELL", "CANNOT TELL"]);
  fs.chmodSync(places.data[0], 0);
  const noData = await scan(places).finally(() => fs.chmodSync(places.data[0], 0o755));
  assert.match(render(noData, { version: "x" }), /data folder could not be opened/);
});

test("hides session IDs and removes control codes", async () => {
  cache("a_0", simple("https://s-cdn.anthropic.com/images/1.gif?bk=k&uu=x&t=%1B%5B2Jhello&%1B%5B31m=1"
    + "&u=https%3A%2F%2Fclaude.ai%2Fcode%2Fsession_01MadeUpExampleValue99"));
  const text = render(await scan(places, { showValues: true }), { version: "x", showValues: true });
  assert.match(text, /claude\.ai\/code\/<id hidden>/);
  assert.ok(!text.includes("\u001b") && !text.includes("MadeUpExample"));
});

test("fits the window and starts with a plain answer", async () => {
  cache("a_0", simple(CHAT));
  log();
  app("clean");
  const found = await scan(places);
  for (const width of [60, 80, 200]) {
    for (const details of [false, true]) {
      const lines = render(found, { version: "x", width, details }).split("\n");
      assert.ok(lines.every((line) => line.length < Math.min(width, 100)), `${width}`);
      assert.ok(lines.every((line) => line === line.trimEnd()));
    }
  }
  const plain = render(found, { version: "x" });
  assert.match(plain, /TRACKING YOU\?[^]*It sent details about this computer to Sift/);
  assert.equal(render(found, { version: "x", color: true }).replace(/\u001b\[[\d;]*m/g, ""), plain);
  const later = new Date();
  later.setDate(later.getDate() + 30);
  assert.match(render(found, { version: "x", today: later }), /Probably not now/);
});

test("uses the first installed app, not a leftover copy", async () => {
  const old = path.join(root, "old");
  fs.mkdirSync(old);
  fs.writeFileSync(path.join(old, "app.asar"), "umber-finch");
  app("clean");
  places.app.push(old);
  assert.equal(status(await scan(places), "Hidden check code"), "REMOVED");
});

test("--data-dir doesn't mix in other logs", () => {
  const inside = path.join(places.data[0], "logs");
  fs.mkdirSync(inside);
  fs.writeFileSync(path.join(inside, "main.log"), "2026-12-20 09:00:00 [info] hi\n");
  const { stdout } = spawnSync(process.execPath, [CLI, "--json", "--data-dir", places.data[0], "--app-dir", places.app[0], "--code-dir", places.telemetry], { encoding: "utf8" });
  assert.deepEqual(JSON.parse(stdout).logs.log_days, ["2026-12-20", "2026-12-20"]);
});

test("AI instructions use this exact version", () => {
  const read = (name) => fs.readFileSync(fileURLToPath(new URL(`../${name}`, import.meta.url)), "utf8");
  const { version } = JSON.parse(read("package.json"));
  for (const name of ["README.md", "AGENTS.md", "skills/claude-tracker-check/SKILL.md"]) {
    assert.ok(read(name).includes(`claude-tracker-check@${version} --json`), name);
  }
});

test("lists ID cookies without their values", { skip: !sqlite && "needs a newer Node.js" }, async () => {
  const db = new sqlite.DatabaseSync(path.join(places.data[0], "Cookies"));
  db.exec("create table cookies(name, host_key, creation_utc integer, value)");
  db.exec("insert into cookies values('__ssid', '.claude.ai', 13421851200000000, 'SECRET'), ('sessionKey', '.claude.ai', 13421851200000000, 'SECRET')");
  db.close();
  const found = await scan(places);
  const text = JSON.stringify(found);
  if (found.problems.length) assert.match(found.problems[0], /could not be read/);
  else assert.match(found.id_cookies[0].created, /^2026-/);
  assert.ok(!text.includes("SECRET") && !text.includes("sessionKey"));
});

test("a broken cookie file doesn't stop the check", async () => {
  fs.writeFileSync(path.join(places.data[0], "Cookies"), "not a database ".repeat(100));
  assert.equal((await scan(places)).problems.length, 1);
});

test("lists only item names from Claude Code events", async () => {
  fs.writeFileSync(path.join(places.telemetry, "1p_failed_events.x.json"),
    `${JSON.stringify({ event_data: { event_name: "made_up", device_id: "SECRET" } })}\nnot json\n[]\nnull\n`);
  const found = await scan(places);
  assert.equal(found.claude_code.unsent_events, 1);
  assert.deepEqual(found.claude_code.item_names, ["device_id", "event_name"]);
  assert.ok(!JSON.stringify(found).includes("SECRET"));
});

test("works when Claude isn't installed", async () => {
  const missing = path.join(root, "missing");
  const found = await scan({ data: [missing], app: [missing], logs: [missing], telemetry: missing });
  assert.match(render(found, { version: "x" }), /were not found/);
});

test("finds the usual folders on each system", () => {
  assert.match(defaultPlaces("darwin", {}, "/h").data[0], /Application Support/);
  assert.match(defaultPlaces("linux", {}, "/h").data[0], /\.config/);
  assert.match(defaultPlaces("win32", { APPDATA: "/r", LOCALAPPDATA: "/l" }, "/h").data[0], /Claude$/);
});

test("changes nothing and never replaces a report", () => {
  cache("a_0", simple(CHAT));
  log();
  const snapshot = () => JSON.stringify(fs.readdirSync(places.data[0], { recursive: true }).sort()
    .map((n) => { const s = fs.statSync(path.join(places.data[0], n)); return [n, s.size, s.mtimeMs]; }));
  const before = snapshot();
  const out = path.join(root, "report.txt");
  assert.equal(run("--out", out).status, 0);
  const saved = fs.readFileSync(out, "utf8");
  assert.equal(run("--json", "--out", out).status, 1);
  assert.equal(fs.readFileSync(out, "utf8"), saved);
  assert.equal(snapshot(), before);
});

test("the command's options work", () => {
  assert.equal(JSON.parse(run("--json").stdout).contains_personal_values, false);
  assert.match(run("--request").stdout, /privacy@anthropic\.com/);
  assert.match(run("--help").stdout, /--details/);
  assert.equal(run("--nope").status, 2);
});

test("has no network code and no outside packages", () => {
  const dir = fileURLToPath(new URL("..", import.meta.url));
  const files = ["bin/cli.js", ...fs.readdirSync(path.join(dir, "src")).map((n) => `src/${n}`)];
  for (const file of files) {
    const text = fs.readFileSync(path.join(dir, file), "utf8");
    assert.doesNotMatch(text, /\bfetch\s*\(|WebSocket|XMLHttpRequest|node:(https?|http2|net|tls|dgram|dns|child_process)/, file);
    for (const [, from] of text.matchAll(/(?:from|import\()\s*"([^"]+)"/g)) assert.match(from, /^(node:|\.)/, file);
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.scripts.postinstall ?? pkg.scripts.install ?? pkg.scripts.preinstall, undefined);
});
