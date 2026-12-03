# apps/ai-agent/agent/lib/files.ts

The agent's file bridge between its cloud computer (E2B desktop) and Cloudflare R2. It uploads files from the computer to R2 (so the user gets a download card), saves bytes made by media tools, copies R2 files onto the computer, and makes long-lived read links the model can look at. Every R2 object is stored under the signed-in user's and the current chat's key prefix.

## Features

- **5.11 `share_file`**: computer file → R2 → download card (`fromComputer`).
- **5.12 `download_file`**: attached file → `~/Uploads` on the computer (`r2ToComputer`).
- **5.14 `view_file`**: look at an image or PDF (`viewLink`).
- **5.15–5.20 `media` / `video`**: results saved into `~/Media` on the computer (`toComputer`, which uses `saveBytes`) and view links for media inputs (`viewLink`).
- Supports section 6 (cloud computer) home, `~/Shared` and `/tmp` file access rules.

## What's inside

| Export / symbol | What it does | Inputs | Output |
|---|---|---|---|
| `type SavedFile` | Description of an R2 object the agent created. | — | `{ key, name, size, type }` |
| `Ctx` (internal type) | The `onComputer` context (session id + auth) plus an optional `abortSignal`. | — | — |
| `Failed` (internal type) | Error result. | — | `{ error: string }` |
| `chatOf(ctx)` (internal) | Finds the app user id from the session's auth and the `chat` row whose `eveSessionId` is this session and whose `userId` is that user. | `ctx` | `{ userId, chatId }` or `null` |
| `NOT_SAVED` (internal) | Error returned when the chat row is not saved yet (the web app writes the session id in the background on the first turn). | — | `{ error }` |
| `LOCATE` (internal shell script) | Reads a path from stdin, resolves it with `realpath -e`, allows only `$HOME/*`, `/home/shared/*` or `/tmp/*`, requires a regular file, prints the real path and its size. Exit codes 3/4/5 for missing / outside allowed folders / not a file. | path on stdin | `"<realpath>\n<size>"` on stdout |
| `UPLOAD` (internal shell script) | Reads path, type and presigned URL from stdin and `curl -T`s the file to R2 with that Content-Type. | 3 lines on stdin | curl exit code |
| `fromComputer(ctx, path)` | Uploads a computer file straight from the computer to R2 and verifies what landed. | `ctx`, path on the computer | `SavedFile` or `Failed` |
| `saveBytes(ctx, name, type, bytes)` | Uploads in-memory bytes (from a media tool) to R2 under the chat via a presigned PUT, 120 s timeout. | name, MIME type, `Uint8Array` | `SavedFile` or `Failed` |
| `FETCH` (internal shell script) | Reads folder, name and URL from stdin, `mkdir -p ~/<folder>`, downloads with curl to `~/<folder>/<name>`, prints the path. | 3 lines on stdin | final path on stdout |
| `r2ToComputer(ctx, key, name, folder)` | Signs a 60 s download URL and has the computer download the R2 object into `~/<folder>/<name>`. | R2 key, file name, folder under home | `{ path }` or `Failed` |
| `toComputer(ctx, name, type, bytes)` | Saves media bytes onto the computer in `~/Media`: uploads to a temporary R2 object (name prefixed with a base-36 timestamp), copies it to the computer, then deletes the R2 object. | name, type, bytes | `{ path }` or `Failed` |
| `SESSION_SECONDS` (internal) | 7 days; how long a `viewLink` URL should live, because eve resends a `fileUrl` on every later model call. | — | `604800` |
| `viewLink(ctx, { path?, fileId? })` | Returns a presigned download URL the model can read. With `fileId` (an R2 key) it checks ownership with `ownsKey` and reads size/type with `headFile`; with `path` it first uploads the computer file via `fromComputer`. | `path` or `fileId` | `SavedFile & { url }` or `Failed` |

## How it works

**`fromComputer` (share a computer file)**
1. `chatOf` looks up `{ userId, chatId }` in the `chat` table (`@repo/shared/schema`) via `db()` from `apps/ai-agent/agent/lib/db.ts`. No row → `NOT_SAVED`.
2. Runs `LOCATE` through `onComputer` (`apps/ai-agent/agent/lib/computer.ts` → `runOnComputer` in `packages/shared/src/computer.ts`), passing the path on stdin so it can't inject shell. Non-zero exit → the script's stderr is the error.
3. Splits stdout into real path and size. Type comes from the extension (`typeOf`), the display name from `cleanFileName` (`packages/shared/src/files.ts`).
4. Refuses over `MAX_FILE_BYTES` (100 MB) or a type not in `ALLOWED_FILE_TYPES`.
5. Builds a key with `fileKey(userId, chatId, realPath)` (`u/<user>/c/<chat>/<uuid>/<encoded full path>`), and gets a 60 s presigned PUT from `presignUpload` (`packages/shared/src/r2.ts`) that signs Content-Length and Content-Type.
6. Runs `UPLOAD` on the computer (5 min timeout, abortable), so bytes go computer → R2 directly.
7. `headFile` checks the object; if curl failed or the size/type differ, the object is deleted and an error returned. Otherwise returns `SavedFile`.

**`saveBytes`**: `chatOf` → size check → `fileKey` with the given name → `presignUpload` → `fetch` PUT with a copied buffer → `SavedFile` or an HTTP-status error.

