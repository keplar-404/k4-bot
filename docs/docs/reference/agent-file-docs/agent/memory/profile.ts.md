# apps/ai-agent/agent/memory/profile.ts

This file defines K4's long-term memory for the eve agent: one plain-text note per signed-in user, stored in Postgres. At the start of every turn the note is read and given to the model as a list of facts, and the model gets a single `update` tool that rewrites the whole note, which the user must approve every time.

## Features

- **10.1 Memory: one plain-text note per user, recalled every turn.**
- **10.2 Agent saves facts with approval; user edits in Settings** (the agent half, tool `profile__update`; the Settings half lives in the backend `me.ts` PUT route and shares the same helpers).
- **5.25 `profile__update` (memory)**: replaces the memory note, always asks.
- **3.7 Mode Full: no prompts (memory still asks)**: the `always()` approval here is why memory keeps asking even in Full mode.
- Respects **Plan mode**: the write tool is hidden in Plan mode, while recall still runs.

## What's inside

| Item | What it does |
|---|---|
| `type Auth` (line 17) | The auth shape accepted by `appUserId`, taken from its first parameter type. |
| `userOf(ctx)` (lines 18-19) | Returns the K4 app user id for the session's current auth, or `null` when the caller is not a Neon Auth user (for example the TUI or OIDC callers). |
| `profileMemory` (lines 21-59) | A custom eve memory provider built with `defineMemoryProvider`. |
| `recall["turn.started"]` (lines 23-39) | Runs at the start of each turn. Input: eve context. Output: `null` for anonymous callers, otherwise `{ messages: [{ id: "profile", content }] }` where `content` is either "What you remember about the user:" followed by one `- fact` line per fact, or "You have nothing saved about the user yet." |
| `tools(ctx)` (lines 41-58) | Returns the provider's tools, or `null` when there is no user or the session is in Plan mode. |
| `update` tool (lines 48-56) | Input: `{ content: string }`, max `MAX_MEMORY_CHARS` (8,000). Approval: `always()`. Output: `{ saved: string }`, the cleaned text that was stored. Replaces the whole note. eve exposes it to the model as `profile__update`. |
| default export (lines 61-65) | `defineMemory({ description, provider: profileMemory, scope: byPrincipal })`: registers the memory with eve, scoped per principal. |

## How it works

1. eve loads `agent/memory/profile.ts` as the agent's memory named `profile`.
2. When a turn starts, `turn.started` calls `userOf`, which uses `appUserId` from `apps/ai-agent/agent/lib/db.ts` (only `authenticator === "neon-auth"` yields an id).
3. With a user id, it calls `readMemory(db(), userId)` from `packages/shared/src/memory.ts` (selects `agent_memory.content`, `""` if no row), then `memoryFacts` splits it into trimmed, non-empty lines.
4. It returns one recall message with the stable id `"profile"`, so each turn's recall replaces the previous one; edits made in Settings > Memory show up on the next turn.
5. When eve builds the tool list, `tools(ctx)` checks the user id and `modeOf(ctx.session)` from `apps/ai-agent/agent/lib/mode.ts`. In Plan mode, or with no user, no tool is offered.
6. If the model calls `update`, eve pauses for the user's approval (`always()`). On approval, `replaceMemory(db(), userId, content)` cleans the text (same line rules as `memoryFacts`) and upserts the `agent_memory` row keyed by `userId`, returning the stored text.

## Connections

- **Imports**: `@repo/shared/memory` (`MAX_MEMORY_CHARS`, `memoryFacts`, `readMemory`, `replaceMemory`); `eve/memory` (`defineMemory`, `defineMemoryProvider`); `eve/memory/scope` (`byPrincipal`); `eve/tools` (`defineTool`); `eve/tools/approval` (`always`); `zod`; `../lib/db` (`appUserId`, `db`); `../lib/mode` (`modeOf`).
- **Used by**: the eve framework, which discovers files in `agent/memory/`. Not imported directly by other K4 code.
- **Shares data with**: the backend Settings > Memory route (`me.ts` PUT), which edits the same `agent_memory` row through the same shared helpers.
- **External services**: Neon Postgres via Drizzle (`db()` uses `DATABASE_URL`).

## Tech stack

TypeScript; eve framework (memory providers, tools, human-in-the-loop approvals, principal scope); Zod for the tool input schema; Drizzle ORM over the Neon serverless driver (through `lib/db.ts` and `@repo/shared/memory`).

## Code quality

**Strengths**
- Small and focused; all storage logic is shared with the Settings UI, so the agent and the user can never disagree on format.
- Safe by design: the only write needs approval on every call, it is hidden in Plan mode, and anonymous callers get neither recall nor tools.
- Stable recall id (line 32) avoids piling up stale memory messages across turns.
- Input length is capped by the Zod schema (line 51).

**Problems seen**
- No real bugs found.
- Line 51: the 8,000-char limit is checked on the raw input, before `replaceMemory` trims lines, so text that would fit after cleanup can still be rejected (minor).
- Lines 53-55: an empty `content` silently wipes the whole note; only the approval prompt guards it. This is intentional but worth knowing.
- `userOf` is computed separately in `recall` and in `tools` (lines 24, 42); harmless duplication.

**Rating: 4/5.** Clear, minimal and safe, following the documented eve memory pattern; it loses a point only for the whole-note rewrite model, which makes each edit an all-or-nothing replacement the user must review in full.

## Notes

- Memory is a single note, not a list of records; the model must resend every fact it wants to keep on each update.
- Recall runs every turn and hits the database each time; there is no caching.
- TUI and OIDC sessions have no app user id, so they get no memory at all.
- FEATURES.md marks 10.1, 10.2 and 5.25 as not yet tested.
