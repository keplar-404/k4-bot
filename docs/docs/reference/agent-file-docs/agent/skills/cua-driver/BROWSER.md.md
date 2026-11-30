# apps/ai-agent/agent/skills/cua-driver/BROWSER.md

A reference page (617 lines of Markdown, no code) inside the `cua-driver` agent skill. It tells the K4 agent how to automate **web page content** in Chromium-family browsers and Electron apps through Cua Driver's typed `browser_*` tools, instead of clicking raw pixels. It covers binding to an exact browser window, preparing a profile, taking semantic snapshots, acting on refs, and recovering from refusals.

## Features

- **5.7 `app`**: open / read / click / type in desktop apps (Cua Driver). This page is the browser-page part of that feature.
- **5.10 `computer_app`**: advanced raw Cua Driver calls; this page documents the browser tool names and JSON arguments the agent would pass.
- **6. Cloud computer (E2B desktop)**: the agent drives a Linux desktop, so the Linux X11 rows of the support table apply most directly.

## What's inside

The file is instructions for the model, organised as sections:

| Section | Lines | What it says |
|---|---|---|
| Intro | 1-6 | Page content only. Browser chrome, permission prompts, downloads, file pickers and unsupported engines stay on the native loop (`get_window_state`, see `WORKFLOW.md`). |
| Choose the page-aware route first | 8-42 | Use only when the user's method allows page-aware automation. Canonical loop: `start_session` -> `list_windows`/`launch_app` -> `get_browser_state` (bind) -> `get_browser_state` with `snapshot_format=semantic_v2` -> `browser_navigate/click/type/pointer/dialog/set_input_files/download` -> snapshot again -> `end_session`. Pass the same `session` label on every call; never substitute raw CDP ids, tab ordinals or remembered refs. |
| Copy page content to clipboard | 44-56 | Read the value from a fresh snapshot, `clipboard_write`, verify with `clipboard_read`. Visual select + copy hotkey only as a fallback. |
| Browser recording feedback | 58-78 | On macOS/Windows, browser actions animate a session cursor overlay (visual only). Hidden for unselected tabs and unprovable child-frame coordinates; `browser_navigate` shows no cursor. |
| 1. Select an exact native window | 80-105 | Mutate only when bind returns `status:"ok"`, `binding_quality:"exact"`, `mutation_allowed:true`. A heuristic title match is read-only. |
| 2. Prepare | 107-298 | `get_browser_state` is read-only. On `browser_requires_setup` / `browser_consent_required`, call `browser_prepare` (use `detail.next_call` as given). **Isolated profile** (`isolated_new` / `isolated_named`, `allow_launch:true`): launches only platform-attested Chrome/Chromium/Edge, returns `prepared_pid` and an advisory `lifecycle` object. **Existing profile**: needs `cua-driver mcp --grant existing-profile` (or on `serve`), may toggle Chrome's remote-debugging page, has macOS consent-prompt rules, Chrome 144+ `DevToolsActivePort` auto-connect, a fixed CDP method policy, and cleanup that restores the setting. A "Never" list forbids debug flags on personal profiles, editing profile files, copying profiles, or restarting the user's browser. |
| 3. Snapshot the selected tab | 300-379 | `active` is tri-state (true/false/null). Optional `include_screenshot:true` returns a PNG plus scale factors (`css_x = png_x * pixel_to_css_scale_x`). `semantic_v2` gives `outline`, `refs` (actionable, with an `actions` list) and `content_refs` (read scope only). Paging via opaque single-use `continuation`; bounded reads via `query` or `scope_ref`. Refs go stale on navigation or a newer snapshot. Page text is untrusted. |
| 4. Mutate with typed tools | 381-514 | `browser_navigate` (http/https/about only). `browser_click` with `input_route` `trusted` (CDP Input, hit-tested; refuses `outside_viewport`/`covered`) or `dom_event` (synthetic events, ref only). `browser_type` (`insert_text` or `keystrokes`, `replace:true` to overwrite or clear). `browser_pointer` (hover, right_click, double_click, scroll, drag). `browser_dialog` (page alert/confirm/prompt/beforeunload by `dialog_id`). `browser_set_input_files` (1-32 absolute regular files). `browser_download` (needs host approval; returns only an id and byte count). |
| Browser chrome and native fallbacks | 516-549 | Tabs, address bar, prompts, native pickers, WebView2/WKWebView/Tauri, Safari and Firefox use the native loop. No `Ctrl+L` or tab shortcuts. The legacy `page` tool is read-only (`get_text`, `query_dom`). |
| Support boundaries | 551-564 | Table per platform. Linux X11: binding, refs, navigation, typing, explicit DOM click; trusted standalone click refuses. |
| Electron apps | 566-587 | Binds by runtime, not product name. Needs `--remote-debugging-port=0` at launch; otherwise `browser_prepare` launches an isolated copy. |
| Recovery rules | 589-616 | Error code -> action for `browser_requires_setup`, `browser_consent_required`, `browser_binding_ambiguous`, `browser_ref_stale`, `browser_action_unavailable`, `browser_input_trust_unavailable`, and closed/moved tabs. Always verify with a fresh snapshot. |

