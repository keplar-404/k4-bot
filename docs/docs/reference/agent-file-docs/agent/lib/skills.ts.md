# apps/ai-agent/agent/lib/skills.ts

A small helper module that the eve agent's skill tools share. It finds the signed-in user's skill (and one of its files) in the database, reads skill text straight from R2, and cuts text into numbered line windows so a large file goes back to the model in pages. Skills are never copied into the sandbox computer. The model only sees them through these tools, and every lookup is keyed on the verified user id from the session, never on anything the model supplies.

## Features

- **Skills** (user-uploaded skill bundles): loading a skill, reading its files, and searching inside them from the agent.
- **Per-user data isolation**: skill access is scoped to the caller's own account.

## What's inside

| Export | Kind | What it does |
|---|---|---|
| `MAX_LINES` | `const 400` | The most lines returned per call. Also used as the `lines` input cap in `read_skill_file.ts`. |
| `MAX_CHARS` | `const 40_000` | The most characters returned per call. |
| `mySkill(ctx, name, path?)` | async function | Resolves the user id from `ctx.session.auth.current` via `appUserId`. If there is no user, it returns `{ error: "Sign in to use skills." }`. It loads the skill with `getSkill(db(), userId, name)`. If the skill is missing, it returns an error pointing the model to `find_skill`. If `path` is given, it finds the matching entry in `skill.files` and returns an error listing all file paths when there is no match. On success it returns `{ skill, file? }`. |
| `isText(type)` | function | Returns `true` for any MIME type that does not start with `image/`. |
| `readText(prefix, path)` | function | Returns a promise of the R2 object `prefix + path` as a UTF-8 string, via `getText`. |
| `lines(text, from = 1, count = MAX_LINES)` | function | Splits the text on `\n` and returns lines `from` to `from + count - 1` (1-based, at most `MAX_LINES` lines), truncated to `MAX_CHARS`. The result is `{ text, lines: "start-end of total", more? }`. `more` is `"Read on from line N."` when lines remain. |

Local types:
- `Ctx` is the smallest piece of the eve tool context needed: `session.auth.current`.
- `Skill` is the non-null row type returned by `getSkill`, including `files` and `prefix`.

## How it works

1. A skill tool (`apps/ai-agent/agent/tools/load_skill.ts`, `read_skill_file.ts` or `search_skill.ts`) calls `mySkill(ctx, name, path)`.
2. `appUserId` (in `apps/ai-agent/agent/lib/db.ts`) maps the authenticated session principal to the app user id.
3. `getSkill` (in `packages/shared/src/skills.ts`) selects the `userSkill` row where both `userId` and `name` match. Because of that match, a user can only reach their own skills.
4. The tool picks the file entry. If the file is text (`isText`), it calls `readText(skill.prefix, path)`, which uses `getText` in `packages/shared/src/r2.ts` to send an S3 `GetObjectCommand` to the R2 bucket. For an image, `read_skill_file.ts` presigns a download URL instead.
5. The text goes through `lines(...)` so the model gets one window with a range label and a "read on" hint.

## Connections

- **Imports**: `getText` from `@repo/shared/r2`, `getSkill` from `@repo/shared/skills`, and `appUserId` and `db` from `./db`.
- **Used by**: `apps/ai-agent/agent/tools/load_skill.ts`, `apps/ai-agent/agent/tools/read_skill_file.ts` and `apps/ai-agent/agent/tools/search_skill.ts`.
- **External services**: Postgres (through Drizzle, via `db()`) and Cloudflare R2 (S3 API).

## Tech stack

TypeScript, the eve tool context (session auth), Drizzle ORM (indirectly) and the AWS S3 SDK against R2 (indirectly).

## Code quality

**Strengths**
- It is small and focused, and the security boundary is clear: the user id always comes from the session (line 24).
- Error messages are useful to the model. For example, the missing-file error lists the valid paths (line 31).
- Output size is capped by both line count and characters.

**Problems**
- **Line 49-53, empty window past the end.** When `from` is greater than the line count, `slice` returns nothing and `out` is `""`. `"".split("\n").length` is 1, so the label says, for example, `500-500 of 120` and reports a line that does not exist.
- **Line 48-54, cut mid-line.** When the `MAX_CHARS` cut lands inside a line, that line is returned partly. `more` then says to read from `end + 1`, so the rest of that line is never shown to the model.
- **Line 43, CRLF and trailing newline.** It splits only on `\n`. CRLF files keep a `\r` on every line, and a trailing newline counts as one extra empty line in the total.
- **Line 36, loose text check.** `isText` treats every MIME type that is not an image as text, including PDF, zip and other binary files. Those would be decoded as UTF-8 and returned as junk text.

**Rating: 4/5.** The code is clean, safe and fit for purpose. It loses a point for the edge cases in `lines` and the loose `isText` check.

## Notes

- `readText` loads the whole object into memory before `lines` slices it. Very large skill files are read in full on every paged call.
- The 400-line and 40,000-character caps are shared with the tool input schemas, so changing them changes the tool contracts.
