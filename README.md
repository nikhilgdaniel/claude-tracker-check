# claude-tracker-check

Find out what trackers in the Claude desktop app recorded about you, and whether you're still affected.

```bash
npx github:nikhilgdaniel/claude-tracker-check
```

You need [Node.js](https://nodejs.org) 18 or later, and [Git](https://git-scm.com). Checking ID cookies needs a more recent version.

- **Read-only.** It doesn't change or delete any of Claude's files.
- **Offline.** Once it has been downloaded, it makes no network requests.
- **Private by default.** Your IDs and personal values are hidden.
- **Easy to inspect.** It uses no outside packages, and the code is short.

This is an unofficial project. It is not connected to Anthropic or Sift.

## What you'll see

This example is made up:

```text
AM I STILL AFFECTED?
  STILL ACTIVE   Sift tracker: 14 saved requests, latest 2026-12-30
  NO TRACE       Hidden device check: You used an affected version. Reassuring, not proof
  REMOVED        Hidden check code: Its code is not in your version

WHAT WAS SENT ABOUT YOU
  - Identity: User ID passed in by the app, Long-term device ID, Session ID
  - Fingerprint: How your computer draws a hidden image, Graphics card, ...
```

In PowerShell on Windows, if `npx` is blocked, type `npx.cmd` instead.

## Let your AI assistant run it

Paste this into an assistant that can run commands on your computer, such as Claude Code or Codex:

> Run `npx --yes github:nikhilgdaniel/claude-tracker-check#v0.3.0 --json` on my computer. It is a read-only privacy check. Tell me in plain language whether I'm still affected, what was sent about me, and what I can do. Separate what my files show from what Anthropic has confirmed and what researchers claim. Don't use `--show-values`, and don't send the results anywhere.

If your assistant can't run commands, such as ChatGPT in a browser, run `npx github:nikhilgdaniel/claude-tracker-check --details` yourself, read the report, and paste it in.

There is also a [skill](skills/claude-tracker-check/SKILL.md) for Claude Code. Copy the `skills/claude-tracker-check` folder into `~/.claude/skills`.

## Options

| Option | What it does |
|---|---|
| `--details` | Lists every item that was sent |
| `--show-values` | Shows your own values too. **Don't post this**, because it can include chat titles |
| `--request` | Prints a message asking Anthropic for your data and its deletion |
| `--json` | Prints the results as JSON |
| `--out <file>` | Also saves the report. It never replaces a file |
| `--help` | Shows all options, including ones for unusual folders |

## What the results mean

| Result | Meaning |
|---|---|
| `STILL ACTIVE` | Sift requests were saved in the last 7 days |
| `LIKELY ACTIVE` | There are saved requests, and the tracker's settings are in your version |
| `BUILT IN` | The settings are in your version, but no saved requests were found |
| `FOUND BEFORE` | There are saved requests, but no settings were found in your version |
| `LIKELY RAN` | Your logs show the hidden check starting, or there is a file that researchers say means a report was accepted |
| `TRACE FOUND` | There is a file or log line from the hidden check. This doesn't prove it ran |
| `NO TRACE` | Your logs cover the whole test and don't mention it. This isn't proof |
| `REMOVED` | The hidden check's code isn't in your version |
| `UPDATE NOW` | The hidden check's code is still in your version |
| `NOT FOUND` | No saved requests, and no tracker settings in your version. This isn't proof |
| `CANNOT TELL` | The files needed for an answer weren't found or couldn't be read |

## What is known, and how well

| Claim | Basis |
|---|---|
| A hidden device check, called Umber Finch, ran from December 15 to 27, 2026, on fewer than 10% of Free, Pro, Max and Ultra desktop accounts | [Confirmed by Anthropic][anthropic] |
| It collected hashed device IDs, hardware, system, security, network and region details, and its code was broader than needed | [Confirmed by Anthropic][anthropic] |
| The Mac code could read 37 items | [Patrick Wardle's analysis][wardle] of the code, not a record of what was sent |
| Which versions contained the check, where Windows and Linux keep the files, and what the traces mean | [Umber-Finch-check][umber] and reports from its users |
| Claude Desktop sends device details through `s-cdn.anthropic.com` | [Published cache evidence][bellamy]. This tool checks your own copy |
| Sift is an Anthropic vendor for fraud and abuse detection | [Anthropic's vendor list][vendors] |
| A second check, Glistening Summit, was in one version but switched off | [LiteLoaderCC's report][lite]. The authors also offer a tool for studying these checks |

## Limits

- It finds traces on your computer. It can't see your phone, your browser or Anthropic's servers.
- Old requests get erased, so the real number may be higher.
- The tests pass on real Windows, Linux and macOS machines, but they use made-up files. Only macOS has been checked with a real copy of Claude. Where Windows and Linux keep the files is based on public reports.
- Later versions of Claude may store things differently.

## Help improve it

Reports from Windows and Linux are especially useful. **Never attach your cache, cookies, logs or a `--show-values` report to an issue.** Use the default report, and read it before you post it.

Run the tests with `npm test`.

[anthropic]: https://support.claude.com/en/articles/19289096-removing-a-fraud-prevention-test-from-claude
[wardle]: https://objective-see.org/blog/blog_0x8B.html
[bellamy]: https://github.com/DavidBellamy/claude-sift-beacon-evidence
[vendors]: https://trust.anthropic.com/subprocessors
[umber]: https://github.com/LayoutXML/Umber-Finch-check
[lite]: https://github.com/LiteLoaderCC/claude-risk-control-report
