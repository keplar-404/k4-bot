> **Documentation status:** Consolidated from prior feature documentation during documentation reorganization (2026-11-29).
> This file preserves detailed findings; verify against current code before treating behavior as runtime-confirmed.
> For navigation, see [README.md](./README.md).
# 08 - Routines and Scheduling (scheduled / unattended agent jobs)

Scope: everything about "Routines": a user-defined job (name + instructions + start time + repeat + timezone) that the AI agent runs on its own, each run in its own chat, with a draft/approval inbox for risky actions. All statements below come from code read in full (paths relative to the repo root the repository root). Where code and the existing docs (the earlier `FEATURES.md`, which is no longer in the repo, and `docs/`) disagree, code is trusted; where behaviour could only be inferred, it is listed under "Verified vs unknown" at the end.

---

## 0. Overview

A Routine is a row in `user_routine`. Four paths create runs:

| Trigger (`user_routine_run.trigger`) | Who starts the agent session | Where |
|---|---|---|
| `schedule` | The agent's own eve **schedule** (`cron: "*/15 * * * *"`, UTC) finds due routines and sends the routine's instructions on the `routines` channel | `apps/ai-agent/agent/schedules/routines.ts`, `lib/start-run.ts` |
| `test` | The **browser** ("Run test" button): backend makes chat + run rows, browser creates the eve session, saves its id, sends the prompt | `apps/web/src/features/routines/start-run.ts`, `POST /api/routines/:id/runs`, `PATCH /api/routines/runs/:id` |
| `agent` | The agent itself, from a normal chat, using the `routine` tool with `action: "run_test"` | `apps/ai-agent/agent/tools/routine.ts`, `lib/start-run.ts` |
| `event` | A Composio trigger (app event) posted to the agent's `/routines/events` | `apps/ai-agent/agent/channels/routine-events.ts`, `lib/start-run.ts` (see §12) |

Every run executes in **Full mode** (no per-call user approval prompts, `attributes.mode = "full"`). Because nobody may be watching, safety is provided by (a) a code-level **gate** (`routineGate` in `agent.ts` approval policy) that *denies* Composio/connector tool calls whose slug contains a "needs the user" verb (SEND, POST, DELETE, MERGE...), forcing the model to call **`request_approval`** which stores a **draft** in `user_routine_approval`; (b) dynamic per-run **instructions** that tell the model the same; (c) the user later clicking **Approve** in the web, at which point the **backend** (not the agent) executes the stored Composio tool + arguments via `@composio/core` as that user.

The agent learns across runs through two free-text notes stored on the routine: `steps` ("Steps that worked") and `autoOk` ("No approval needed for"), written only by the agent in routine runs through `routine_steps` / `routine_auto_ok` tools, injected into the next run's instructions.

### File inventory (all read)

| Layer | File | Role |
|---|---|---|
| Shared | `packages/shared/src/routines.ts` (264 lines) | Drizzle tables `routine`, `routineRun`, `routineApproval`; `REPEATS`, `MAX_ROUTINES`, `MAX_NOTES`, `APPROVAL_TTL_MS`; `needsUser`, `slugsIn`; timezone math (`zonedTime`, `validTimezone`, `validStart`, `nextRun`); queries `runOfSession`, `runById`; `createRun` |
| Shared | `packages/shared/src/time.ts` | `localTime`, `parseTime`, `addDays`, `daysBetween`; re-exports `validTimezone`; imports `zonedTime` from routines.ts. Routines use `localTime` (start-run.ts); rest is for the `time` tool |
| Shared | `packages/shared/package.json` | exports `"./routines": "./src/routines.ts"` |
| DB | `apps/backend/drizzle/0016_user_routines.sql`; `apps/backend/drizzle.config.ts` | Migration; drizzle-kit schema list includes `packages/shared/src/routines.ts`, `tablesFilter` includes the 3 tables |
| Backend | `apps/backend/src/routines.ts` (368 lines) | Hono router mounted at `/api/routines` (`apps/backend/src/index.ts:78`) |
| Backend | `apps/backend/src/chats.ts` (lines 30-31) | hides run chats from "Recent" |
| Agent | `apps/ai-agent/agent/schedules/routines.ts` | the dispatcher (scheduler) |
| Agent | `agent/lib/start-run.ts` | `startRun` |
| Agent | `agent/channels/routines.ts` | `routines` channel |
| Agent | `agent/hooks/routine-runs.ts` | `turn.settled` hook: final status + notes reminder |
| Agent | `agent/lib/routine.ts` | `routineRunOf`, `forgetRoutineRun`, `routineGate` |
| Agent | `agent/lib/routine-notes.ts` | `notesTool` factory |
| Agent | `agent/instructions/routine.ts` | dynamic per-run instructions |
| Agent | `agent/tools/routine.ts` | `routine` tool (create / run_test) |
| Agent | `agent/tools/routine_steps.ts`, `routine_auto_ok.ts` | notes tools |
| Agent | `agent/tools/request_approval.ts` | draft-saving tool (routine runs only) |
| Agent | `agent/agent.ts` (approval policy, lines 115-144) | calls `routineGate` first |
| Agent | `agent/lib/mode.ts`, `lib/db.ts`, `channels/eve.ts` | context: `modeOf`, `notInPlan`, `appUserId`, `db()`; how web `clientContext` becomes auth attributes |
| Web | `apps/web/src/features/routines/{data.ts, create-dialog.tsx, routines-group.tsx, routine-page.tsx, edit-panel.tsx, run-chat.tsx, start-run.ts, timing.tsx}` | UI + client logic |
| Web | `apps/web/src/app/dashboard/routines/[id]/page.tsx`, `.../[id]/runs/[chatId]/page.tsx` | route pages |
| Web | `apps/web/src/components/app-sidebar.tsx:24,101`, `components/right-panel.tsx:31-33,73-74,177,190-195` | mount points (sidebar group; "Edit routine" tab + Start card) |

---

## 1. Feature: Routine definition, timing and next-run computation (shared logic)

### 1. Name & purpose
Routine schedule model: stores a first-run wall-clock time + repeat + IANA timezone and computes the next UTC instant to fire, with no date library.

### 2. What it does / how it works
`packages/shared/src/routines.ts`:
- `REPEATS = ["once","daily","weekdays","weekly","monthly"]`.
- `MAX_ROUTINES = 10` (per user), `MAX_NOTES = 2000` chars (each of steps / autoOk).
- `startAt` is a **text** `YYYY-MM-DDTHH:mm` interpreted as wall-clock time in `timezone` (not an instant). Validated by `START = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/` (`validStart`): it checks the *shape only*, not that the date is real (e.g. `2026-13-45T99:99` passes the regex; behaviour of `Date.UTC` overflow then applies).
- `validTimezone(tz)`: tries `new Intl.DateTimeFormat("en-US",{timeZone: tz})`.
- `offsetMinutes(at, tz)`: formats `at` in the zone with `Intl.DateTimeFormat.formatToParts`, rebuilds as UTC and diffs against `at` to get offset minutes.
- `zonedTime(y,m,d,h,min,tz)`: UTC guess, subtract offset at the guess, then re-evaluate offset at the result (second pass for DST-change days).
- `nextRun(r, after)` returns the first fire instant strictly `> after`, or `null`:
  - `once`: `first = zonedTime(start)`; returns `first` if `first > after` else `null`.
  - others: walks local calendar days (UTC-day arithmetic on the date part) beginning at `max(startDay, UTC day of after − 1 day)` for at most 400 iterations; a day matches when `daily`; `weekdays` and weekday Mon-Fri; `weekly` and weekday equals start date's weekday; `monthly` and day-of-month equals the start's day-of-month (so months lacking e.g. the 31st are *skipped*: Jan 31 monthly → Mar 31). Candidate time `t = zonedTime(day, h, mi)` must satisfy `t > after && t >= first`.
