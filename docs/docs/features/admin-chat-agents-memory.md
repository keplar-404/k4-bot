# Chat agents, the Admin chat, per-agent memory and `/clear`

> **Status:** Implemented (code read 2026-12-03). Per-agent memory is uncommitted at the time of writing (`0019_chat_memory`, `agent/memory/chat.ts`, `test/chat-memory.test.ts`).
> For navigation, see [README.md](./README.md). Asking another chat's agent with `@` is in [chat-agent-mentions.md](./chat-agent-mentions.md).

## What

- **Every chat is an agent.** A `chat` row has a name (`title`), optional `instructions` (max 4,000 chars) and its own `memory`. Sidebar > **New chat** (Ctrl K) opens a dialog for name + instructions (`apps/web/src/features/agents/new-agent.tsx`, `agent-form.tsx`); the chat's edit popup (`edit-agent.tsx`) also shows and edits its memory.
- **The Admin chat.** Each user has exactly one (`chat.admin = true`). It is created on the first `GET /api/chats` (unique partial index `chat_one_admin_idx` on `user_id where admin`, so parallel first visits can't make two). It can't be deleted (`wipeChat` returns `"admin"`, backend replies 403), but `/clear` works on it.
- **Admin-only tools** let the Admin chat manage the user's other agents:

| Tool | Does | Guards |
|---|---|---|
| `list_agents` | Lists or searches (`ilike` on name/instructions, wildcards escaped) non-admin, non-routine chats; max 100 | owner filter |
| `create_agent` | New chat with name + instructions | refuses a duplicate name (case-insensitive); 10/hour per user (in memory) |
| `edit_agent` | Rename and/or replace instructions (`""` clears them) | own chats only; 30/hour |
| `delete_agent` | Deletes up to 20 agents (chat, events, R2 files, Linux users) | approval **always** with the names listed; each approved name must match its id; never the Admin chat; 50/hour |

- **Per-agent memory.** One plain-text note per chat (`chat.memory`, max 8,000 chars, one fact per line). Separate from the user-wide `profile` memory (`agent_memory`).
- **`/clear`** (solo slash command, no confirm dialog): `POST /api/chats/:id/clear` ends the eve session, deletes the chat's R2 files, its `agent_event` rows and agent Linux users, and sets `eve_session_id = null`; the chat row, name, instructions and memory stay. The web drops its IndexedDB copy and starts a new session.

## Where

| Part | File |
|---|---|
| Admin gate | `apps/ai-agent/agent/lib/admin.ts` (`adminUser`, `adminOnly`, `rememberAdmin`) |
| Tools | `apps/ai-agent/agent/tools/{list,create,edit,delete}_agent.ts` |
| Per-agent memory | `apps/ai-agent/agent/memory/chat.ts`; queries `readChatMemory` / `replaceChatMemory` in `packages/shared/src/memory.ts` |
| Chat instructions into the prompt | `apps/ai-agent/agent/instructions/chat.ts` |
| Delete / clear | `packages/shared/src/chat-wipe.ts` (`wipeChat`), used by `apps/backend/src/chats.ts` (`DELETE /:id`, `POST /:id/clear`) and `delete_agent` |
| Web | `apps/web/src/features/agents/*`, `/clear` in `components/chat/prompt-menu.tsx` + `chat.tsx` (`send`) |
| DB | migrations `0017_chat_instructions`, `0018_chat_admin`, `0019_chat_memory` |

## How

**Admin gate.** `adminOnly(tool)` is a dynamic tool: it is offered only when the session is not a helper (`ctx.session.parent`), not in Plan mode, and `adminUser(auth)` is true. `adminUser` reads the chat id from the verified auth attribute `chat` (set in `channels/eve.ts`, uuid-checked) and checks `chat.admin` for that user and chat, cached per process (10,000 entries). Every tool **re-checks** `adminUser` on execute, because a tool list can be older than the call.

**Per-agent memory** (`memory/chat.ts`):
- Owner = `appUserId(auth)` + `auth.attributes.chat` (from the verified session, never from model input). No chat id (routine runs, etc.) → no memory slot.
- Recall on `turn.started`: the facts as a system message ("Your own notes as this chat's agent…").
- Tool `chat__update`: replaces the whole note; **approval every time** (`always()`); hidden from helpers (sub-agents only read) and in Plan mode.
- `replaceChatMemory` keeps `updated_at` so a memory save does not move the chat up the sidebar; all queries filter by `user_id` and `chat_id`.
- User edits: `PATCH /api/chats/:id` with `memory` **and** `memoryWas`; the update only applies if the stored memory still equals `memoryWas`, else 409 ("The agent changed its memory meanwhile").
- Turn off: delete `agent/memory/chat.ts`. The global profile memory is unaffected.

**`wipeChat` order** (shared by delete, clear and `delete_agent`): end the eve session (errors logged, not blocking) → delete the R2 prefix (failures logged) → read the session tree → in one transaction/batch delete `agent_event` rows and the chat row (or null its session id on clear) → remove agent Linux users in the background.

## Security

- All writes filter by the token's user id; agent ids from the model can only reach the user's own chats.
- Non-admin chats never see the admin tools; a stale tool list can't act because execute re-checks.
- `delete_agent` needs the user's approval of the exact list, and the name must match the id, so a model can't swap ids after approval.
- Rate limits are in memory on purpose ("no Neon write per call: stops model loops"); per instance only.

## Known limits

- `create_agent` checks then inserts: two calls in the same instant could both pass (noted as a `shortcut` in code).
- Admin cache is per process; a chat's admin flag never changes after creation, so staleness doesn't matter.
- Group chats with agents are planned, not built: see `PLAN.md`.
