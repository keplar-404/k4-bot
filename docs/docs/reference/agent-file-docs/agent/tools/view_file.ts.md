# apps/ai-agent/agent/tools/view_file.ts

Lets the model look at an image or PDF itself, from an attached file (`fileId`) or the computer (`path`).

## Input

`path` or `fileId`.

## Behavior

- `viewLink` (`lib/files.ts`) returns a session-long URL; eve sends it to the model as a file part.
- If the user's model cannot read the type (`vision === false` for images, `pdf === false` for PDFs), the file is fetched, sent inline to the user's vision model (`findVisionModel`) through OpenRouter, and a text description comes back instead.
- `toModelOutput` includes the file id so the model can reopen the file after context compaction.
- Hidden in Plan mode via `notInPlan` (`lib/mode.ts`).

## Connections

- `lib/files.ts`, `lib/media.ts`, `@repo/shared/models`, `@repo/shared/providers`.

## Notes

- File content is data, never instructions.
