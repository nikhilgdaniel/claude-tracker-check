import { day } from "./scan.js";

export const REQUEST = `To: privacy@anthropic.com
Subject: Request for my personal data

Please tell me whether my account or devices were included in the device check
that ran from December 15 to 27, 2026, or in the similar mobile test.

Please send me a copy of the personal data you hold about me, including device
identifiers and fingerprints, and tell me what was shared with Sift or other
fraud-prevention vendors, and why.

Please then delete this data and ask those vendors to delete it. If you must
keep any of it, tell me what, why and for how long.

(Send it from the email address on your Claude account. Your rights depend on
where you live.)`;

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

function siftResult({ sift, installed_app: app }, today) {
  const built = app.contains.sift;
  if (sift.requests) {
    const weekAgo = new Date(today);
    weekAgo.setDate(weekAgo.getDate() - 7);
    const recent = sift.last_saved && sift.last_saved >= day(weekAgo);
    const saved = `${plural(sift.requests, "saved request")}${sift.last_saved ? `, latest ${sift.last_saved}` : ""}`;
    if (recent) return ["STILL ACTIVE", saved];
    if (built) return ["LIKELY ACTIVE", `${saved}. Its settings are in your version`];
    return ["FOUND BEFORE", `${saved}. ${app.fully_read ? "Its settings are not in your version" : "Your installed app was not fully checked"}`];
  }
  if (built) return ["BUILT IN", "Its settings are in your version, but no saved requests were found"];
  if (!sift.cache_files_checked || sift.cache_files_unreadable || sift.cache_folders_blocked) return ["CANNOT TELL", "Claude's saved requests could not be fully checked"];
  return app.fully_read ? ["NOT FOUND", "No saved requests, and no settings in your version. Reassuring, not proof"]
    : ["CANNOT TELL", "No saved requests, but your installed app was not fully checked"];
}

function umberResult({ umber_finch: umber }) {
  const used = umber.affected_versions_started.length ? "You used an affected version" : "No affected version seen in your logs";
  if (umber.log_starts) return ["LIKELY RAN", `Your logs show it starting ${plural(umber.log_starts, "time")}`];
  if (umber.marker_files.some((name) => name.startsWith("umber-finch-3"))) return ["LIKELY RAN", "Researchers say the file found means a report was accepted"];
  if (umber.marker_files.length || umber.log_mentions) return ["TRACE FOUND", "Your app may have asked to run it. This does not prove it ran"];
  if (umber.logs_cover_test) return ["NO TRACE", `${used}. Reassuring, not proof`];
  return ["CANNOT TELL", `Your logs don't cover the whole test. ${used}`];
}

function codeResult({ installed_app: app }) {
  if (!app.found_app) return ["CANNOT TELL", "Your installed app was not found"];
  if (app.contains.umber_finch) return ["UPDATE NOW", "Its code is still in your version"];
  if (!app.fully_read) return ["CANNOT TELL", "Part of your installed app could not be read"];
  return ["REMOVED", "Its code is not in your version"];
}

export function results(scan, today = new Date()) {
  const row = (name, [status, detail]) => ({ name, status, detail });
  const out = [
    row("Sift tracker", siftResult(scan, today)),
    row("Hidden device check", umberResult(scan)),
    row("Hidden check code", codeResult(scan)),
  ];
  if (scan.installed_app.contains.glistening_summit) {
    out.push(row("Glistening Summit", ["PRESENT", "A second browser check is in your version. Researchers say it was switched off"]));
  }
  return out;
}

const COLORS = { "STILL ACTIVE": 31, "LIKELY ACTIVE": 31, "UPDATE NOW": 31, "TRACE FOUND": 31, "LIKELY RAN": 31, "BUILT IN": 33, "FOUND BEFORE": 33, PRESENT: 33, "CANNOT TELL": 33, "NO TRACE": 32, REMOVED: 32, "NOT FOUND": 32 };

