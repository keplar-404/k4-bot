# Settled findings (do not re-report)

Read this before any code review or audit. Each item below was raised before and is either **by design** or **fixed**. Report it again only if the code it names has changed so the reason no longer holds.

Last checked against code: 2026-12-07.

| # | Looks like | Status | Why it is fine | Where |
|---|---|---|---|---|
| 1 | `sessionOwner` returns `null` and the request is allowed | By design | `null` = brand-new session (no events yet); the fallback reads the owner from eve's stream (`delivery.admitted`). Lookup errors fail closed. The owner comes from `agent_event`, never from `chat`, because a browser could save someone else's session id there. | `apps/ai-agent/agent/channels/eve.ts`, `lib/owner.ts` |
| 2 | Agent rate limit runs in parallel with the owner check (forbidden POSTs still count) | By design | Speed: one round trip instead of two. | `channels/eve.ts` |
| 3 | `r2ToComputer` writes `$HOME/$d/$n` without checking `..` | Safe today | `folder` is always a constant (`Uploads`/`Media`); `download_file` names go through `cleanFileName`. Only gap: `toComputer` passes media names as given (open, minor). | `apps/ai-agent/agent/lib/files.ts` |
| 4 | `viewLink` signs a 7-day link | By design | eve resends `fileUrl` on every later model call, so it must outlive the session. | `lib/files.ts` |
| 5 | "7-day link signed as 14 days, rejected by SigV4" | **Fixed** | `presignDownload` caps at `MAX_PRESIGN_SECONDS`; tested in `r2.test.ts`. | `packages/shared/src/r2.ts` |
| 6 | One cookie jar shared by all agents of a user | By design | A login made by one agent reaches every agent of the same user. Per user computer, never across users. | `apps/ai-agent/agent/lib/browser.ts` |
| 7 | Admin-tool and agent-tool rate limits are in memory | By design | No Neon write per call, so a looping model can't cost DB writes. Per instance only. | `tools/*_agent.ts` |
| 8 | `create_agent` check-then-insert race | Known, accepted | Marked `shortcut` in code. | `tools/create_agent.ts` |
| 9 | VNC password in the live-view URL, no paid-model spend limit, no CI, few route tests, in-memory caches per instance | Known limits | Listed in `PROJECT.md` section 3. | `PROJECT.md` |
| 10 | Group members run as helpers of the group chat, not as their own sessions | By design | Reuses the chat UI, cache, right panel and helper rows. Members keep a group memory through `taskId`; member-to-member messages are relayed by the Admin. The helper's memory tools write to the group chat's memory, not the member's. | `apps/ai-agent/agent/instructions/group.ts` |
| 11 | A group host is told its name is the chat title (`instructions/chat.ts`) | By design, overridden | `instructions/group.ts` says the host is "Admin" and to ignore that line, so `chat.ts` stays untouched. | `apps/ai-agent/agent/instructions/group.ts` |
| 12 | Deleting a group or member chat from Recent leaves `user_group`/`user_group_member` rows (hidden group still counted toward `MAX_GROUPS`) | **Fixed** | The chat delete route drops the group rows in the same transaction. | `apps/backend/src/chats.ts` |
| 13 | Two members with the same name share one helper | **Fixed** (create/edit) | `groups.ts` refuses duplicate names. Renaming a member later to a duplicate or new name is accepted: it starts a new helper. | `apps/backend/src/groups.ts` |
| 14 | A hand-off denied for lack of a helper slot still counts in the group caps | **Fixed** | `agent.ts` takes the slot first, then `groupGate`; a group denial frees the slot. | `apps/ai-agent/agent/agent.ts` |
| 15 | A routine-run chat can be added as a group member | **Fixed** | `ownAgents` excludes routine runs. | `apps/backend/src/groups.ts` |
| 16 | Visual replay HTML runs model-written scripts | By design, contained | Sandboxed `srcdoc` iframe (no `allow-same-origin`), no-network CSP placed first, scripts only on desktop Chromium (own process, tested) behind an 8 s watchdog; other browsers get `script-src 'none'`. `.html` is never signed inline. | `packages/shared/src/replay.ts`, `apps/web/src/components/chat/replay-card.tsx`, `apps/backend/src/files.ts` |

## Still open (minor)

- `decodeURIComponent` on a malformed file id can throw (agent `viewLink`, backend `last()` in `apps/backend/src/files.ts`).
- `viewLink` with a missing `fileId` object: `headFile` throws instead of returning "No such file.".
- `r2ToComputer` / `fromComputer`: a thrown `onComputer` skips the temp-object cleanup.
- Backend `DELETE /api/files`: `ownsKey` blocks literal `..`/`//` but not `%2F`/`%2E%2E`; `last(key)` decodes them, so `REMOVE` can `rm` any path in that chat agent's own account. Own computer only (user already has root there). Fix: pass `nameOf(key)` as stdin (`apps/backend/src/files.ts`).

## Adding to this file

When a review finding turns out to be by design or gets fixed, add a row here with the reason and the file, in the same change.
