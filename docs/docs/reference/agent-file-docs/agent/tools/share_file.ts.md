# apps/ai-agent/agent/tools/share_file.ts

Gives the user a file from the agent's computer as a download card in the chat (up to 100 MB; from home, `~/Shared` or `/tmp`).

## Input

`path` (single line, up to 4096 chars).

## Behavior

- Calls `fromComputer(ctx, path)` (`lib/files.ts`): the computer uploads the file straight to R2, so no bytes pass through the agent process.
- Hidden in Plan mode via `notInPlan` (`lib/mode.ts`).

## Connections

- `lib/files.ts`, `lib/mode.ts`.
- Pairs with `media.ts` and `video.ts`, whose outputs stay in `~/Media` until shared.

## Notes

- Download URL TTL handling in R2 has a suspected bug; see [../../../../features/files-storage-media.md](../../../../features/files-storage-media.md).
