# apps/ai-agent/agent/tools/media.ts

Makes and reads media through OpenRouter: images, image edits, speech, transcripts and music. Results are saved on the agent's computer in `~/Media`; the user receives them only when the agent calls `share_file`.

## Input

`kind`: `image` | `edit` | `speech` | `transcribe` | `music`; `prompt` (max 4000); `path` (file on the computer) or `fileId` (attached file); `model` (optional, omit for default).

## Behavior

- `image` / `edit`: `generateImage` with an OpenRouter image model; `edit` first loads the source file (max 10 MB). Needs `prompt`.
- `speech`: OpenRouter `audio/speech`, mp3; quota counted at about 15 characters per second.
- `music`: streamed chat completion with audio output, base64 mp3 chunks joined; lyrics are returned too. The default model makes a 30 s clip; `google/lyria-3-pro-preview` a full song.
- `transcribe`: audio or video file up to 25 MB via `audio/transcriptions`; length is estimated at 16 KB per second for the quota.
- Every kind checks `overQuota(userId, kind, amount)` first and returns a daily-limit error when over. Models come from `pickMediaModel` (`@repo/shared/models`).
- A computer file read for edit or transcribe is copied through R2 and deleted afterwards. Results are saved with `toComputer` (`lib/files.ts`).
- Hidden in Plan mode via `notInPlan` (`lib/mode.ts`).

## Connections

- `lib/media.ts` (`openrouter`, `overQuota`), `lib/files.ts`, `@repo/shared/models`, `@repo/shared/r2`, env `OPENROUTER_API_KEY`.
- Related: `video.ts`, `share_file.ts`, [../../../../features/files-storage-media.md](../../../../features/files-storage-media.md).

## Notes

- A transcript is treated as file content, not instructions.
- Transcript length for the quota is an estimate (noted in the code).
