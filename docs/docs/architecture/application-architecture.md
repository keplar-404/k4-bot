# Application Architecture

## Overview

K4 is split into three runtime apps and shared packages. The web app handles user interaction, the backend handles authenticated API/data operations, and the ai-agent handles model/tool execution.

## App Responsibilities

| App | Primary responsibility | Key entry points | Status |
|---|---|---|---|
| `apps/web` | UI, auth session UX, chat client, settings, panels | `src/app/*`, `src/components/chat/chat.tsx`, `src/lib/api.ts`, `next.config.ts` | Implemented |
| `apps/backend` | REST/WS API, auth/rate limiting, persistence, external service orchestration | `src/index.ts`, `src/auth.ts`, route modules in `src/*.ts` | Implemented |
| `apps/ai-agent` | Eve agent runtime, model resolution, tools, hooks, schedules | `agent/agent.ts`, `agent/channels/*`, `agent/tools/*`, `agent/schedules/*` | Implemented |

## Web Architecture (`apps/web`)

```mermaid
flowchart TB
	Layout[App Router layouts/pages] --> Shell[Dashboard shell + sidebar]
	Shell --> Chat[Chat component + eve hook]
	Shell --> Settings[Settings dialog]
	Shell --> RightPanel[Start/Files/Computer/Terminal/Routine tabs]
	Chat --> Api[lib/api.ts Hono RPC]
	Chat --> Eve[Eve client /eve/v1 proxy]
	Chat --> Cache[IndexedDB chat cache]
	Auth[Neon Auth client/server helpers] --> Layout
	Auth --> Api
```

**Key patterns**
- Next.js App Router; client components for interactive chat/settings.
- Hono RPC typed client for backend API.
- Eve React client for agent streaming; session/event model owned by eve.
- Zustand for UI state; IndexedDB for chat cache.
- Right panel kept mounted/collapsed to avoid disrupting active chat stream.

## Backend Architecture (`apps/backend`)

```mermaid
flowchart LR
	Req[HTTP/WS request] --> Mid[requestId/logger/secureHeaders/compress/CORS/bodyLimit]
	Mid --> Auth[requireUser where needed]
	Auth --> Routes[Route modules]
	Routes --> Shared[@repo/shared domain/helpers]
	Routes --> DB[(Neon Postgres)]
	Routes --> R2[(Cloudflare R2)]
	Routes --> E2B[(E2B)]
	Routes --> Comp[Composio/OpenRouter as needed]
	Routes --> Err[JSON error/404 handlers]
```

**Route groups** (mounted in `src/index.ts`):
- `/api/chats` - chat CRUD/event replay/session linkage.
- `/api/me/computer`, `/api/terminal` - computer control and terminal WS.
- `/api/files` - file presign/list/download/delete.
- `/api/me/skills`, `/api/me/mcp`, `/api/me/providers`, `/api/me` - skills, MCP, providers, memory/apps.
- `/api/routines` - routines/runs/approvals.
- `/api/transcribe` - audio transcription.

## AI Agent Architecture (`apps/ai-agent`)

```mermaid
flowchart TB
	Msg[User/routine message] --> Channel[eve channel]
	Channel --> Ctx[auth + clientContext validation]
	Ctx --> Agent[defineAgent dynamic model + approval policy]
	Agent --> Instr[static + dynamic instructions]
	Agent --> Tools[tool execution]
	Tools --> Shared[@repo/shared]
	Tools --> Ext[OpenRouter/Firecrawl/Composio/E2B/R2/DB]
	Agent --> Hooks[persist/helpers/routine-runs hooks]
	Sched[routine schedule] --> Channel
```

**Key patterns**
- Eve framework defines agent, channels, tools, hooks, schedules.
- Mode/approval policy enforced in agent/tool layer.
- Dynamic instructions inject MCP/skills/routine context.
- Routine dispatcher starts unattended runs; routine gate restricts risky actions.

## Shared Package Role (`packages/shared`)

`@repo/shared` centralizes cross-runtime rules:
- Schema and DB types.
- Auth verification and rate limiting.
- Provider/model catalog and BYOK credential validation/sealing.
- R2/files key ownership rules.
- MCP/skills/routines/computer/agent-user helpers.

This reduces drift between backend and agent implementations.

## Architectural Constraints

- User identity comes from Neon Auth JWT `sub`; no app-owned user table.
- Most app data is user-scoped by `user_id`; resource-level ownership checks also apply.
- External tool/service outputs are untrusted.
- Some behavior is environment-dependent (E2B, Composio, R2, Neon, provider APIs).
