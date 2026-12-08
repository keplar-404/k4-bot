> **Documentation status:** Consolidated from prior feature documentation during documentation reorganization (2026-11-29).
> This file preserves detailed findings; verify against current code before treating behavior as runtime-confirmed.
> For navigation, see [README.md](./README.md).
# 05 - Web Chat UI and App Shell (apps/web)

Scope: the user-facing chat experience and dashboard shell in `apps/web` (Next.js 16.4.6 / React 19.3.0, React Compiler on, Tailwind 4.3.3, shadcn "base-vega" style on `@base-ui/react`). All paths are relative to `apps/web/src` unless prefixed with `apps/`. Everything below was verified by reading the code; statements about other areas are limited to the interface seen from this side.

Out of scope here (documented by other agents): settings tabs (`components/settings-dialog.tsx`), routines UI (`features/routines/*`), computer panel / right panel / terminal (`components/computer-panel.tsx`, `right-panel.tsx`), file viewer + file card (`file-viewer.tsx`, `chat/file-card.tsx`), subagent card UI (`chat/subagents.tsx`), auth pages (`login`, `login-form.tsx`), the eve agent itself.

---

## 0. Overview and file inventory

The chat is a single client component, `Chat` (`components/chat/chat.tsx`), driven by eve's React hook `useEveAgent` (package `eve@1.0.0-rc.18`, imports `eve/react`, `eve/client`, `eve/events`). eve owns the conversation state (messages, events, session view, status); the web app only (a) sends messages with a `clientContext`, (b) projects `message.parts` into UI, (c) saves the eve session id on the backend `chat` row, and (d) caches settled events in IndexedDB so reopening a chat is instant. There is no second client-side message store.

Transport: browser -> `/eve/v1/*` (same origin; Next proxies to `apps/ai-agent` through `withEve(nextConfig, { eveRoot: "../ai-agent" })` in `apps/web/next.config.ts`) with `Authorization: Bearer <Neon Auth JWT>`. Chat metadata/history/uploads/transcription go to the Hono backend (`NEXT_PUBLIC_API_URL`, default `http://localhost:8787`) through the typed Hono RPC client `lib/api.ts`.

### File inventory (area #5)

| File | Lines | Role |
|---|---|---|
| `components/chat/chat.tsx` | 770 | Main chat component: eve hook, composer, send/stop, uploads, pagination, store side-effects, cache writes |
| `components/chat/messages.tsx` | 513 | `UserMessage`, `AssistantMessage`, `PendingAssistant`, Steps (trace), reasoning/tool rows, copy/voice/vote actions |
| `components/chat/split-turn.ts` | 77 | Splits a turn's parts into "steps" and "reply"; real stream order (`startOrder`) |
| `components/chat/prompt-menu.tsx` | 752 | `usePromptMenu` hook + `MenuList`: `@` and `/` menus, chips, app search/connect, skills, MCP servers |
| `components/chat/pickers.tsx` | 378 | `ModelPicker`, `ModePicker`, `VisionPicker` |
| `components/chat/open-requests.tsx` | 314 | Pending human-in-the-loop UI: `Approval`, `Question`, `SignIn`, `ConnectApp` |
| `components/chat/saved-chat.tsx` | 88 | `SavedChat`: cache-first loader for `/dashboard/chat/[id]` |
| `components/chat/chat-cache-owner.tsx` | 12 | Wipes IndexedDB cache when a different user signs in |
| `components/chat/chat-not-found-toast.tsx` | 17 | `?notfound=1` -> toast "Chat not found" |
| `components/chat/chat-skeleton.tsx` | 43 | `MessagesSkeleton`, `ChatSkeleton` |
| `components/chat/chat-stats.tsx` | 104 | One-line usage stats under the composer |
| `components/chat/voice.ts` | 99 | `useDictation` (mic -> backend STT), `speak`/`stopSpeaking` (browser TTS) |
| `components/app-sidebar.tsx` | 110 | Sidebar shell (header, search box, groups, routines, history, user) |
| `components/chat-history.tsx` | 125 | "Recent" chat list, edit/delete action, cached list |
| `features/agents/new-agent.tsx` | | Sidebar "New chat" button + popup (name, instructions); Ctrl/Cmd K opens it |
| `features/agents/edit-agent.tsx` | | A chat's edit action: popup with Change (name, instructions) and Delete |
| `features/agents/agent-form.tsx` | | Shared name + instructions form |
| `components/nav-groups.tsx` | 160 | **Static placeholder** "Groups" |
| `components/dashboard-shell.tsx` | 119 | Header + resizable [chat \| right panel], mobile sheet |
| `app/dashboard/layout.tsx` | 24 | Session guard, `SidebarProvider`, `ChatCacheOwner`, `AppSidebar`, `DashboardShell` |
| `app/dashboard/chat/page.tsx`, `app/dashboard/chat/[id]/page.tsx` | | New chat page / saved chat page |
| `app/layout.tsx`, `app/page.tsx`, `app/globals.css` | | Root layout (fonts, theme, Toaster, Agentation in dev), landing button, theme tokens |
| `lib/chat-cache.ts` | 129 | IndexedDB cache + backend check de-duplication |
| `lib/chat-ui.ts` | 97 | Zustand store: open/closed state of Steps, memory/computer flags, right-panel tabs, open files |
| `lib/api.ts`, `lib/auth-client.ts`, `lib/providers.ts`, `lib/session.ts` | | Hono RPC client + 401 retry; token cache; own-model catalog; server session |
| `hooks/use-mobile.ts` | 21 | `useIsMobile()` (<768px) |
| `components/ui/*` | 37 files | Primitives (inventory in section 15) |
| `proxy.ts`, `next.config.ts` | | Auth middleware (Neon Auth), eve proxy, security headers, `/dashboard` redirect |
| `apps/backend/src/transcribe.ts` | 65 | `POST /api/transcribe` (voice input backend) |
| `apps/backend/src/chats.ts` | | Chat CRUD + event replay backing the history/cache |

### Component tree

```
RootLayout (app/layout.tsx)  [Inter + JetBrains Mono, ThemeProvider(next-themes, class, system), Toaster(sonner), Agentation(dev only)]
└─ DashboardLayout (app/dashboard/layout.tsx, server) -> getSession()
   └─ SidebarProvider (ui/sidebar.tsx; cookie sidebar_state, Ctrl/Cmd+B)
      ├─ ChatCacheOwner(userId)
      ├─ AppSidebar(user)
      │   ├─ header: logo link, NewAgentButton ("New chat" popup, Ctrl/Cmd K), collapsed search icon, search input (static)
      │   ├─ NavGroups (static placeholder)
      │   ├─ RoutinesGroup (features/routines - other agent)
      │   ├─ ChatHistory ("Recent": list, EditAgentAction: change / delete)
      │   └─ NavUser (settings dialog, logout -> clearChatCache)
      └─ SidebarInset
         └─ DashboardShell
            ├─ ResizablePanelGroup
            │   ├─ main: header (SidebarTrigger, panel toggle) + {children}
            │   │      ├─ /dashboard/chat        -> ChatNotFoundToast + <Chat/>
            │   │      └─ /dashboard/chat/[id]   -> <SavedChat id/> -> ChatSkeleton | <Chat chatId sessionId session events/>
            │   └─ right: RightPanel (other agent), always mounted-collapsed
            └─ Sheet (mobile only) -> RightPanel

<Chat>
├─ MessageScrollerProvider(autoScroll)
│   ├─ Empty state | MessagesSkeleton | MessageScroller
│   │    └─ MessageScrollerItem* -> UserMessage | AssistantMessage -> Steps(Trace) [ReasoningRow | ToolRow | SubagentRow(#4)] + Streamdown reply + FileCard(#9) + Actions
│   │    + PendingAssistant, OlderMessages, MessageScrollerButton
├─ suggestion chips (empty chat only)
├─ error <p role=alert>
├─ OpenRequests -> Approval | Question(Questionnaire) | SignIn | ConnectApp
├─ <form> usePromptMenu().menu, InputGroup(chips, Attachment, textarea, [+] [mic] ModelPicker [VisionPicker] ModePicker [Stop|Send])
└─ ChatStats
```

### State-flow (new chat -> reply)

```mermaid
sequenceDiagram
  participant U as User
  participant C as Chat (chat.tsx)
  participant B as Backend (Hono /api)
  participant E as eve agent (/eve/v1 via Next proxy)
  participant DB as Neon Postgres
  participant IDB as IndexedDB k4-chats
  U->>C: type + Enter (send)
  C->>B: POST /api/chats {title: text[0..80]} (only if no chatId yet)
  B->>DB: insert chat(id uuid,userId,title)
  C->>C: setUrl(/dashboard/chat/<id>) via History.prototype.replaceState; notifyChatsChanged()
  C->>E: agent.send(message, {clientContext:{model,reasoning,mode,vision,tz,mcp?,reseed?}})
  E-->>C: SSE stream (events -> eve store -> agent.messages/view/status)
  C->>B: PATCH /api/chats/:id {eveSessionId} (onSessionChange, 3 tries)
  E->>DB: persist hook writes agent_event rows (apps/ai-agent/agent/hooks/persist.ts)
  C->>IDB: put(chatId, {session, recorded(events)}) when status==="idle"
  Note over C: Steps block open+shimmer while running; reply via Streamdown; Actions row when done
```

---

## 1. Chat session lifecycle (core `Chat` component)

### 1 Feature name and purpose
Chat page / composer: start a conversation with the K4 agent, stream the reply, steer or stop it, keep it resumable and saved.