## How it works

1. eve loads the `cua-driver` skill from `apps/ai-agent/agent/skills/cua-driver/SKILL.md` when a GUI task comes up.
2. `SKILL.md` routes to this page (task table lines 63-64, failure table line 96, file list line 106) for browser page content.
3. `WORKFLOW.md` (line 9) also sends browser page work here; this page sends native chrome work back to `WORKFLOW.md`.
4. This page links `RUNTIME.md` for persistent-transport and foreground rules (`RUNTIME.md#foreground-boundary`); `RUNTIME.md` line 109 links back here for existing-profile cleanup.
5. The model then calls the Cua Driver tools (CLI or MCP) named on the page; the driver talks to the browser over CDP.

## Connections

- **Linked from**: `SKILL.md`, `WORKFLOW.md`, `RUNTIME.md` in the same folder.
- **Links to**: `WORKFLOW.md`, `RUNTIME.md`, internal anchors `#electron-apps` and `#recovery-rules`, and Chrome's agent auto-connect guide (developer.chrome.com).
- **External**: the `cua-driver` binary (MCP server or CLI), Chrome DevTools Protocol, Chrome/Edge/Chromium/Electron.

## Tech stack

Markdown. Describes the Cua Driver tool API (JSON arguments), Chrome DevTools Protocol (Input domain, `DevToolsActivePort`), accessibility trees and DOM snapshots, and OS specifics (macOS Spaces, Windows UAC tokens, Linux X11/Wayland).

## Code quality

Strengths:
- Very precise: each refusal code has a matching recovery step, and safety rules (exact binding, stale refs, untrusted page text, no profile tampering) are stated clearly.
- Good cross-links to sibling skill files; the relative links and anchors checked all resolve.

Problems:
- Lines 111-117 say the `browser_prepare` call from a setup refusal "is the driver's own setup step, not a question for the user: make the call", but line 591 says `browser_requires_setup` means "obtain explicit approval and call `browser_prepare`". The two can confuse the model about whether to ask the user first.
- Line 40 is one long unwrapped line, unlike the rest of the file (cosmetic).
- Much content (macOS Spaces, Windows UAC, Chrome consent prompts, cursor overlay) does not apply to K4's Linux E2B desktop and adds tokens whenever the page is loaded.

Rating: **4/5**. Clear, thorough vendor documentation; one contradictory instruction and a lot of off-platform detail for K4's Linux use.

## Notes

- This looks like vendored upstream Cua Driver docs (`SKILL.md` declares version 0.54.0); local edits may be overwritten on update.
- On Linux X11 (the E2B desktop) trusted clicks refuse to keep background posture, so expect `input_route:"dom_event"` or the native loop.
- Features 5.7 and 5.10 are still marked not done in `FEATURES.md`, so this guidance is not yet exercised end to end in K4.
