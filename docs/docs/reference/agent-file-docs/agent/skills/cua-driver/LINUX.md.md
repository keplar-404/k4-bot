# apps/ai-agent/agent/skills/cua-driver/LINUX.md

Linux reference page for the `cua-driver` skill, the instructions the K4 agent reads before it drives desktop apps through the Cua Driver. It explains how input, capture and accessibility behave on X11, XWayland and the different Wayland compositors, what each refusal code means, and which shortcuts are forbidden. K4's cloud computer is a Linux (E2B) desktop, so this is the platform page the agent actually uses.

## Features

- **5.7 `app`**: open / read / click / type in desktop apps (Cua Driver). This page tells the model how those calls behave on Linux.
- **5.10 `computer_app`**: advanced raw Cua Driver calls. The tool names, parameters and result fields described here (`delivery_mode`, `route`, `screenshot_error.code`, etc.) are what raw calls see.
- **6. Cloud computer (E2B desktop)**: especially 6.2 (one Linux user and own `DISPLAY` per chat). The section on the AT-SPI session bus (running the daemon as the desktop user, not root) is directly relevant to that per-user setup.

## What's inside

This is a Markdown skill file with no code. Its sections:

| Section (lines) | What it says |
|---|---|
| Intro (1-16) | Run `cua-driver doctor` first. `set_window_frame` works on X11 via EWMH and refuses on Wayland. AT-SPI is used natively over D-Bus (zbus), no `pyatspi` needed. |
| Delivery (18-34) | Background input must not raise or focus the target. `delivery_mode:"foreground"` is a visible takeover: never chosen automatically, only when authorized and after background failed. The overlay cursor is not real input isolation. |
| Capture recovery (36-69) | What to do when `get_window_state` returns `surface_identity_unproven`: use the accessibility tree, do not retry pixel actions, move to desktop scope (`get_desktop_state` + `target:{kind:"desktop",display_id:"primary"}`) only with authorization, otherwise stop. Never automate OS/portal permission dialogs. Includes a KDE/KWin smoke-test note. |
| X11 observation and input details (71-173) | Dialogs/popups in `get_window_state`, composited screenshots, the 1.15 MP / 1568 px image cap and `frame_scale`, using `zoom` (needs `from_zoom: true` and a prior screenshot), verifying without vision (`verify_state`, `xprop`), pid lookup via XRes when `_NET_WM_PID` is missing, keyboard grabs by popups (`xtest_core_grab`, `popup_keyboard_grab`), labels/descriptions, grid cell focus, `click count:2/3`, typing speed (~45-60 chars/s, budget 0.04 s/char), cross-app drop evidence. |
| Native application menus (175-183) | `invoke_menu({pid, window_id, path})` walks GTK/Qt menus over AT-SPI, refuses ambiguous or disabled items, never uses coordinates. |
| AT-SPI needs the session bus (185-223) | The tree lives on the session D-Bus. The driver auto-discovers `DBUS_SESSION_BUS_ADDRESS` from `/run/user/<uid>/bus` or a session process's environ. Still needs an a11y bus with `toolkit-accessibility` on, and the daemon running as the desktop user. Tree cap 250 nodes (`full_output:true` = 5000), `since:` diffs, `degraded`/`degraded_reason` on empty walks. |
| Validated modality matrix (225-250) | Table of input kinds vs `delivery_mode`, `route` and how to prove the result. Background pixel clicks use AT-SPI at the point, or the MPX virtual pointer (needs real Xorg + `/dev/uinput`); Chromium/Electron return `background_unavailable`. |
| Wayland (252-331) | Enabled by `CUA_DRIVER_RS_ENABLE_WAYLAND=1`. Per-compositor backends (Sway/wlroots, Hyprland, GNOME/Mutter, KDE/KWin, nested `cua-compositor`). Detailed rules for desktop `type_text` over libei / `ei_text` / keystate, refusing rather than mistyping. Recording via wlroots or the xdg portal (needs `portal-capture` build, PipeWire, ffmpeg). Raw background input is generally not possible. |
| Hyprland input v3 source candidate (333-419) | Experimental plugin: agent seats `Cua-Agent` / `Cua-Agent-2`, refusal codes (`client_xwayland`, `client_not_bound`, `client_drops_background_keys`), user allowlist file `$XDG_CONFIG_HOME/cua-driver/hyprland-apps.txt`, foreground route and its keyboard refusals (Caps Lock, Num Lock keypad, other layouts), validation evidence hashes. |
| niri (421-463) | niri 25.08+: foreground-only input, floating vs tiled window limits, single output only, no lock-screen check. |
| Quick triage (465-497) | Steps: `cua-driver doctor`, check `XDG_SESSION_TYPE`, causes of an empty AT-SPI tree, meaning of `input_busy` (12 s stale-worker bound). |
| Forbidden vectors (499-509) | Do not shell out to `wmctrl -a/-R` or `xdotool windowactivate` / `key --window ... alt+Tab`. |
| What to expect (511-523) | Per-environment table of proven baseline and main limits. |

