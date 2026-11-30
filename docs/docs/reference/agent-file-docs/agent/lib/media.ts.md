# apps/ai-agent/agent/lib/media.ts

A small shared helper for the agent's media tools. It wraps every call to the OpenRouter REST API, adding the API key, a timeout and retries on 429/5xx. It also enforces each user's daily media quotas through the shared `rate_limit` table.

## Features

- **Media generation** (image, image edit, speech, music, transcription, video): the OpenRouter transport used by `agent/tools/media.ts` and `agent/tools/video.ts`.
- **File viewing with vision models**: `agent/tools/view_file.ts` sends its `chat/completions` call through the same `openrouter` helper.
- **11.5 Media quotas per day** (FEATURES.md): images 20, videos 3, music 10, speech 30 min, transcription 60 min.

## What's inside

| Export / symbol | What it does | Inputs | Output |
|---|---|---|---|
| `openrouter(path, body?, timeoutMs = 60_000)` (async, exported) | Calls `https://openrouter.ai/api/v1/<path>`. Sends a POST with a JSON body when `body` is given, otherwise a GET. Adds `authorization: Bearer $OPENROUTER_API_KEY`. Each try aborts after `timeoutMs`. It tries up to 3 times when the status is 429 or 5xx, waiting 2 s and then 4 s (`1000 * 2 ** attempt`). | `path`: API path such as `"audio/speech"` or `"videos/<id>"`. `body`: any JSON-serializable value. `timeoutMs`: per-try timeout. | `Promise<Response>`: the first OK response, a non-retryable error response, or the third response. It never reads the body. It throws on network errors or timeouts. |
| `QUOTA` (module constant) | Daily limits per user: `image: 20`, `video: 3`, `music: 10` (counts), `speech: 1800` and `transcribe: 3600` (seconds). | n/a | n/a |
| `overQuota(userId, kind, amount)` (exported) | Adds `amount` to the user's counter for this kind of media, then reports whether the user is now over the daily limit. It calls `overLimit(db(), "media:<kind>:<userId>", QUOTA[kind], DAY_MS, amount)`. | `userId`: string. `kind`: `"image" \| "video" \| "music" \| "speech" \| "transcribe"`. `amount`: 1 for counted media, or estimated seconds for audio. | `Promise<boolean>`: true when the user is over quota. |

## How it works

1. A tool works out the user and how much it will use, then calls `overQuota` before making any paid call. Examples: `agent/tools/media.ts:112` (image, 1), `:126` (speech, `ceil(prompt.length / 15)` seconds), `:143` (music, 1), `:155` (transcribe, `ceil(audio.size / 16_000)` seconds), and `agent/tools/video.ts:59` (video, 1).
2. `overQuota` calls `overLimit` in `packages/shared/src/rate-limit.ts`. `overLimit` upserts a row in the `rate_limit` table (Neon Postgres, through `./db`). The window is fixed: it starts on the first request and resets once `lastRequest` is more than `DAY_MS` (24 h) old. The amount is counted even when the call it returns makes the user over quota.
3. If the user is under quota, the tool calls `openrouter(...)`. Examples: `audio/speech`, `audio/transcriptions`, `videos` (submit), `videos/<id>` (poll) and `chat/completions` (from `view_file.ts`).
4. `openrouter` loops. It returns at once on success or on a status that should not be retried (a 4xx other than 429). On 429 or 5xx it sleeps and tries again, and returns the third response whatever its status. The caller checks `res.ok` and parses the body.

## Connections

- **Imports:** `DAY_MS` and `overLimit` from `@repo/shared/rate-limit` (`packages/shared/src/rate-limit.ts`), and `db` from `./db` (`apps/ai-agent/agent/lib/db.ts`).
- **Used by:** `apps/ai-agent/agent/tools/media.ts` (`openrouter`, `overQuota`), `apps/ai-agent/agent/tools/video.ts` (`openrouter`, `overQuota`), and `apps/ai-agent/agent/tools/view_file.ts` (`openrouter` only).
- **External services:** the OpenRouter API (`openrouter.ai/api/v1`) and Neon Postgres (the `rate_limit` table).
- **Environment:** `OPENROUTER_API_KEY`.

## Tech stack

TypeScript running on the eve agent runtime (Node). It uses the global `fetch` and `AbortSignal.timeout`, and Drizzle ORM through the shared `overLimit` helper.

## Code quality

**Strengths**
- It is small and focused: one transport and one quota check, shared by three tools.
- The quota is checked before the paid call and counted in the database, so the limit holds across every instance.
- Each try has a timeout, and only transient statuses (429/5xx) are retried, with exponential backoff.
- Quota keys contain the user id, so one user's use never counts against another user.

**Problems seen**
- Lines 12–25: generation POSTs such as `videos` and the image/music calls are retried after a 5xx. If OpenRouter had already accepted the job, a retry can start and bill a second generation. Only one quota unit is counted for it. This is a possible double charge, not a confirmed bug.
- Lines 13–21: timeouts and network errors throw, so they are never retried. Only HTTP 429/5xx responses are retried. The retry doc comment (line 6) does not say this.
- Line 16: `OPENROUTER_API_KEY` is not checked. When it is missing, the request is sent with `Bearer undefined`, and the caller gets a 401 rather than a clear setup error.
- Line 22: the backoff ignores any `Retry-After` header on a 429.
- Line 43 (through `overLimit`): the amount is counted even when the call is rejected as over quota, and even when the OpenRouter call later fails. Failed calls still use up quota.

**Rating: 4/5.** The code is clean, correct for its purpose and well commented. One point off for retrying non-idempotent paid POSTs and for not checking the API key.

## Notes

- "Daily" means a fixed 24-hour window that starts with the user's first counted request. It is not a calendar day in the user's timezone.
- Speech and transcription seconds are estimates made by the callers from text length and file size, not measured durations.
- Per-try timeout is 60 s by default, so with retries a call can take about 3 × 60 s + 6 s of backoff in the worst case.
- FEATURES.md item 11.5 still shows ⬜ (not done), but the quotas are implemented here.
