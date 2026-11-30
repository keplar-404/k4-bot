# apps/ai-agent/agent/skills/cua-driver/RUNTIME.md

A reference page in the `cua-driver` eve skill. It tells the agent how to run Cua Driver (the desktop-automation tool) safely: how to check the install, which transport (CLI or MCP) owns state, how sessions work, when foreground control is allowed, how authorization profiles work, how the agent cursor behaves, and how to clean up. It holds no code. The agent reads it when `SKILL.md` sends it here.

## Features

- **5.7 `app`**: open, read, click and type in desktop apps through Cua Driver (status ⬜ in FEATURES.md).
- **5.10 `computer_app`**: advanced raw Cua Driver calls (⬜).
- Indirectly **6. Cloud computer (E2B desktop)**: the rule of one controller per desktop matches 6.6 ("one desktop step at a time per agent").

## What's inside

| Section | Content |
| --- | --- |
| Preflight and transport (L3–32) | Preflight commands (`--version`, `status`, `doctor`, `list-tools`, `describe <tool>`). A table of who owns state: CLI with a named session, CLI with no session (a throwaway lease), or a persistent MCP/SDK connection. Tool names are `snake_case` and CLI commands are `kebab-case`. `cua-driver mcp --socket` picks a service. Install and update only with user approval (`check-update` only reads, `update --apply` installs). `skills update` overwrites the pack. There is no screenshot tool, so use `get_window_state` or an authorized `get_desktop_state`. |
| Session lifecycle (L34–48) | Pass the same non-`default` label on every call, because a label is not sticky. `start_session` is optional. Idle TTL is 5 minutes, and after expiry old snapshots and element tokens are gone. Only `end_session` makes a label refuse new calls. `capture_scope`, `escalate_session` and `get_session_state` are removed; use `get_session`. Keep one controller per desktop. `creates_new_application_instance:true` asks for a separate app instance. |
| Foreground boundary (L50–56) | `delivery_mode:"foreground"` is a visible takeover. Use it only with user authorization. Never escalate silently or retry on your own. Use `bring_to_front` only for state that must stay in front. |
| Keep authorization separate from sessions (L58–91) | Three permission profiles: `standard`, `bounded` (needs a manifest, no runtime approval) and `unrestricted` (no Cua prompts once the risk is accepted). A capability manifest denies by default and can only narrow access. Canonical startup: `cua-driver mcp --permission-mode standard --capability-manifest ./capabilities.yaml --approve-capability-manifest`. Manifest v3 rules: no file-level `mode` or `ask.tools`, a nonempty `allow.tools`, and `bounded` needs `expires_after` and `idle_timeout`. `--session-policy` is a legacy alias. A session label never grants anything. |
| Cursor feedback (L93–105) | Keep the overlay visible. On Linux `move_cursor` moves only the synthetic cursor. Do not call `move_cursor` before a pixel `click`. Describes the default theme settings (`cursor.halo`, `cursor.float`, `cursor.rotate`) and the options for `set_agent_cursor_enabled`, `set_agent_cursor_motion` and `set_agent_cursor_theme`. Never pass inline theme code. On macOS without a main-thread adapter a call can return `facility_unavailable`. |
| Cleanup and evidence (L107–115) | Finish the recording, then call `end_session`. Do not stop a shared daemon or close the user's apps. Keep screenshots and results in a folder for the run. MCP over HTTP uses `CUA_DRIVER_RS_MCP_HTTP_PORT` and `CUA_DRIVER_RS_MCP_HTTP_TOKEN` (32 or more characters, sent as a bearer header). Never print credentials. |

## How it works

1. The eve skill loader exposes `apps/ai-agent/agent/skills/cua-driver/SKILL.md`. Its routing table (lines 52, 66, 88, 104) points to this file for install checks, finishing a run, and errors such as a missing binary or mismatched daemon.
2. The agent runs the preflight, picks a transport, and passes the same session label on every call.
3. Before acting in the foreground it checks for authorization. At the end it calls `end_session` and reports what it observed.
4. `BROWSER.md` (lines 40, 56) and `LINUX.md` (line 7) link back here for transport, session and foreground rules.

## Connections

- **Linked from:** `SKILL.md`, `BROWSER.md`, `LINUX.md` in the same folder.
- **Links out to:** `README.md`, `MACOS.md`, `EMBEDDING.md`, `BROWSER.md`.
- **External:** the `cua-driver` CLI/daemon and its MCP server. On macOS it also touches TCC privacy approvals.

## Tech stack

Markdown, bash examples, the Cua Driver CLI and MCP protocol, and a YAML capability manifest.

## Code quality

- **Strengths:** short and full of rules. It clearly separates lifecycle from authority and states the safety lines (foreground, credentials, shared daemon). It names the removed tools and settings so the agent avoids them.
- **Problems:**
  - Broken links. `README.md` (L28), `MACOS.md` (L28, L60) and `EMBEDDING.md` (L105) do not exist in `apps/ai-agent/agent/skills/cua-driver/`, which holds only BROWSER.md, LINUX.md, RUNTIME.md, SKILL.md and WORKFLOW.md. The install steps and macOS permission guidance cannot be reached.
  - Line wrapping is uneven: L62–91 are hard-wrapped and the rest is not. This is cosmetic.
  - Lines 101 and 103 are very long and hard to scan.
- **Rating: 4/5.** The guidance is clear and safe, but the links to missing files lose content.

## Notes

- The file looks vendored from the upstream Cua Driver skill pack, and the trimmed copy (Linux and Browser only) dropped the other platform guides. Line 30 says `skills update` replaces the pack, so local edits here can be overwritten.
- K4 runs on an E2B Linux desktop, so the macOS sections (L26, L28, L60, L105) matter little here.
- The "one controller per shared desktop" rule (L48) should line up with the planned `flock` in `lib/computer.ts` (FEATURES 6.6).
