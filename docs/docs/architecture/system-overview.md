# System Overview

## Purpose

K4 is a SaaS monorepo for a personal team of AI agents. Each authenticated user has an Admin agent, named chat agents and groups of them (see `features/admin-chat-agents-memory.md`, `features/agent-groups.md`), used through a web UI; each agent can use tools, connectors, files, memory, cloud computer, and routines. Data is user-scoped.

## Monorepo Structure

| Area | Path | Role | Status |
|---|---|---|---|
| Web app | `apps/web` | Next.js 16 UI, auth/session UX, chat shell, settings, panels | Implemented |
| Backend API | `apps/backend` | Hono/Bun API, auth boundary, DB/R2/computer/provider/MCP/skills/routines endpoints | Implemented |
| AI agent | `apps/ai-agent` | Eve agent runtime, channels/tools/hooks/memory/schedules | Implemented |
| Shared package | `packages/shared` | Schema, auth/rate limit, providers, R2/files, MCP/skills/routines/computer helpers | Implemented |

## Runtime Topology

```mermaid
flowchart TB
	subgraph Client
		U[User Browser]
	end
	subgraph Web[apps/web - Next.js]
		WUI[Dashboard/Chat/Settings]
		WAuth[Neon Auth proxy / session]
		WEve[Eve client + /eve/v1 proxy]
	end
	subgraph Backend[apps/backend - Hono/Bun]
		API[REST API + WS terminal]
		Auth[requireUser + rate limits]
	end
	subgraph Agent[apps/ai-agent - eve]
		Chan[Channels: eve, routines]
		Tools[Tools + instructions + hooks]
		Sched[Routine schedule/dispatcher]
	end
	subgraph Data[Data/External]
		PG[(Neon Postgres)]
		R2[(Cloudflare R2)]
		E2B[(E2B Desktop sandbox)]
		OR[OpenRouter / BYOK providers]
		FC[Firecrawl]
		CO[Composio]
		NA[Neon Auth/JWKS]
	end

	U --> WUI
	WUI --> WAuth
	WUI --> API
	WEve --> Chan
	WUI --> WEve
	API --> Auth
	Auth --> NA
	Chan --> NA
	API --> PG
	Chan --> PG
	Tools --> PG
	API --> R2
	API --> OR
	Tools --> R2
	API --> E2B
	Tools --> E2B
	Tools --> OR
	Tools --> FC
	API --> CO
	Tools --> CO
```

## Primary Request Flows

### Chat Flow (Implemented)

1. User signs in via Neon Auth (web).
2. Web obtains bearer token and calls backend for chat metadata/history as needed.
3. Web sends message through eve client/proxy to ai-agent channel.
4. Agent resolves model/mode/context, runs tools as allowed, streams events.
5. Events are persisted (agent hooks/backend schema) and replayed for chat resume/history.

### File Flow (Implemented, with caveats)

1. Web requests upload URL from backend `/api/files`.
2. Backend validates type/size/ownership and returns signed R2 URL.
3. Web uploads directly to R2; message references file id/key convention.
4. Agent/file tools use shared file ownership and R2 helpers for view/share/download/delete.

### Computer Flow (Implemented, env-dependent)

1. User/agent requests computer action.
2. Backend/shared computer logic starts/resumes/connects E2B sandbox per user.
3. Live view uses signed stream token/JWT; terminal uses backend WebSocket to PTY.
4. Agent tools execute commands through `runOnComputer` in per-agent Linux user/display.

## Trust and Isolation Boundaries

- **Identity boundary:** Neon Auth user id (`sub`) is the ownership key. App schema has no app-owned user table.
- **API boundary:** Backend validates bearer JWT and applies rate limits before route logic.
- **Data boundary:** Queries should filter by `userId` and resource ownership (chat/file/routine/etc.).
- **Tool boundary:** Ask/Plan/Full mode and routine gates restrict tool execution.
- **External content boundary:** Web pages, connector outputs, files, and tool results are untrusted input.

## Known Unknowns

- Production deployment topology beyond repo config is not fully documented.
- E2B/Composio/OpenRouter/Firecrawl runtime behavior depends on credentials, plan limits, and external service behavior.
- Some documented bugs are code-observed/suspected; not runtime-verified in this documentation pass.
