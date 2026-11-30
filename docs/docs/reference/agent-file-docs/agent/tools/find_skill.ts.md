# apps/ai-agent/agent/tools/find_skill.ts

An eve tool that lets the K4 agent search the skills the signed-in user uploaded in Settings > Skills. It matches words against skill names and descriptions and returns up to 10 `{ name, description }` pairs. The agent is then expected to call `load_skill` to read the full skill.

## Features

- **5.21 `find_skill`, `load_skill`, `read_skill_file`, `search_skill`**: use the user's uploaded skills. This file is the search step.
- Supports **8.5 Skills** (upload in Settings), because it reads what was uploaded there.
- Relevant to **3.6 Mode Plan**, where skills are among the tools that stay available.

## What's inside

- **default export: `defineTool({...})`**. eve names the tool after the file, so it is `find_skill`.
  - `description`: tells the model to search the user's saved skills by words in the name or description, that it gets up to 10 results, and to call `load_skill` next.
  - `inputSchema`: `{ query: string }`, 1 to 200 characters (zod).
  - `label.start`: UI status text, `Look for a skill: "<query>"`.
  - `execute({ query }, ctx)`:
    - Output when signed out: `{ error: "Sign in to use skills." }`.
    - Output with matches: `{ skills: { name, description }[] }`.
    - Output with no matches: `{ skills: [], note: "No skill matches." }`.

## How it works

1. Reads the session's auth from `ctx.session.auth.current` and passes it to `appUserId` (`apps/ai-agent/agent/lib/db.ts`). That function returns the `principalId` only when the authenticator is `neon-auth`. TUI and OIDC callers get `null`.
2. If there is no app user, it returns the sign-in error. Nothing is queried.
3. Otherwise it calls `findSkills(db(), userId, query)` from `packages/shared/src/skills.ts`. `db()` is the lazy Drizzle + Neon HTTP client from `lib/db.ts`.
4. `findSkills` lowercases the query and keeps up to 8 words made of letters or digits (`/[\p{L}\p{N}]+/gu`). It selects `name, description` from `user_skill` for this user only. Every word must appear (`ILIKE %w%`) in either the name or the description. Results are sorted by name and capped at 10.
5. The tool returns the rows, and adds a "No skill matches." note when the list is empty.

## Connections

- **Imports**: `findSkills` (`@repo/shared/skills`), `defineTool` (`eve/tools`), `z` (`zod`), `appUserId` and `db` (`../lib/db`).
- **Used by**: the eve runtime, which loads every file in `agent/tools/` as a tool. Companion tools are `load_skill`, `read_skill_file` and `search_skill`.
- **External services**: Neon Postgres (the `user_skill` table), reached through `DATABASE_URL`.

## Tech stack

TypeScript, eve framework (`defineTool`), zod, Drizzle ORM on the Neon serverless HTTP driver, Postgres `ILIKE`.

## Code quality

- **Strengths**: very small and clear. It always scopes the search to the caller's own user id, so one user cannot see another user's skills. It returns a clear error instead of throwing when signed out. Because the shared helper keeps only letters and digits, `%` and `_` in the query cannot act as SQL wildcards. Input length is bounded.
- **Problems**:
  - Line 11 with `findSkills` (`packages/shared/src/skills.ts` lines 261-265): a query with no letters or digits, such as `"???"`, passes the `min(1)` check but becomes zero words. The `where` then filters by user only and returns the first 10 skills. That is unexpected, but it does no harm.
  - Line 16: a database error (for example a missing `DATABASE_URL`, which makes `db()` throw) is not caught, so the tool call fails instead of returning `{ error }`. eve normally reports a thrown error to the model, so this is minor.
- **Rating: 5/5**. It does one job correctly and securely in a few lines, and the edge cases above are cosmetic.

## Notes

- The matching is plain substring AND-matching and has no ranking. Results are sorted alphabetically, so the best match is not necessarily first, and the cap of 10 can hide some matches.
- Only the first 8 words of the query are used.
- The tool works only in signed-in web sessions (`neon-auth`). It never works in the TUI or for OIDC callers.