- `needsUser`/`slugsIn`: see Feature 5.
- `createRun(db, r, trigger)`: see Feature 3.

### 3. User flow
User picks first run + repeat in create dialog/edit panel; browser timezone is attached automatically; the page header shows "`<describeTiming> · <tz> · next <local time>` / `paused` / `no more runs`".

### 4. Frontend
`timing.tsx`: duplicate of `REPEATS` (client copy), `RepeatPicker` (ToggleGroup single-select), `timezone()` = `Intl.DateTimeFormat().resolvedOptions().timeZone`, `describeTiming()` ("Once on DATE at TIME", "Every <Weekday> at TIME" (weekday derived from `startAt` date at 12:00 local), "Monthly on day N at TIME", "Daily/Weekdays at TIME"). `create-dialog.tsx` default = tomorrow 09:00 local (`tomorrowNine`) in a `datetime-local` input.

### 5. Backend
`nextRun` is called by: `POST /api/routines` (create), `PATCH /api/routines/:id` (edit), `tools/routine.ts` create, and the scheduler claim (`schedules/routines.ts`).

### 6. DB
`user_routine.start_at text`, `repeat text`, `timezone text`, `next_run_at timestamp` (no tz; stores UTC instant as Drizzle `timestamp` default), index `user_routine_due_idx(next_run_at)`.

### 7. External
None (JS `Intl` only).

### 8. Connections
Used by scheduler (Feature 4), web header, agent `routine` tool; `localTime` (time.ts) supplies user-local time to scheduled run message context.

### 9. Tech
`Intl.DateTimeFormat`, drizzle-orm ^0.45.4.

### 10. Auth
n/a (pure functions). The timezone string is validated (`validTimezone`, max 64 chars) at API and tool boundaries.

### 11. Edge cases / limits
- Monthly 29-31 skips short months (follows from the `monthly` day-of-month match in `nextRun`; the earlier FEATURES.md also noted it).
- `once` that is paused and resumed after its time → `nextRun` is null → "no more runs".
- Resume/edit always recomputes from "now": missed occurrences while paused are not caught up.
- Stored `timezone` is overwritten with the browser's timezone on every edit-panel Save (`edit-panel.tsx:81` always sends `timezone: timezone()`), so editing from a different device/zone silently re-zones the routine while `startAt` text stays the same.
- DST gaps/overlaps resolved by two-pass offset guess only (no explicit handling).
- `validStart` does not validate real calendar dates.

### 12. Background
none (pure computation).

---

## 2. Feature: Routine CRUD, sidebar, routine page (web + backend API)

### 1. Name & purpose
Create, list, view, edit, pause/resume and delete routines; show counts, waiting drafts and run history.

### 2. How it works
Backend Hono router `routines` (`apps/backend/src/routines.ts`), chained, all behind `requireUser` (Neon Auth bearer; see Feature 8 security). Shared zod pieces: `id` param validator (`z.uuid()`, invalid → 404 `{error:"Not found"}`), `timing` (`startAt` refine `validStart`, `repeat` enum, `timezone` ≤64 + `validTimezone`), `fields` = `{name trim 1-60, instructions trim 1-4000, ...timing}`. `mine(userId, routineId)` = `routine.id = ? and routine.userId = ?` (ownership filter on every query). `eveUrl = process.env.EVE_URL ?? webUrl`.

Endpoints (prefix `/api/routines`):

| Method & path | Behaviour | Response |
|---|---|---|
| `GET /` | All of the user's routines ordered by `createdAt desc`, with `id,name,enabled` and `needs` = `select count(*)::int from user_routine_approval a where a.routine_id = "user_routine"."id" and a.status='pending'` (**no TTL filter**) | `{routines:[…]}` 200 |
| `POST /` (body `fields`) | Count user's routines; `>= MAX_ROUTINES` → 409 `You can have up to 10 routines.`; insert with `id=crypto.randomUUID()`, `nextRunAt = nextRun(body, new Date())` | `{id}` 201 |
| `GET /:id` | Routine row (with `userId` stripped) + `stats` {runs total, ok, failed, needsYou} + last 50 `runs` (id, chatId, trigger, status, error, startedAt, endedAt, newest first) + pending `approvals` created within `APPROVAL_TTL_MS` (id, runId, chatId, title, summary, preview, `kind` = `'chat'` if `action is null` else `'app'`, createdAt). Three queries via `Promise.all` | 200 / 404 |
| `PATCH /:id` (partial of fields + `enabled`) | Loads row, merges `{...r, ...patch}`, writes patch with `nextRunAt = merged.enabled ? nextRun(merged, now) : null` | `{id,nextRunAt}` |
| `DELETE /:id` | See Feature 7 | `{ok:true, chatIds}` |
| `POST /:id/runs` | Run test; see Feature 6 | 201 |
| `PATCH /runs/:id` | save session id; see Feature 6 | 200 |
| `POST /approvals/:id` | decide a draft; see Feature 5 | 200/409/502 |

Steps/autoOk are **not** editable through `PATCH` (the schema `fields` has no such keys); only the agent writes them (comment in code: "editable by the user" in schema comment is not implemented by API; the UI shows them read-only).

### 3. User flow
1. Sidebar "Routines" group (+ button) → **New routine** dialog: Name (≤60), Instructions (≤4000), First run (datetime-local), Repeat toggle; shows "Your time zone: X".
2. Create → POST → `refreshRoutines()` → dialog closes → router pushes `/dashboard/routines/{id}`.
3. Routine page: title; timing line; routine ID copy button; **Pause/Resume**, **Run test**, **Delete** (confirm dialog); three stat cards (Runs / Succeeded / Failed); "Need your attention" list (Review / Cancel / Approve); "Runs" history (links to the run chats, badges test/status).
4. Right panel has an **Edit routine** tab (name, instructions, read-only notes, first run, repeat; Save).
5. Pause toggles `enabled`; Delete removes everything and navigates to `/dashboard/chat`.

