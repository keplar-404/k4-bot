# apps/ai-agent/agent/tools/delete_file.ts

Deletes one of the user's cloud (R2) files, an attached or shared file, by file id. Files on the computer are removed with `computer_shell`.

## Input

`fileId` (1-1024 chars).

## Behavior

- Resolves the user id with `appUserId`; returns `{error: "No such file."}` if there is no user or `ownsKey(userId, fileId)` fails.
- Otherwise calls `deleteFile(fileId)` (`@repo/shared/r2`) and returns `{deleted: fileId}`.
- The file's download card stops working. The description says to use it only when the user asks.
- Hidden in Plan mode via `notInPlan` (`lib/mode.ts`).

## Connections

- `@repo/shared/files` (`ownsKey`), `@repo/shared/r2` (`deleteFile`), `lib/db.ts`, `lib/mode.ts`.

## Notes

- Ownership is enforced by the key prefix check, so one user cannot delete another's files.