### 2 What it does and how it works internally
`Chat` (chat.tsx:191) calls `useEveAgent({...})` (chat.tsx:206) with:
- `auth: { bearer: async () => (await getToken()) ?? "" }` - token re-read per request.
- `followAgents: true` - also follow helper-agent sessions (renders in `subagents.tsx`; `useSubagents(agent)` hands the store to that module, chat.tsx:235).
- When `sessionId` prop exists: `initialSession` (`session ?? {sessionId, streamIndex:0}`) and `initialEvents` (saved events) so the page is populated before any network request.
- `followWhile: view => activeTurn(view) !== undefined || openInteractions(view).length > 0` - the SSE stream is only held open while a turn runs or the agent waits on the user; idle chats hold no stream (comment: on Vercel an open stream is a running function). eve reopens it on next send/respond/resume.
- `onSessionChange` - saves `sessionId` to the chat row via `saveSession()` (chat.tsx:148): `PATCH /api/chats/:id {eveSessionId}`, 3 attempts with 1s/2s/3s backoff; on failure resets the ref and toasts "Could not save this chat. It may be missing from history."

Other internals:
- `chatIdRef` / `savedSessionRef` hold the backend chat id and last saved session id (refs, not state).
- Resume on open: only if `sessionId` and (no saved events [first turn still running, e.g. routine run] OR a turn is active with no open question) -> `agent.resume()`. An idle or question-paused chat makes zero eve requests; the question card renders from saved events.
- Derived: `waiting = openInteractions(agent.view).length > 0`; `running = activeTurn(agent.view) !== undefined && !waiting`; `busy = agent.status === "busy" || running`; `resuming = agent.status === "resuming" && !dead`.
- Dead-session handling: `isDeadSession(error)` is true for `ClientError` status 404, codes `session_expired | session_stranded | session_not_active`, or status 500 in development (dormant run after an `eve dev` restart; see agent-core-chat-runtime.md Feature 8). `send()` then "reseeds": moves current messages into `past` (state), calls `agent.newSession()`, and sends `clientContext.reseed = <chatId>` so the agent loads prior text history from Neon (`chatHistory()` in `apps/ai-agent/agent/channels/eve.ts`, last 50 messages). Past turns render above the live ones with ids prefixed `p<i>:`; imported copies in the new session (`m.metadata?.imported`) are hidden.
- Pagination of rendering (chat.tsx:165): `PAGE = 20`; only newest 20 rows render; `OlderMessages` auto-loads 20 more when the scroller's top is reached (`useMessageScrollerScrollable().start`) and shows a "Show N earlier messages" button for keyboard users. eve still holds all events.
- Render cost: `UserMessage` / `AssistantMessage` are `memo`ized (settled rows ignore the per-render `order` map). On load, `followNew(events)` makes `useEveAgent` follow only helpers opened after load (or all while a turn is running), so a finished group chat no longer replays every helper's stream (~1900 renders). Known limit: a helper task continued later shows no live steps until its reply lands. Measured (dev build): group chat longest blocking task 12.2 s → 0.33 s.
- Preferences persisted in `localStorage` via `useStored(key, initial, ok)`: `k4.model`, `k4.vision`, `k4.mode` (validated; model may be `byok:`-prefixed or in `models`). `effort` is plain state (resets to the model default on model change).
- Store side-effects (chat.tsx:346-391) computed in one pass over `agent.messages`: tool parts named `computer_*`, `browser`, `app` => computer steps; running `profile__*` tools => `setMemoryBusy(true)` (locks Settings > Memory); running computer tools => `setComputerBusy(true)` (dashboard auto-opens the Computer tab); a running `ask_question` after computer use also counts as "using computer" (captcha / sign-in by hand). `setComputerSteps`, `setComputerSession(eveSessionId, chatId)` publish to `lib/chat-ui.ts`.
- `send(text, dead_, picked)` (chat.tsx:404): ignore empty/while resuming; `menu.compose(text)` turns chips back into text; create chat if needed; build message (see upload below); `agent.send(message, {clientContext})`; on failure restores the input (`setInput(t)`), or retries once on a new session when the error is dead-session.
- Steering: messages sent while a turn runs "steer" the current turn (placeholder shows "Steer the assistant..."); Stop button shows only when `running && !input.trim()` and calls `agent.cancel()`.
- `clientContext` sent: `{ model, reasoning: effort ?? null, mode, vision, tz (Intl timeZone), mcp? (names), chats? (chat ids picked with @), reseed? }`. The agent validates it in `onMessage` (`apps/ai-agent/agent/channels/eve.ts`): model via `resolveModel`, effort via `pickEffort`, mode coerced to one of `ask|plan|full` (default `ask`), vision via `findVisionModel`, tz via `validTimezone`, mcp via `pickedMcp`; local time is appended to `clientContext` as `userLocalTime` (not to the instructions) to keep the cached prompt prefix stable.

