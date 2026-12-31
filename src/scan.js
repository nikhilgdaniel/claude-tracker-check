import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ALWAYS_HIDDEN, BUILD_MARKERS, COOKIES, FIELDS, UMBER_TEST, UMBER_VERSIONS } from "./facts.js";

const TRACKER_URL = "https://s-cdn.anthropic.com/images/";
const SIMPLE_CACHE_MAGIC = Buffer.from("305c72a71b6dfbfc", "hex");
const CHUNK = 8 * 1024 * 1024;
const OVERLAP = 64 * 1024;
const GENERAL_PAGE = /^\/(new|login|logout|explore|recents|settings|projects|code|artifacts)?\/?$/;
const ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f-]{22,}|\b[0-9a-f]{24,}\b/gi;

const isDir = (p) => fs.statSync(p, { throwIfNoEntry: false })?.isDirectory() ?? false;
const isFile = (p) => fs.statSync(p, { throwIfNoEntry: false })?.isFile() ?? false;
const list = (p) => { try { return fs.readdirSync(p).sort(); } catch { return []; } };
const pad = (n) => String(n).padStart(2, "0");
export const day = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function defaultPlaces(platform = process.platform, env = process.env, home = os.homedir()) {
  const code = path.join(env.CLAUDE_CONFIG_DIR || path.join(home, ".claude"), "telemetry");
  if (platform === "darwin") {
    const app = "Applications/Claude.app/Contents/Resources";
    return {
      data: [path.join(home, "Library/Application Support/Claude")],
      app: [path.join("/", app), path.join(home, app)],
      logs: [path.join(home, "Library/Logs/Claude")],
      telemetry: code,
    };
  }
  if (platform === "win32") {
    const roaming = env.APPDATA || path.join(home, "AppData", "Roaming");
    const local = env.LOCALAPPDATA || path.join(home, "AppData", "Local");
    const packages = path.join(local, "Packages");
    const data = [path.join(roaming, "Claude"),
      ...list(packages).filter((n) => n.startsWith("Claude_"))
        .map((n) => path.join(packages, n, "LocalCache", "Roaming", "Claude"))];
    const installs = path.join(local, "AnthropicClaude");
    return {
      data,
      app: list(installs).filter((n) => n.startsWith("app-")).map((n) => path.join(installs, n, "resources")),
      logs: data.map((d) => path.join(d, "logs")),
      telemetry: code,
    };
  }
  const data = [path.join(env.XDG_CONFIG_HOME || path.join(home, ".config"), "Claude")];
  return {
    data,
    app: ["/usr/lib/claude-desktop/resources", "/opt/Claude/resources"],
    logs: data.map((d) => path.join(d, "logs")),
    telemetry: code,
  };
}

function readPieces(fd, size, visit) {
  const buffer = Buffer.allocUnsafe(Math.min(size, CHUNK) || 1);
  for (let start = 0; start < size; start += CHUNK - OVERLAP) {
    const length = fs.readSync(fd, buffer, 0, buffer.length, start);
    const last = start + length >= size;
    if (visit(buffer.subarray(0, length), last) === false || last || !length) return;
  }
}

function trackerUrls(bytes, last = true) {
  const urls = [];
  for (let at = bytes.indexOf(TRACKER_URL); at !== -1; at = bytes.indexOf(TRACKER_URL, at + 1)) {
    let end = at;
    while (end < bytes.length && bytes[end] > 0x20 && bytes[end] < 0x7f) end++;
    if (end === bytes.length && !last) continue;
    const url = bytes.toString("latin1", at, end).split("GIF8")[0];
    if (/\/images\/\d+\.gif\?./.test(url)) urls.push(url);
  }
  return urls;
}

async function readCacheFile(file, scratch) {
  const handle = await fs.promises.open(file, "r");
  try {
    const info = await handle.stat();
    if (!info.isFile()) return [];
    const { bytesRead } = await handle.read(scratch, 0, scratch.length, 0);
    if (bytesRead >= 24 && scratch.subarray(0, 8).equals(SIMPLE_CACHE_MAGIC)) {
      const end = Math.min(24 + scratch.readUInt32LE(12), bytesRead);
      return trackerUrls(scratch.subarray(24, end)).map((url) => [url, day(info.mtime)]);
    }
    const found = [];
    readPieces(handle.fd, info.size, (piece, last) => { found.push(...trackerUrls(piece, last).map((url) => [url, null])); });
    return found;
  } finally {
    await handle.close();
  }
}

