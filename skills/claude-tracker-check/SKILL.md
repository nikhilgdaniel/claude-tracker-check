---
name: claude-tracker-check
description: Checks this computer for trackers in the Claude desktop app and explains what was collected and whether the user is still affected. Covers Sift requests, the hidden Umber Finch device check, ID cookies and unsent Claude Code usage events. Use when the user asks what Claude Desktop or Anthropic tracked, collected or fingerprinted.
---

# Claude tracker check

1. Run `npx --yes github:nikhilgdaniel/claude-tracker-check#v0.3.0 --json`. It is read-only and makes no network requests once it has been downloaded.
2. Start with `results`: is the user still affected?
3. Then explain what was sent, using `sift.items`, and what the user can do. `--request` prints a message they can send to Anthropic.

Keep these apart:
- **On this computer:** what the files show.
- **Confirmed by Anthropic:** the hidden device check ran from December 15 to 27, 2026.
- **Claimed by researchers:** what the code could do.

Don't overstate the results:
- `NO TRACE` doesn't prove the hidden check never ran.
- `TRACE FOUND` and `LIKELY RAN` don't prove that data was sent.
- Saved Sift requests are a minimum, because old ones get erased.
- This tool can't see phones or Anthropic's servers.

Protect the user:
- Use `--show-values` only if they ask for it. First tell them that the output enters this conversation and can include chat titles.
- Don't read cookie values, delete Claude's files, or send the report anywhere.
