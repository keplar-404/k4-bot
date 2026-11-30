# apps/ai-agent/agent/tools/download_file.ts

An eve tool that copies a file from the chat (one the user attached, or one the agent shared earlier) from Cloudflare R2 onto the agent's cloud computer, into `~/Uploads`. The model can already see attached files; this tool only moves the bytes, straight from R2 to the computer, when the agent needs to edit, convert or open the file there. It is hidden in Plan mode.

## Features

- **File attachments / file sharing**: lets the agent work on a file the user attached in chat (or one it shared with `share_file`).
- **Agent computer (sandbox)**: puts chat files onto the computer, into `~/Uploads`.
- **Chat modes (Ask / Plan / Full)**: hidden in Plan mode through `notInPlan`.

## What's inside

| Item | What it does |
|---|---|
| `tool` (not exported) | `defineTool` with: a **description** that tells the model to use it only when the file is needed on the computer; an **inputSchema** `{ fileId: string }` (1 to 1024 chars), where `fileId` is the R2 key; a **label** "Copy the file to the computer"; and **execute**, which returns `{ path }` (the absolute path on the computer) or `{ error }`. |
| `default` export | `defineDynamic(notInPlan(tool))`: the tool in Ask and Full mode, `null` (not offered to the model) in Plan mode. |

## How it works

1. `appUserId(ctx.session.auth.current)` (`apps/ai-agent/agent/lib/db.ts`) gets the signed-in app user. It only returns a user for `neon-auth` sessions, so TUI or OIDC callers get `null`.
2. `ownsKey(userId, fileId)` (`packages/shared/src/files.ts`) checks that the key starts with `u/<userId>/c/` and contains no `..` or `//`. If there is no user or the key is not the user's own, the tool returns `{ error: "No such file." }`. The key prefix is the only ownership check, since there is no file table.
3. The file name is the last `/` segment of the key, URL-decoded, then passed through `cleanFileName`, which drops directory parts and control characters (newlines too, which matters because the name goes over stdin one line per value) and rejects names over 255 chars. If that gives `null`, the name is `"file"`. Decoding plus `cleanFileName` also handles keys made by `fromComputer`, whose last segment is a whole encoded path.
4. `r2ToComputer(ctx, fileId, name, "Uploads")` (`apps/ai-agent/agent/lib/files.ts`) signs a 60-second R2 download URL (`presignDownload` in `packages/shared/src/r2.ts`) and runs a shell script on the computer through `onComputer` (`apps/ai-agent/agent/lib/computer.ts`). The script reads folder, name and URL from stdin (so they can't inject shell), runs `mkdir -p ~/Uploads`, downloads with `curl -sfS -o`, and prints the path. Timeout is 5 minutes and it honours the abort signal. It returns `{ path }` on exit 0, or otherwise `{ error: "Copy to the computer failed: <stderr>" }`.

## Connections

- **Imports**: `cleanFileName`, `ownsKey` from `@repo/shared/files`; `defineDynamic`, `defineTool` from `eve/tools`; `z` from `zod`; `appUserId` from `../lib/db`; `r2ToComputer` from `../lib/files`; `notInPlan` from `../lib/mode`.
- **Used by**: eve finds tools by file under `agent/tools/`, so the tool name comes from the file name (`download_file`). No other code imports it.
- **Related**: `share_file` (the other direction, computer to R2, through `fromComputer`), `delete_file` (the same `ownsKey` check), `viewLink` in `lib/files.ts` (the same fileId-to-name logic, but without `cleanFileName`), and the backend `apps/backend/src/files.ts` (the same key policy for user downloads).
- **External services**: Cloudflare R2 (a presigned GET URL), the agent's cloud computer (shell plus `curl`), and Neon auth identity through the eve session.

## Tech stack

TypeScript, the eve framework (`defineTool`, `defineDynamic`), Zod for input validation, an S3-compatible presigned URL for R2, and a bash/curl script run on the remote computer.

## Code quality

**Strengths**
- Small and focused. All the real work is in shared helpers that other tools reuse.
- Checks ownership before signing any URL. The key prefix is checked, and `..` and `//` are refused.
- Shell injection is avoided: the values go over stdin, and `cleanFileName` strips the control characters that could break the line-based stdin protocol.
- The bytes never pass through the agent process.
- A clear description tells the model when to use the tool.

**Problems**
- Line 21: `decodeURIComponent` throws `URIError` on a malformed escape (for example a model-supplied `fileId` ending in `%E0%A4`). That passes `ownsKey`, and the tool then throws instead of returning `{ error }`. A failed tool call is usually reported to the model anyway, so the effect is minor.
- Lines 19-23: `ownsKey` blocks a literal `..` but not an encoded one. A key whose last segment is `%2E%2E` or `%2E` decodes to `..` or `.`, `cleanFileName` keeps it, and curl tries to write to `~/Uploads/..`. That fails (it is a directory) and returns an error, so the result is a confusing message, not an escape.
- Line 23: an existing `~/Uploads/<name>` is overwritten without warning when two files with the same name are copied.
- The tool does not check that the object exists. A wrong key passes the prefix check and only fails at curl (HTTP 404 via `-f`), with a generic curl error.

**Rating: 4/5.** It is short, safe in its main path and uses the shared helpers well. It loses a point for the uncaught decode error and for edge-case names (`..`, same-name overwrite) that give unclear errors or silently replace a file.

## Notes

- The presigned URL lasts 60 seconds. curl must start within that time, but a large download can keep going after it expires, up to the 5-minute command timeout.
- R2 does not limit file size here. Attachments are already limited to 100 MB (`MAX_FILE_BYTES`) when uploaded.
- The destination folder is always `~/Uploads`. The model cannot choose another path.
- The tool works only in web-app sessions (`neon-auth`). Other callers always get "No such file."