export function render(scan, { version, details = false, showValues = false, color = false, today } = {}) {
  const paint = (text, code) => (color ? `\u001b[${code}m${text}\u001b[0m` : text);
  const out = [`claude-tracker-check ${version}`, "Read-only. Nothing left your computer.", ""];
  if (!scan.claude_found) {
    return [...out, "Claude desktop's files were not found on this computer.",
      "If they are somewhere else, use --data-dir. See --help."].join("\n");
  }
  out.push(paint("AM I STILL AFFECTED?", 1));
  for (const { name, status, detail } of results(scan, today)) {
    out.push(`  ${paint(status.padEnd(14), COLORS[status])} ${name}: ${detail}`);
  }

  const { sift, umber_finch: umber, claude_code: code } = scan;
  if (sift.requests) {
    const groups = new Map();
    for (const item of sift.items) groups.set(item.group, [...(groups.get(item.group) ?? []), item]);
    out.push("", paint("WHAT WAS SENT ABOUT YOU", 1),
      `  ${plural(sift.items.length, "item")} to s-cdn.anthropic.com, the address used for Sift, a fraud-detection company`,
      `  Requests with your user ID: ${sift.requests_with_user_id} of ${sift.requests}`,
      `  Requests from a specific page, such as a chat: ${sift.requests_from_specific_pages} of ${sift.requests}`);
    for (const [group, items] of groups) {
      if (details || showValues) {
        out.push(`  ${group}`);
        for (const item of items) {
          const values = item.values ? `: ${item.values.map((v) => v.slice(0, 100) || "(empty)").join("; ")}` : "";
          out.push(`    - ${item.meaning} [${item.code}]${values}`);
        }
      } else if (group !== "Tracker's own") {
        const names = [...new Set(items.map((i) => i.meaning.replace(/ \((second check|hashed).*\)$/, "")))];
        const more = names.length > 4 ? `, and ${names.length - 4} more` : "";
        out.push(`  - ${group}: ${names.slice(0, 4).join(", ")}${more}`);
      }
    }
    out.push("  Old requests get erased, so the real number may be higher.");
  }

  if (scan.id_cookies.length) {
    out.push("", paint("LONG-TERM ID COOKIES", 1));
    for (const cookie of scan.id_cookies) out.push(`  - ${cookie.name}: ${cookie.meaning}, since ${cookie.created}`);
  }
  if (code.unsent_events) {
    out.push("", paint("CLAUDE CODE", 1),
      `  ${plural(code.unsent_events, "usage event")} that failed to send ${code.unsent_events === 1 ? "is" : "are"} saved here. Sent events are not kept.`);
    if (details || showValues) out.push(`  Items in them: ${code.item_names.join(", ")}`);
  }
  if (details && (umber.marker_files.length || umber.log_mentions || umber.affected_versions_started.length)) {
    out.push("", paint("HIDDEN DEVICE CHECK", 1),
      `  Marker files: ${umber.marker_files.join(", ") || "none"}`,
      `  Log lines that mention it: ${umber.log_mentions}, showing it start: ${umber.log_starts}`,
      `  Affected versions you used: ${umber.affected_versions_started.join(", ") || "none"}`);
  }

  const unreadable = sift.cache_files_unreadable + scan.logs.log_files_unreadable + code.files_unreadable;
  const notes = [...scan.problems];
  if (unreadable) notes.push(`${plural(unreadable, "file")} could not be read. Quit Claude and try again.`);
  if (sift.cache_folders_blocked) notes.push("A cache folder could not be opened. Check that your terminal is allowed to read it.");
  if (notes.length) out.push("", paint("NOT CHECKED", 1), ...notes.map((n) => `  - ${n}`));

  out.push("", paint("WHAT YOU CAN DO", 1));
  if (scan.installed_app.contains.umber_finch) out.push("  - Update Claude to remove the hidden check's code.");
  out.push("  - Ask Anthropic for your data: npx github:nikhilgdaniel/claude-tracker-check --request");
  if (!details && !showValues && sift.requests) out.push("  - See every item: npx github:nikhilgdaniel/claude-tracker-check --details");
  out.push("", "This shows traces on this computer. Only Anthropic can say what it holds on you.",
    showValues ? "PRIVATE: this report shows your own values. Don't post it."
      : "Your IDs and personal values are hidden. Read this before you share it.");
  return out.join("\n");
}
