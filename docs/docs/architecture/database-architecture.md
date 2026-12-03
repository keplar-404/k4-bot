# Database Architecture

## Overview

K4 uses Neon Postgres with Drizzle ORM. The app schema lives in `packages/shared/src/schema.ts`; migrations live in `apps/backend/drizzle`. User identity is owned by Neon Auth (`neon_auth` schema), not by an app user table.

## Data Ownership Model

- **User identity:** Neon Auth user id (`sub` JWT claim) stored as `user_id` text in app tables.
- **No app user table:** app tables do not FK to Neon Auth tables.
- **Ownership enforcement:** application queries must filter by `user_id`; some resources also require chat/resource ownership checks.

## Core Tables (from `packages/shared/src/schema.ts`)

| Table | Purpose | Key fields | Notes |
|---|---|---|---|
| `chat` | Chat = agent: name, instructions, own memory, eve session linkage | `id`, `user_id`, `title`, `instructions`, `admin`, `memory`, `eve_session_id` | Indexed by `user_id`. `instructions` (0017, max 4000 via API); `admin` (0018, unique partial index `chat_one_admin_idx`: one Admin chat per user); `memory` (0019, text, default `''`, max 8000). See [../features/admin-chat-agents-memory.md](../features/admin-chat-agents-memory.md). |
| `agent_event` | Persisted eve stream events | `session_id`, `line`, `index`, `user_id`, `type`, `scope`, `data` | PK `(session_id,line,index)`. |
| `agent_memory` | Per-user memory text | `user_id`, `content`, `updated_at` | One row per user. |
| `user_computer` | Per-user E2B computer metadata | `user_id`, `sandbox_id`, `stream_password`, `stream_key` | `stream_key` nullable for legacy rows. |
| `app_cache` | Composio catalog/connected cache | `key`, `data`, `updated_at` | Shared catalog and per-user connected cache keys. |
| `rate_limit` | DB-backed counters | `key`, `count`, `last_request` | Used by `overLimit`. |
| `user_skill` | Uploaded skill metadata | `user_id`, `name`, `description`, `prefix`, `files` | Files stored in R2 under prefix. |
| `user_mcp` | Custom MCP connectors | `user_id`, `name`, `url`, `slug`, `auth` | Slug indexed; shared toolkit caveats on free plan. |
| `user_provider_key` | BYOK provider sealed secrets/config | `user_id`, `provider`, `sealed`, `hint`, `config` | Secrets encrypted; config plain jsonb. |

### Routine tables (from `packages/shared/src/routines.ts`)

Defined in the routines module, apart from `schema.ts` (migration 0016). Every row is owned by `user_id`; limits: `MAX_ROUTINES = 10` per user, `MAX_NOTES = 2000` chars for steps/auto-ok notes.

| Table | Purpose | Key fields | Notes |
|---|---|---|---|
| `user_routine` | A scheduled agent routine | `id`, `user_id`, `name`, `instructions`, `start_at`, `repeat` (once/daily/weekdays/weekly/monthly), `timezone`, `next_run_at`, `enabled`, `steps`, `auto_ok` | Indexed by `user_id` and `next_run_at` (dispatcher). `steps`/`auto_ok` are agent-written notes, user-editable; not rules. |
| `user_routine_run` | One run of a routine; each run is its own chat | `id`, `routine_id`, `user_id`, `chat_id` (unique), `session_id` (unique), `trigger` (schedule/test/agent), `status` (running/ok/failed/needs_you), `error`, `started_at`, `ended_at` | Runs' chats are hidden from Recent because they have a row here. |
| `user_routine_approval` | A draft awaiting the user's approval | `id`, `user_id`, `routine_id`, `run_id`, `chat_id`, `title`, `summary`, `preview`, `action` (jsonb: Composio tool + arguments), `status` (pending/approved/cancelled/done/failed), `result`, `decided_at` | Drafts expire after `APPROVAL_TTL_MS` (7 days). Indexed by `(user_id, status)`. |

Behavior is covered in [../features/routines-scheduling.md](../features/routines-scheduling.md).

## Migrations

- Location: `apps/backend/drizzle/`.
- Drizzle config: `apps/backend/drizzle.config.ts` (schema: `packages/shared/src/schema.ts` and `routines.ts`; needs `DATABASE_URL_UNPOOLED`; `tablesFilter` lists 11 tables and does not include `user_computer`).
- Journal: `apps/backend/drizzle/meta/_journal.json` (20 entries, tags 0000-0019, matching the `.sql` files in `drizzle/`).

| Migration | High-level change (from filename/history) | Status |
|---|---|---|
| 0000 | Initial schema | Present |
| 0001 | Memory by user | Present |
| 0002 | Drop `user_desktop` | Present |
| 0003 | `agent_event.scope` | Present |
| 0004-0011 | App/computer/rate/cache/skills/mcp evolution | Present |
| 0012-0013 | MCP Composio/custom toolkit slug changes | Present |
| 0014-0015 | Provider key/config | Present |
| 0016 | Routines | Present |
| 0017 | `chat.instructions` (per-chat agent instructions) | Present |
| 0018 | `chat.admin` + one-Admin-chat-per-user index | Present |
| 0019 | `chat.memory` (per-agent memory) | Present (uncommitted 2026-12-03) |

> Migration intent should be confirmed from SQL before operational use.

## Storage Boundaries

| Data | Primary store | Notes |
|---|---|---|
| Auth users/sessions | Neon Auth (`neon_auth`) | External/managed by Neon Auth. |
| App metadata/events | Neon Postgres (app schema) | User-scoped rows. |
| File bytes/skill files/media artifacts | Cloudflare R2 | Keys must be ownership-scoped. |
| Computer filesystem | E2B sandbox disk | Ephemeral/rebuild risks; persistence caveats. |
| In-memory caches/rate state | Process memory | Non-durable; serverless/instance caveats. |

## Data Access Patterns

- Backend uses Drizzle with Neon pool/driver as configured in `apps/backend/src/db`.
- Agent uses shared/agent DB helpers (Neon HTTP/Drizzle patterns as implemented).
- Shared helpers centralize ownership checks and key construction for files/skills.

## Risks / Unknowns

- No DB-level foreign keys to Neon Auth users; integrity relies on app logic.
- `agent_event` rows with null `user_id` are documented as a cleanup/listing caveat.
- R2 deletion and DB deletion ordering should be reviewed for destructive flows.
- Production migration discipline and backup/restore procedures are not fully documented in-repo.