export async function scanSift(dataDirs, showValues) {
  const caches = dataDirs.flatMap((base) => [path.join(base, "Cache", "Cache_Data"),
    ...list(path.join(base, "Partitions")).map((n) => path.join(base, "Partitions", n, "Cache", "Cache_Data"))]);
  const files = caches.flatMap((cache) => list(cache).map((name) => path.join(cache, name)));
  const requests = new Map();
  let unreadable = 0;
  let next = 0;
  await Promise.all(Array.from({ length: 16 }, async () => {
    const scratch = Buffer.allocUnsafe(OVERLAP);
    while (next < files.length) {
      const file = files[next++];
      try {
        for (const [url, date] of await readCacheFile(file, scratch)) {
          if (!requests.has(url)) requests.set(url, date);
        }
      } catch { unreadable++; }
    }
  }));

  const values = new Map();
  let withUserId = 0;
  let specificPages = 0;
  for (const url of requests.keys()) {
    const query = new URL(url).searchParams;
    for (const [code, value] of query) {
      if (!values.has(code)) values.set(code, new Map());
      values.get(code).set(value, (values.get(code).get(value) ?? 0) + 1);
    }
    if (query.get("ui")) withUserId++;
    let page = "/";
    try { page = new URL(query.get("u")).pathname; } catch {}
    if (!GENERAL_PAGE.test(page)) specificPages++;
  }
  const order = Object.keys(FIELDS);
  const place = (code) => (order.includes(code) ? order.indexOf(code) : order.length);
  const items = [...values].sort(([a], [b]) => place(a) - place(b)).map(([code, counts]) => {
    const [group, meaning] = Object.hasOwn(FIELDS, code) ? FIELDS[code] : ["Unknown", "Not documented"];
    const item = { code, group, meaning, requests: [...counts.values()].reduce((a, b) => a + b, 0) };
    if (showValues) {
      item.values = ALWAYS_HIDDEN.has(code) ? ["<id hidden>"]
        : [...counts].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([value]) => value.replace(ID, "<id hidden>"));
    }
    return item;
  });
  const dates = [...requests.values()].filter(Boolean).sort();
  return {
    requests: requests.size,
    first_saved: dates[0] ?? null,
    last_saved: dates.at(-1) ?? null,
    requests_with_user_id: withUserId,
    requests_from_specific_pages: specificPages,
    items,
    cache_files_checked: files.length,
    cache_files_unreadable: unreadable,
  };
}

export async function scanCookies(dataDirs) {
  const files = dataDirs.flatMap((d) => [path.join(d, "Cookies"), path.join(d, "Network", "Cookies")]).filter(isFile);
  if (!files.length) return { cookies: [], problems: [] };
  let DatabaseSync;
  try {
    ({ DatabaseSync } = await import("node:sqlite"));
  } catch {
    return { cookies: [], problems: ["ID cookies were not checked, because that needs a newer version of Node.js."] };
  }
  const cookies = [];
  const problems = [];
  for (const file of files) {
    let db;
    try {
      const url = pathToFileURL(file);
      url.search = "?mode=ro&immutable=1";
      db = new DatabaseSync(url, { readOnly: true });
      const names = Object.keys(COOKIES);
      const rows = db.prepare(`select name, host_key as site, creation_utc / 1000000 - 11644473600 as created
        from cookies where name in (${names.map(() => "?").join(",")}) order by creation_utc`).all(...names);
      for (const row of rows) {
        cookies.push({ name: row.name, site: row.site, meaning: COOKIES[row.name], created: day(new Date(row.created * 1000)) });
      }
    } catch {
      problems.push("ID cookies could not be read. Quit Claude, update Node.js, then try again.");
    } finally {
      db?.close();
    }
  }
  return { cookies, problems };
}