**`r2ToComputer`**: `presignDownload(key, name, 60)` → run `FETCH` on the computer with folder/name/URL on stdin → return the printed path.

**`toComputer`**: unique name → `saveBytes` → `r2ToComputer(..., "Media")` → `deleteFile` on the temp key (errors ignored).

**`viewLink`**: with `fileId`, verifies `ownsKey`, decodes the last key segment as the name and spreads `headFile` results; with `path`, calls `fromComputer`. Then signs a download URL for `SESSION_SECONDS`.

## Connections

- **Imports**: `@repo/shared/files` (`ALLOWED_FILE_TYPES`, `cleanFileName`, `fileKey`, `MAX_FILE_BYTES`, `ownsKey`, `typeOf`); `@repo/shared/r2` (`deleteFile`, `headFile`, `presignDownload`, `presignUpload`); `@repo/shared/schema` (`chat`); `drizzle-orm` (`and`, `eq`); `./computer` (`onComputer`); `./db` (`appUserId`, `db`).
- **Used by**: `apps/ai-agent/agent/tools/share_file.ts` (`fromComputer`), `apps/ai-agent/agent/tools/download_file.ts` (`r2ToComputer`, into `~/Uploads`), `apps/ai-agent/agent/tools/view_file.ts` (`viewLink`), `apps/ai-agent/agent/tools/media.ts` (`toComputer`, `viewLink`), `apps/ai-agent/agent/tools/video.ts` (`toComputer`). `saveBytes` is only used inside this file.
- **External services**: Cloudflare R2 (S3 API via the AWS SDK in `r2.ts`), the user's E2B cloud computer (shell commands, `curl`, `realpath`, `stat`), Neon Postgres (the `chat` table). The backend's `GET /api/files` serves the shared files to the browser.

## Tech stack

TypeScript (ESM) running in the eve agent runtime (Node). Drizzle ORM for the `chat` lookup; AWS SDK v3 S3 client and presigner (through `@repo/shared/r2`) against R2; Web `fetch` and `AbortSignal.timeout`; Bash scripts with `realpath`, `stat`, `curl` on the E2B Linux desktop.

## Code quality

**Strengths**
- Untrusted values (paths, names, URLs) go to the computer on stdin, never interpolated into the command (lines 47, 115).
- Bytes never pass through the agent for computer files: presigned PUT signed for exact size and type, then verified with `headFile` and deleted on mismatch (lines 75–88).
- Path policy uses `realpath -e` before the folder check, so symlinks cannot escape `$HOME`, `~/Shared` or `/tmp` (lines 49–50).
- Ownership of `fileId` is checked by key prefix (line 168), and files are scoped per user and chat.

**Problems seen in the code**
- **FIXED (2026-12-03 check; `MAX_PRESIGN_SECONDS` cap in `r2.ts`) — old note:** **Line 176 / `SESSION_SECONDS` line 158**: `presignDownload` in `packages/shared/src/r2.ts` signs with `expiresIn: expiresIn * 2`, so a 7-day request becomes 14 days, past the SigV4 presigned-URL maximum of 7 days. FEATURES.md 5.14 already lists `view_file` as broken by this "14-day link bug". Every `viewLink` call is affected.
- **Line 170**: if the `fileId` object does not exist, `headFile` throws instead of returning `{ error: "No such file." }`, so the tool call fails with a raw exception.
- **Lines 150–154**: if `r2ToComputer` throws (for example `onComputer` throws or presigning fails), the temporary R2 object is never deleted. The same applies to `fromComputer` if the `UPLOAD` call throws (line 77), because the cleanup on line 84 is skipped.
- **Lines 105–111**: `saveBytes` returns a `Failed` for a non-OK status, but a network error or the 120 s timeout throws. It also ignores `ctx.abortSignal`.
- **Lines 116–117 / 120–128**: `FETCH` does not check `folder` or `name`. Callers pass safe values today (`"Uploads"`, `"Media"`, names through `cleanFileName` in `download_file.ts`), but `toComputer` passes media tool names as they are. A name with `/` or `..` would write outside the intended folder (still inside the agent's own computer).
- **Line 64**: if the command fails without stderr output, the error string is empty.
- **Line 67**: if the size line is missing, `Number` gives `NaN`, which passes the `>` check on line 69.

**Rating: 4/5.** Small, clear and careful about shell injection, path escape and upload checks. Points off for the 14-day link bug that breaks `viewLink`, and the uneven error handling (some failures throw, temp objects can leak).

## Notes

- `viewLink` with a `path` uploads the computer file into the chat's R2 prefix, so each view creates a stored object (deleted with the chat, not right away).
- The R2 key keeps the full real path as its last segment (line 73), so the key shows where the file was on the computer; the user-facing `name` is only the base name.
- The 100 MB limit appears as a literal in the error messages (lines 70, 102) as well as in `MAX_FILE_BYTES`; changing the constant would leave the messages wrong.
- `chatOf` needs a `chat` row whose `eveSessionId` is the current session. FEATURES.md 5.5 says helpers (subagents) can't save media/files; this lookup is a likely cause, but that is not confirmed here.
- The `LOCATE` error message mentions `~/Shared`, while the check uses `/home/shared` (where `~/Shared` resolves after `realpath`).
