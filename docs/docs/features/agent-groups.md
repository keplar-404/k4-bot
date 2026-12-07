# Agent groups

> **Status:** Implemented 2026-12-05. Browser-verified (Full mode, Admin + 2 agents): create, `@name`, `@everyone`, member labels, memory across messages, recall in the member's own chat, the per-member cap, chat-cache reload, API validation.

## What

The user makes a group (sidebar > Groups > **+**): a name and up to 10 of their agents. The Admin is always in. The group opens as a normal chat: same prompt bar, models, modes, files, right panel and computer view.

- A message that names members (`@name`, `@everyone`) is answered by them; a message without a name is the Admin's: it answers itself or hands it to the member that fits.
- The chat shows each member's own reply (its hand-off output) under its name, in code (`memberReplies` in `components/chat/split-turn.ts`). When any member replied in a turn, the Admin's own text is hidden, so a model can't reword or invent member replies.
- Members reply as chat messages, not with the helper Result/Data/Files/Gaps report (a member-only instruction in `instructions/group.ts`).
- The Admin hands work to members, in parallel, as helpers labelled with the member's name. A member's reply that asks another member is passed on by the Admin: that is how members talk to each other.
- A member keeps its memory of the group: it is one helper for the whole group. `hooks/group-tasks.ts` records its `taskId`, the Admin sees it, and the approval policy refuses a hand-off that doesn't continue it.
- **Edit** (pencil on the group's sidebar row): rename, add or remove agents (`PUT /api/groups/:id`). The Admin sees the change within 10 s.
- **Delete** (same dialog, confirm): ends the eve session and its helper sessions, deletes events, files, the chat and the group rows (`DELETE /api/groups/:id`, reuses `wipeChat`).
- The host labels its own part **Admin** and doesn't call memory tools (chat or global) in a group unless the user asks: global memory already reaches every agent.
- **Plan mode** works in a group: hand-offs are allowed there (`agent.ts` plan check) because members inherit the chat's Plan mode, so they stay read-only.
- The host never writes a member's reply itself; member words come only from its `agent` call.
- **/clear** works as in any chat: history, files and sessions go, the group and its members stay.
- Group messages show only in the group. In its own chat each agent (and the Admin, for every group) remembers its groups' names and last 8 messages.

## Where

| Part | File |
|---|---|
| Tables, caps, zod input | `packages/shared/src/groups.ts`, `groups-input.ts` (browser-safe) |
| Migration | `apps/backend/drizzle/0020_agent_groups.sql` |
| Routes `GET/POST /api/groups`, `PUT/DELETE /api/groups/:id` | `apps/backend/src/groups.ts` (one line in `index.ts`) |
| Group rules for the Admin | `apps/ai-agent/agent/instructions/group.ts` |
| Caps, member name and `taskId` rules (approval policy) | `apps/ai-agent/agent/lib/group.ts` `groupGate` (two lines in `agent.ts`) |
| Member → `taskId` | `apps/ai-agent/agent/hooks/group-tasks.ts` |
| Recall in an agent's own chat | `apps/ai-agent/agent/instructions/group-recall.ts` |
| Sidebar, New group dialog, list cache | `apps/web/src/features/groups/` (one line in `app-sidebar.tsx`) |
| Member name on helper rows | `apps/web/src/components/chat/subagents.tsx` (`AS_MEMBER`) |

## Limits

- Per user message: 15 hand-offs in all (`CAP_ADMIN`), and never two in a row to the same member (stops repeat hand-offs; a relay back after another member is fine), enforced in the approval policy. At most 10 helpers run at once in a group or the Admin chat (`MAX_ADMIN_HELPERS`); a normal chat runs 1 (`MAX_HELPERS`).
- Every hand-off must start with `You are the chat agent "<name>"` and name a real member; others are refused.
- 20 groups per user. Deleting a chat (`DELETE /api/chats/:id`) also drops its group rows, whether it is a group or a member.
- Members are told apart by name: create/edit refuses two members with the same name. Renaming a member later starts it a new helper (it loses its group memory).
- A chat with many helper rows (25+) renders slowly in dev mode: the existing `Chat`/`Steps`/`ModelPicker` re-render on every helper stream event. Measured 2026-12-05 with a CPU profile; not group code.
- A member's own memory is read into its prompt; memory tools in the group write to the group chat's memory.

## Cost

- Neon: create = 3 reads + 1 transaction. In the group, members load at most once per 10 s per group (in-memory cache). In an agent's own chat, recall is 2 queries + 1 per group, once per turn.
- Browser: the group list is cached in IndexedDB (`k4-groups`) and refreshed at most every 30 s. The group thread uses the normal chat cache (`?after=` only new events).

## Remove

Delete the files above, the two lines in `agent.ts`, the lines in `index.ts`, `app-sidebar.tsx` (back to `NavGroups`), `subagents.tsx`, `drizzle.config.ts`, the `package.json` exports, and drop the two tables.
