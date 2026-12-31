import { EYE, bigNumber, bigWord } from "./art.js";
import { GROUP_COLORS, SHORT } from "./facts.js";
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


function answer(list) {
  const [sift, umber, code] = list.map((r) => r.status);
  if (sift === "STILL ACTIVE") return ["YES", "It sent details about this computer to Sift, a fraud-detection company, in the last 7 days."];
  if (code === "UPDATE NOW") return ["YES", "The hidden device check's code is still in your app. Update Claude."];
  if (sift === "LIKELY ACTIVE") return ["MAYBE", "Probably. The Sift tracker is in your app, and it has sent details before."];
  if (umber === "LIKELY RAN") return ["MAYBE", "The hidden device check likely ran on this computer."];
  if (sift === "BUILT IN") return ["MAYBE", "The Sift tracker is in your app, but no saved requests were found."];
  if (umber === "TRACE FOUND") return ["MAYBE", "There is a trace of the hidden device check."];
  if (list.some((r) => r.status === "CANNOT TELL")) return ["MAYBE", "Can't tell. Some of the files needed for an answer are missing."];
  if (sift === "FOUND BEFORE") return ["MAYBE", "Probably not now, but the Sift tracker was active before."];
  return ["NO SIGN", "Nothing was found on this computer. That isn't proof."];
}

const TONES = { YES: [196, 196, 202, 202, 208, 214], MAYBE: [214, 214, 208, 208, 202, 202], "NO SIGN": [40, 41, 42, 37, 38, 33] };

function wrap(text, width) {
  const lines = [""];
  for (const word of text.match(/(?:<id hidden>|\S)+/g) ?? []) {
    const line = lines.at(-1);
    if (line && line.length + word.length + 1 > width) lines.push(word);
    else lines[lines.length - 1] = line ? `${line} ${word}` : word;
  }
  return lines;
}