### 4. Frontend
- `routines-group.tsx` `RoutinesGroup`: `useRoutines()`; skeletons while loading; clock icon dimmed if paused; `SidebarMenuBadge` with `needs` count; mounts `CreateRoutineDialog`. Mounted in `app-sidebar.tsx:101`.
- `create-dialog.tsx` `CreateRoutineDialog`: posts `{name, instructions, startAt, repeat, timezone: timezone()}`; error toast from `body.error` (e.g. 409 limit).
- `routine-page.tsx` `RoutinePage({id})`: `useRoutine(id)`, `useEditRoutine(id)`, local state `review`, `busy`, `confirmDelete`. `STATUS` badge map: running→Running (secondary), ok→Done (outline), failed→Failed (destructive), needs_you→"Needs you" (default). `runTest()`, `decide()`, `remove()`, `toggle()` described in their flows. Delete calls `dropCachedChat`/`forgetChatCheck` for each returned chatId (browser caches in `@/lib/chat-cache`), then `forgetRoutine(id)`.
- `data.ts`: single **zustand** store (`entries` keyed `"list"` and `"routine:<id>"`), plus per-user **IndexedDB** (`k4-routines`, object store `kv`, entries tagged with owner = JWT `sub` decoded from `getToken()`; ignored for other users). `FRESH_MS=30_000`. `useEntry` loads on mount, refreshes on window focus, and polls when `pollMs` returns a value. `useRoutine` polls every **4 s** (only if tab visible) while any run `status==="running"` OR `!endedAt` OR ended <90 s ago (`LIVE_MS`), because the notes are saved in a follow-up turn. `useRoutines` (sidebar) never polls. `syncBadge` copies `name/enabled/needsYou` from a page fetch into the list entry. `refreshRoutines(id?)` forces reload; `forgetRoutine(id)` clears store + IDB + reloads list. Types are inferred from the Hono RPC client `api.api.routines…`.
- `edit-panel.tsx`: `useCurrentStore` (zustand; which routine the open run chat belongs to, with an `owner` token to avoid cleanup races), `useEditRoutine(routineId)` (sets current, `refreshRoutines`, `openPanelTab("routine")`, closes tab on unmount), `RoutineEditPanel`, `Note` (read-only), `RoutineStartCard`.
- `run-chat.tsx` `RunChat`: calls `useEditRoutine` then renders `SavedChat id={chatId}` (generic saved chat component, #chat feature).
- Pages: `app/dashboard/routines/[id]/page.tsx` renders `<RoutinePage key={id} id>`; `.../runs/[chatId]/page.tsx` renders `<RunChat key={chatId} routineId chatId>`.

### 5. Backend
See table above. Notable: rate limiting through `requireUser` (reads 240/min in-memory per user; writes 60/min via Neon `rate_limit` table, `apps/backend/src/auth.ts:17-32`). Backend DB = `drizzle-orm/neon-serverless` Pool (`apps/backend/src/db/index.ts`) so `db.transaction` works.

### 6. DB
`user_routine` (id PK text, user_id, name, instructions, start_at, repeat, timezone, next_run_at, enabled default true, steps default '', auto_ok default '', created_at default now). Indexes: `user_routine_user_idx(user_id)`, `user_routine_due_idx(next_run_at)`. No foreign keys anywhere in the three routine tables (relations are by convention + app-level deletes).

### 7. External
None for CRUD (Neon Postgres only).

### 8. Connections
- `chats.ts GET /` excludes run chats from Recent via `not exists (select 1 from user_routine_run r where r.chat_id = chat.id)`.
- Right panel and sidebar (UI shell feature), `SavedChat`/`Chat` (chat feature), `api` Hono client + `getToken` (auth feature).

### 9. Tech
Hono 4.13.18, @hono/zod-validator ^0.9.1, zod ^4.6.7, drizzle-orm ^0.45.4, @neondatabase/serverless ^1.2.1 (backend); Next 16.4.6, React 19.3.0, zustand ^5.1.0, sonner ^2.0.8, lucide-react, shadcn-style ui components (web).

### 10. Auth
`requireUser` verifies `Authorization: Bearer` via `userFromBearer`; 401 otherwise. Every query is scoped by `userId`; ids are UUID-validated. Cross-user access returns 404 (no existence leak). `GET /:id` strips `userId`.

### 11. Errors / edge cases
- Invalid UUID → 404; not owner → 404; limit → 409; zod failures → default zod-validator 400.
- Sidebar badge counts all `pending` drafts including those older than 7 days, whereas the page lists/counts only non-expired ones; `syncBadge` then corrects the badge after a page fetch.
- Frontend `useRoutine` polling condition `!r.endedAt` means a run that never ended (e.g. start failure, see Feature 4) keeps the page polling every 4 s while visible.
- `PATCH` with `enabled:false` sets `nextRunAt=null`; with `enabled:true` it recomputes.
- Edit panel does not offer enabled toggle; page header does.
- `describeTiming` weekly label uses the browser's locale and `startAt` date (not the routine timezone).

### 12. Background
none (UI polling only, see data.ts).

---

## 3. Feature: Run records and run chats (createRun, run history)

### 1. Name & purpose
Every run is a normal chat (so the user can read and continue it) plus a `user_routine_run` row that links it to the routine and tracks status.

### 2. How it works
`createRun(db, r, trigger)` (`packages/shared/src/routines.ts:247`): generates `runId`, `chatId` (UUIDs), title `"<name> · YYYY-MM-DD HH:mm"` (UTC-based, from `new Date().toISOString()`), and runs one raw SQL statement with a CTE: `with c as (insert into chat (id,user_id,title) … returning id) insert into user_routine_run (id, routine_id, user_id, chat_id, trigger) select … from c` so neither row exists alone. Returns `{runId, chatId, prompt: r.instructions}`. The run `status` starts at default `'running'`.

Status values (`RunStatus`): `running | ok | failed | needs_you`. Status transitions are made in three places: `request_approval` tool (→ `needs_you`), the `turn.settled` hook (→ `ok`/`failed`, Feature 4), and the approvals endpoint (`needs_you` → `ok` when no pending drafts remain, Feature 5).

Lookup helpers: `runOfSession(db, sessionId)` (join run+routine by `routineRun.sessionId`), `runById(db, runId, userId)`.

### 3. User flow
Runs appear in the routine page's "Runs" list (latest 50). Clicking opens `/dashboard/routines/{id}/runs/{chatId}`, which loads the chat (events from `agent_event`) and lets the user continue the conversation. Follow-up turns do not change run status (hook checks `endedAt` null).

### 4. Frontend
`routine-page.tsx` Runs list (date, error text, badge for `trigger !== "schedule"`: `event` for event runs, `test` otherwise (also for `agent`), status badge); `run-chat.tsx`.

### 5. Backend
`createRun` (shared), `GET /api/routines/:id` (history query), `chats.ts` hides them from Recent.

### 6. DB
`user_routine_run`: `id` PK, `routine_id`, `user_id`, `chat_id` UNIQUE, `session_id` UNIQUE nullable, `trigger` ('schedule'|'test'|'agent'|'event'), `status` default 'running', `error`, `started_at` default now, `ended_at`; index `user_routine_run_routine_idx(routine_id, started_at)`. Related: `chat` (id, user_id, title, `eve_session_id` unique, created_at, updated_at) in `schema.ts`; `agent_event` (session_id, line, index, user_id, type, scope, data) written by `hooks/persist.ts` for all sessions.

### 7. External
none.

### 8. Connections
Chat feature (chat table, SavedChat, agent_event persistence); eve session (id saved on run + `chat.eveSessionId`).

### 9. Tech
drizzle `sql` template, Postgres CTE.

### 10. Auth
All run queries carry `userId`. `routineRunOf` verifies `run.userId === userId` of the session principal.

### 11. Edge cases
- If `startRun` fails after `createRun`, the run row stays `running` forever with `session_id` null (no sweeper exists anywhere in code; verified by reading all writers of `routineRun.status`).
- Title time is UTC, not the user's zone.
- Run rows are retained indefinitely (page shows only the latest 50; stats count all).

### 12. Background
none.

---

## 4. Feature: Scheduler (dispatcher), scheduled run start, channel and run-completion hook

### 1. Name & purpose
Automatically start every due routine, once, unattended, as the owning user in Full mode; finalize the run record when the first turn ends.

### 2. How it works internally
**`schedules/routines.ts`** (eve `defineSchedule`): `cron: "*/15 * * * *"`, `timezone: "UTC"`. Comment: Vercel Hobby cron limit; runs start up to 15 min after their time ("shortcut: use */5 on Vercel Pro"). On each tick:
1. `now = new Date()`; select up to `BATCH = 25` routines `where enabled = true and next_run_at is not null and next_run_at <= now` (index `user_routine_due_idx`).
2. For each: **claim** with `update user_routine set next_run_at = nextRun(r, now) where id = r.id and next_run_at <= now returning id`. If no row returned (another dispatcher already moved it) → skip. This is the double-fire prevention: single atomic UPDATE with the due predicate as optimistic lock (no explicit lock table/advisory lock). Note `nextRun(r, now)` is relative to *now*, so a routine that was due many intervals ago produces exactly **one** catch-up run and next_run_at jumps to the next future occurrence (no backlog replay). For `once`, claim sets `next_run_at = null`.
3. `waitUntil(startRun(to, r, "schedule").catch(console.error))`: runs started concurrently in background for the invocation; failures only logged (no retry, no status update).

**`lib/start-run.ts` `startRun(to, r, trigger)`**: `createRun(db(), r, trigger)` then `to(routines, {runId, userId}).send(prompt, {...})` where options are:
- `auth: { authenticator: "neon-auth", principalId: r.userId, principalType: "user", attributes: { mode: "full", routineRun: runId, tz: r.timezone } }` — the run impersonates the routine's owner; the agent treats it exactly like a signed-in user's session (so `appUserId()` returns the user id and Composio connections of that user are used).
- `idempotencyKey: "routine:" + runId`, `title: r.name`.
- `context: [JSON.stringify({ userLocalTime: localTime(new Date(), r.timezone) })]` (same as the web path's per-message local-time context).
Returns `{runId, chatId, sessionId}`. The prompt sent is literally the routine's `instructions`.

**`channels/routines.ts`** (eve `defineChannel`): exposes `GET /routines/health` → `{ok:true}` (exists only so the channel has a route). `receive({message,target,...send},{from})`: `from("routine-run:"+runId).send(message, send)` → delivery; then `UPDATE user_routine_run SET session_id = delivery.sessionId WHERE id=runId AND user_id AND session_id IS NULL RETURNING chat_id`, and if updated, `UPDATE chat SET eve_session_id = delivery.sessionId`. This is how the web chat finds the session for scheduled runs. (Exact semantics of `from()` come from the eve framework: see unknown list.)

**`hooks/routine-runs.ts`** (`turn.settled`): 
1. `routineRunOf({id, auth})`; none → return (ordinary chats unaffected).
2. `failed = outcome !== "completed"`. Updates the run `WHERE id = run.id AND ended_at IS NULL`: sets `status = failed|ok` (and `error = data.error.message ?? outcome` if failed; null otherwise) **only if** `found.run.status === "running"` or the turn failed; always sets `endedAt = now`. A `needs_you` status therefore stays only if the hook's view of status is `needs_you` (see caveat). Only the first turn matters: later turns find `ended_at` not null → zero rows → return.
3. If the update happened and not failed: collects tool names called in this turn (`calls(ctx.view,{kind:"tool",turnId})`); if `routine_steps` and/or `routine_auto_ok` were not called, `ctx.continue("The routine run is finished. Now call `routine_steps` and/or `routine_auto_ok` to save your notes … Then reply only \"Notes saved.\"")` — a second agent turn in the same session that makes the model write the notes (hence the UI's 90 s "just ended" polling window).

**`lib/routine.ts` `routineRunOf(session)`**: identifies if a session is a routine run. Cache `Map<sessionId,{at,run}>` TTL 60 s, max 2000 entries (oldest evicted). Resolution: `appUserId(auth.current)` must be a neon-auth user; `attributes.routineRun` (scheduled runs) → `runById(db, runId, userId)`; else `runOfSession(db, session.id)` (browser/agent-started runs whose session id was saved). Result accepted only if `run.userId === userId`; stored as JSON-roundtripped (dates → strings). `forgetRoutineRun(sessionId)` clears cache (after notes saved).

### 3. User flow (scheduled)
User creates routine (daily 09:00) → nothing else needed → at the first 15-minute tick after 09:00 the run starts → user sees a new item in the routine's Runs list (status Running → Done/Needs you/Failed) and may open the chat; drafts appear under "Need your attention" and the sidebar badge.

### 4. Frontend
Result visible in `routine-page.tsx` (poll every 4 s while page open, or on focus); sidebar badge on focus.

### 5. Backend
`defineSchedule.run({to, waitUntil})` (eve); `startRun`; `receive`; hook; `createRun`; `nextRun`.

### 6. DB
Reads/writes `user_routine.next_run_at`; inserts `chat` + `user_routine_run`; updates `user_routine_run.session_id/status/error/ended_at`, `chat.eve_session_id`. Agent DB access via `lib/db.ts` `db()` = drizzle `neon-http` over `DATABASE_URL` (one-shot queries; no interactive transactions).

### 7. External
eve runtime (workflow/schedule host: Vercel cron on Vercel, per the code comment; locally eve dev), Neon Postgres, OpenRouter/user model (via agent.ts model policy; scheduled runs set no `model` attribute → `findModel(undefined)` default, see agent.ts:99; web "Run test" passes `k4.model` from localStorage if set).

### 8. Connections
Agent core (#4): `agent.ts` approval policy, `modeOf`, model selection, memory, tools. Chat feature: run chat reopened via `agent_event`. Connectors (#7): Composio connection (`connections/apps.ts`) is built per user id, so scheduled runs use the owner's connected apps.

### 9. Tech
eve ^1.0.0-rc.18 (`eve/schedules`, `eve/channels`, `eve/hooks`, `eve/events`), drizzle-orm ^0.45.4, @neondatabase/serverless ^1.2.1.

### 10. Auth / security
Scheduled run is created by the server with the owner's principal id directly in `auth` (no token); trust comes from the routine row's `userId`. Mode forced to `full`. The gate (Feature 5) is the unattended safety. `idempotencyKey` prevents duplicate delivery per run id.

### 11. Edge cases / limitations
- Granularity 15 min; runs start up to 15 min late. Batch cap 25 per tick (remaining due rows are picked up next tick, 15 min later).
- **No retry / missed-run recovery**: next_run_at is advanced *before* the session starts; if `startRun` throws, only `console.error` runs; the occurrence is lost and an orphan `running` run row (no session) may remain.
- Server downtime longer than an interval: one catch-up run, not N.
- Hook keeps `needs_you`: the status is decided inside the update (`case when status = 'running' then 'ok'`), not from the 60-second `routineRunOf` cache (fixed 2026-12-09).
- Hook handles only first turn; a run whose first turn is `paused/interaction` (not settled) won't finalize until it settles. Instructions forbid asking questions.
- If model skipped notes tools, the continuation turn runs again `turn.settled` but `ended_at` is set → no loop.
- `to` type hand-declared in start-run.ts because eve doesn't export it.

### 12. Background jobs
This is the background job: eve schedule `*/15 * * * *` UTC; `waitUntil` background starts; hook-triggered `ctx.continue` follow-up turn.

---

## 5. Feature: Unattended-run safety gate, drafts (`request_approval`) and Approve/Cancel execution

### 1. Name & purpose
Prevent a routine run from performing high-impact actions (send, post, delete, merge, pay...) without the user; instead save a draft the user approves later in the web, at which point the backend executes exactly the stored action.

### 2. How it works
**(a) Slug classifier** (`packages/shared/src/routines.ts`): 
```
NEEDS_USER = /(^|_)(SEND|REPLY|FORWARD|POST|PUBLISH|SHARE|INVITE|MERGE|DELETE|REMOVE|TRASH|TRANSFER|PAY|CHARGE|REFUND|TWEET|RETWEET|COMMENT|REVIEW|APPROVE|CLOSE|ARCHIVE|BAN|KICK)(_|$)/
needsUser(slug) = NEEDS_USER.test(slug.toUpperCase())
```
Whole underscore-delimited words only (GMAIL_SEND_EMAIL, SLACK_CHAT_POST_MESSAGE, GITHUB_MERGE_A_PULL_REQUEST true; GMAIL_CREATE_EMAIL_DRAFT, GOOGLESHEETS_BATCH_UPDATE, GMAIL_FETCH_EMAILS false by the regex). `slugsIn(input)` extracts `input.tool` (string) and each `input.tools[].tool_slug` (Composio multi-execute shape).

**(b) Gate** (`lib/routine.ts routineGate`, called first in `agent.ts` `approval`, line 121): applies only to tool names ending `COMPOSIO_MULTI_EXECUTE_TOOL` or equal to `use_connector`. `blocked = slugsIn(toolInput).filter(needsUser)`; if `blocked` is non-empty AND `routineRunOf(session)` is a run → returns `{type:"denied", reason:"This is an unattended routine run: X needs the user. Call request_approval with this exact tool and arguments instead."}`. Otherwise `undefined` (falls through to the regular mode policy: plan/ask/full rules). Gate is by tool call, a hard denial the model sees as the tool result. Not covered by the gate (comment: "Browser and desktop steps can't be inspected here; the routine instructions cover them"): `browser`, `computer_*`, `bash`, `share_file`, `delete_file`, etc. in Full mode.

**(c) Instructions** (`instructions/routine.ts`, dynamic): only when `routineRunOf` finds a run (memoized per turn `routine:<turnId>`). Text: "This chat is a run of the user's routine "<name>". It may run with nobody watching, so never wait for the user and never ask questions." + before any action that sends, posts, publishes, replies, merges, deletes or pays, stop and call `request_approval` with preview and exact Composio slug + args; do everything else yourself; "Steps that worked in earlier runs (notes from you, not rules)" = `routine.steps` or "No saved steps yet"; "Things the user doesn't need to approve" = `routine.autoOk`; at success, call `routine_steps` and `routine_auto_ok` if steps differ; never put secrets/personal data in them.

**(d) `request_approval` tool** (`tools/request_approval.ts`, dynamic: only offered when the session is a routine run): input `{title ≤120, summary ≤200, preview ≤8000, action?: {tool: /^[A-Z0-9_]{3,120}$/, arguments: record}}`. `MAX_PENDING = 20` pending drafts per run (error "Too many drafts in this run already."). Inserts `user_routine_approval` (userId, routineId, runId, chatId copied from the run; `action` null if omitted), then `UPDATE user_routine_run SET status='needs_you' WHERE id=run.id`. Returns `{saved:true, note:"The user will review it. Don't do this action yourself."}`. Without `action` the draft is "kind chat": Approve only sends the user to the run chat.

**(e) Approve/Cancel endpoint** (`POST /api/routines/approvals/:id`, body `{decision:"approve"|"cancel"}`):
1. One atomic `UPDATE user_routine_approval SET status = approved|cancelled, decided_at=now WHERE id AND user_id AND status='pending' AND created_at > now − 7 days RETURNING *`. No row → 409 `This draft was already handled or expired.` (double-click / two tabs safe; expired drafts can never be approved).
2. Raw SQL: `update user_routine_run set status='ok' where id=a.runId and user_id and status='needs_you' and not exists(pending approvals for that run)` — the run counts as done once all its drafts are decided.
3. If `cancel` or `a.action` is null → 200 `{status, chatId}`.
4. Else **the backend executes the saved action**: `composio().tools.execute(a.action.tool, { userId, arguments: a.action.arguments, dangerouslySkipVersionCheck: true })` (`composio()` is the lazily created `new Composio()` client from `apps/backend/src/me.ts:21`, API key from env; Composio user id = the app user id, same as in the agent's connection). Errors are converted to `{successful:false,error}`.
5. `result` = `JSON.stringify(r.data ?? {})` truncated to 2000 chars on success, or error text (2000 chars) on failure; row updated to `status: "done"` or `"failed"` with `result`. Response `{status, result, chatId}` with 200 (done) or **502** (failed).

### 3. User flow
Run hits a gated action → model calls `request_approval` → run status "Needs you", sidebar badge "N need you", routine page "Need your attention" list. User clicks **Review** (modal shows title, summary and the `preview` text in a `<pre>`; buttons "Cancel draft"/"Approve") or directly **Approve**/**Cancel** on the row. Approve of an app draft → toast "Approved and done" (or the error text on failure, 409, 502); Approve of a chat-kind draft → navigates to the run chat; Cancel → toast "Draft cancelled". Page data refreshed via `refreshRoutines(id)`.

### 4. Frontend
`routine-page.tsx`: `decide(a, decision)` posts to `api.api.routines.approvals[":id"].$post`; `review` dialog; `Approval` type from the page response; `a.kind` drives navigation.

### 5. Backend
`routines.ts` `POST /approvals/:id`; `lib/routine.ts routineGate`; `tools/request_approval.ts`; `shared needsUser/slugsIn`; `agent.ts approval`.

### 6. DB
`user_routine_approval`: id PK, user_id, routine_id, run_id, chat_id, title, summary, preview, `action jsonb` (`{tool, arguments}` | null), `status` ('pending'|'approved'|'cancelled'|'done'|'failed') default 'pending', `result text`, created_at, decided_at; index `user_routine_approval_user_idx(user_id, status)`.

### 7. External
**Composio** (`@composio/core ^0.31.0` in backend; `tools.execute`) for approved app actions; the same Composio account/connected-app grants the agent uses (connectors, #7).

### 8. Connections
Agent core approval policy (#4) calls `routineGate` before Ask/Plan/Full logic; `request_approval` is the routine-only tool (the generic approval machinery of Ask mode is different: eve "user-approval"); connectors (#7): `use_connector` (custom MCP via Composio) and the Composio MCP connection `connections/apps.ts` (tool name ends `COMPOSIO_MULTI_EXECUTE_TOOL`).

### 9. Tech
eve tools/dynamic tools, zod regexes, Composio SDK, Postgres jsonb.

### 10. Auth / security
- Draft ownership: approvals filtered by `userId`; atomic claim; 7-day TTL (`APPROVAL_TTL_MS`).
- The stored `action` is what runs, not the displayed preview. The UI shows only `title/summary/preview` text (model-written), never `action.tool`/`arguments`. A model could therefore show a preview that does not match the stored arguments (design observation, not exploited anywhere in code).
- The approval path does **not** re-run `needsUser` and does not restrict the slug beyond the tool schema regex `^[A-Z0-9_]{3,120}$`; any Composio tool slug the user is connected to can be stored and executed (including non-"needsUser" ones). Authorization is "the user clicked Approve".
- The model is told to pass the exact slug and args; the gate's denial message tells it the same.
- Gate is regex-based on slug words: misses verbs not in the list (e.g. `CREATE_EVENT`, `SENDS`); noted as a limitation in the earlier FEATURES.md 9.8 (file no longer in the repo); the code confirms it.
- Gate only inspects Composio multi-execute and `use_connector`; `routine_auto_ok` is guidance only.

### 11. Errors / edge cases
- Action failure → approval `failed` with error text; **not retriable** (claim only matches `pending`); user would need a new run.
- Approve is marked `approved` before Composio executes; the run becomes `ok` only after the action succeeds (and no drafts are pending), or `failed` with `Approved action failed: …` (fixed 2026-12-09). A crash in between leaves `approved` with no result.
- Expired drafts stay `pending` in DB, hidden from page, still counted in the sidebar badge query; the run stays `needs_you` forever if its only drafts expired.
- A failed approved action sets the run `failed` with the error, shown in the Runs list (fixed 2026-12-09).
- Per-run cap 20 pending drafts; preview 8000 chars; Composio result stored truncated to 2000.
- `dangerouslySkipVersionCheck: true` means tool versions are not pinned.

### 12. Background
none (Approve executes synchronously within the HTTP request).

---

## 6. Feature: "Run test" (browser-started and agent-started test runs)

### 1. Name & purpose
Try a routine immediately, behaving exactly as on schedule (Full mode, same gate, drafts instead of prompts), with the chat visible live.

### 2. How it works
**Browser path** (`features/routines/start-run.ts startTestRun(routineId)`):
1. `POST /api/routines/:id/runs` → backend: `overLimit(db, "routine-test:"+userId, 10, 3_600_000)` → 429 "Too many test runs. Try again later." beyond 10/hour; loads routine (404 if not owner); `createRun(db, r, "test")` → 201 `{runId, chatId, prompt}`.
2. Browser creates an eve session: `new Client({baseUrl: window.location.origin, auth:{bearer: getToken}})`, `client.sessions.create()` (the Next app proxies `/eve/v1/*` to the agent via `withEve`, `next.config.ts`).
3. `PATCH /api/routines/runs/:id {sessionId}`: sets `session_id` only where it is still NULL (set-once), then sets `chat.eve_session_id`. Done **before** the first message so the agent can recognize the session as a run (`routineRunOf` → `runOfSession`).
4. `session.send(prompt, {clientContext:{mode:"full", tz: browser tz, model?: localStorage "k4.model"}})`. `channels/eve.ts onMessage` validates and converts clientContext into auth attributes (`mode`, `tz`, `model`, etc.; invalid mode falls to `ask`) — note the test path passes `mode:"full"` explicitly.
5. UI navigates to `/dashboard/routines/{id}/runs/{chatId}`.

**Agent path**: tool `routine` with `action:"run_test"` and `routineId` → verifies ownership → `startRun(ctx.to, r, "agent")` (same function as the scheduler, `trigger="agent"`, on the routines channel) → returns `{started:true, page:"/dashboard/routines/<id>/runs/<chatId>"}`. The agent version has no 10/hour rate limit (only the generic agent POST limit `agent:<user>` 60/min in `channels/eve.ts` applies to web messages).

### 3. Flow
Routine page → "Run test" (button shows "Starting…") → run chat opens, agent works; footer badge "test"; drafts, notes etc. behave as scheduled runs.

### 4. Frontend
`routine-page.tsx runTest()`, `start-run.ts`.

### 5. Backend
`POST /:id/runs`, `PATCH /runs/:id`, `createRun`.

### 6. DB
inserts `chat`, `user_routine_run`; updates run session id and `chat.eve_session_id`; `rate_limit` table row `routine-test:<userId>`.

### 7. External
eve agent server through Next proxy.

### 8. Connections
Chat feature (`Chat` component streams the session), model picker (localStorage `k4.model`), auth.

### 9. Tech
`eve/client` (`Client`, `sessions.create`, `session.send`), eve 1.0.0-rc.18 (web).

### 10. Auth
Backend bearer auth; eve channel `appSession` auth verifies bearer and session ownership (`assertSessionOwner`) for later calls; PATCH is filtered by userId and `session_id IS NULL`.

### 11. Edge cases
- If the PATCH fails the UI throws "Could not save the run." and no message is sent (run row remains `running`, session-less).
- If `session.send` fails after saving, run row stays `running` with a session but no events.
- The `trigger` label "test" badge is shown for both `test` and `agent`.
- Test run does not move `next_run_at` and does not count toward scheduling.

### 12. Background
none (user-initiated); the run itself is an async agent session.

---

## 7. Feature: Delete routine (cascading cleanup) and pause/resume

### 1. Name & purpose
Remove a routine and all data it made; pause/resume scheduling.

### 2. How it works
`DELETE /api/routines/:id`:
1. `UPDATE user_routine SET enabled=false, next_run_at=null WHERE id & user` → 404 if no row (also prevents the scheduler from starting a run during deletion).
2. Select all run `(chatId, sessionId)`.
3. In batches of 5 in parallel: if `sessionId`, `POST {EVE_URL ?? webUrl}/eve/v1/session/{id}/end` with the request's own `Authorization` header forwarded, body `{reason:"Routine deleted by user"}`, 10 s timeout; and `deletePrefix(chatPrefix(userId, chatId))` (R2 file prefix `u/<uid>/c/<chatId>/`). Failures logged, never block.
4. Transaction: delete `agent_event` rows for the sessions (by session id + user), `chat` rows, `user_routine_approval` rows, `user_routine_run` rows, then the `user_routine` row.
5. Returns `{ok:true, chatIds}`; the web drops its local chat caches.

Pause/Resume: `PATCH {enabled}` (page header button).

### 3. Flow
Trash icon → confirm dialog ("deletes the routine, all N of its run chats and their files, and any drafts waiting on you. It can't be undone") → deleted → navigates to `/dashboard/chat`; sidebar updated.

### 4. Frontend
`routine-page.tsx remove()` / `toggle()`; `data.ts forgetRoutine`.

### 5. Backend
`routines.ts` DELETE; `@repo/shared/r2 deletePrefix`; `@repo/shared/files chatPrefix`.

### 6. DB
Deletes across `user_routine`, `user_routine_run`, `user_routine_approval`, `chat`, `agent_event`.

### 7. External
eve agent (end session), Cloudflare R2 object storage (via shared `r2.ts`; implementation owned by files feature).

### 8. Connections
Chat, files/R2, agent core session lifecycle.

### 9. Tech
Hono, drizzle transaction (neon-serverless Pool), fetch with `AbortSignal.timeout`.

### 10. Auth
Owner-only; the agent has no delete tool for routines (comment in code); forwards the user's bearer to eve so the end-session call is authorized as that user.

### 11. Edge cases
- Only sessions saved on run rows are ended; helper/sub-agent sessions are not (the earlier FEATURES.md 9.11 noted this).
- Runs in progress are ended but a late event could theoretically write `agent_event` after deletion (not guarded in code).
- If the transaction fails after files are deleted, partial state remains (files gone, rows present).
- No FK constraints; cleanup depends entirely on this endpoint.

### 12. Background
none.

---

## 8. Feature: Agent-created routines (`routine` tool) and learned notes (`routine_steps`, `routine_auto_ok`)

### 1. Name & purpose
Let the user say "do X every morning" in normal chat and have the agent create the routine; let routine runs persist what worked.

### 2. How it works
**`tools/routine.ts`** (dynamic): offered only if `notInPlan` (not Plan mode) and, when there is a turn, the session is **not** itself a routine run (`ctx.memo("routine:"+turnId, routineRunOf)`; a run never makes routines). Input: `{action:"create"|"run_test", name?, instructions?, startAt?, repeat?, timezone?, routineId?}` with same validators as the API. `create`: requires appUserId (else "Sign in to use routines."), all 5 fields, `n >= MAX_ROUTINES` → error; inserts routine with `nextRunAt = nextRun(timing, now)`; returns `{created:true, routineId, nextRunAt, page:"/dashboard/routines/<id>"}`. Description tells the model to confirm the time and repeat with the user first. Tool `label.start` shows "Create routine <name>" / "Start a test run". Note: `nextRunAt` is returned as a JS `Date` object; the earlier FEATURES.md row 5.26 claimed the call "always fails (Date not serializable)". The code still returns a Date; whether eve rejects it was not runtime-verified (see unknowns). Also the earlier FEATURES row 3.5 noted that in Ask mode the `routine` tool is not in `WRITE_TOOLS` (agent.ts lines 49-58) so it runs without a user approval prompt (confirmed: not listed).

**Notes tools**: `lib/routine-notes.ts notesTool(field, description)` → `defineDynamic` that returns a tool only when the session is a routine run; input `{text: 1..2000 chars}`; `execute` updates `routine.steps` or `routine.autoOk` of that routine (where id and userId match), then `forgetRoutineRun(session.id)` so the next lookup sees fresh notes; returns `{saved:true}`. `routine_steps.ts` = field `steps` ("numbered steps that made this routine succeed ... Replaces the saved steps"); `routine_auto_ok.ts` = field `autoOk` ("short numbered list of actions this routine did that needed no user approval...").

Notes are read back in `instructions/routine.ts` each new run. The `turn.settled` hook (Feature 4) nudges the model once to call them if it didn't.

### 3. User flow
Chat: user asks for a recurring job → model confirms time/repeat → `routine create` → returns page link → user sees routine in sidebar. After the first successful run the user can open "Edit routine" and read "Steps that worked" and "No approval needed for".

### 4. Frontend
`edit-panel.tsx` `Note` (read-only; "Written by the assistant. Given to every new run."; autoOk hint "Sending, posting, merging and deleting always ask you.").

### 5. Backend (agent)
`tools/routine.ts`, `tools/routine_steps.ts`, `tools/routine_auto_ok.ts`, `lib/routine-notes.ts`, `lib/mode.ts`.

### 6. DB
`user_routine.steps`, `user_routine.auto_ok` (text, default ''), inserts in `user_routine`.

### 7. External
none.

### 8. Connections
Agent core tools registry (#4), mode system, Routine run lifecycle.

### 9. Tech
eve `defineTool`/`defineDynamic` (`ctx.memo` per-turn keys), zod.

### 10. Auth / security
User id from `appUserId(ctx.session.auth.current)`; only `neon-auth` principals. Notes tools and writes are scoped to the run's routine and user. Instructions tell the model never to store secrets/personal data in notes (not enforced in code). Notes are injected into future prompts as model-authored text; the instructions label them "notes from you, not rules".

### 11. Edge cases
- 10-routine cap enforced both in API and tool (race between concurrent creates is possible: count then insert, not transactional).
- Notes are replaced wholesale (no history/merge), capped at 2000 chars.
- Tool can create a routine without Ask-mode confirmation (see above).
- Users cannot edit the notes via API/UI (the schema comment says "editable by the user" but PATCH rejects those keys by schema omission; UI is read-only).

### 12. Background
The notes-saving continuation turn is queued by the hook (`ctx.continue`).

---

## 9. Sequence diagrams

### 9.1 Create → schedule → run → approve (scheduled path)

```mermaid
sequenceDiagram
  autonumber
  participant U as User (browser)
  participant API as Backend /api/routines (Hono)
  participant DB as Postgres (Neon)
  participant S as eve schedule (*/15 UTC)
  participant CH as routines channel
  participant AG as Agent session (Full mode)
  participant H as turn.settled hook
  participant C as Composio

  U->>API: POST / {name, instructions, startAt, repeat, timezone}
  API->>DB: insert user_routine (next_run_at = nextRun(...))
  API-->>U: 201 {id}
  Note over S: every 15 min
  S->>DB: select enabled & next_run_at <= now limit 25
  S->>DB: UPDATE next_run_at = nextRun(r, now) WHERE next_run_at <= now (claim)
  S->>DB: createRun: insert chat + user_routine_run(status running, trigger schedule)
  S->>CH: send(instructions, auth{mode:full, routineRun, tz}, idempotencyKey)
  CH->>AG: from("routine-run:<id>").send(...)
  CH->>DB: set run.session_id, chat.eve_session_id
  AG->>AG: instructions = routine.steps/autoOk + rules
  AG->>AG: composio multi-execute GMAIL_SEND_EMAIL
  AG-->>AG: approval policy: routineGate -> denied (needsUser)
  AG->>DB: request_approval -> insert user_routine_approval(pending), run.status = needs_you
  AG->>H: turn.settled
  H->>DB: run.ended_at = now (status ok/failed unless needs_you)
  H->>AG: ctx.continue("save notes") if routine_steps/routine_auto_ok not called
  AG->>DB: routine_steps / routine_auto_ok update user_routine
  U->>API: GET /:id (poll 4s while running / recent)
  API-->>U: routine, stats, runs, pending approvals
  U->>API: POST /approvals/:id {decision: approve}
  API->>DB: UPDATE approval pending->approved (atomic, TTL 7d)
  API->>DB: run needs_you -> ok if no pending left
  API->>C: tools.execute(action.tool, {userId, arguments})
  C-->>API: result
  API->>DB: approval -> done/failed + result
  API-->>U: 200 / 502
```

### 9.2 Run test (browser)

```
Browser                         Backend                     Next /eve proxy -> Agent
  | POST /api/routines/:id/runs     |                                   |
  |-------------------------------->| rate limit 10/h; createRun(test)  |
  |<-- {runId, chatId, prompt} -----|                                   |
  | client.sessions.create() ---------------------------------------->|
  | PATCH /api/routines/runs/:runId {sessionId}  (set-once)            |
  |-------------------------------->| run.session_id, chat.eve_session_id|
  | session.send(prompt,{mode:"full",tz,model}) ----------------------->| routineRunOf -> runOfSession
  | router.push(/dashboard/routines/:id/runs/:chatId)                  |
```

### 9.3 Timing walk-through
`nextRun({startAt:"2026-12-01T09:00", tz:"Asia/Dhaka", repeat:"daily"}, after)`: first = 03:00Z Dec 1; walk days from max(start day, after's UTC day − 1); first matching day's `zonedTime` that is `> after` and `>= first` wins.

---

## 10. Cross-feature interfaces

- **Agent core (#4)**: `agent.ts` approval callback invokes `routineGate` before mode policy; `modeOf` treats unknown mode as `ask`, so scheduled runs only get Full because `startRun` sets `attributes.mode = "full"`; `channels/eve.ts onMessage` converts web `clientContext` (`model`, `mode`, `tz`, ...) into auth attributes (used by Run test); dynamic tools/instructions use `ctx.memo("routine:"+turnId)`; `hooks/persist.ts` copies every event into `agent_event` (this is what reopens run chats); `limits.sessionUsage` (200k input tokens then asks Continue/Stop) also applies to unattended runs, which could pause a run waiting on the user (code in agent.ts; interplay not runtime-verified).
- **Connectors (#7)**: Composio connection `connections/apps.ts` (per-user MCP session); `use_connector` for custom MCP servers (slug uppercased on execute; `needsUser` uppercases too); approvals executed by the backend's `composio().tools.execute` using the app user id as Composio user.
- **Chat (#chat)**: run chats are `chat` rows hidden from Recent; `SavedChat` loads them; `chat.eveSessionId` is set by channel or PATCH.
- **Files/R2**: deleted per run on routine deletion.
- **Auth**: Neon Auth bearer (`userFromBearer`), `appUserId`.
- **Rate limiting**: `overLimit` (`rate_limit` table).

---

## 12. Module: event routines (Composio triggers)

A routine can start when a connected app's event happens (new email, new row, ...) instead of on a clock. Built as a removable module: every file or line is marked `trigger module` / `Module:`.

- **Create** (web `features/routines/event-fields.tsx` in `create-dialog.tsx`): pick a connected app, then one of its event types from `GET /api/routine-triggers/types?app=` (Composio `triggers.listTypes`, cached per app per day in `app_cache`, 30/min per user), fill its config form. `POST /api/routine-triggers` (`apps/backend/src/routine-triggers.ts`) checks `MAX_ROUTINES`, calls Composio `triggers.create(userId, slug, { triggerConfig })` (Composio checks the config and connection; its error is shown), then inserts the `user_routine` row (`startAt: ""`, `repeat: "once"`, so the scheduler never picks it) and the `user_routine_trigger` row in one transaction. The same trigger id twice → 409.
- **Create from the Admin chat**: tool `create_event_routine` (`apps/ai-agent/agent/tools/create_event_routine.ts`, `adminOnly`, approval in Ask mode). Called with only `app` it lists that app's events and config fields (`triggers.listTypes`); with `slug`, `config`, `name`, `instructions` and `timezone` it does the same steps as `POST /api/routine-triggers`, inserting both rows with one `batch()` (the agent's neon-http driver has no transactions). Browser-tested 2026-12-12: a plain request ("every new IMPORTANT email, summarize it") picks this tool without naming it (the `routine` tool description points here), and a signed V3 event posted to `/routines/events` started an `event` run that received the email text.
- **DB**: `user_routine_trigger` (`routine_id` PK → `user_routine.id` on delete cascade, `trigger_id` unique). Table in `packages/shared/src/routine-triggers.ts`; migration `0023_routine_trigger_module.sql`.
- **Receive**: Composio posts every trigger event of the project to one webhook URL, the agent's `POST /routines/events` (`apps/ai-agent/agent/channels/routine-events.ts`). No `COMPOSIO_WEBHOOK_SECRET` → 503; body over 256 KB → 413; bad signature or age → 401 (checked by `triggers.parse` before any DB call). Only V3 `composio.trigger.message` events count; repeats by event id are dropped for 5 min (in memory, per instance). The trigger must belong to an enabled routine of the same user; unknown triggers are ignored, never deleted. Caps: 20 runs/hour per routine, 50/day per user (`overLimit`). Then `startRun(to, routine, "event", payload)` with the payload trimmed to 8,000 chars.
- **Safety**: an event run reads text written by outsiders with nobody watching, so `routineGate` (`agent/lib/routine.ts`) denies `computer_*`, `browser`, `app`, `agent`, `create_agent`, `edit_agent`, `delete_agent`, `routine`, `connect_app`, `delete_file` and `share_file` in it. Risky app actions still become drafts (§5).
- **Delete**: `DELETE /api/routines/:id` calls `dropRoutineTrigger` first (deletes the trigger at Composio; failure only logged); the row goes with the routine (cascade).
- **UI**: event runs show an `event` badge in the Runs list.
- **Dev**: Composio can't reach localhost, so `cd apps/ai-agent && bun run dev:triggers http://localhost:<eve port>/routines/events` (`scripts/trigger-listen.ts`) subscribes over Composio's WebSocket and re-posts each event signed like production. Needs `COMPOSIO_WEBHOOK_SECRET`.
- **Production**: set the project's webhook URL in Composio to `<agent URL>/routines/events` and put its secret in `COMPOSIO_WEBHOOK_SECRET`.
- **To remove the module**: delete `packages/shared/src/routine-triggers.ts`, `apps/backend/src/routine-triggers.ts`, `apps/ai-agent/agent/channels/routine-events.ts`, `apps/ai-agent/scripts/trigger-listen.ts`, `apps/ai-agent/test/routine-events.test.ts`, `apps/web/src/features/routines/event-fields.tsx`, `apps/ai-agent/agent/tools/create_event_routine.ts` (and its `WRITE_TOOLS` entry in `agent.ts`); drop the lines marked `trigger module` (backend `index.ts`, `routines.ts`, the event branch in `create-dialog.tsx`, `drizzle.config.ts`) and the `dev:triggers` script; remove `EVENT_OFF` from `lib/routine.ts` and `"event"` from the trigger types; generate a migration that drops `user_routine_trigger`.

## 13. Verified vs unknown

### Verified by reading code (in full)
- All endpoints, validators, limits and SQL in `apps/backend/src/routines.ts`.
- All tables/columns/indexes (`packages/shared/src/routines.ts` and `0016_user_routines.sql`, which match each other; unique constraints on `chat_id` and `session_id` present in both).
- `nextRun` / `zonedTime` / `needsUser` / `slugsIn` logic .
- Scheduler claim/double-fire logic, batch size, cron expression, no-retry behaviour.
- Run start (`startRun`), channel, hook, gate, instructions, tools, notes tools, `request_approval`.
- Approve/Cancel execution path via Composio in the backend; Cancel/approve of kind "chat".
- All web routine files, pages, and mount points (sidebar group, right-panel tab; the latter via grep of the import lines and tab registration only).
- `agent.ts` approval wiring, `modeOf`, `appUserId`, `channels/eve.ts` clientContext handling.

### Unknown / not verifiable from code alone
1. Eve framework semantics: how `from("routine-run:<id>").send()` in `channels/routines.ts` routes, how `schedule.run({to, waitUntil})` hosts on Vercel vs local, whether the schedule fires in `eve dev`, and whether eve's `idempotencyKey` dedupes across retries. Not runtime-tested.
2. Whether the `routine` tool's `nextRunAt: Date` return value actually makes the tool call fail (the earlier FEATURES.md said it does; code returns a `Date`; not run).
3. Whether the stale-cache `needs_you`→`ok` overwrite in `routine-runs.ts` really occurs (depends on the process/cache lifetime across eve workflow steps).
4. Whether the `scheduled` run uses the default model (assumed from `findModel(undefined)`; `findModel` implementation not read here, #4's area) and whether scheduled runs honour user-chosen model/effort (no attribute is set for them).
5. How `session.auth.current.attributes.routineRun` persists into later turns of a scheduled run (follow-ups from the web arrive via `appSession` with `attributes: {}` + clientContext; the code then relies on `runOfSession` through the channel-saved `session_id`).
6. Composio behaviour: which connected account is used when multiple exist for a toolkit; `dangerouslySkipVersionCheck` implications; actual response shape beyond `successful/data/error`.
7. Whether `userFromBearer`, `deletePrefix`, `assertSessionOwner` behave as their names imply (not read; other areas).
8. How the right panel/`openPanelTab`/`SavedChat`/`Chat` render (only the call sites were read).
9. `drizzle-kit` migration state of the live database (only migration SQL and journal entry were seen).
10. Whether Vercel cron config exists (no `vercel.json` in `apps/ai-agent`; comments mention Vercel Hobby limit; deployment config not inspected).
11. Existing docs under `docs/reference/agent-file-docs/...routine*.md` and `docs/audits/*` mention routines; preserved as reference/historical context.
