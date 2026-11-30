# apps/ai-agent/agent/tools/video.ts

Text-to-video through OpenRouter's async video API. A workflow tool: submits, polls every 15 s (up to 80 polls, about 20 minutes), then downloads the mp4 to `~/Media` on the agent's computer.

## Input

`prompt` (max 4000), `seconds` (2-15, default 5), `resolution` (480p/720p/1080p, default 480p), `aspectRatio` (16:9, 9:16, 1:1), `model` (optional).

## Behavior

- The `submit` step checks the daily quota (3 videos per user per day) and returns errors instead of throwing, so a retried step cannot pay twice.
- `poll` is read-only and retry-safe; `save` downloads the content and calls `toComputer`. Share the result with `share_file`.
- Paid: Ask mode confirms each call (see `agent.ts`).
- Hidden in Plan mode via `notInPlan` (`lib/mode.ts`).

## Connections

- `eve/tools` `defineWorkflowTool`, `eve/workflow` `sleep`, `lib/media.ts`, `lib/files.ts`, `@repo/shared/models`, env `OPENROUTER_API_KEY`.

## Notes

- Waits between polls hold no compute (workflow tool).
