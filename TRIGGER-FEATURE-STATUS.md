# Routine Triggers — Work Status

Status of the "app event starts a routine" feature (extends the existing routines
feature, no duplicated code). All work is **uncommitted on branch `feat/agent-groups`**.

## Done and working

1. Trigger feature built by extending routines (no duplicated code).
2. DB: `trigger_slug`, `trigger_config`, `trigger_id` on `user_routine`;
   migration `0021` generated and applied to the dev DB.
3. Backend:
   - `GET /api/routines/triggers?app=` lists an app's events (cached a day in `app_cache`).
   - `POST /api/routines` accepts an event body and creates the Composio trigger.
   - Pause/Resume enable/disable the trigger; Delete removes it.
4. Agent: `POST /routines/events` verifies the Composio signature, dedupes by
   webhook id, caps 20 runs/hour per routine, marks event data as untrusted, and
   starts a normal run with `trigger: "event"`.
5. Web:
   - New routine dialog: "At a time / When something happens" → app → event → its settings.
   - Routine page shows "Runs when: Gmail: new gmail message"; event runs get an `event` badge.
6. Verified: types pass in all apps; tests pass (44/8/21); webhook returns 503
   without a secret and 401 unsigned; created a real Composio trigger
   `ti_Q8NwNd7xk7R-` from the browser.

## Still to do

1. Confirm the interrupted **Pause** did or didn't reach Composio, and check Resume.
2. Deliver a real event and confirm a run appears (needs `composio login` by you, then
   `composio dev triggers listen --forward http://127.0.0.1:<agent-port>/routines/events`).
3. Verify Delete removes the Composio trigger.
4. Write the docs: `PROJECT.md` (feature + `COMPOSIO_WEBHOOK_SECRET`),
   `docs/docs/features/routines-scheduling.md`, and the production note to register
   `<agent-url>/routines/events` with `setWebhookSubscription`.
5. Clean up the test routine `bfcd6c60-6d70-4eee-b545-3984d3b8da77` and trigger
   `ti_Q8NwNd7xk7R-`, plus the two old QA chats in Recent.
6. Nothing committed.

The only blocker for end-to-end testing is `composio login` (or an API key) so real
event delivery can be tested.