### 3 Complete user flow
1. Open `/dashboard/chat` (empty state "What should we do?" + two suggestion buttons: "Search the web for this week's top AI news." and "What can you do?"; shown only when idle and empty).
2. Type, optionally pick `@`/`/` items, attach a file, pick model/mode. Enter sends (Shift+Enter newline; ignored during IME composition).
3. First send: `POST /api/chats`; URL silently changes to `/dashboard/chat/<id>` (native `History.prototype.replaceState` so Next's router does not navigate/remount); sidebar list refreshes via `CHATS_CHANGED` event.
4. `PendingAssistant` shows immediately (Steps block "Deep diving" + timer) until eve projects the first assistant part.
5. Stream: reasoning, tool rows, narration appear in the Steps block; reply streams via Streamdown (`isAnimating`).
6. Turn done: Steps folds to "Steps N . Ns", Actions row appears under the reply; chat cached to IndexedDB when `status === "idle"`.
7. Reopen later via sidebar -> `SavedChat` (section 6).

### 4 Frontend components
`Chat`, `OlderMessages`, `useStored`, `MessagesSkeleton`, `Empty*` (ui/empty), `InputGroup*` (ui/input-group), `Attachment*` (ui/attachment), `MessageScroller*` (ui/message-scroller, wraps `@shadcn/react/message-scroller`), `ChatStats`, `OpenRequests`, `usePromptMenu`, pickers, `useDictation`. Rainbow "sweep" overlay (chat.tsx:581): when switching to a model whose `flagship` flag is true, `sweep` is bumped and a `span[data-sweep]` animates `sweep` keyframe (disabled under `prefers-reduced-motion` in globals.css:199).

### 5 Backend APIs used
- `POST /api/chats` body `{title: string 1..200}` -> `{id}` (201). Title is the first message truncated to 80 chars; there is no later auto-title or rename.
- `PATCH /api/chats/:id` body `{eveSessionId}` -> `{id}`; 404 if not the user's.
- eve endpoints `/eve/v1/...` (session create/send/stream/resume/cancel/respond) used through `useEveAgent` - protocol is eve's; auth checked by `appSession` in `apps/ai-agent/agent/channels/eve.ts` (bearer JWT via `userFromBearer`, session-owner check `assertSessionOwner`, 60 POSTs/min/user via `overLimit(db(), "agent:<uid>", 60, 60000)` -> `ForbiddenError code rate_limited`).

### 6 Database
`chat` (`packages/shared/src/schema.ts:16`): `id text pk`, `user_id text not null`, `title text not null`, `eve_session_id text unique`, `created_at`, `updated_at ($onUpdate)`, index `chat_userId_idx(user_id)`. `agent_event` (schema.ts:34): pk `(session_id, line, index)`, `user_id`, `type`, `scope jsonb`, `data jsonb`, `created_at` - written by the agent's persist hook, read by `GET /api/chats/:id`. One chat <-> one *current* eve session (`eve_session_id`); older sessions' events are not linked from `chat` after a new session replaces the id (reseed path loads text from the current session's rows only - see unknowns).

### 7 External services
eve agent (self-hosted, `apps/ai-agent`); Neon Auth (JWT); Cloudflare R2 via presigned URL for uploads (section 10); models.dev and logos.composio.dev for remote icons (images only).

### 8 Connections to other features
- Right panel / Computer panel: `lib/chat-ui.ts` `computerBusy`, `computerSteps`, `computerSession`, `chatId` (consumed by `dashboard-shell.tsx`, `computer-panel.tsx`, `right-panel.tsx`).
- Settings > Memory: `memoryBusy` lock. Settings > Model providers: `useOwnModels` (lib/providers.ts). Settings > Skills / Custom connectors / Apps: caches `clearSkills()`, `clearMcp()`, `clearApps()` exported from `prompt-menu.tsx` (callers live in the settings dialog).
- Subagents (#4): `useSubagents(agent)`, `SubagentRow` for `tool.name === "agent"`.
- Routines (other agent): `features/routines/run-chat.tsx` renders `<SavedChat id={chatId}/>` for a routine run; routine runs are excluded from "Recent" (backend `GET /api/chats` filter `not exists user_routine_run`).
- Files (#9): `FileCard` for uploads and `share_file` outputs.

### 9 Technologies
`eve@1.0.0-rc.18`, `hono@4.13.18` (RPC client), `streamdown@^2.7.1`, `zustand@^5.1.0`, `sonner@^2.0.8`, `lucide-react@^1.73.0`, `@shadcn/react@^0.3.1`, `@base-ui/react@^1.9.0`, `next@16.4.6`, `react@19.3.0`, `babel-plugin-react-compiler@1.0.0`, `@neon/auth@^0.8.2`.

### 10 Auth / security
Every eve and backend call carries the Neon Auth JWT (`getToken()`; cached until 60 s before `exp`; 401 from backend -> `forgetToken()` + one retry in `lib/api.ts`; if the token cannot be obtained and not on `/login`, `window.location.assign("/login")`). `proxy.ts` (Neon Auth middleware) redirects signed-out users to `/login`; public routes `/`, `/login`, `/eve` (the agent authenticates itself). `next.config.ts` sets `Content-Security-Policy: frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin` (comment: stops clickjacking approve buttons). Mode (`ask|plan|full`) is enforced agent-side via tools/approval; the client value is only a request.

### 11 Errors, edge cases, limitations
- Offline/failed `POST /api/chats`: input restored, nothing sent.
- Error text (`agent.error.message`) shown as `role="alert"` under the failed turn unless dead session or busy.
- Composer disabled while `resuming`; Send disabled when input empty.
- Answers refused while resuming (see approvals).
- `attach` needs a saved chat (`savedChatId`) or a live `agent.session`; a brand-new chat says "Send a message first" until its row exists.
- Composer chip: capped at `max-w-56` (name truncates); an image shows a thumbnail once uploaded (signed `read` URL), and clicking it opens a full preview `Dialog` (blurred backdrop, click outside or Esc closes).
- Only 1 upload at a time (single `upload` state); only the first file chosen.
- No retry/regenerate/edit-message UI exists (see section 9 of the UI sections for the full list of what exists).
- Chat title never changes after creation.

### 12 Background / async
Stream follow (SSE) managed by eve; `saveSession` retries; 100 ms interval timer in `useElapsed` while running; ConnectApp retry timers (5 x 1s); IndexedDB writes after settle. No jobs/queues in this feature.

---

## 2. Message rendering (parts, steps, reasoning, tools, attachments)

### 1 Purpose
Turn eve's `EveMessage.parts` into a readable turn: collapsible "Steps" trace plus final reply.

### 2 How it works
- `UserMessage` (messages.tsx:57): text from `type==="text"` parts joined; if text matches `ATTACHED = /\n\n\(Attached .+, file id `([^`]+)`\.\)[\s\S]*$/` the suffix is stripped and a compact `FileCard` is shown (key from the regex; name from the file part's `filename` or the key's last path segment; type from `mediaType` or `typeOf(name)` in `@repo/shared/files`). Bubble: `Bubble variant="muted" align="end"`.
- `AssistantMessage` (messages.tsx:89): `splitTurn(message.parts, order)` -> `{steps, reply}`. `running = streaming || steps.some(isRunning)`. Layout: Steps block (when running or has steps) -> reply in `Streamdown` (markdown, animated while streaming; `@source` for streamdown dist in globals.css) -> `FileCard` grid for each `share_file` tool output having `key`(string), `name`(string), `size`(number) -> footer `Actions` (only when not streaming and reply exists).
- `splitTurn` (split-turn.ts): drops `file` parts, `tool` parts with `hidden`, and empty reasoning; assigns each part a step (`stepIndex`, carrying over); orders within a step by real stream start order (`startOrder(events)` uses first `content.delta|content.completed` partId or `call.input|call.requested` callId) only when every part in the step has an order, else by rank reasoning(0) < text(1) < tool/interaction(2). Everything up to the last non-text part = steps (text in steps is "narration"); text after it = reply.
- `Steps` (messages.tsx:239): `Trace` > `TraceCollapsible`. Open state: `manual ?? (running || waiting)` where `manual` is the user's choice from the zustand store (`useManualOpen("steps:<id>")`) and `waiting` = a step has an open interaction. Title "Deep diving" + live clock while running (`useElapsed`, 100 ms; `pendingSince` module variable carries the placeholder's start into the real message), else "Steps" + `count . Ns`. `WorkingLoader` (3x3 pixel grid, keyframe `pixel-on`) vs `AgentLogo` (Sparkles). A `role="status"` sr-only span announces "Working".
- Rows: `ReasoningRow` (Brain icon, "Thinking"/"Thought", `FadeScroll` max-h-48 with bottom mask and auto-follow unless scrolled up); `ToolRow` (icon Globe for `web_search|web_fetch` else Wrench; title `part.label`; gist = `input.query ?? command ?? text ?? url`; running = spinner; failed/rejected = destructive; content: error message, `ToolInput` as JSON in `CodeBlock` (raw `inputText` while the input is still streaming), `ToolDetail`: `web_search` output rendered as a link list from `SearchOutput.results` [`@repo/shared/tools`], everything else JSON/string in a `CodeBlock`); `tool.name === "agent"` -> `SubagentRow` (#4); narration text as italic muted line with MessageSquareText icon.
- `RUNNING` set = `streaming|requested|approval|running|blocked` (exported, also used by chat.tsx).
- `Actions` (messages.tsx:466): Copy (clipboard, 2 s check), Read aloud (`speechSynthesis.speaking ? stopSpeaking() : speak(text)`), Good/Bad response toggles.

### 3 User flow
Send -> see pending Steps (timer) -> expand Steps to see tool inputs/outputs live -> reply streams below -> folded Steps summary stays; user can reopen any row (state kept in zustand by id, survives remount / chat reopen within page load).

### 4 Components
`Message`, `MessageContent`, `MessageFooter` (ui/message), `Bubble`, `BubbleContent` (ui/bubble), `Trace*` (ui/trace), `CodeBlock`, `CodeBlockContent` (ui/code-block), `Tooltip` (ui/tooltip), `Button`, `Streamdown`.

### 5 Backend
None directly. Tool names (`share_file`, `web_search`, `connect_app`, `ask_question`, `agent`, `profile__*`, `computer_*`, `browser`, `app`) are the contract with `apps/ai-agent`.

### 6 Database
None (events come from eve store / cached / replayed `agent_event`).

### 7 External
`streamdown` (markdown + code highlighting inside replies), eve event model.

### 8 Connections
Files (#9) `FileCard`; subagents (#4); open-requests (section 4); computer panel (via tool names).

### 9 Tech
`streamdown@^2.7.1`, Base UI `Collapsible`, Tailwind `shimmer` utility (see section 15).

### 10 Security
Reply markdown rendered by Streamdown (not raw HTML here); web-search result links use `target="_blank" rel="noreferrer"`. Remote `href`s come from tool output (agent-controlled) - no URL sanitisation observed in this file.

### 11 Edge cases
- **Feedback buttons are local only**: `vote` is `useState` inside `Actions`; nothing is sent anywhere or persisted (verified; no fetch).
- No regenerate / retry / edit-and-resend / delete-message / branch actions exist in messages.tsx or chat.tsx.
- Attachment markers depend on the exact text format produced by chat.tsx; messages sent through other clients show the raw suffix.
- Files only display if `share_file` output has all three typed fields.

### 12 Background
`useElapsed` 100 ms interval while running.

---

## 3. Approvals, questions, sign-ins, connect-app (open requests)

### 1 Purpose
Human-in-the-loop UI: show what the agent is waiting on above the composer and send the answer back to eve.

### 2 How it works
`OpenRequests` (open-requests.tsx:35) renders `openInteractions(view)` (eve selector). Dispatch per interaction `i`:
1. `i.call?.name === "connect_app"` -> `ConnectApp`.
2. `i.request.kind === "approval"` with `options.length` -> `Approval`: one-click card "Allow this action?" with the action derived from `title ?? prompt` minus leading "Approve " and trailing "?"; option buttons sorted so "yes-like" labels (`/^(approve|allow|yes)/i`) come last/primary; collapsible "Details" with the call's JSON input (hidden when `{}`); clicking disables all buttons, shows spinner on the clicked one, calls `onAnswer([{interactionId, optionId}])`, re-enables if the promise rejects.
3. `kind === "sign-in"` -> `SignIn`: instructions/prompt text and a "Sign in" link (`signIn.url`, new tab, `noopener noreferrer`); eve resumes itself on callback (no answer sent).
4. Else -> `Question`: a `Questionnaire` (ui/questionnaire, wraps `@shadcn/react/questionnaire`) with radio choices from `options` (label + description) and a free-text `QuestionnaireInput` when `allowFreeform || options.length === 0`; shows the call input in a `CodeBlock`; submit sends `{interactionId, optionId}` if the value matches an option id else `{interactionId, text}`; "Sending..." state until settled.
`ConnectApp`: reads `call.input.app` (slug), `GET /api/me/apps/:slug` -> `{name, logo, connected}`. If connected it auto-answers `optionId: "connected"` (retries up to 5x at 1 s, because eve refuses answers while resuming) and renders nothing; if not, shows "Connect {name} so the assistant can continue." with Connect (`POST /api/me/apps/:slug/connect {returnTo: location.pathname}` -> redirect `window.location.href = url` to the provider page) and Cancel (`optionId: "cancel"`). A `useRef` guard ensures one answer per request.
In `chat.tsx` the `onAnswer` is `agent.respond(answers)`; errors other than the "resuming" message produce toast "Could not send your answer. Try again." and rethrow so the card re-enables. `OpenRequests` is not rendered while `resuming`.

### 3 User flow
Agent calls a tool needing approval (mode `ask`) / `ask_question` / `connect_app` -> card appears above the prompt bar and the Steps block opens (`waiting`) -> user clicks/answers -> `agent.respond` -> eve settles the interaction on the stream -> card disappears and the turn continues.

### 4 Components
`Approval`, `Question`, `SignIn`, `ConnectApp`, `Questionnaire*`, `CodeBlock*`, `Button`, `ShieldCheckIcon`.

### 5 Backend
`GET /api/me/apps/:slug`, `POST /api/me/apps/:slug/connect` (in `apps/backend/src/me.ts`; handler internals not read for this doc - Composio-backed per code comments). eve respond endpoint via `agent.respond`.

### 6 DB
None here.

### 7 External
Composio (app connections; logos at `logos.composio.dev`), eve.

### 8 Connections
Computer panel: a running `ask_question` after computer use opens the panel (chat.tsx). Subagents: helper requests are relayed to the parent and answered here (subagents.tsx comment).

### 9 Tech
`@shadcn/react@^0.3.1` questionnaire primitive; `eve/events` `openInteractions`.

### 10 Security
Approval card exposes the exact tool input for inspection; clickjacking prevented by CSP `frame-ancestors 'none'`. Authorization of the answer is enforced by eve/agent (session owner check).

### 11 Edge cases
Duplicate answers prevented (`sending`, `answered` ref); "resuming" refusals retried only by ConnectApp; no timeout/expiry UI; `Approval` shows only options eve provides.

### 12 Background
ConnectApp 1 s retry timers.

---

## 4. Composer: attachments

### 1 Purpose
Attach one file to the next message.
### 2 How
`attach(file)` (chat.tsx:270): requires `chatIdRef`; `POST /api/files/upload {chatId, name, type, size}` -> `{key, name, put, read}` (backend signs a 60 s presigned R2 PUT for that exact size/type, per code comment); browser `PUT`s the file to `put` with `content-type`; state `upload = {name,type,key,read,state}` (`uploading|done|error`). On send, with `upload.state === "done"`:
- `inline = !textOnly && !(pdf && current.pdf === false)`.
- inline: message parts `[ {text: "<t>\n\n(Attached <name>, file id `<key>`.)"}, {type:"file", data: read (URL), mediaType, filename} ]`.
- not inline (text-only model or PDF-unsupported own model): plain text with the same "(Attached ...)" suffix; agent uses `view_file` (vision model picked in `VisionPicker`).
- after a successful send `setUpload(undefined)`.
### 3 Flow
`+` menu or `/`-less "Add photos & files" row (or `@` menu "Tools") -> OS picker -> chip shows "uploading" shimmer -> done -> send -> bubble shows FileCard.
### 4 Components
hidden `<input type=file>`, `Attachment*` (ui/attachment, states idle/uploading/processing/error/done), `FileCard` (#9).
### 5 Backend
`POST /api/files/upload` (`apps/backend/src/files.ts` - not read in detail here; owned by #9).
### 6 DB
none in this feature (R2 key prefix from `chatPrefix(userId, chatId)` in `@repo/shared/files`; deleted with chat in `DELETE /api/chats/:id`).
### 7 External: Cloudflare R2 (S3-compatible presigned URLs).
### 8 Connections: files feature (#9), agent's `view_file`, computer file copy (the key lets the agent copy to its computer per comment).
### 9 Tech: fetch PUT, presigned URL.
### 10 Security: size/type are bound into the signed URL (comment); backend auth by bearer.
### 11 Limits/edge: upload error shows "Upload failed" (no retry button; remove with X); `accept` attribute not set (any file); upload button disabled during upload; HEIC conversion (`heic-to` dep) is not used in these files.
### 12 Async: browser-to-R2 upload.

---

## 5. Prompt menu: `@` and `/` commands, chips

### 1 Purpose
Quick insertion of tools, apps, MCP servers, modes, media commands and user skills into a message.

### 2 How it works
`usePromptMenu` watches the draft with `tokenOf(draft)`: regex `/(^|\s)([@/])([\w-]*)$/` - an `@word` or `/word` at the end of the draft, preceded by start/whitespace (a newline counts, so commands work on any line). `plus` (the + button) forces the `@` menu with its own search box. Picked apps and MCP servers become **chips** (keys start with `@`); `compose(text)` returns the chips' text, then the typed text (e.g. `@Gmail ...`). `pickedMcp()` returns names from chips whose key starts `@mcp:`; sent in `clientContext.mcp`. Chips cleared after send.

**Other chats' agents (`@` > Chats).** The `@` menu lists up to 5 of the user's other chats (matching the typed word; the open chat is left out) from the sidebar's IndexedDB list (`getCachedList`), so opening it makes no request. Picking one adds a chip (`@chat:<id>`, text `@<title> `); `menu.pickedChats()` sends the ids as `clientContext.chats`, and a resend on a dead session keeps them. The agent hands the task to a helper playing that chat's agent and answers with its reply (agent-core doc, `instructions/ask-chat.ts`). The other chat isn't changed. Full write-up: [chat-agent-mentions.md](./chat-agent-mentions.md).

**`/` commands stay in the text** where they are typed, like skills, so several mix in one message, on one line or many: `/search latest ai news /image a banner`. `write(name)` replaces the typed `/word` with the command. The `COMMANDS` table (prompt-menu.tsx) lists each one; `commandsIn(text)` returns the known commands in a text (regex `(?:^|\s)(\/[\w-]+)(?=\s|$)`). The agent reads what each command means from the "Commands" section of `agent/instructions.md`; each applies to the text after it, up to the next command.

**`@` menu rows** (filtered by query): Tools: "Add photos & files" (opens file picker; desc "Send a message first" when no session), "Web search" (writes `/search ` into the draft); "Your servers" (user's MCP servers, `GET /api/me/mcp` -> `{servers:[{name,host,auth,connected}]}`; chip text `@<name> `); "Apps": with no query -> connected apps (`GET /api/me/apps/all` -> `{connected, apps, cursor}`) then the 10 hard-coded COMMON apps (Gmail, Google Calendar, Drive, Sheets, Docs, Slack, Notion, GitHub, Linear, Outlook); with a query -> backend search, 200 ms debounce, paged by cursor (20/page), infinite scroll (`onEnd` when within 3 rows / 80 px of end). Unconnected apps show a "Connect" link (`POST /api/me/apps/:slug/connect {returnTo}` -> redirect). Search box placeholder "Search 1,800+ apps". Footer "Connected apps first. Search to find any other app".

**`/` menu rows** (filtered with `startsWith(query)` on the name after the slash):
| Command | Section | Effect |
|---|---|---|
| `/ask` | Modes | `setMode("ask")` - "Ask before changing anything" |
| `/plan` | Modes | `setMode("plan")` - "Only plan, web reading only" |
| `/full` | Modes | `setMode("full")` - "Act without asking" |
| `/search` | Commands | written into the text; agent searches the web |
| `/image` | Commands | agent makes an image (`media`) |
| `/video` | Commands | agent makes a short video ("paid") |
| `/music` | Commands | agent makes a song or clip |
| `/speech` | Commands | agent reads text aloud as audio |
| `/translate` | Commands | translate the text (to the language named, else English) |
| `/explain` | Commands | explain the text simply |
| `/rewrite` | Commands | polish the text, return only the new text |
| `/summarize` | Actions (solo) | alone: summarize the whole chat; with text: summarize that text or the chat as it asks |
| `/compact` | Actions (solo) | sends no message: `agent.compact()` (eve `POST /eve/v1/session/:id/compact`) summarizes the history and frees context; toast "Compacting this chat to free its context." |
| `/clear` | Actions (solo) | no confirm dialog: `POST /api/chats/:id/clear` deletes the history, files and session (the chat, its name, instructions and memory stay), drops the IndexedDB copy, starts a new session; see [admin-chat-agents-memory.md](./admin-chat-agents-memory.md) |
| `/<skill-name>` | Skills | `GET /api/me/skills` -> `{skills:[{name,description}]}`; selecting writes `/<name> ` into the draft text (not a chip); the agent loads the skill it names (comment cites `agent/instructions/skills.ts`) |
**One send at a time** (`send` in `chat.tsx`): a ref lock drops any submit while the previous message or command request is in flight; the send button shows a spinner and the line under the prompt shows "Sending…", "Clearing this chat…" or "Compacting this chat…" (`aria-live`). The `@` app search waits 200 ms after typing; backend and agent routes have their own rate limits.

Commands mix freely. A **solo** command (`/summarize`, `/compact`, `/clear`) takes the whole message: once any command is in the draft the solo ones are hidden, and once a solo one is in the draft the `/` menu shows nothing. App chips accumulate and de-duplicate by key. Modes act immediately (not text). Plan mode hides the media tools, so `/image`, `/video`, `/music`, `/speech` are refused there by design. `/compact` with no session (or a dead one) only shows "Nothing to compact yet."; eve queues it until a running turn ends.

**Sent messages:** `UserMessage` (messages.tsx) shows each `/word` token with the chip highlight (`withCommands`, a `<mark>` per token) and keeps line breaks (`whitespace-pre-wrap`).

**Keys** (handled in `onKeyDown`, called first by the textarea): Backspace on empty draft removes last chip; when a menu is open: Esc closes (until the next typing), ArrowUp/Down cycle (wrap), Enter (no Shift) or Tab selects the row under the mouse if the mouse moved last, else the keyboard row. `onMouseDown` preventDefault keeps textarea focus.

**Highlight (performance):** `MenuList` owns the keyboard row (`active` state); the bar's keys reach it through the `nav` ref, so arrow keys re-render only the menu, not `Chat`. Hover uses no React state: `onPointerMove` (not mouseenter: arrow keys scroll rows under a still pointer) stores the row in a ref, marks the list `data-input="mouse"`, and `glideTo(row)` writes `transform: translateY(offsetTop)` and `height` straight onto the one highlight `<span>`. A CSS transition (`transform`/`height` 220 ms, `opacity` 150 ms, `cubic-bezier(0.23,1,0.32,1)`) does the glide on the GPU. Pointer leave returns it to the keyboard row. Measured: ~0.3 ms script per hover (was ~111 ms when `active` lived in `Chat` and every hover re-rendered the chat and pickers). CSS anchor positioning was tried and dropped: Chrome 157 did not re-place the highlight when `anchor-name` moved rows via `aria-selected`.

Caches (module level, per page load): `pages` Map (apps pages; `clearApps()`), `skillList` (`clearSkills()`), `mcpList` (`clearMcp()`); `getApps(query, refresh)` with `refresh=true` clears and adds `refresh=1`.

### 3 Flow
Type `@` or click `+` -> menu above the bar -> arrow/Enter or click -> chip appears in bar -> type remainder -> send -> agent receives composed text (+ `mcp` names in clientContext). Type `/` -> pick a command -> it is written into the text -> keep typing (more commands, Shift+Enter for new lines) -> send.

### 4 Components
`MenuList`, chip list `<ul aria-label="Added to this message">` with remove buttons, `role=listbox/option` rows, `data-slot="prompt-menu-item"` (avoids the global dim-on-hover for bare buttons in globals.css).

### 5 Backend
`GET /api/me/apps/all`, `GET /api/me/apps/:slug`, `POST /api/me/apps/:slug/connect`, `GET /api/me/skills`, `GET /api/me/mcp` (files `apps/backend/src/me.ts`, `skills.ts`, `mcp.ts`; not read in detail).

### 6 DB: user skills / MCP server records live in backend tables (not traced here).
### 7 External: Composio app catalog and logos (`logos.composio.dev/api/<slug>`).
### 8 Connections: Settings (Apps, Skills, Custom connectors) invalidate the caches; agent `instructions/skills.ts`, `instructions/mcp.ts`; mode picker state shared via `setMode`.
### 9 Tech: React hooks only; Lucide icons.
### 10 Security: the server validates `mcp` names are the user's (agent-side `pickedMcp` + `instructions/mcp.ts` per comments); the menu only reads the user's own data via bearer-authenticated RPC.
### 11 Edge cases
- Hints vs reality: placeholder says "@ for files and apps, / for commands". `@` "files" actually means the attach row; there is no workspace-file mention.
- No `/new`, `/help`, `/retry` (Ctrl K already starts a new chat). `/clear` exists since 2026-12-01.
- Any `/word` between spaces is highlighted in a sent message, even one that is not a command.
- Chips picked before `/compact` stay for the next message.
- Fetch failures fall back to empty lists (`.catch(() => [])`); search failure just stops the spinner.
- `done()` strips the typed `@word`/`/word` token from the draft when a row is chosen.
- In the `@` search box typed spaces are replaced with `-` in the draft.
### 12 Async: debounce timer 200 ms; paged fetches.

---

## 6. Model, reasoning-effort, mode and vision pickers

### 1 Purpose
Choose which model answers, reasoning level, permission mode, and the image-reading model for text-only models.
### 2 How
- `ModelPicker` (pickers.tsx:99): `Popover` listing `models` (from `@repo/shared/models`, built-in, "via" = gateway, e.g. OpenRouter) plus `useOwnModels()` (BYOK ids prefixed `byok:`; tab `byok:<via>`, with a key icon). Tabs per gateway, search box (Enter picks first match), models grouped by lab (`provider`), each row: provider logo (`https://models.dev/logos/<slug>.svg`, `logoSlug` map for odd names, hidden on error), name, flagship sparkle, context window (`1M`/`128K`). Footer: description, "Text only" when `vision === false`, and a `ToggleGroup` of reasoning levels (`none Off, minimal, low, medium, high, xhigh "Extra high"`; default marked with a dot). Choosing a model resets effort to its default (`onModel` in chat.tsx sets `effort` undefined) and closes unless the model has efforts (stays open for level pick); picking a level closes. Trigger shows logo, name (truncated), effort name (hidden on small screens). `ModelPicker` and `ImagePicker` filter their lists only while open (`shown = !open ? [] : …`): `Chat` re-renders on every stream event, and filtering the closed image list cost about 6 ms each time.
- `ModePicker`: dropdown radio: Ask / Plan / Full (icons MessageCircleQuestion / ListChecks / Zap); persisted `k4.mode`; default `ask` (`defaultMode`). Semantics from the `/` menu descriptions: ask = ask before changing anything, plan = only plan with web reading only, full = act without asking. Enforcement is agent-side.
- `VisionPicker`: shown only when `current.vision === false`; dropdown of `visionModels` (first default is `nvidia/nemotron-3.5-super-vl:free`; others include `google/gemma-4-31b-it:free`, `openai/gpt-6-luna`); persisted `k4.vision`.
- `defaultModelId = models[0].id`; `ChatStats` uses `current.contextWindow`.
### 3 Flow: click trigger -> choose -> value stored in `localStorage` (`k4.model`) and sent with every message.
### 4 Components: `Popover`, `Tabs`, `ToggleGroup`, `DropdownMenu*`, `Glide`, `InputGroupButton`.
### 5 Backend: `GET /api/me/providers` -> `{providers, models}` (via `lib/providers.ts`, cached per page load, `changeProviders()` dispatches `k4:providers-changed`).
### 6 DB: user provider keys in backend tables (not traced).
### 7 External: model gateways (OpenRouter and 50 providers per git log "50 model provider added"), models.dev logos.
### 8 Connections: Settings > Model providers; agent `resolveModel` / `pickEffort` / `findVisionModel`; sweep animation.
### 9 Tech: Base UI popover/tabs/toggle-group.
### 10 Security: key presence is checked on the agent (comment in chat.tsx: a `byok:` model not in the catalog falls back to the free model); secrets never returned to the browser (`providers.ts` comment).
### 11 Edge: stored model no longer valid -> default; `ok()` accepts any `byok:` id even if key removed.
### 12 Async: none.

---

## 7. Stop / steer / retry / regenerate / feedback

Verified status (what is implemented):
- **Stop**: yes. Square button visible while `running && !input.trim()` -> `agent.cancel()`. (When there is typed text the same slot is Send, which steers.)
- **Steer**: yes, by sending while a turn runs.
- **Retry on failure**: no dedicated button. A failed send restores the text in the box (user presses Enter again); dead sessions auto-retry once on a new session.
- **Regenerate / edit prior message / delete message**: not implemented.
- **Feedback thumbs**: UI only; state is local to the component and discarded.
- **Copy** and **Read aloud**: implemented.
- **Rename chat**: not implemented anywhere in the sidebar (only delete). Backend has no rename route (`chats.ts` routes: GET /, POST /, GET /:id, PATCH /:id [eveSessionId only], DELETE /:id).

---

## 8. Voice: dictation (STT) and read-aloud (TTS)

### 1 Purpose
Speak into the prompt bar; hear replies.
### 2 How
**Dictation** `useDictation(onText)` (voice.ts:34): `supported` set after mount if `MediaRecorder` and `navigator.mediaDevices` exist. First toggle -> `getUserMedia({audio:true})` (denied -> toast "Allow the microphone to use voice typing.") -> `MediaRecorder` with first supported of `audio/webm`, `audio/ogg`, `audio/mp4` -> state `recording`. Second toggle -> `stop()` -> `onstop`: stop tracks, state `working`, `POST {API_URL}/api/transcribe` with `authorization: Bearer <token>`, `content-type` = recorder mime (codec suffix removed), body = Blob of chunks. Response `{text}` appended to the draft (`setInput(v => v.trim() ? v.trimEnd()+" "+text : text)`), then user edits and sends; errors toast `data.error ?? "Voice typing failed."`. Unmount stops mic tracks. Button UI: Mic icon; recording = default variant with 3-bar equalizer (`eq-bounce`), working = spinner; placeholder "Listening...". **No keyboard shortcut** for the mic.
**Backend** `apps/backend/src/transcribe.ts`: Hono route `/api/transcribe` (`requireUser`), `bodyLimit` 1 MB (`MAX_AUDIO_BYTES`; 413 "The recording is too long."), in-memory limits `stt:<uid>` 1 per 2 s and `stt:all` 60 per 60 s (429), allowed content types webm/ogg/mp4 else 415, empty body -> `{text:""}`, estimated seconds = `ceil(bytes/4000)`, daily quota 30 min/user via `overLimit(db, "stt-day:<uid>", 1800, DAY_MS, seconds)` (DB-backed, shared across instances; 429 "Today's voice limit is used up."), then `POST https://openrouter.ai/api/v1/audio/transcriptions` with model `openai/whisper-large-v3-turbo`, `input_audio: {data: base64, format}`, timeout 60 s, `Bearer OPENROUTER_API_KEY` (env var name only); failure -> 502 "Transcription failed."; success `{text: trimmed}`. Audio not stored (header comment). `index.ts` exempts this path from the small-body limiter.
**Read aloud** `speak(text)`: strips markdown to plain words (`plain()`: code fences -> " (code) ", links -> text, `#*_`>|~` removed) and uses `speechSynthesis` (browser voice); `stopSpeaking()` cancels; the Actions button toggles.
### 3 Flow: click mic -> speak -> click again -> spinner -> text appears in the bar -> Enter.
### 4 Components: `InputGroupButton` mic in chat.tsx, `Actions` Volume button in messages.tsx.
### 5 Backend: `POST /api/transcribe`.
### 6 DB: rate-limit counters via `@repo/shared/rate-limit` `overLimit` (table not traced here); no audio persisted.
### 7 External: OpenRouter (Whisper large v3 turbo); browser Web Speech Synthesis.
### 8 Connections: prompt bar text state; Settings none.
### 9 Tech: MediaRecorder API, Web Speech Synthesis, Hono `bodyLimit`.
### 10 Security: bearer-auth required; four stacked cost limits; audio not stored.
### 11 Edge: webm/ogg/mp4 only (Safari mp4); seconds are estimated (comment: 4 KB/s opus assumption); long recordings (>1 MB) rejected after recording; no streaming/live transcript; speech language autodetected by Whisper; TTS voice/language are browser defaults, no settings.
### 12 Async: upload + remote transcription (up to 60 s).

---

## 9. Chat history (sidebar), delete, and saved-chat loading

### 1 Purpose
Create named chats with their own instructions, list, open, change and delete them; open them instantly from cache.
### 2 How
- `ChatHistory` (chat-history.tsx): on mount shows `getCachedList()` (IndexedDB key `__list`) immediately, then `GET /api/chats` -> `{chats:[{id,title,updatedAt}]}` (newest first; excludes routine-run chats) replaces it; the `CHATS_CHANGED` window event carries the new chat (`{id, title}`) when one was just created, which is prepended without a request; with no detail it reloads the list. List persisted back with `putCachedList` after each change (only `id,title`). Loading state: 5 `SidebarMenuSkeleton`. Active chat highlighted by `pathname === /dashboard/chat/<id>`. Collapsed sidebar shows one message icon per chat with title tooltip.
- **New chat** (`features/agents/new-agent.tsx`): the sidebar button and Ctrl/Cmd K (window keydown listener) open a popup: Name (required, max 200) and Instructions (optional, max 4000), Cancel / Create. Create: `POST /api/chats {title, instructions?}` -> `notifyChatsChanged({id, title})` (the list prepends it, no reload) -> `router.push("/dashboard/chat/<id>")`. A chat started by just typing still gets its title from the first message (80 chars). The form remounts on each open (`key={opens}`, counted by both openers), so a second New chat starts empty even though the dialog stays mounted. The edit popup's title truncates (`min-w-0` on the header and title, `pr-8` for the close button) and shows the full title on hover.
- **Edit action** (`features/agents/edit-agent.tsx`): the hover-revealed pen button (`SidebarMenuAction showOnHover`, aria "Edit <title>") opens a popup with **Change** and **Delete** (icon + text). Change loads the row with `GET /api/chats/:id?after=2147483647` (int4 max of `agent_event.line`: the chat row, no events; a bigger number makes Postgres fail), shows the same form, Save sends `PATCH /api/chats/:id {title, instructions}` and renames the row in the list. New instructions apply from the next message.
- Delete (from the edit popup), no extra confirmation; sets a `deleting` set (title shimmer + spinner), `DELETE /api/chats/:id`; on OK `dropCachedChat`, `forgetChatCheck`, removes from list, and if currently open `router.push("/dashboard/chat")`. On failure nothing changes (no toast).
- Backend `DELETE /api/chats/:id` (chats.ts): selects the row (user-scoped, 404 otherwise); ends eve session (`POST {eveUrl}/eve/v1/session/<id>/end {reason:"Deleted by user"}` with the caller's own Authorization; 10 s timeout; 404/409/410 tolerated; failures logged and ignored); deletes R2 prefix `chatPrefix(userId, chatId)` (`deletePrefix`, failures logged); collects `sessionTree(db, userId, eveSessionId)` (chat's agent + helper sessions); transaction deletes `agent_event` rows for those sessions (user-scoped) and the `chat` row; then fire-and-forget `removeChatUsers` (Linux users of the agent computer if on).
- `GET /api/chats/:id?after=<line>` returns `{chat, events}`; events are the saved `agent_event` rows with `line > after` (user-scoped `userId` filter so another user's session id set via PATCH can't leak), rebuilt into eve `SessionStreamEvent` shape with `meta.position`, `at`, and `endOfLine:false` for all but the last event of a line; if any row lacks `scope` (legacy) the events array is empty. Bad uuid / not found -> 404 `{error:"Not found"}`.
- **Search box** in the sidebar header is a static input (comment `ponytail: static for now; filter the cached chat list when search ships`): typing does nothing. The collapsed "Search" icon just expands the sidebar and focuses it.
- **Groups** (`NavGroups`) is hard-coded sample data ("Launch day", "Video making", "Marketing", "Docs"); the "New group" plus does nothing; items are plain buttons; `Kbd` hints "Ctrl 1..4" are not wired (comment: static placeholder until groups table + `chat.groupId` ship).
### 3 Flow
Click a chat -> `/dashboard/chat/<id>` -> `SavedChat` (section 10). Delete -> spinner -> row disappears.
### 4 Components: `AppSidebar`, `ChatHistory`, `NewAgentButton`, `EditAgentAction`, `AgentForm` (`Dialog`, `Field`, `Input`, `Textarea`), `SidebarMenu*`, `SidebarMenuSkeleton`, `Glide` highlights (`MENU_ITEMS` selector), `Kbd`.
### 5 Backend: `POST /api/chats {title, instructions?}`, `GET /api/chats`, `GET /api/chats/:id`, `PATCH /api/chats/:id` (any of `eveSessionId`, `title`, `instructions`; at least one), `DELETE /api/chats/:id`, plus eve `session/:id/end`.
### 6 DB: `chat`, `agent_event` (+ `user_routine_run` join filter on list).
### 7 External: eve agent (end session), R2 (delete objects).
### 8 Connections: routines (excluded from Recent; routine runs open through `SavedChat` too), files, agent computer users, chat cache.
### 9 Tech: Hono RPC (typed), drizzle-orm, Next `Link`/`usePathname`.
### 10 Security: all queries filter by `userId`; uuid validation; delete runs the eve end call as the user.
### 11 Edge: deleting is optimistic only after server OK; no undo; title = first message (80 chars); `updatedAt` only changes on chat row updates (session id patch), so ordering is by last row update, not last message (verified via `$onUpdate` only on row updates; no other writer seen in this scope).
### 12 Async: delete is multi-step server side; `removeChatUsers` is not awaited.

---

## 10. Chat cache (IndexedDB) and `SavedChat`

### 1 Purpose
Show a reopened chat at once and read nothing from Neon unless it changed.
### 2 How
`lib/chat-cache.ts`: DB `k4-chats` v1, one object store `chats`. Keys: `<chatId>` -> `{session: ClientSessionState, events: SessionStreamEvent[]}`; `__owner` -> user id; `__list` -> sidebar list. Everything fails soft (`run()` swallows errors and awaits `claimed`). `claimChatCache(userId)` (called from `ChatCacheOwner`) wipes the store if the stored owner differs, then writes owner; later calls wait for it so another user's chats are never read. `NavUser.logOut` calls `clearChatCache()`. `recorded(events)` filters out `content.delta`, `call.input`, `call.progress` before caching (eve rebuilds from completed events). `lastLine(events)` = max `meta.position.line`.
`checkChat(id, after?)` memoises the backend `GET /api/chats/:id` per `id:after` for 5 minutes (`RECHECK_MS`), deduped across callers; failures un-cached; `forgetChatCheck(id)`, `clearChatChecks()`. Comment: a chat changed on another device shows new turns up to 5 minutes late.
`SavedChat` (saved-chat.tsx): load cached chat -> `setSaved` immediately -> `checkChat(id, lastLine)`. 404 -> clear checks, drop cache, `router.replace("/dashboard/chat?notfound=1")` (then `ChatNotFoundToast` toasts "Chat not found" and strips the param). Same session (or no saved session id) -> append `body.events` when any. Different session -> read all events (`checkChat(id)` without `after`) and render fresh. No cache -> `ChatSkeleton` until loaded. Failure with nothing to show -> throws (Next error boundary / `global-error.tsx`). `<Chat key={sessionId:eventsLength}>` remounts when saved data grows.
Writing: in `Chat`, when `agent.status === "idle"` and a session exists -> `putCachedChat(id, {session, events: recorded(agent.events)})`.
### 3 Flow: open chat -> instant render from IDB -> background check (<=1 per 5 min) -> optional update -> if a turn is active the chat resumes streaming.
### 4 Components: `SavedChat`, `ChatCacheOwner`, `ChatNotFoundToast`, `ChatSkeleton`/`MessagesSkeleton`.
### 5 Backend: `GET /api/chats/:id?after=` (described above).
### 6 DB: browser IndexedDB `k4-chats/chats`; server `chat`, `agent_event`.
### 7 External: none.
### 8 Connections: history, sign-out, routines run view, eve `initialSession/initialEvents`.
### 9 Tech: IndexedDB API; eve client types.
### 10 Security: owner-keyed wipe on user change/sign-out; server enforces ownership (404 for others).
### 11 Edge: private mode/quota -> no cache but works; cache can be stale up to 5 min on other-device changes; deltas absent from cache (replayed via completed events); `Chat` is keyed so a `sessionId` change remounts.
### 12 Async: IDB reads/writes, memoised network check.

---

## 11. Chat stats line

`ChatStats` (chat-stats.tsx): reads eve selectors `runs(view)`, `usage(view).total`, `turns(view)`; renders (in a fixed 20 px slot so layout never jumps): turns count, steps (model runs) count, tokens/sec of the last run (output tokens / duration, only if > 0), total tokens (compact format, input+output), "% cached" (cacheReadTokens/inputTokens, only if input > 0), and a ring + "% context" = last run input tokens / model `contextWindow`. Hidden until at least one run. Uses the *selected* model's window (may differ from the model that actually ran the last turn).

---

## 12. App shell: dashboard layout, sidebar, right panel host, mobile

### 1 Purpose
Authenticated frame around the chat.
### 2 How
- `app/dashboard/layout.tsx` (server): `getSession()` (`lib/session.ts` -> Neon Auth `auth.getSession()`); renders providers and children only wrapped by `session &&` guards (`proxy.ts` already redirects signed-out users). No `<Suspense>` deliberately (Next.js #94750 comment). `next.config.ts` redirects `/dashboard` -> `/dashboard/chat` (non-permanent); `reactCompiler: true`; no cacheComponents (comment cites hydration bug on ~1 in 8 loads).
- `SidebarProvider` (`ui/sidebar.tsx`): state in cookie `sidebar_state` (7 days; note the cookie is written but this layout does not read it, so `defaultOpen` stays `true` on load - verified by reading layout.tsx; no `cookies()` read), widths 16rem/18rem(mobile)/3rem(icon), collapsible `icon` mode; **Ctrl/Cmd+B toggles** the sidebar (implemented: sidebar.tsx:97-108); on mobile the sidebar is a Sheet (`openMobile`).
- `AppSidebar` content: logo link, "New chat" link to `/dashboard/chat` (shows `Kbd` "Ctrl K" - **not implemented**: no handler found for Ctrl+K), search input (non-functional; `Kbd` "/" hint - **not implemented**), `NavGroups`, `RoutinesGroup`, `ChatHistory`, footer `NavUser` (account/settings dialog, log out -> `clearChatCache`, `authClient.signOut`, `forgetToken`, push `/login`).
- `DashboardShell` (dashboard-shell.tsx): `ResizablePanelGroup` (react-resizable-panels v4): main panel min 40%; right panel collapsible, default 0%, min 30%, max 60%, always mounted but renders `<RightPanel/>` only while open (so the chat page and its eve stream never remount). Header (h-16, h-12 when sidebar collapsed to icon) has `SidebarTrigger` and a panel toggle button. Auto-open rules: `computerBusy` -> opens tab "computer" and resizes to 40% if collapsed (desktop); `viewFile` (file opened) -> shows panel (desktop: resize 40%; mobile: open sheet). Mobile (`useIsMobile`, <768px): panel is collapsed on narrow widths and presented as a full-width right `Sheet`; drag handle hidden when closed or on mobile.
- Chat layout: container `h-[calc(100dvh-4rem)]` (note: the header is 4rem tall, 3rem when sidebar is icon-collapsed so a gap/overflow of 1rem may occur in that state - arithmetic from code, not visually verified), `px-3 sm:px-6`, children `max-w-4xl` centered; the message list wrapper is full width so side space scrolls the chat; suggestions row horizontally scrollable on mobile and wrapping from `sm`.
### 3 Flow: sign in -> `/dashboard/chat` -> sidebar + chat; resize/collapse panels; sidebar state persists via cookie only for future non-SSR reads (see unknown).
### 4 Components: listed in tree above.
### 5 Backend: `GET /api/auth/*` proxy route `app/api/auth/[...path]/route.ts` (Neon Auth; not read), `getSession()`.
### 6 DB: Neon Auth tables (managed).
### 7 External: Neon Auth (`@neon/auth`).
### 8 Connections: right panel (computer, files, terminal) via `lib/chat-ui.ts`; routines sidebar group.
### 9 Tech: `react-resizable-panels@^4`, `next-themes@^0.4.6` (`attribute=class`, system default, `disableTransitionOnChange`, with a script-props workaround for next-themes#385), Next fonts Inter + JetBrains Mono.
### 10 Auth: middleware + server session; sign-out clears local data.
### 11 Edge: the app only has a dark/light via system/theme class; there is no theme toggle in the files read for this area (not verified in settings dialog).
### 12 Async: none.

### Keyboard shortcuts - implemented vs hint only
| Shortcut | Where | Status |
|---|---|---|
| Enter send / Shift+Enter newline | chat.tsx onKeyDown | Implemented (IME-safe) |
| ArrowUp/Down, Enter/Tab, Esc in `@` `/` menu | prompt-menu.tsx | Implemented |
| Backspace on empty draft removes last chip | prompt-menu.tsx | Implemented |
| Enter in model search picks first match | pickers.tsx:200 | Implemented |
| Ctrl/Cmd+B toggle sidebar | ui/sidebar.tsx | Implemented |
| Esc closes expanded computer view | computer-panel.tsx:59 | Implemented (other area) |
| Ctrl/Cmd+<key> opens a right-panel tool tab (keys from `TOOLS` in right-panel.tsx) | right-panel.tsx:90 | Implemented only while the panel is open (listener mounted with `RightPanel`); mapping not read here |
| "Ctrl K" (New chat Kbd) | app-sidebar.tsx | Hint only |
| "/" (search Kbd) | app-sidebar.tsx | Hint only (the `/` key is not a global focus shortcut) |
| "Ctrl 1..n" per group | nav-groups.tsx | Hint only |
| FileCard Enter to open | file-card.tsx:92 | Implemented (#9) |
| Mic / stop / regenerate shortcuts | - | None |

---

## 13. Theme, tokens and custom CSS (globals.css)

- File `app/globals.css`: imports `tailwindcss`, `tw-animate-css`, `shadcn/tailwind.css`; `@source` for streamdown; `@custom-variant dark (&:is(.dark *))`.
- Tokens in `:root` and `.dark`: oklch `--card --popover --primary (red, oklch(0.505 0.213 27.518)) --secondary --muted --accent --destructive --border --input --ring --chart-1..5 --sidebar-*`, `--radius: 0.45rem`, custom elevation shadows (`--shadow-2xs`..`--shadow-2xl`), `--tracking-normal: -0.02em`. `@theme inline` maps them to Tailwind colors, fonts (`--font-sans` Inter, `--font-mono` JetBrains Mono, `--font-serif` Georgia, `--font-heading`), radii (2xl/3xl/4xl capped at xl), shadows and tracking scale.
- Keyframes defined here: `pop-in` (menus/chips/attachment), `eq-bounce` (mic equalizer), `sweep` (model switch rainbow), `pixel-on` (working loader). Reduced-motion hides `[data-sweep]`.
- Glide rule: `[data-glide] ...:hover/:focus-visible { background-color: transparent }` (unlayered so it beats item hover utilities) - pairs with `ui/glide.tsx`.
- `@layer base`: border/outline defaults, body bg/text + tracking; `:where(button,[role=button],[role=menuitem],[role=tab],summary,label[for])` pointer cursor; disabled -> `not-allowed`; `:where(button:not([data-slot])):hover { opacity: .75 }` (explains `data-slot="prompt-menu-item"` on menu rows).
- **Where custom utilities come from** (not defined in globals.css): `shimmer`, `shimmer-once/reverse/none/color-*/duration-*/spread-*/angle-*`, `scroll-fade*`, `no-scrollbar` are `@utility` definitions in `node_modules/shadcn/dist/tailwind.css` (imported via `shadcn/tailwind.css`). `scrollbar-thin`, `scrollbar-none`, `scrollbar-gutter-stable`, `scrollbar-thumb-*`, `scrollbar-track-*` are used in components; a match for `scrollbar-thin` exists inside `node_modules/tailwindcss/dist/lib.js`, so they appear to be built into Tailwind 4.3.3 (only a string match was checked, not the utility definitions). The `cn-*` classes (`cn-toast` in `ui/sonner.tsx`, `cn-font-heading` in `ui/dialog.tsx`) are marker classes with no definition in the files read (no CSS match found in `src` or in shadcn's tailwind.css) - effectively no-ops; likely shadcn style-system hooks (unverified).
- Tailwind CSS pipeline: `next.config.ts` `turbopack.rules["*.css"]` uses `@tailwindcss/turbopack@4.3.3`.

---

## 14. Mobile responsiveness (as implemented)
- `hooks/use-mobile.ts`: breakpoint 768 px; initial `undefined` -> `false` during SSR then updated.
- Sidebar becomes an off-canvas Sheet on mobile (`ui/sidebar.tsx` with `useIsMobile`).
- Right panel becomes a full-width Sheet (`dashboard-shell.tsx`).
- Chat: `px-3` -> `sm:px-6`; suggestion chips scroll horizontally; textarea `text-base md:text-sm` (prevents iOS zoom); picker triggers hide effort/mode/vision names below `sm`; model popover width `min(22rem, 100vw-1.5rem)`; list heights `min(..., 45vh)`; `h-[calc(100dvh-4rem)]` uses dynamic viewport units; Code block actions are always visible on coarse pointers (`pointer-coarse:opacity-100`).
- Not verified visually (no browser run).

---

## 15. UI primitive inventory (`components/ui/*`)

Stock shadcn (base-vega, Base UI based) - not documented deeply: `avatar, badge, breadcrumb, button, card, collapsible, dialog, dropdown-menu, empty, field, hover-card, input, input-group, item, label, popover, resizable, separator, sheet, sidebar, skeleton, sonner, tabs, textarea, toggle, toggle-group, tooltip`. Imports use `cn` from the `cn` npm package directly in 33 of 37 ui files; `glide.tsx` and `resizable.tsx` import it from `@/lib/utils`, which re-exports the same `cn`.

Usage (by files that import them, from grep):
| Component | Used by |
|---|---|
| attachment | chat.tsx |
| avatar | nav-user, settings-dialog |
| badge | subagents.tsx, settings-dialog, routine-page |
| breadcrumb, hover-card, marker | **unused** (no importers found) |
| bubble | messages.tsx |
| button | many (chat, file-card, open-requests, computer/right panel, dashboard-shell, login, settings, routines, and other ui) |
| card | file-card, login-form, routine-page |
| code-block | messages.tsx, open-requests.tsx |
| collapsible | nav-groups, ui/trace |
| dialog | settings-dialog, routines create-dialog/routine-page |
| dropdown-menu | pickers.tsx, nav-user |
| empty | chat.tsx, right-panel, routine-page |
| field | login-form, routines dialogs |
| glide | app-sidebar, pickers, nav-user, right-panel, settings-dialog |
| input-group | chat.tsx, pickers.tsx |
| item | routine-page |
| kbd | app-sidebar, nav-groups, right-panel |
| message | messages.tsx |
| message-scroller | chat.tsx |
| popover | pickers.tsx (ModelPicker) |
| questionnaire | open-requests.tsx |
| resizable | dashboard-shell |
| sheet | dashboard-shell, ui/sidebar |
| sidebar | dashboard layout, app-sidebar, chat-history, dashboard-shell, nav-groups, nav-user, routines-group |
| skeleton | chat-skeleton, ui/sidebar, routine-page |
| sonner | app/layout.tsx (Toaster; `toast` used across chat code) |
| tabs | pickers (model tabs), right-panel |
| toggle-group / toggle | pickers (effort), routines timing |
| tooltip | messages (Actions), dashboard-shell, ui/sidebar |
| trace | messages.tsx, subagents.tsx |

Custom / AI-elements components (read in full):
- **trace.tsx**: `Trace`, `TraceLine` (`status="running|error|pending"`; running makes the child `trace-title` use the `shimmer` utility; error = destructive), `TraceIcon`, `TraceTitle` (truncate, `motion-reduce:shimmer-none`), `TraceDescription`, `TraceCollapsible` (typed controlled/uncontrolled Base UI Collapsible), `TraceCollapsibleTrigger` (appends a rotating chevron), `TraceCollapsibleContent` (animated height via `--collapsible-panel-height`, inner left-border indent). Backbone of Steps/Reasoning/Tool/Subagent rows.
- **bubble.tsx**: `BubbleGroup`, `Bubble` (cva variants default/secondary/muted/tinted/outline/ghost/destructive; `align start|end`), `BubbleContent` (via Base UI `useRender`, can render as button/a), `BubbleReactions` (positioned emoji pill). Only `Bubble variant="muted" align="end"` + `BubbleContent` used (user messages).
- **message.tsx**: `MessageGroup`, `Message` (`align`), `MessageAvatar`, `MessageContent`, `MessageHeader`, `MessageFooter`. Used: `Message`, `MessageContent`, `MessageFooter`.
- **message-scroller.tsx**: wrappers over `@shadcn/react/message-scroller` (`Provider`, `Root`, `Viewport` [scroll-fade-b, scrollbar-thin, `data-pending-scroll:invisible`], `Content`, `Item` [`content-visibility:auto`, intrinsic size 10rem], `Button` scroll-to-end with `data-active` transitions) plus hooks `useMessageScroller`, `useMessageScrollerScrollable`, `useMessageScrollerVisibility`. Provider prop `autoScroll` used in chat.tsx.
- **code-block.tsx**: `CodeBlock` (variants default/destructive, size default/sm), `CodeBlockHeader/Title/Actions/CopyButton/Content`(wrap option, scroll fades). Used for tool input/output and approval inputs (`CodeBlockContent wrap`).
- **attachment.tsx**: `Attachment` (states idle|uploading|processing|error|done; sizes default/sm/xs; orientation), `AttachmentMedia`, `AttachmentContent`, `AttachmentTitle` (shimmer while uploading/processing), `AttachmentDescription`, `AttachmentActions`, `AttachmentAction`, plus `AttachmentTrigger` and `AttachmentGroup` (horizontal list wrapper, line 184). Used for the composer upload chip.
- **questionnaire.tsx**: `Questionnaire`, `QuestionnaireProgress`, `QuestionnaireItem/Title/Description/Choices/Choice/ChoiceDescription/Input/Actions/Submit` wrapping `@shadcn/react/questionnaire`. Used by `Question` card.
- **glide.tsx**: `Glide({items, className})` - a child span that marks its parent `data-glide`, sets `isolation:isolate`/`position:relative`, listens to `pointerover`/`focusin` (focus-visible only)/`pointerleave`/`focusout` on the parent and animates one highlight to the hovered/focused item matched by `items` selector; stays visible while a submenu (`[data-popup-open]`) is open; first show fades in place (`jump`).
- **marker.tsx**: `Marker` (variants default/separator/border), `MarkerIcon`, `MarkerContent` - timeline/divider label component; **not used anywhere** in the app.
- **sonner.tsx**: Toaster themed from `next-themes`, custom icons, CSS vars mapped to popover tokens.
- **sidebar.tsx** (721 lines, mostly stock shadcn): cookie `sidebar_state`, Ctrl/Cmd+B, `SidebarMenuAction showOnHover`, `SidebarMenuSkeleton`, rail, icon-collapse, mobile Sheet.
- **kbd.tsx**: `Kbd`, `KbdGroup`.

---

## 16. Interfaces to other areas (summary)

| Interface | Direction | Contract |
|---|---|---|
| `lib/chat-ui.ts` zustand store | chat -> right panel / settings | `computerBusy`, `computerSteps` (tool parts named `computer_*`/`browser`/`app`), `computerSession` + `chatId`, `memoryBusy` (tool names starting `profile__`), `panelTabs/panelTab`, `viewFile` + `openFiles` / `openFile({key,name,type})`, `useManualOpen(id)` |
| `clearApps/clearSkills/clearMcp` (prompt-menu.tsx), `changeProviders` (providers.ts) | settings -> chat | invalidate module caches / notify `useOwnModels` |
| `useSubagents`, `SubagentRow({part, ToolRow})` | chat <-> #4 | `tool.name === "agent"` rows |
| `FileCard({file:{key,name,size?,type?}, compact?})` | chat -> #9 | for uploads and `share_file` outputs |
| `SavedChat({id})` | routines -> chat | routine runs reuse the chat view |
| `GET/POST/PATCH/DELETE /api/chats*`, `/api/files/upload`, `/api/transcribe`, `/api/me/{apps,skills,mcp,providers}` | web -> backend | typed via `AppType` from `backend/app` |
| `clientContext {model, reasoning, mode, vision, tz, mcp?, reseed?}` | web -> agent | validated in `apps/ai-agent/agent/channels/eve.ts` |

---

## 17. Verified vs unknown

### Verified (code read in full unless noted)
- Full contents of: `chat.tsx`, `messages.tsx`, `prompt-menu.tsx`, `pickers.tsx`, `open-requests.tsx`, `split-turn.ts`, `voice.ts`, `saved-chat.tsx`, `chat-cache-owner.tsx`, `chat-not-found-toast.tsx`, `chat-skeleton.tsx`, `chat-stats.tsx`, `app-sidebar.tsx`, `chat-history.tsx`, `nav-groups.tsx`, `dashboard-shell.tsx`, `lib/chat-cache.ts`, `lib/chat-ui.ts`, `lib/api.ts`, `lib/auth-client.ts`, `lib/providers.ts`, `lib/session.ts`, `hooks/use-mobile.ts`, `globals.css`, `proxy.ts`, `next.config.ts`, `app/layout.tsx`, `app/page.tsx`, `app/dashboard/layout.tsx`, both chat pages, `theme-provider.tsx`, `ui/trace|bubble|message|marker|glide|message-scroller|sonner|kbd.tsx`, `apps/backend/src/transcribe.ts`.
- Read in part: `ui/questionnaire.tsx` (first ~120 lines), `ui/code-block.tsx` (~100), `ui/attachment.tsx` (~110), `ui/sidebar.tsx` (lines 25-125 plus grep), `ui/input-group.tsx` (~40), `chat/subagents.tsx` (~60), `nav-user.tsx` (~60), `apps/backend/src/chats.ts` (lines 1-260, the whole chats routes), `apps/ai-agent/agent/channels/eve.ts` (lines 1-260), `packages/shared/src/schema.ts` (chat, agentEvent only), `right-panel.tsx` / `computer-panel.tsx` (keyboard handler snippets only).
- Keyboard shortcut status table; absence of retry/regenerate/rename/functional-search/functional-groups.
- Utility sources for `shimmer`/`scroll-fade` (shadcn tailwind.css).

### Unknown / not verifiable from this scope
1. Backend handlers behind `/api/me/apps/*`, `/api/me/skills`, `/api/me/mcp`, `/api/me/providers`, `/api/files/upload` (only their call sites and response shapes seen from the client).
2. Which agent tools back `/image`, `/video`, `/music`, `/speech` commands (the web only inserts text prefixes).
3. Exact semantics of `ask|plan|full` enforcement in the agent (only descriptions in UI strings and `clientContext` validation seen).
4. Whether the `sidebar_state` cookie is ever read to restore the collapsed state (layout.tsx does not read it; only the writer was seen in `ui/sidebar.tsx`'s portion read).
5. Whether `scrollbar-*` utilities are all defined by Tailwind 4.3.3 core (string match only) and whether `cn-toast` / `cn-font-heading` do anything.
6. Behaviour when a chat spans multiple eve sessions: `GET /api/chats/:id` returns events only for the current `eve_session_id`; whether earlier sessions' turns are available after a reload (the `past` state is in-memory only) was not traced end to end.
7. Visual/mobile behaviour, animations and the `h-[calc(100dvh-4rem)]` vs icon-collapsed header height interplay (no browser/server run allowed).
8. The `TOOLS` key mapping for Ctrl/Cmd shortcuts in `right-panel.tsx` (owned by another agent).
9. Whether a theme toggle exists (maybe in settings dialog, other agent).
10. How/where `chat.updatedAt` is touched besides the session-id patch (so "Recent" ordering semantics beyond that are unconfirmed).
11. Agent-side persist hook (`hooks/persist.ts`) details and exactly when `agent_event.userId` is set were not read; only referenced via comments and `channels/eve.ts`.

