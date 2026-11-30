# apps/ai-agent/agent/skills/cua-driver/WORKFLOW.md

A reference page of the `cua-driver` agent skill. It is not code. It teaches the eve agent how to drive desktop applications through the Cua Driver: pick a route, select an exact window, observe it, act, batch or script actions, and verify the outcome before claiming success. `SKILL.md` in the same folder is the entry point and links here for the detailed rules.

## Features

- **5.7 `app`**: open / read / click / type in desktop apps (Cua Driver), still marked not done in `FEATURES.md`.
- **5.10 `computer_app`**: advanced raw Cua Driver calls.
- Indirectly **6. Cloud computer (E2B desktop)**: the desktop loop and window actions run on the user's cloud computer.

## What's inside

The file is a list of sections, each a set of rules for the model.

| Section | What it tells the agent |
| --- | --- |
| Choose the route (l.3-14) | Ordered ladder: non-GUI API/CLI/filesystem first, then `set_window_frame` / `invoke_menu`, then browser page tools (`BROWSER.md`), then accessibility actions, then window pixels, then explicitly authorized foreground input, and last the full desktop route. Skip routes whose prerequisite is missing; a refusal never widens authority. |
| Select the target (l.16-34) | Discover apps and windows (`launch_app`, `list_windows`) instead of trusting old PIDs. Target objects `{kind:"window", pid, window_id}` and `{kind:"desktop", display_id:"primary"}`. Do not mix `target` with flat `pid`/`window_id`/`scope`. `z_index`: bigger is nearer the front, `null` is unknown. |
| Observe (l.36-52) | `get_window_state` returns a markdown tree (rows `[N]`, addressed as `<snapshot_id>:N`) plus a screenshot. Options: `query` (substring, `a|b`), `max_elements` (default 250, truncation flagged), `since:"latest"` diffs (`+`/`~`/`-`), `tree_format` (`markdown`, `elements`, `both`), `full_output`, `include_screenshot:false`, `include_accessibility_tree:false` with `display_only`, `screenshot_out_file`. `capture_mode` is deprecated. Warns that the accessibility tree can lag the screen (Electron, Catalyst, virtualized lists). |
| Act once (l.54-78) | Use the full `element_token`; a bare row number only works with `window_id` and the current snapshot, else `stale_bare_row`. Intent table: `click`, `double_click`/`right_click`, `type_text`, `set_value`, `press_key`/`hotkey`, `scroll`/`drag`. Text insertion vs value replacement; `unverifiable` means re-observe before retrying. Default `delivery_mode:"background"`; read the returned `route`. |
| Batch known actions (l.80-99) | `run_steps` with `observe:{}` is the default way to act: up to 64 steps, one session, validated up front, stops at first failure, no rollback, one diff observation at the end. Step tool names and aliases, window defaults on the batch, one automatic retry of a stale token, `foreground_fallback:true` for apps that ignore background input. |
| Script a flow (l.101-113) | `run_script`: JavaScript (QuickJS sandbox, no fs/network/timers) over the `cua` API (`getApp`, `launch`, `query`, `click`, `waitFor`, `verify`, ...). Limits: `timeout_ms` 30 s default / 120 s max, `max_calls` 100 / 500, 32 MiB heap, 64 KiB script. Disabled with `CUA_DRIVER_DISABLE_RUN_SCRIPT=1` or `disable_run_script` in `~/.cua-driver/config.json`. |
| Pixel coordinates (l.115-123) | Ground pixels on the PNG from the same `get_window_state` (or `get_desktop_state`); top-left origin; mind preview downscaling; `zoom` region corners and `from_zoom` mapping. |
| Desktop loop (l.125-137) | Screenshot to file, read it, click with the desktop target, screenshot again and verify. |
| Verify and stop (l.139-180) | `verify_state` with predicates returns `satisfied`/`unsatisfied`/`unknown`; web text stays `unknown` (`untrusted_source`). Table of action fields (`effect`, `partial`, `unverifiable`, `suspected_noop`, `refused`, `route`, `escalation`, `hint`, `next_call`). Refusals: follow `hint` and `next_call`; a foreground retry needs user permission. Never replay partial or interrupted actions. |
| Filesystem outcomes (l.182-209) | Prefer a headless filesystem/CLI route; GUI file-manager fallback rules for rename, multi-select (`ctrl`/`cmd` with foreground delivery), drag/paste and conflicts. |
| Clipboard outcomes (l.211-226) | Use `clipboard_write` then `clipboard_read`; copy hotkeys only as a fallback. |

## How it works

1. eve loads the skill folder `apps/ai-agent/agent/skills/cua-driver/`; `SKILL.md` is shown to the model and links to this file in its quick-reference table and "References" list (`SKILL.md` lines 44, 56-62, 90-103).
2. When the agent needs details (observing, acting, batching, verifying), it reads this file.
3. The agent then calls Cua Driver tools (`get_window_state`, `run_steps`, `verify_state`, ...) as MCP tools or as the `cua-driver` CLI on the computer.
4. `BROWSER.md` and `LINUX.md` in the same folder link back here for targeting, the desktop loop and verification; this file links to `BROWSER.md` for page content.

## Connections

- Links to: `BROWSER.md` (same folder).
- Linked from: `SKILL.md`, `BROWSER.md`, `LINUX.md` (same folder).
- External: the Cua Driver (`cua-driver` CLI / MCP server) running on the user's computer; config file `~/.cua-driver/config.json`.

## Tech stack

Markdown. Describes the Cua Driver tool API (JSON arguments), a bash CLI form, and a QuickJS JavaScript scripting sandbox. Mentions macOS, Windows and Linux accessibility behaviour.

## Code quality

- Strengths: precise, evidence-first rules (no claim without readback); clear route ladder; good safety stance (refusals never widen authority, foreground needs permission, no blind replays); concrete examples with real argument shapes.
- Problems seen: none that are bugs. Minor: the scroll row of the table (l.72) packs a lot into one cell and is hard to read; examples use macOS-specific values (`cmd`, `"return"`) while K4's computer is a Linux E2B desktop, so `LINUX.md` must be read alongside.
- Rating: 4/5. Thorough and consistent, but dense; it reads like vendor docs and is long for a model context.

## Notes

- This appears to be vendored from the Cua Driver project; keep it in sync with the installed driver version, since tool names and limits (64 steps, 250 nodes, script limits) may change.
- Feature 5.7 is still marked not done, so these instructions may not yet match a working tool in K4.
- `run_script` can be turned off by whoever runs the driver; then it is missing from `tools/list`.
