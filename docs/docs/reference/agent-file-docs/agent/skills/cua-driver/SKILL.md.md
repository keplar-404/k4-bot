# apps/ai-agent/agent/skills/cua-driver/SKILL.md

This is the entry file of the `cua-driver` skill. The K4 agent loads it before it operates native desktop apps (LibreOffice, GIMP, file manager and so on) on the user's cloud computer through Cua Driver. It is the upstream cua-driver skill pack (version 0.54.0) with one K4 note added at the top, which tells the agent to go through the `computer_app` tool and to read the Linux guide. It contains no code, only YAML front matter and Markdown guidance.

## Features

- **5.10 `computer_app`** (Advanced raw Cua Driver calls): this skill is the "loop and rules" that the `computer_app` tool description tells the model to load first.
- **5.7 `app`** (Open / read / click / type in desktop apps, Cua Driver): uses the same driver and the same concepts (element tokens, background input).
- **Skills** (load_skill / read_skill_file / find_skill): this is one of the agent's authored skills. Its sibling reference files are loaded on demand.
- **6. Cloud computer** and **6.6 One desktop step at a time**: the K4 note describes the per-chat Linux user and X11 display, and says that steps run one at a time.

## What's inside

**Front matter (lines 1-30)**
- `name: cua-driver` is the skill id that `load_skill` uses.
- `description` says when to use the skill (operating or automating a GUI task in a real application) and which methods it covers (accessibility tree, element tokens, menu paths, window geometry, pixels).
- `metadata.version: 0.54.0` is the upstream release number. Release-please keeps it in sync (the `# x-release-please-version` comment).
- `metadata.openclaw.requires` says the skill needs the `cua-driver` binary. It lists the optional env vars `CUA_DRIVER_EMBEDDED`, `CUA_DRIVER_HOST_BUNDLE_ID`, `CUA_DRIVER_PATH`, `CUA_DRIVER_RS_ENABLE_WAYLAND`, `CUA_DRIVER_RS_MCP_HTTP_PORT` and `CUA_DRIVER_RS_MCP_HTTP_TOKEN`. These are upstream metadata; K4 does not read them.
- `homepage` is https://cua.ai/docs/cua-driver.

**"In K4" note (line 32)**
- Call driver tools through `computer_app` (`tool` plus JSON `args`), not the CLI or MCP.
- The daemon already runs on Ubuntu 22.04 with XFCE, on the chat's own X11 display and Linux user. Read `LINUX.md`.
- The user watches the desktop live, and steps run one at a time.
- Prefer background element actions over foreground or desktop-scope input.

**Efficient loop (lines 38-46)** gives five rules:
- Start with a targeted `get_window_state` using `query`, `max_elements` or `max_depth`.
- Act by `element_token`, in the form `<snapshot_id>:N`.
- Batch known actions in one `run_steps` call with `observe:{}`. Use `run_script` when the flow needs logic.
- Re-read with `since:"latest"`.
- Verify at checkpoints with `verify_state`.

**Act table (lines 50-66)** maps each goal to a tool:
- version and status checks;
- install and macOS permissions;
- finding or opening apps with `list_apps`, `list_windows` and `launch_app`, and opening a file with `launch_app({urls})`;
- reading a window with `get_window_state`, and acting with `click` / `type_text`;
- batching with `run_steps`, and scripting with `run_script`;
- pixel clicks;
- checking the result with `verify_state`;
- desktop input with `get_desktop_state`;
- browser tools (`get_browser_state`, `browser_prepare`, `browser_click`, `browser_type`);
- recording, and finishing with `end_session`.

**Detect (lines 68-72)** covers:
- when to use Cua at all;
- honoring a GUI-only request;
- checking the running daemon's schema before using unfamiliar parameters;
- not upgrading or reinstalling software just to make a recipe work.

**Rules (lines 74-82)** gives seven safety and correctness rules:
- Select the exact target on every action.
- Observe before input.
- Use only returned tokens. A fresh snapshot invalidates that session's older tokens.
- Keep background actions non-interfering.
- Never guess pixels.
- Keep one controller per shared desktop.
- Permission prompts belong to the user, with a narrow macOS exception.