## How it works

1. The agent loads the `cua-driver` skill; `apps/ai-agent/agent/skills/cua-driver/SKILL.md` routes it to this file for the current host (line 105), for desktop work on Wayland (line 62), and for `surface_identity_unproven` / permission waits (line 91, anchor `#capture-recovery`).
2. The model reads this page and follows its rules when calling the Cua Driver tools (through the `app` / `computer_app` tools on the E2B Linux desktop).
3. For targeting and verification it links on to `WORKFLOW.md` (incl. `#desktop-loop`) and for transport/permissions to `RUNTIME.md`, both in the same folder.

## Connections

- **Used by**: `apps/ai-agent/agent/skills/cua-driver/SKILL.md`.
- **Links to**: `WORKFLOW.md`, `RUNTIME.md` (present), `RECORDING.md` (line 522, not present in the folder), and PR #3572 on `github.com/trycua/cua`.
- **External software described**: Cua Driver (`cua-driver` daemon, version 0.23.2), AT-SPI over D-Bus, X11/XTest/XRes/EWMH, Wayland compositors (Sway, Hyprland, GNOME/Mutter, KDE/KWin, niri), xdg-desktop-portal, libei, PipeWire, ffmpeg.

## Tech stack

Markdown only. Content concerns Linux desktop automation: X11, Wayland protocols, AT-SPI/D-Bus (zbus crate), portals/libei, PipeWire and ffmpeg.

## Code quality

Strengths:
- Very precise: every refusal code, result field and parameter is named, and it states what evidence proves an action worked.
- Strong safety rules: never auto-select foreground mode, never automate permission dialogs, never fake a window capture from a desktop crop, forbidden focus-stealing commands.
- Good triage section ordered by likelihood.

Problems:
- Line 522 refers to `RECORDING.md`, which does not exist in `apps/ai-agent/agent/skills/cua-driver/` (only BROWSER, LINUX, RUNTIME, SKILL, WORKFLOW are there). It is not a link, but the agent may try to read it.
- Lines 206-208: a wrapped line inside a list item is not indented (`doctor` now probes ...), so the inline code span `cua-driver doctor` is split across a line break with broken indentation. Renders oddly but is harmless.
- Very long (524 lines) and dense; the Hyprland v3 section (333-419) is mostly release/validation evidence (commit hashes, acceptance gates) that costs model context without helping most tasks.

Rating: **4/5**. Accurate, safety-focused and thorough; loses a point for length, the vendor-internal evidence detail, and the dangling `RECORDING.md` reference.

## Notes

- This is a vendored upstream Cua skill file; edits here may be overwritten when the skill is updated.
- K4's E2B desktop is X11-based per chat `DISPLAY` (FEATURES 6.2), so the X11 sections and the "AT-SPI needs the session bus" section matter most; the Wayland/Hyprland/niri parts are mostly irrelevant to K4.
- The daemon must run as the chat's Linux user, not root, or the accessibility tree comes back empty (lines 209-212).
- Background pixel input via the virtual pointer needs real Xorg and `/dev/uinput`; under Xvnc or a minimal container, escalate to foreground (lines 240-242). Worth checking against the E2B desktop setup.
- The focused element is not reported on Linux yet (lines 216-218).