export function render(scan, { version, details = false, showValues = false, color = false, width = 80, today } = {}) {
  const size = Math.min(Math.max(width, 50), 100) - 1;
  const paint = (text, code) => (color && text ? `\u001b[${code}m${text}\u001b[0m` : text);
  const dim = (text) => paint(text, 2);
  const out = [paint(`claude-tracker-check ${version}`, 1), dim("Read-only. Nothing left your computer.")];
  const title = (text) => out.push("", "", paint(text, 1), "");
  const say = (text, style = (t) => t, indent = 2) => {
    for (const line of wrap(text, size - indent)) out.push(" ".repeat(indent) + style(line));
  };
  const row = (label, text, { pad = 19, code = 36, indent = 2 } = {}) => {
    const start = Math.max(pad, label.length + 2);
    wrap(text, size - indent - start).forEach((line, i) => {
      out.push(" ".repeat(indent) + (i ? " ".repeat(start) : paint(label, code) + " ".repeat(start - label.length)) + line);
    });
  };

  if (!scan.claude_found) {
    out.push("");
    say("Claude desktop's files were not found on this computer.");
    say("If they are somewhere else, use --data-dir. See --help.");
    return out.join("\n");
  }

  const { sift, umber_finch: umber, claude_code: code } = scan;
  const list = results(scan, today);
  const [word, verdict] = answer(list);
  const tone = (n) => `1;38;5;${TONES[word][n]}`;
  out.push("", "", `  ${paint("IS CLAUDE DESKTOP STILL TRACKING YOU?", 1)}`, "");
  const letters = bigWord(word);
  if (2 + EYE[0].length + 4 + letters[0].length <= size) {
    EYE.forEach((line, i) => {
      const lid = tone(Math.min(i, 5));
      const middle = paint(line.slice(9, 18), i && i < 6 ? 1 : lid);
      const letter = letters[i] ? `    ${paint(letters[i].trimEnd(), tone(i))}` : "";
      out.push(`  ${paint(line.slice(0, 9), lid)}${middle}${paint(letter ? line.slice(18) : line.slice(18).trimEnd(), lid)}${letter}`);
    });
  } else letters.forEach((line, i) => out.push(`  ${paint(line.trimEnd(), tone(i))}`));
  out.push("");
  say(verdict, (line) => paint(line, 1));

  const groups = new Map();
  for (const item of sift.items) groups.set(item.group, [...(groups.get(item.group) ?? []), item]);
  if (sift.requests) {
    const tiles = [
      [sift.requests, "requests saved", "on this computer", 196],
      [sift.requests_with_user_id, "carried your", "user ID", 208],
      [sift.items.length, "different", "details sent", 201],
      [sift.requests_from_specific_pages, "from a chat or", "other specific page", 45],
    ].map(([n, first, second, shade]) => [...bigNumber(n).map((line) => [line, `1;38;5;${shade}`]), [first, 1], [second, 2]]);
    const tile = Math.max(19, ...tiles.map((t) => t[0][0].length + 2));
    const fit = Math.max(1, Math.floor((size - 2) / tile));
    const each = fit === 3 ? 2 : fit;
    for (let from = 0; from < tiles.length; from += each) {
      out.push("");
      const shown = tiles.slice(from, from + each);
      for (let line = 0; line < 5; line++) {
        out.push(`  ${shown.map((t, i) => {
          const [text, style] = t[line];
          const last = i === shown.length - 1;
          return paint(text.trimEnd(), style) + (last ? "" : " ".repeat(tile - text.trimEnd().length));
        }).join("")}`.trimEnd());
      }
    }
    out.push("");
    const most = Math.max(...[...groups.values()].map((items) => items.length));
    const long = Math.min(20, most);
    for (const [group, items] of groups) {
      const bar = "▇".repeat(Math.max(1, Math.round((items.length / most) * long)));
      const room = size - 2 - 20 - long - 5;
      let examples = "";
      for (const item of items) {
        const next = SHORT[item.code] && `${examples}${examples ? ", " : ""}${SHORT[item.code]}`;
        if (next && next.length <= room) examples = next;
      }
      const count = String(items.length).padStart(3);
      out.push(`  ${group.padEnd(20)}${paint(bar, `38;5;${GROUP_COLORS[group] ?? 244}`)}${" ".repeat(long - bar.length)}${paint(count, 1)}${examples ? `  ${dim(examples)}` : ""}`);
    }
  }
  out.push("");
  for (const { name, status, detail } of list) row(`● ${status}`, `${name}: ${detail}`, { pad: 17, code: `1;${COLORS[status]}` });
  const extras = [];
  if (scan.id_cookies.length) extras.push(plural(scan.id_cookies.length, "long-term ID"));
  if (code.unsent_events) extras.push(plural(code.unsent_events, "unsent Claude Code event"));
  if (extras.length) row("● ALSO SAVED", extras.join(" and "), { pad: 17, code: "1;36" });

  if (details || showValues) {
    if (sift.requests) {
      title("EVERYTHING THAT WAS SENT");
      say("To Sift, through s-cdn.anthropic.com. Old requests get erased, so there may have been more.", dim);
      for (const [group, items] of groups) {
        out.push("");
        say(group, (line) => paint(line, `1;38;5;${GROUP_COLORS[group] ?? 244}`));
        for (const item of items) {
          const values = item.values ? `: ${item.values.map((v) => v.slice(0, 100) || "(empty)").join("; ")}` : "";
          row(item.code, item.meaning + values, { pad: 6, code: 2, indent: 4 });
        }
      }
    }
    if (scan.id_cookies.length) {
      title("LONG-TERM IDS SAVED BY CLAUDE'S APP");
      for (const cookie of scan.id_cookies) row(cookie.name, `${cookie.meaning}, since ${cookie.created}`, { pad: 21 });
    }
    if (code.unsent_events) {
      title("CLAUDE CODE");
      say(`${plural(code.unsent_events, "usage event")} that failed to send ${code.unsent_events === 1 ? "is" : "are"} saved here. Sent events are not kept.`);
      row("Items in them", code.item_names.join(", "));
    }
  }
  if (details && (umber.marker_files.length || umber.log_mentions || umber.affected_versions_started.length)) {
    title("HIDDEN DEVICE CHECK");
    row("Marker files", umber.marker_files.join(", ") || "none");
    row("Log lines", `${umber.log_mentions} mention it, ${umber.log_starts} show it start`);
    row("Affected versions", `${umber.affected_versions_started.join(", ") || "none"}`);
  }

  const unreadable = sift.cache_files_unreadable + scan.logs.log_files_unreadable + code.files_unreadable;
  const notes = [...scan.problems];
  if (unreadable) notes.push(`${plural(unreadable, "file")} could not be read. Quit Claude and try again.`);
  if (sift.cache_folders_blocked) notes.push("A cache folder could not be opened. Check that your terminal is allowed to read it.");
  if (notes.length) {
    title("NOT CHECKED");
    for (const note of notes) row("-", note, { pad: 2, code: 33 });
  }

  out.push("");
  if (scan.installed_app.contains.umber_finch) row("Update Claude", "This removes the hidden check's code");
  row("Check yours", "npx claude-tracker-check", { code: "1;38;5;214" });
  if (!details && !showValues) row("See everything", "npx claude-tracker-check --details");
  row("Get your data", "npx claude-tracker-check --request");
  out.push("");
  say("Only shows traces on this computer. Old requests get erased.", dim);
  if (showValues) say("PRIVATE: this report shows your own values. Don't post it.", (line) => paint(line, "1;31"));
  else say("Your IDs and personal values are hidden. Read this before you share it.", dim);
  return out.join("\n");
}