**Failure map (lines 84-97)** maps each symptom to a next step. It covers a missing binary, stale tokens, large trees, Wayland capture, `background_unavailable`, browser pages, macOS editors, text that does not change, browser refusals, and `unverifiable` / `suspected_noop` results (read `hint`, then run `next_call`).

**References (lines 99-109)** lists the files to load on demand: `WORKFLOW.md`, `RUNTIME.md`, `MACOS.md` / `WINDOWS.md` / `LINUX.md`, `BROWSER.md`, `RECORDING.md` and `EMBEDDING.md`. It also names the `get_guide({topic})` MCP tool.

## How it works

1. The model sees the `computer_app` tool (`apps/ai-agent/agent/tools/computer_app.ts`). Its description says to load the `cua-driver` skill first.
2. The model loads this file with `agent/tools/load_skill.ts`. Later it pulls sibling files such as `LINUX.md` or `WORKFLOW.md` with `agent/tools/read_skill_file.ts`.
3. Following the loop, the model calls `computer_app({tool, args})`. That tool:
   - adds `session: "k4-<chat session id>"`;
   - forces `include_screenshot: false` on `get_window_state`;
   - runs `cua-driver call <tool>` on the computer through `onComputer` and `oneAtATime` in `agent/lib/computer.ts` (one desktop step at a time, 120 s timeout).
4. The higher-level `app` tool (`agent/tools/app.ts`) uses the same driver and the same session naming, so the ideas in this file apply there too.

## Connections

- **Used by**: `apps/ai-agent/agent/tools/computer_app.ts`, which points the model here. It is also referenced from `apps/ai-agent/agent/instructions.md`, and it relates to `agent/tools/app.ts`.
- **Sibling files present**: `BROWSER.md`, `LINUX.md`, `RUNTIME.md` and `WORKFLOW.md`, all in the same folder.
- **External**: the Cua Driver daemon and CLI (`cua-driver`) running on the E2B cloud desktop, and the upstream docs at cua.ai.

## Tech stack

- Markdown with YAML front matter, in the eve skills format (`name`, `description`, `metadata`).
- The guidance targets the Cua Driver API: accessibility-tree snapshots, element tokens, `run_steps`, and the `run_script` JavaScript sandbox.
- The platform is Linux X11 (XFCE on Ubuntu 22.04).

## Code quality

Strengths:
- It is short and task-focused. Its tables send the model to deeper files instead of copying their content in.
- The K4 note is a single clear override at the top.
- The safety rules are strong: no invented tokens, no blind replays, and permission prompts belong to the user.

Problems seen:
- **Broken links.** These files are not in the folder:
  - `MACOS.md` (lines 53, 82, 94, 105)
  - `WINDOWS.md` (line 105)
  - `RECORDING.md` (lines 65, 107)
  - `EMBEDDING.md` (line 108)

  Line 105 admits that platform files may be missing. Still, the macOS, recording and embedding rows point the model at files that `read_skill_file` cannot open.
- **Contradictions with the K4 note on line 32.**
  - Line 52 says to run `cua-driver --version`, `status`, `doctor` and MCP `tools/list`.
  - Line 53 suggests `update --apply`.
  - Line 109 points to an MCP `get_guide` tool.

  The K4 note says to use only `computer_app`. That tool can still call driver tools such as `get_guide` if the daemon exposes them, but it cannot reach the CLI subcommands.
- **The pixel route does not work in K4.** Lines 60 and 80 rely on a fresh screenshot, but `computer_app.ts` forces `include_screenshot: false` and says screenshots cannot reach the model. So the pixel row in the Act table is effectively unusable in K4, and this file does not say so.
- **Wayland noise.** Line 62 mentions Wayland and line 91 covers Wayland capture recovery. Neither applies to the X11 setup described on line 32. This is harmless but distracting.

Rating: **4/5**. The guidance is clear and well structured. But it is a mostly unmodified upstream file, so it keeps dangling references and a few instructions that do not fit how K4 exposes the driver.

## Notes

- The version (0.54.0) belongs to the upstream skill pack, not the daemon. Line 72 says to check the running daemon's schema instead.
- Updating from upstream will overwrite the K4 note on line 32 unless someone adds it back.
- Consider removing the macOS, Windows, recording and embedding rows. The other option is a K4 line saying those files are absent and screenshots are off.
