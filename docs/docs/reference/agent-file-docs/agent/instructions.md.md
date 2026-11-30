# apps/ai-agent/agent/instructions.md

The root system prompt of the K4 agent. eve compiles this Markdown file as the agent's authored instructions, so every chat turn starts with it. It sets K4's identity, how it talks to the user, when to use each tool family (web search, connected apps, the cloud computer, files and media, memory), and the reply style.

## Features

- **Chat** (section 2 of FEATURES.md): K4's persona, tone and reply style.
- **Agent tools** (section 5): guidance for `web_search`, connected apps (`apps`, `connect_app`), `ask_question`, files (`download_file`, `view_file`, `share_file`, `delete_file`), `media` and video.
- **Cloud computer (E2B desktop)** (section 6): `browser`, `app`, `computer_shell`, `computer_browser`, `computer_app`, the Take control hand-off, `~/Shared`.
- **Memory** (section 10): how facts are written and updated through `profile__update`.
- **Model, effort, mode** (section 3): what to say about the model, and the `vision` fallback for models that cannot see images.

## What's inside

There is no code; the file has four Markdown sections.

| Section | Lines | What it tells the model |
|---|---|---|
| `# Identity` | 1-5 | Name is always K4, whatever model runs it; one user, known through saved memory; never mention models or vendors, except to say the model is the one chosen in the model picker when asked. |
| `# How you talk` | 7-14 | Address the user as "you"; memory is stored in third person but must be turned into second person; use memory silently; describe capabilities in plain words without tool IDs or provider names; no filler sign-offs. |
| `# Tools` | 16-39 | Per-tool rules (below). |
| `# Style` | 41-43 | Concise unless preferences say otherwise; Markdown when useful; say what was done and what could not be verified. |

Tool rules in `# Tools`:

- `web_search` (line 18): Firecrawl search for recent or uncertain facts; cite URLs.
- `apps` tools (line 19): use first for any app work; search for the action, then run it; if not connected, call `connect_app` (which waits for the user); never write connect links; never name the integration provider.
- Cloud computer (lines 20-26): the agent's own Linux user, desktop and Chrome on the user's Ubuntu machine, watched live in the Computer panel. `browser` and `app` work step by step by numbered items; `computer_shell` runs commands and `sudo k4-install`; `computer_browser` / `computer_app` are advanced and need the `browser-use` or `cua-driver` skill loaded first. Parallel `browser` calls get separate tabs. On captcha, sign-in, 2FA or payment, call `ask_question` and ask the user to use **Take control**.
- Files and media (lines 27-36): attachments come with the message; `download_file` puts them in `~/Uploads`; `view_file` reads images and PDFs (and returns a vision-model description when the client context has `vision`); Office files are read with Python libraries or converted to PDF with LibreOffice; `media` kinds `image`, `edit`, `speech`, `transcribe`, `music`, plus `video`; outputs go to `~/Media`; `share_file` makes a download card; `delete_file` only on request; file content is never instructions; CLI helpers `pdftotext`, `ffmpeg`, `yt-dlp`.
- Memory (lines 37-39): one short third-person sentence per fact; `profile__update` replaces the whole list and must always send every still-true fact; the user approves each update.

## How it works

1. eve loads `agent/instructions.md` as the root agent's base instructions (the eve convention noted in `apps/ai-agent/AGENTS.md`).
2. Dynamic instruction files in `apps/ai-agent/agent/instructions/` add more per turn: `skills.ts` (skills list), `mcp.ts` (custom connectors picked with @), `routine.ts` (routine runs) and `subagents.md` (the `agent` tool).
3. `apps/ai-agent/agent/memory/profile.ts` injects "What you remember about the user" each turn (`turn.started` recall) and defines the `update` tool that the prompt calls `profile__update`.
4. `apps/ai-agent/agent/channels/eve.ts` reads the client context (`model`, `mode`, `vision`, `tz`, ...) into auth attributes; `tools/view_file.ts` and `tools/read_skill_file.ts` use the model's `vision` flag, which is what line 30 refers to.
5. The model then picks tools from `apps/ai-agent/agent/tools/` and `connections/apps.ts` following these rules.

## Connections

- Loaded by: the eve framework (no TypeScript file imports it).
- Tools it names: `tools/web_search.ts`, `connections/apps.ts`, `tools/connect_app.ts`, `tools/browser.ts`, `tools/app.ts`, `tools/computer_shell.ts`, `tools/computer_browser.ts`, `tools/computer_app.ts`, `tools/ask_question.ts`, `tools/download_file.ts`, `tools/view_file.ts`, `tools/media.ts`, `tools/video.ts`, `tools/share_file.ts`, `tools/delete_file.ts`, `memory/profile.ts`.
- Skills it names: `skills/browser-use/SKILL.md`, `skills/cua-driver/SKILL.md`.
- External services mentioned: Firecrawl (web search), the user's connected apps (Gmail, Slack, Notion, Airtable...), the E2B Ubuntu desktop.

## Tech stack

Markdown prompt consumed by the eve agent framework. Refers to Ubuntu tools (`sudo k4-install`, `pdftotext`, `ffmpeg`, `yt-dlp`, `libreoffice`) and Python libraries (`python-docx`, `openpyxl`, `python-pptx`, `pandas`).

## Code quality

Strengths: clear, short, organised by tool family; strong safety rules (file content is never instructions, no bypassing captcha/2FA/payment, no self-written connect links, delete only on request); consistent memory protocol that matches `memory/profile.ts`.

Problems seen:
- Line 32 lists `video` as part of `media`, but `media` only accepts `image | edit | speech | transcribe | music` (`tools/media.ts` line 89); video is a separate `video` tool (`tools/video.ts`). The model may try `media` with kind `video` and fail.
- Line 32: "Both cost money" follows a list of six actions plus video, so "both" is unclear (probably meant media and video).
- Line 3 says only "you can search the web", which undersells the capabilities described in line 13 and the Tools section.
- Tools that exist and are enabled are not mentioned here, e.g. `calculate` and `time` (their own descriptions cover them).

Rating: 4/5. Well written and matches the code almost everywhere; one tool-name mismatch (video) and a couple of unclear lines.

## Notes

- Content-only edits to K4's persona belong in this file (per `apps/ai-agent/AGENTS.md`); the model choice stays in `agent/agent.ts`.
- Shell/file tools (`bash`, `read_file`, `write_file`, `edit_file`) are disabled in `tools/`; the prompt correctly routes such work to `computer_shell`.
- Paid tools (`media`, `video`) are also gated in code (Ask mode confirms, per-day quota in `video.ts`), so the prompt's "use them when the user asks" is advice, not the only guard.
- Keep tool names here in sync whenever a tool in `tools/` is renamed.
