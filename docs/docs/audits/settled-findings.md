# Settled findings (do not re-report)

Read this before any code review or audit. Each item below was raised before and is either **by design** or **fixed**. Report it again only if the code it names has changed so the reason no longer holds.

Last checked against code: 2026-12-12.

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
| 17 | A routine run that saved drafts ends `ok` instead of `needs_you` | **Fixed** | The settle hook decided from the 60 s cached run; it now keeps `needs_you` inside the update (`case when status = 'running'`). Browser-tested 2026-12-09. | `apps/ai-agent/agent/hooks/routine-runs.ts` |
| 18 | Approving a draft whose action fails leaves the run `ok` ("Nothing waiting") | **Fixed** | The run is settled only after the action succeeds; a failed action sets the run `failed` with the error. Browser-tested 2026-12-09. | `apps/backend/src/routines.ts` |
| 19 | Routine runs use the computer and browser without approval | By design | Schedule and test runs are Full mode; only Composio app actions are gated (`routineGate`). | `apps/ai-agent/agent/lib/routine.ts` |
| 20 | `needsUser` lets CREATE/UPDATE/UPLOAD app actions run unattended | By design | The gate is a list of risky verbs (send, delete, pay…), not an allow-list of reads. | `packages/shared/src/routines.ts` |
| 21 | Saving in the Edit routine panel re-zones the routine to the browser's timezone | By design | The edit panel always sends the current browser timezone. | `apps/web/src/features/routines/edit-panel.tsx` |
| 22 | The routine review shows the agent's `preview`, not the action's tool/arguments | By design | Approve runs the stored action; the preview is what the user reviews. | `apps/web/src/features/routines/routine-page.tsx`, `apps/backend/src/routines.ts` |
| 23 | The agent's `routine` tool has no approval card in Ask mode | By design | Not in `WRITE_TOOLS`; the tool description tells the model to confirm time and repeat first. | `apps/ai-agent/agent/agent.ts`, `tools/routine.ts` |
| 24 | A run that fails to start stays "Running" | **Fixed** (schedule, agent) | `startRun` marks it `failed`. Browser "Run test" has its own path and can still stick. | `apps/ai-agent/agent/lib/start-run.ts` |
| 25 | Saving an avatar you already have is refused at the 30-avatar cap | **Fixed** | `save` checks for the same content id first and returns it as a no-op; only a new shape counts against the cap. API-tested 2026-12-12. | `apps/backend/src/avatars.ts` |
| 26 | Deleting a custom avatar leaves `u:<id>` refs on chats | **Fixed** | The delete also sets `chat.avatar = null` for the user's chats using it, in one transaction; they show their default face. API-tested 2026-12-12. | `apps/backend/src/avatars.ts` |
| 27 | Sidebar "needs you" count reads only the chat's current `eve_session_id` | By design | Approvals in older, replaced sessions can't be answered any more. As of 2026-12-12 no stored approval belongs to a helper session (checked in Neon), so none are missed. Recheck if helpers start asking for approval in their own session. | `apps/backend/src/chats.ts` |
| 28 | Avatar SVGs from users or the model | Safe | 2 KB cap before `validateAvatar`, generated replies must pass the same validator, chats may use only gallery shapes or the user's own (`ownsAvatar`), and lists draw them as `<img>` (no script). | `packages/shared/src/avatar.ts`, `apps/backend/src/avatars.ts`, `apps/web/src/components/bot-avatar.tsx` |

## Still open (minor)

- `decodeURIComponent` on a malformed file id can throw (agent `viewLink`, backend `last()` in `apps/backend/src/files.ts`).
- `viewLink` with a missing `fileId` object: `headFile` throws instead of returning "No such file.".
- `r2ToComputer` / `fromComputer`: a thrown `onComputer` skips the temp-object cleanup.
- Backend `DELETE /api/files`: `ownsKey` blocks literal `..`/`//` but not `%2F`/`%2E%2E`; `last(key)` decodes them, so `REMOVE` can `rm` any path in that chat agent's own account. Own computer only (user already has root there). Fix: pass `nameOf(key)` as stdin (`apps/backend/src/files.ts`).

## Adding to this file

When a review finding turns out to be by design or gets fixed, add a row here with the reason and the file, in the same change.