export function scanLogs(logDirs) {
  const versions = new Map();
  let first = null;
  let last = null;
  let mentions = 0;
  let unreadable = 0;
  for (const dir of logDirs) {
    for (const name of list(dir).filter((n) => /^main.*\.log$/.test(n))) {
      let text;
      try { text = fs.readFileSync(path.join(dir, name), "latin1"); } catch { unreadable++; continue; }
      let current = null;
      for (const line of text.split("\n")) {
        const date = /^(20\d\d-\d\d-\d\d)[ T]/.exec(line)?.[1];
        if (date) {
          current = date;
          if (!first || date < first) first = date;
          if (!last || date > last) last = date;
        }
        if (/umber-finch/i.test(line)) mentions++;
        const version = /appVersion: '([\d.]+)'/.exec(line)?.[1];
        if (version && current) {
          const [from, to] = versions.get(version) ?? [current, current];
          versions.set(version, [current < from ? current : from, current > to ? current : to]);
        }
      }
    }
  }
  return {
    log_days: first ? [first, last] : null,
    versions_started: Object.fromEntries([...versions].sort((a, b) => a[1][0].localeCompare(b[1][0]))),
    umber_finch_mentions: mentions,
    log_files_unreadable: unreadable,
  };
}

export function scanUmberFinch(dataDirs, logs) {
  const markers = dataDirs.flatMap((d) => list(d).filter((n) => n.startsWith("umber-finch") && !n.endsWith(".bin")));
  const affected = Object.entries(logs.versions_started)
    .filter(([version, [from, to]]) => UMBER_VERSIONS.has(version) && from <= UMBER_TEST.end && to >= UMBER_TEST.start)
    .map(([version]) => version);
  const covered = Boolean(logs.log_days) && logs.log_days[0] <= UMBER_TEST.start && logs.log_days[1] >= UMBER_TEST.end;
  return {
    marker_files: markers,
    log_mentions: logs.umber_finch_mentions,
    affected_versions_started: affected,
    logs_cover_test: covered && !logs.log_files_unreadable,
  };
}

export function scanInstalledApp(appDirs) {
  const needles = Object.entries(BUILD_MARKERS).map(([name, text]) => [name, Buffer.from(text)]);
  const found = Object.fromEntries(needles.map(([name]) => [name, false]));
  const problems = [];
  let read = 0;
  for (const dir of appDirs.filter(isDir)) {
    for (const name of list(dir).filter((n) => n.endsWith(".asar") && isFile(path.join(dir, n)))) {
      try {
        const fd = fs.openSync(path.join(dir, name), "r");
        try {
          readPieces(fd, fs.fstatSync(fd).size, (piece) => {
            for (const [marker, needle] of needles) found[marker] ||= piece.includes(needle);
          });
        } finally { fs.closeSync(fd); }
        read++;
      } catch { problems.push(`${name} in the installed app could not be read.`); }
    }
  }
  return { found_app: read > 0, contains: found, problems };
}

export function scanClaudeCode(dir) {
  const types = new Set();
  const names = new Set();
  let events = 0;
  let unreadable = 0;
  for (const file of list(dir).filter((n) => n.startsWith("1p_failed_events") && n.endsWith(".json"))) {
    let text;
    try { text = fs.readFileSync(path.join(dir, file), "utf8"); } catch { unreadable++; continue; }
    for (const line of text.split("\n")) {
      let body;
      try { const event = JSON.parse(line); body = event?.event_data ?? event; } catch { continue; }
      if (!body || typeof body !== "object" || Array.isArray(body)) continue;
      events++;
      types.add(body.event_name);
      Object.keys(body).forEach((key) => names.add(key));
    }
  }
  return { unsent_events: events, event_types: types.size, item_names: [...names].sort(), files_unreadable: unreadable };
}

export async function scan(places, { showValues = false } = {}) {
  const logs = scanLogs(places.logs);
  const { cookies, problems } = await scanCookies(places.data);
  const app = scanInstalledApp(places.app);
  return {
    system: process.platform,
    claude_found: places.data.some(isDir),
    sift: await scanSift(places.data, showValues),
    umber_finch: scanUmberFinch(places.data, logs),
    logs,
    installed_app: { found_app: app.found_app, contains: app.contains },
    id_cookies: cookies,
    claude_code: scanClaudeCode(places.telemetry),
    problems: [...problems, ...app.problems],
  };
}
