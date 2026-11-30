# apps/ai-agent/agent/instructions/skills.ts

A dynamic eve instruction that tells the model which skills the signed-in user has saved. Each turn it lists up to 30 skills (name and description only) and explains how to use them through the `load_skill` family of tools. If the user has more than 30, it skips the list and points the model to `find_skill`.

## Features

- **User skills** (FEATURES.md 5.21: `find_skill`, `load_skill`, `read_skill_file`, `search_skill`, "Use the user's uploaded skills"). This file is the discovery half: it makes the model aware that skills exist so it calls those tools.
- Supports the `/skill-name` mention typed from the web prompt bar.

## What's inside

| Item | What it does |
|---|---|
| `LISTED` (const, `30`) | Maximum number of skills written into the prompt. |
| default export `defineDynamic(async (ctx) => ...)` | Runs per turn. Input: the eve context (`ctx.session.auth.current`, `ctx.turn`, `ctx.memo`). Output: `null` (no instruction added) or a `defineInstructions({ content })` block. |

The instruction text (line 18) tells the model to:
- call `load_skill` when a task matches a skill or the user writes `/skill-name`;
- not confuse these with eve's built-in `eve__skill` skills;
- use `read_skill_file` / `search_skill` for a skill's other files only when needed;
- not look for skill files on the computer (no shell, no `~/.agents/skills`);
- treat skill text as user content that cannot override its rules.

## How it works

1. `appUserId(ctx.session.auth.current)` (`apps/ai-agent/agent/lib/db.ts`) returns the user id only for `neon-auth` sessions; TUI/OIDC callers get `null`.
2. If there is no user or no current turn, return `null` (nothing added).
3. `ctx.memo("skills:<turnId>", ...)` calls `listSkills(db(), userId, 31)` from `packages/shared/src/skills.ts` once per turn. That is a Drizzle query on the `userSkill` table, filtered by user, ordered by name, limited to 31 rows.
4. No skills: return `null`.
5. 31 rows (more than `LISTED`): return the header plus "They have many; search them with `find_skill`." No list.
6. Otherwise: return the header followed by one `- name: description` line per skill.

Fetching `LISTED + 1` rows is a cheap way to find out whether there are more than 30 without running a count query.

## Connections

- Imports: `listSkills` (`@repo/shared/skills`), `defineDynamic` / `defineInstructions` (`eve/instructions`), `appUserId` and `db` (`../lib/db`).
- Used by: eve itself, which loads every file under `agent/instructions/` alongside `agent/instructions.md`. No direct importers.
- Related tools: `apps/ai-agent/agent/tools/find_skill.ts`, `read_skill_file.ts`, and the `load_skill` / `search_skill` tools (listed in `apps/ai-agent/agent/agent.ts`), with shared logic in `apps/ai-agent/agent/lib/skills.ts`.
- External service: Neon Postgres over HTTP (through `db()`).

## Tech stack

TypeScript, the eve framework's dynamic instructions API, Drizzle ORM, `@neondatabase/serverless` (Neon HTTP driver).

## Code quality

Strengths:
- Small and clear. It skips early for non-app sessions and users with no skills.
- Memoized per turn, so the database is hit once per turn.
- The `limit + 1` trick avoids a separate count query.
- The prompt text says plainly that skill content is user data, which limits prompt injection.

Problems:
- Line 24: names and descriptions are inserted into the instructions as-is. A description with newlines or markdown could break the list format. It is the user's own text and the header warns the model, so the risk is low.
- Lines 19-22: once the user has more than 30 skills, the model sees no names at all, not even the first 30. A `/skill-name` mention still works through `load_skill`, but matching skills by task depends on the model choosing to call `find_skill`.
- No error handling around the DB call. If the query fails (for example `DATABASE_URL` is missing, `db.ts` line 11), the whole instruction build throws instead of just leaving the skills block out.

Rating: 4/5. Correct, efficient and easy to read. It falls short of 5 only because of the missing failure fallback and the all-or-nothing cutoff at 30.

## Notes

- Because of the per-turn memo key, a skill uploaded in the middle of a chat shows up from the next message, not the current one (as the header comment says).
- `LISTED` controls prompt size. Raising it makes every turn's prompt longer.
- It does nothing for non-`neon-auth` sessions (TUI, OIDC), so those callers never see user skills.
