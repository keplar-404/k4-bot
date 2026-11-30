# apps/ai-agent/agent/tools/app.ts

The `app` agent tool: a simple, numbered way for the agent (even a small model) to use desktop apps on the user's cloud computer. It runs a small Python helper on the computer that calls Cua Driver, reads a window's accessibility tree as a numbered list, and clicks or types by number. The current window and snapshot are saved in `~/.k4-app.json` in the agent's home, so the numbers stay valid across calls even when a different server instance runs the next call.

## Features

- **5.7 `app`**: open / read / click / type in desktop apps (Cua Driver).
- Supports the cloud computer feature (each chat's agent works as its own Linux user on its own desktop, which the user watches live).
- Hidden in plan mode (via `notInPlan`).
- The advanced fallback for anything this tool can't do is **5.10 `computer_app`** (raw Cua Driver calls).

## What's inside

### `HELPER` (lines 11-73)
A Python script string sent to `python3 -` on stdin, before the action code. Contains:

| Name | What it does |
|---|---|
| `SESSION` | Cua Driver session name, from env `K4_SESSION`. |
| `STATE` | Path of the state file, `~/.k4-app.json`. |
| `SKIP` | Window app names to ignore: `Xfdesktop`, `Xfce4-panel`, `Wrapper-2.0` (desktop background and panel). |
| `call(tool, args)` | Runs `cua-driver call <tool>` with JSON `{session, ...args}` on stdin, 90 s timeout. Returns parsed JSON; if stdout is not JSON, exits with the last 1500 chars of the output (or `<tool> failed`). |
| `load()` / `save(d)` | Read / write the state file (`{pid, window_id, snapshot}`). `load` returns `{}` on any error. |
| `pick(title, pid)` | Lists on-screen windows (minus `SKIP`). Filters by `pid` (falls back to all if none match), then by `title` substring of title + app name (exits with the list of open windows if none match). With no title, prefers the saved window. Returns the window with the highest `z_index`; exits if no window is open. |
| `read(title, pid)` | Picks a window, calls `get_window_state` (no screenshot, max 150 elements), saves pid / window / snapshot id, prints `Window: <app> - <title>`, any `follow_up` note, the first 6000 chars of `tree_markdown`, and a usage hint. |
| `act(tool, n, extra)` | Needs a saved snapshot. Calls `tool` with `element_token` `<snapshot>:<n>` plus `extra`. Prints `<tool> [n]: <effect or ok/message/code/failed>` and any hint. Returns `True` unless `ok` is `False` or `effect` is `refused`. |

### `ACTION` (lines 76-98)
Maps each action to a Python snippet appended after `HELPER`:

| Action | Input | Python it runs |
|---|---|---|
| `open` | `name` | `launch_app(name)`; exits with a message (and command-name tips) if not running; waits 2 s; `read(pid=...)`. |
| `read` | `window?` | `read(window)` - switch window by title part. |
| `click` | `element` or `elements[]` | Clicks each number in order (0.2 s apart), stops at the first failure, waits 0.4 s, `read()`. |
| `type` | `element`, `text`, `submit?` | Tries `set_value`; falls back to `type_text`; if `submit`, `press_key Return` on the element; waits 0.5 s; `read()`. |

Values are injected into Python with `JSON.stringify`.

### `tool` (lines 100-166)
Built with `defineTool` from `eve/tools`.
- **description**: tells the model the open / read / click / type loop, that steps run one at a time, and that the user watches live.
- **inputSchema** (zod): `action` (`open|read|click|type`), `name` (≤200), `window` (≤200), `element` (int 0-10000), `elements` (≤30 ints), `text` (≤5000), `submit` (bool).
- **label.start**: `Open <name>`, `Read the window`, or `Click item N` / `Type into item N`.
- **execute(input, ctx)**: returns `{ error }` if a required field is missing (`name` for open, `element`/`elements` for click, `element` for type). Otherwise runs the script on the computer and returns its result.

### Default export (line 168)
`defineDynamic(notInPlan(tool))`: the tool is offered only when the session is not in plan mode.

## How it works

1. The model calls `app` with an action. `execute` checks required fields.
2. It builds the shell command `env K4_SESSION="k4-<session id>" python3 -`, wrapped by `oneAtATime` (`apps/ai-agent/agent/lib/computer.ts`), which adds `flock -w 30` on `/tmp/k4-app-$USER.lock` so only one desktop step per agent runs at a time (exit 75 prints "Another desktop step of yours is still running").
3. `onComputer` (`apps/ai-agent/agent/lib/computer.ts`) resolves the signed-in user (throws "Sign in to use your computer." otherwise) and calls `runOnComputer` from `@repo/shared/computer`, which runs the command on the user's E2B cloud computer as the chat's Linux user, with `HELPER + ACTION[action]` as stdin, a 120 s timeout and the turn's abort signal.
4. The Python script calls `cua-driver` for each step, updates `~/.k4-app.json`, and prints the window tree. That printed output is the tool result the model sees.
5. The model picks the next `[number]` from the tree and calls `click` / `type` again; `act` builds the element token from the saved snapshot.

## Connections

- **Imports**: `defineDynamic`, `defineTool` (`eve/tools`); `z` (`zod`); `onComputer`, `oneAtATime` (`../lib/computer`); `notInPlan` (`../lib/mode`).
- **Used by**: the eve framework, which loads every file in `agent/tools/` as a tool named after the file (`app`). Mentioned in `apps/ai-agent/agent/instructions.md` next to `computer_app`.
- **External**: the user's E2B cloud computer (through `@repo/shared/computer`), the `cua-driver` CLI and `python3` installed there, `flock`, an Xfce desktop.

## Tech stack

TypeScript (eve tool API, zod), embedded Python 3 (`json`, `os`, `subprocess`, `sys`, `time`), Bash (`env`, `flock`), Cua Driver CLI (`list_windows`, `get_window_state`, `launch_app`, `click`, `set_value`, `type_text`, `press_key`), E2B sandbox runtime.

## Code quality

**Strengths**
- Very small surface for small models: four actions, numbers instead of selectors, and the window is returned after every action.
- State is on the computer, not in server memory, so it works across server instances.
- One-at-a-time lock and a 120 s budget that covers the 30 s lock wait plus a 90 s step.
- Helpful error text (lists open windows, suggests app command names, set_value -> type_text fallback).
- User values are passed through `JSON.stringify`, so text can't break out of the Python string.

**Problems**
- **Line 83 (bug)**: `read` with no `window` produces `read(null)`, because `JSON.stringify(null)` is `"null"`. `null` is not defined in Python, so a plain `read` fails with `NameError`. Should emit `None` (e.g. `a.window ? JSON.stringify(a.window) : "None"`). The `open`, `click` and `type` actions are not affected (they call `read()` / `read(pid=...)` directly).
- Line 140: the label for a multi-click (`elements`) shows `Click item undefined`, since only `element` is used.
- Line 37: if `launch_app` returns no pid, `pid` is `None` and the filter is skipped (fine), but if the app runs under a different pid (wrapper scripts like `libreoffice`), it falls back to the top window, which may be the wrong app.
- Line 60: the tree is cut at 6000 chars and 150 elements with no note, so items past the cut can't be found by number.
- Lines 93-94: when `set_value` fails its failure line is printed before the `type_text` result, which can confuse the model.
- Lines 26, 31: files opened without closing (works in CPython, minor).
- A 30-element click plus a 30 s lock wait could exceed the 120 s timeout if Cua calls are slow.

**Rating: 3/5** - clear, compact design that fits its purpose, but the `read` action as documented ("read its window") fails on its most common call, without a window title.

## Notes

- Feature 5.7 is still untested in `FEATURES.md` (⬜), which fits the `read(null)` bug not being caught.
- The state file is per Linux user (per chat agent); two `app` calls from the same agent are serialized by the lock.
- `SKIP` assumes an Xfce desktop; another desktop environment would need new names.
- The snapshot saved by `read` can go stale if the window changes outside the tool; `act` will then use an old token and Cua Driver decides what happens.
