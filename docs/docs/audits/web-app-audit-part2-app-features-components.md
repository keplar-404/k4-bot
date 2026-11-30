# K4 Web App Audit, Part 2: `app/`, `features/`, `proxy.ts`, `components/` (excluding `components/ui`)

Branch `agent`. Scope: 45 tracked files under `apps/web/src/app/**`, `apps/web/src/features/**`, `apps/web/src/proxy.ts`, `apps/web/src/components/**` (minus `components/ui/**`). Every file was read in full (the three large ones, `chat.tsx`, `prompt-menu.tsx` and `settings-dialog.tsx`, were read start to end). Audit/documentation only; nothing was modified. No `.env` content was read.

Files outside the slice were read only to understand usage: `apps/web/src/lib/{api,auth-client,session,chat-ui,chat-cache,providers,utils}.ts`, `apps/web/src/lib/auth/server.ts`, `apps/web/package.json`, `apps/web/next.config.ts`, and short excerpts of `apps/backend/src/{auth,files,computer}.ts`. They are not documented here.

---

## A. Folder Overview

### Responsibility
This slice is the whole user-facing application of the Next.js (App Router) front end:

- `src/app/` holds routing: the root layout, home, login, the `/dashboard/*` tree, the Neon Auth proxy route handler, and the global error page.
- `src/proxy.ts` is Next 16's request-interception file. It gates every route behind Neon Auth.
- `src/components/` holds the app shell (sidebar, header, resizable right panel, settings dialog), the chat UI (`components/chat/*`), and small widgets (login form, theme provider, file viewer, computer panel).
- `src/features/routines/` is a self-contained "Routines" (scheduled agent runs) feature: sidebar group, create dialog, routine page, edit tab, a data store, and the "Run test" starter.

### Purpose
K4 is "an AI assistant with its own computer" (`layout.tsx` metadata). The web app is a chat client for an eve agent. It also exposes the agent's cloud desktop (noVNC iframe), a terminal (xterm over WebSocket), per-chat files, user-managed integrations (Composio apps, custom MCP servers, skills, memory, bring-your-own model providers), and scheduled routines.

### Connections to the rest of the project
- **Agent (`apps/ai-agent`)**: `chat.tsx` and `start-run.ts` talk to the eve agent through same-origin `/eve/v1/*`. `next.config.ts` wraps the config in `withEve(..., { eveRoot: "../ai-agent" })`, which proxies those paths. Requests carry the Neon Auth JWT as a bearer token. The `eve/react` hook `useEveAgent` owns conversation state.
- **Backend (`apps/backend`, Hono)**: all REST calls go through a typed Hono RPC client (`api` from `@/lib/api`, typed by `import type { AppType } from "backend/app"`). Direct `fetch` is used only for non-JSON bodies (voice transcription, skill upload) and R2 presigned PUT. The terminal is a WebSocket to `/api/terminal`.
- **Neon Auth**: `proxy.ts`, `app/api/auth/[...path]/route.ts`, `getSession()` (server) and `authClient`/`getToken()` (client) all use `@neon/auth`.
- **`packages/shared`**: `@repo/shared/models` (model catalog, effort types, vision models), `@repo/shared/files` (`typeOf`), `@repo/shared/tools` (`SearchOutput` type).
- **External hosts contacted by the browser**: `models.dev/logos/*.svg`, `logos.composio.dev/api/<slug>`, R2 presigned URLs, the backend's noVNC host (E2B sandbox), Composio connect pages (full-page navigation).

### Relation to PART 1
PART 1 owns `components/ui/**` (shadcn/Base UI primitives: sidebar, dialog, trace, message-scroller, glide, etc.), `lib/**` (api client, auth-client, chat-cache, chat-ui store, providers), `hooks/**`, config and `public/`. This slice consumes those primitives and stores. Examples: `chat.tsx` uses `message-scroller`, `input-group`, `attachment`; `right-panel.tsx` drives tabs through the `chat-ui` zustand store. This slice contains no primitives of its own except the composed widgets listed in B.

---

## B. Complete File-by-File Documentation

### B.1 Routing / app shell: `src/app/**` and `src/proxy.ts`

#### `apps/web/src/proxy.ts` (13 lines)
- **Contains**: default export of `auth.middleware({ loginUrl: "/login", publicRoutes: ["/", "/login", "/eve"] })` from `@/lib/auth/server`, and `config.matcher = ["/((?!_next/static|_next/image|favicon.ico).*)"]`.
- **Does**: Neon Auth middleware (Next 16 `proxy.ts` convention). Signed-out visitors to any non-public route are redirected to `/login`. The comment says `/api/auth` is public by default and `/eve` is public here because the agent itself checks a bearer token (a redirect would break API-style calls).
- **Details**: it runs on every path except static assets, including `/api/*` and `/eve/*`. `/` is public because the home page renders a Login/Dashboard button. `/dashboard/**` is therefore protected only by this proxy. The dashboard layout also reads the session but does not enforce it (see F).
- **Depends on**: `@/lib/auth/server` (`createNeonAuth` with `NEON_AUTH_BASE_URL` and `NEON_AUTH_COOKIE_SECRET` read from env; values not inspected).

#### `apps/web/src/app/api/auth/[...path]/route.ts` (3 lines)
- **Contains**: `export const { GET, POST, PUT, PATCH, DELETE } = auth.handler();`
- **Does**: the catch-all auth proxy. Neon Auth requests (sign-in, sign-up, token, social callback, sign-out) go through the web app's own origin so the session cookie is set on this origin. `authClient` (in `lib/auth-client.ts`) points to it.

#### `apps/web/src/app/layout.tsx` (43 lines)
- **Contains**: root `RootLayout` (server component) typed with the global `LayoutProps<"/">`; `metadata` (title "K4", description); `next/font/google` Inter and JetBrains Mono exposed as CSS variables.
- **Does**: renders `<html lang="en" suppressHydrationWarning>` with font variables, `<ThemeProvider>`, `<Toaster/>` (sonner) and, only when `NODE_ENV === "development"`, `<Agentation/>` (a dev annotation overlay).
- **Details**: `cn` is imported from `@/lib/utils`, which re-exports `cn` from the `cn` npm package. `agentation` is a devDependency but is imported statically at the top of a production module. The dev-only render is a runtime check, so the import still exists in the production graph (see F).

#### `apps/web/src/app/page.tsx` (26 lines)
- **Contains**: `Home` plus an async server component `AuthButton`.
- **Does**: centered button, "Dashboard" (to `/dashboard/chat`) if `getSession()` returns a session, otherwise "Login" (to `/login`). Wrapped in `<Suspense fallback=<disabled "Loading…" button>>` because the session read uses cookies.
- **Details**: uses the Base UI `render={<Link/>}` pattern with `nativeButton={false}`.

#### `apps/web/src/app/login/page.tsx` (11 lines)
- Server component that centers `<LoginForm/>` in a muted full-height container (max width `sm`, `md:4xl`).

#### `apps/web/src/app/global-error.tsx` (15 lines)
- **Contains**: client component rendering its own `<html><body>` with `<NextError statusCode={0}/>` (generic message).
- **Does**: last-resort error UI for React render errors. It does not receive or use `error`/`reset`, and it does not log or report the error. It is the only error boundary in the slice (no `error.tsx`, `not-found.tsx`, `loading.tsx`).

#### `apps/web/src/app/globals.css` (261 lines)
- **Contains**: Tailwind v4 entry (`@import "tailwindcss"`, `tw-animate-css`, `shadcn/tailwind.css`), `@source` for `streamdown/dist/*.js` so Tailwind sees Streamdown's classes, `@custom-variant dark (&:is(.dark *))`.
- **Tokens**: light and dark oklch palettes (red-toned `--primary`), sidebar/chart/shadow/radius/tracking tokens, `@theme inline` mapping to Tailwind color/font/radius/shadow tokens. `--radius-2xl..4xl` are capped at `xl`.
- **Keyframes**: `pop-in`, `eq-bounce` (mic equalizer), `sweep` (rainbow bar sweep on flagship model pick, disabled for reduced motion via `[data-sweep]`), `pixel-on` (working loader).
- **Behaviors**: an unlayered rule making the "Glide" hover highlight win over item hover backgrounds; a base layer that applies `cursor:pointer` and `cursor:not-allowed` globally with `:where()` (zero specificity), and a global `opacity:.75` hover on `button:not([data-slot])`.
- **Note**: the `shimmer` class used across components (chat-history, settings, prompt-menu) is not defined in this file. It is presumably supplied by `shadcn/tailwind.css` or `tw-animate-css`; this is unknown and not verified.

#### `apps/web/src/app/favicon.ico` (15,086 bytes)
- Binary icon. Not text-readable; not opened. Excluded from the proxy matcher.

#### `apps/web/src/app/dashboard/layout.tsx` (24 lines)
- **Contains**: async server `DashboardLayout`.
- **Does**: `getSession()`; renders `<SidebarProvider>` with `ChatCacheOwner` and `AppSidebar` only if `session` exists, then `<SidebarInset><DashboardShell>{children}</DashboardShell></SidebarInset>`.
- **Details**: comment explicitly avoids `<Suspense>` here (Next.js issue #94750, streamed boundary may stay unhydrated). Relies on `proxy.ts` for redirecting signed-out users: if the session were missing, the children would still render without sidebar (no redirect in layout).

#### `apps/web/src/app/dashboard/chat/page.tsx` (14 lines)
- Renders `<Suspense><ChatNotFoundToast/></Suspense>` (needed for `useSearchParams`) and `<Chat/>` (a new, unsaved chat).

#### `apps/web/src/app/dashboard/chat/[id]/page.tsx` (12 lines)
- Async server page: awaits `params` (Next 16 promise params) and renders `<SavedChat key={id} id={id}/>`. Comment: loads in the browser behind a skeleton rather than in a streamed Suspense (same Next.js bug).

#### `apps/web/src/app/dashboard/routines/[id]/page.tsx` (10 lines)
- Renders `<RoutinePage key={id} id={id}/>`.

#### `apps/web/src/app/dashboard/routines/[id]/runs/[chatId]/page.tsx` (10 lines)
- Renders `<RunChat key={chatId} routineId={id} chatId={chatId}/>`.

### B.2 Chat components: `src/components/chat/**`

#### `components/chat/chat.tsx` (770 lines, ~25 KB): the central component
- **Exports**: `Chat({ chatId?, sessionId?, session?, events? })`.
- **Agent wiring**: `useEveAgent({ auth: { bearer: async () => (await getToken()) ?? "" }, followAgents: true, initialSession/initialEvents (when reopening), followWhile, onSessionChange })`. `followWhile` keeps the SSE stream open only while a turn is active or an interaction is open (comment: on Vercel an open stream is a running function). `useSubagents(agent)` registers the store for subagent cards.
- **Persistence flow**: a chat record is created lazily on first send (`api.api.chats.$post({title: first 80 chars})`), the URL is switched with the native `History.prototype.replaceState` (to avoid Next's patched router navigation), and the eve session id is saved through `saveSession` (PATCH with 3 attempts and linear backoff, toast on failure) from `onSessionChange`.
- **Dead/lost sessions**: `isDeadSession` treats 404 or codes `session_expired`/`session_stranded`/`session_not_active` as dead. On the next send the old turns are kept in `past`, `agent.newSession()` is called, and `clientContext.reseed = chatId` tells the agent to reload the conversation from Neon. A send that fails with a dead-session error is retried once on a new session.
- **Model/mode/vision state**: `useStored` keeps `k4.model`, `k4.vision`, `k4.mode` in `localStorage` (read after mount, validated). `byok:` ids are accepted without checking the catalog (the agent checks them). `effort` is per page. `useOwnModels` and `modelIn` (from `lib/providers`) resolve the current model; `textOnly` shows `VisionPicker`.
- **Attachments**: `attach(file)` asks `POST /api/files/upload` for presigned `put` and `read` links (backend signs exact size/type), PUTs the file straight to R2, and then keeps `{key, read, type}` in `upload`. On send, the message carries the text plus "(Attached name, file id `key`.)" and, when the model can read it (non-text-only and not a PDF-unsupported model), a `file` part with the signed `read` URL. Otherwise only the text pointer is sent and the agent uses `view_file`.
- **Message list**: `startOrder(agent.events)` gives real part order; `past` holds earlier sessions' messages; messages older than a window of `PAGE = 50` are hidden and `OlderMessages` adds more on reaching the scroller top (or button). Rows use `AssistantMessage`/`UserMessage`/`PendingAssistant`.
- **Side effects through the `chat-ui` store**: a single pass over `agent.messages` computes whether memory tools (`profile__*`) or computer tools (`computer_*`, `browser`, `app`) are running, and whether an `ask_question` is open after computer use. These feed `setMemoryBusy`, `setComputerBusy`, `setComputerSteps`, `setComputerSession`.
- **Caching**: `putCachedChat` (IndexedDB) when status becomes idle, storing `recorded(agent.events)` (deltas stripped).
- **Resume**: on mount, `agent.resume()` only if there is a saved session and (no saved events, or a turn running, or open interactions).
- **Prompt bar**: `InputGroup` with attachment chips, textarea (Enter sends; Shift+Enter newline; IME-safe), file input, plus-menu button, mic (`useDictation`), `ModelPicker`, optional `VisionPicker`, `ModePicker`, Stop or Send, a one-time rainbow sweep when switching to a flagship model, and `ChatStats`.
- **Human-in-the-loop**: `OpenRequests` above the bar, `agent.respond(answers)` with a toast on failure (except "resuming" errors).
- **Notes**: suggestion buttons ("Search the web...", "What can you do?"); `agent.error` is shown as an alert near the input.

#### `components/chat/chat-cache-owner.tsx` (12 lines)
- Renders null; on mount calls `claimChatCache(userId)`, which wipes the IndexedDB chat cache if it belonged to another user. Mounted in the dashboard layout.

#### `components/chat/chat-not-found-toast.tsx` (17 lines)
- Reads `?notfound=1` via `useSearchParams`, shows a "Chat not found" toast, and `router.replace("/dashboard/chat")` to drop the flag.

#### `components/chat/chat-skeleton.tsx` (43 lines)
- `MessagesSkeleton` (two user/assistant skeleton pairs, `role="status"`, `aria-label`) and `ChatSkeleton` (full-page placeholder with the same outer layout as `Chat`).

#### `components/chat/chat-stats.tsx` (104 lines)
- Renders a one-line summary from the eve `SessionView` selectors `runs`, `turns`, `usage`: turns, steps, tokens/second of the last run, total tokens (compact), percent of input served from cache, and a context-usage ring (`lastInputTokens / contextWindow`). Returns null with no runs. Screen-reader text via `sr-only`.

#### `components/chat/file-card.tsx` (168 lines)
- **Exports**: `FileCard({ file, compact?, onDelete? })`.
- **Behavior**: icon via `react-file-icon` or an image thumbnail from a signed link; size formatted with `Intl.NumberFormat`. Full card: Open (if viewable), Download (`window.location.assign(signedUrl)`) and optional Delete. Compact card (user messages): clickable, `role="button"`, opens the file in the right panel through `openFile`.
- **Signed-link cache**: module-level `Map` of promises plus `sessionStorage` key `k4.links`, TTL 4 minutes (comment: links are valid 10 minutes, same for 5). Loaded at import time inside try/catch.
- **Details**: `openable` is false for zip/octet-stream; HEIC images are not thumbnailed (`/^image\/(?!hei)/`). Keyboard handler supports Enter only.

#### `components/chat/messages.tsx` (513 lines)
- **Exports**: `UserMessage`, `AssistantMessage`, `PendingAssistant`, `RUNNING` (set of tool states), `ToolRow`.
- **UserMessage**: extracts an attached file id from the `\n\n(Attached ..., file id `key`.)` suffix with a regex, shows a compact `FileCard`, and hides the suffix from the bubble text. Name falls back to `decodeURIComponent(last path segment of key)`.
- **AssistantMessage**: `splitTurn` separates "steps" and the final reply. The reply renders via `Streamdown` (markdown, animated while streaming). Files from `share_file` tool outputs render as `FileCard` grid (validated field types). A footer `Actions` (copy, read-aloud, thumbs up/down) shows when not streaming.
- **Steps block**: collapsible trace ("Deep diving" with elapsed timer while running, "Steps" with count when done); open/closed choice persisted in the `chat-ui` store (`useManualOpen`). Rows: `ReasoningRow` (thought text in a fading scroll box), `SubagentRow` for `agent` tool calls, `ToolRow`, and narration text.
- **ToolRow**: shows label, a gist (`query|command|text|url`), error, input as JSON in a `CodeBlock`, and output. `web_search` output renders a result list with `<a href={r.url} target="_blank" rel="noreferrer">`; other output is JSON/text.
- **Helpers**: `useElapsed` with a module-global `pendingSince` to continue the timer from placeholder to real message; `WorkingLoader` 3x3 animated grid; `FadeScroll` (DOM `dataset.more` instead of state).
- **Notes**: thumbs up/down only toggle local state (no persistence or API).

#### `components/chat/open-requests.tsx` (314 lines)
- **Exports**: `OpenRequests({ view, onAnswer })`.
- **Dispatch**: for each open eve interaction: `connect_app` call -> `ConnectApp`; approval with options -> `Approval` (one-click Allow/Deny, input JSON in a `<details>`); `sign-in` -> `SignIn` (opens link `target=_blank rel="noopener noreferrer"`); else `Question` (shadcn Questionnaire, options plus optional free text).
- **ConnectApp**: fetches `GET /api/me/apps/:slug`; if already connected, auto-answers "connected" (with up to 5 retries 1 s apart while the stream resumes); otherwise renders Connect (POST `/connect` with `returnTo = current path`, then `window.location.href = url`) and Cancel. Guarded with an `answered` ref against dev double-effects.
- **Details**: button sorting puts the "yes"-like option last (right). The "yes" regex is `^(approve|allow|yes)`.

#### `components/chat/pickers.tsx` (378 lines)
- **Exports**: `ModelPicker`, `ModePicker`, `VisionPicker`, `defaultMode` ("ask").
- **ModelPicker**: popover with tabs per gateway (`x.via`, plus a `byok:<via>` tab with a key icon for user-owned keys), search, models grouped by lab with context window and flagship sparkle, footer with description and reasoning-effort toggle group. Selecting a model with efforts keeps the panel open; selecting an effort closes it.
- **Provider logos**: `https://models.dev/logos/<slug>.svg` with a hand-maintained display-name to slug map (`logoSlug`), hidden on error, inverted in dark mode.
- **ModePicker/VisionPicker**: dropdown radio menus (ask/plan/full; vision models).

#### `components/chat/prompt-menu.tsx` (752 lines, ~21 KB)
- **Exports**: `usePromptMenu`, `getApps`, `clearApps`, `getMcp`, `clearMcp`, `clearSkills`, `type McpServer`.
- **Purpose**: the `@` (apps, tools, user's MCP servers) and `/` (modes, commands, user's skills) menus on the prompt bar; chips are turned back into text on send through `compose()`.
- **Data**: `getApps` caches paged `GET /api/me/apps/all` results per query in a module `Map` of promises (failed ones evicted); `getSkills` and `getMcp` are once-per-page-load promises with explicit `clear*` functions; ten hard-coded common apps with Composio logo URLs.
- **UX details**: debounced (200 ms) app search with cursor pagination loaded by scroll or when the active row is within 3 of the end; keyboard navigation (arrows, Enter/Tab pick, Esc dismiss, Backspace on an empty bar removes the last chip); one animated highlight row; a "Connect" affordance for unconnected apps inside rows.
- **Message semantics**: `pickedMcp()` returns chip server names sent in `clientContext.mcp`; skills stay as `/name` text which the agent resolves; modes call `setMode`.
- **Internal component**: `MenuList` (`role="listbox"`, option buttons).

#### `components/chat/saved-chat.tsx` (88 lines)
- **Exports**: `SavedChat({ id })`.
- **Flow**: read the IndexedDB copy (shown immediately), then `checkChat(id, lastLine)` (backend `GET /api/chats/:id?after=`) to validate ownership/existence and fetch newer events. 404 -> clear checks, drop cache, redirect to `/dashboard/chat?notfound=1`. Same session -> append new events; new/no session -> use returned events (re-fetching all if the cached `after` cut them short). Renders `ChatSkeleton` until loaded, then `<Chat key=sessionId:eventCount .../>`.
- **Errors**: any failure with nothing to show throws an Error during render (which falls to `global-error`).

#### `components/chat/split-turn.ts` (77 lines) and `split-turn.test.ts` (59 lines)
- `startOrder(events)`: maps part/call id to first appearance on the stream. `splitTurn(parts, order)`: filters hidden tools and empty reasoning, sorts parts by step then real start order (or a rank fallback: reasoning, text, tool), and splits at the last non-text part into `steps` and a `reply`. Exports `Step`, `StartOrder`.
- Test (bun:test): 3 cases covering thinking moved above its step's parallel calls, real stream order, and narration/empty thinking handling. This is the only automated test in the slice.

#### `components/chat/subagents.tsx` (187 lines)
- **Exports**: `useSubagents(agent)`, `SubagentRow`.
- Module-level singleton `source` (the chat's `useEveAgent` return) published with a `useSyncExternalStore` subscription, so deeply nested cards read the store without prop drilling. `SubagentRow` shows status badge (Working/Needs you/Done/Failed/Cancelled), task, child steps (reusing `ToolRow` passed in as a prop to avoid a circular import) and the result rendered with Streamdown. Child messages come from `agentCallActivity` and `agent.agents[sessionId].observation`.

#### `components/chat/voice.ts` (99 lines)
- `speak`/`stopSpeaking` via `speechSynthesis` (markdown stripped by `plain`), and `useDictation(onText)`: MediaRecorder (webm/ogg/mp4), on stop POSTs the blob to `${API_URL}/api/transcribe` with a bearer token and inserts the returned text. Stops mic tracks on unmount. Errors via toasts.

### B.3 App-level components: `src/components/*.tsx`

#### `components/app-sidebar.tsx` (110 lines)
- Collapsible sidebar: K4 logo, "New chat" (shows a `Ctrl K` hint), a collapsed-state search button, a search input (static: not wired, comment "ponytail: static for now"), `NavGroups`, `RoutinesGroup`, `ChatHistory`, and `NavUser` in the footer. Uses `Glide` for the hover highlight. Props: `user`.

#### `components/chat-history.tsx` (125 lines)
- "Recent" chats: shows the IndexedDB list at once, then replaces it from `GET /api/chats`; reloads on the window `CHATS_CHANGED` event; persists changes back to IDB. Delete (no confirmation) calls `$delete`, drops the cached chat and check, removes locally and redirects if it was the active chat. Per-chat delete spinner (`Set`). Loading skeletons.

#### `components/computer-panel.tsx` (247 lines)
- **Purpose**: live view of the user's/agent's cloud desktop (noVNC iframe via the backend).
- **Logic**: starts "paused" (does not start/bill the computer on tab open); checks `GET /api/me/computer/status` and turns on if already running. Fetches `GET /api/me/computer?session=` to obtain `{url, desktop, startedAt}`, with up to 15 two-second retries while the agent's desktop starts. Controls: take/give control (`view_only=true` appended to the URL in view mode), power (POST `/computer/pause`; drops the stream first because traffic resumes the sandbox), expand to fixed overlay without remounting the iframe, `Escape` closes, an uptime clock (HH:MM:SS, wraps at 24 h per comment), and an Activity list of computer-tool steps (`ToolRow`).
- **Details**: iframe has `allow="clipboard-read; clipboard-write"` and no `sandbox` attribute.

#### `components/dashboard-shell.tsx` (119 lines)
- Header (sidebar trigger, panel toggle) plus `ResizablePanelGroup`: main column and a collapsible right panel (0 to 60%, min 30%). The right panel stays mounted but renders `RightPanel` only while open, so the chat never remounts. Mobile gets a full-width `Sheet`. Auto-opens when the computer is busy (opens the Computer tab) or a file is opened.

#### `components/file-viewer.tsx` (60 lines)
- Default export (loaded with `next/dynamic` ssr:false in `right-panel`). Gets an inline signed URL (`GET /api/files?key&inline=1`). HEIC is converted in-browser with dynamically imported `heic-to` and an object URL (revoked in cleanup). Renders images with `<img>`, audio/video with `<video>`, everything else with `@iamjariwala/react-doc-viewer` (PDF zoom bar hidden by CSS).

#### `components/login-form.tsx` (132 lines)
- Email/password sign-in and sign-up toggle plus "Continue with Google" through `authClient.signIn.email`/`signUp.email`/`signIn.social({provider:"google", callbackURL})`. 429 gets a rate-limit message. On success `router.push("/dashboard/chat")`. Inputs: `type=email`, `minLength=8`, `required`. Static Terms/Privacy text (no links). Imports `cn` from the `cn` package.

#### `components/nav-groups.tsx` (160 lines)
- A static placeholder "Groups" tree (hard-coded "Launch day", "Video making", "Marketing", "Docs" with fake items, a `Ctrl N` hint, the first group and item always marked active). The "+" action has no handler. Comment: replace with a groups table when groups ship.

#### `components/nav-user.tsx` (136 lines)
- User dropdown (avatar with `referrerPolicy="no-referrer"` for Google photos, initials fallback), items: Connected apps, Memory, Settings (open `SettingsDialog` at a section), Log out. `logOut`: clear the IndexedDB chat cache, `authClient.signOut()`, `forgetToken()`, navigate to `/login`, `router.refresh()`.

#### `components/right-panel.tsx` (321 lines)
- Tabbed panel driven by the `chat-ui` store (`start`, `computer`, `files`, `terminal`, `routine`, plus one tab per opened file, closable). Keyboard shortcuts Ctrl/Cmd+D (computer), P (files), backtick (terminal). Includes two inner components: `Files` (per-chat file list from `GET /api/files/list?chatId`, 60 s in-memory freshness, delete through `$delete`) and `Terminal` (dynamic-imports xterm + fit + attach addons; opens `WebSocket(API_URL -> ws)/api/terminal`, sends `{token, cols, rows}` as the first message; no resize after connect). Start tab lists tools and the routine card.

#### `components/settings-dialog.tsx` (1,355 lines, ~41 KB)
- **Exports**: `SettingsDialog`, `type Section`.
- **Sections** (left nav, `GROUPS`): Account (read-only profile, log out), Appearance (theme radio cards, `next-themes`), Memory (view/edit text, backend-supplied max length, locks while the agent edits memory via `useMemoryBusy`), Connected apps (search/filter, paging, connect/disconnect, refresh), Skills (upload .zip or SKILL.md via raw `fetch` multipart with bearer token; backend 422 returns per-file problems; delete), Custom connectors (add remote MCP URL with none/key/oauth auth, connect through Composio's page, delete; labeled "Test mode"), Model providers (searchable list, per-provider dynamic form from backend field definitions, secrets in state only until sent and cleared on success, JSON key file read client-side up to 20,000 bytes).
- **Details**: many `catch(() => undefined)` fallbacks and toasts; sections mount only while open; 6 sub-components plus helpers in one file.

#### `components/theme-provider.tsx` (25 lines)
- Wraps `next-themes` (class attribute, system default, `disableTransitionOnChange`). Workaround for next-themes#385: on the client it passes `scriptProps={{type:"application/json"}}` so React 19 does not warn, while the server HTML keeps the real inline script.

### B.4 Feature module: `src/features/routines/**`

#### `features/routines/data.ts` (221 lines)
- Zustand store of `entries` keyed `"list"` and `"routine:<id>"`, shared by all callers. `load()` dedupes in-flight requests, freshness window 30 s, reads a per-user IndexedDB copy (`k4-routines`) first (owner = JWT `sub` decoded client-side), and writes back. `useEntry` loads on mount and on window focus, and polls every 4 s only while a run is going or ended less than 90 s ago and the tab is visible. Exports `useRoutines`, `useRoutine`, `refreshRoutines`, `forgetRoutine`, `RoutineItem`, `RoutinePage` types (inferred from Hono RPC types). `syncBadge` updates the sidebar "needs you" count from a page fetch.

#### `features/routines/create-dialog.tsx` (144 lines)
- "New routine" dialog: name (max 60), instructions (max 4000), first run `datetime-local` defaulting to tomorrow 09:00, repeat picker. POST `/api/routines` with the browser time zone, refresh, navigate to the new routine.

#### `features/routines/edit-panel.tsx` (194 lines)
- `useEditRoutine(routineId)` (opens/cleans up the "Edit routine" right-panel tab; an `owner` token prevents a stale cleanup from closing a newer tab), `RoutineEditPanel` (edit name/instructions/start/repeat, PATCH; read-only agent-written notes "Steps that worked" and "No approval needed for"), and `RoutineStartCard`.

#### `features/routines/routine-page.tsx` (354 lines)
- Routine page: timing summary and next run, copy ID, Pause/Resume, "Run test" (`startTestRun`), delete (confirm dialog; drops cached run chats), stats cards, "Need your attention" list of drafts with Review dialog (preview text), Approve/Cancel (`POST /api/routines/approvals/:id`), and a run history list with status badges and links to run chats.

#### `features/routines/routines-group.tsx` (68 lines)
- Sidebar group listing routines with a clock icon (dimmed when disabled), a "needs you" badge, and "+" opening `CreateRoutineDialog`.

#### `features/routines/run-chat.tsx` (16 lines)
- Calls `useEditRoutine` and renders `SavedChat` for a run's chat.

#### `features/routines/start-run.ts` (45 lines)
- `startTestRun(routineId)`: POST create run (returns runId, chatId, prompt), create an eve `Client` (baseUrl = `window.location.origin`, bearer token), `client.sessions.create()`, PATCH the run with the session id, then `session.send(prompt, { clientContext: { mode: "full", tz, model? } })`.

#### `features/routines/timing.tsx` (57 lines)
- `REPEATS` (once/daily/weekdays/weekly/monthly), `Repeat` type, `timezone()`, `RepeatPicker` (ToggleGroup) and `describeTiming`.

---

## C. Technical Architecture

### Routing
- App Router. Routes: `/`, `/login`, `/api/auth/*` (proxy), `/dashboard` (config redirect to `/dashboard/chat`, in `next.config.ts`), `/dashboard/chat`, `/dashboard/chat/[id]`, `/dashboard/routines/[id]`, `/dashboard/routines/[id]/runs/[chatId]`. No `loading.tsx`, `error.tsx`, `not-found.tsx` files exist; only `global-error.tsx`.
- Server components are thin (read params/session and render a client component). All interactive logic is client-side. Several pages deliberately avoid streamed `<Suspense>` because of a Next.js hydration bug (#94750) noted in comments and `next.config.ts`; `cacheComponents` is off.

### Auth / authorization
- Sign-in/up is done by Neon Auth (Managed Better Auth) through `authClient`, with `/api/auth/*` proxied by the Next route handler so cookies are first-party. Social login: Google.
- `proxy.ts` redirects unauthenticated requests to `/login` except `/`, `/login`, `/eve` (and `/api/auth`, per comment).
- Server: `getSession()` reads the cookie session for the dashboard layout and home page.
- Client: `getToken()` (in `lib/auth-client.ts`, PART 1) obtains a short-lived JWT, caches it until 60 s before expiry, and redirects to `/login` if it cannot. The JWT is sent as `Authorization: Bearer` to (a) the Hono backend (via the `api` client, retrying once on 401), (b) the eve agent via `useEveAgent`/`Client`, (c) the transcribe/skills `fetch` calls, and (d) the terminal WebSocket as the first message.
- Authorization of data is the backend's job (chat access, file key prefix `u/<user>/c/<chat>/`, per-user routes). In this slice, client checks are limited to the cache owner logic.
- Security headers (from `next.config.ts`): `frame-ancestors 'none'`, `nosniff`, `Referrer-Policy strict-origin-when-cross-origin`.

### State management
- Conversation state: eve's `useEveAgent` store only (explicit design comment: no second copy).
- Cross-component UI state: `lib/chat-ui` zustand store (open/closed Steps, right-panel tabs, open files, computer/memory busy flags, steps, chat id).
- Feature data: a dedicated zustand store in `features/routines/data.ts`.
- Module-level caches: signed links (`file-card`), apps pages/skills/MCP lists (`prompt-menu`), providers (`lib/providers`), file lists (`right-panel`), check results (`lib/chat-cache`).
- Persistence: IndexedDB (`k4-chats` chats and list, `k4-routines`), `sessionStorage` (`k4.links`), `localStorage` (`k4.model`, `k4.vision`, `k4.mode`, theme via next-themes).
- Cross-module signalling uses `window` events (`chats-changed`, `k4:providers-changed`) and module singletons (`subagents.tsx`).

### Data flow and API communication
- **Chat**: browser -> `/eve/v1/*` (Next proxies to `apps/ai-agent` via `withEve`) with bearer JWT; stream events fold into the eve view. The browser also asks the backend to create and update chat records (`POST/PATCH /api/chats`), and later to return saved events (`GET /api/chats/:id?after=`), which are shown before the stream catches up.
- **Files**: `POST /api/files/upload` -> presigned PUT to R2 and a presigned read link; `GET /api/files?key` -> signed download/inline link; `GET /api/files/list`; `DELETE /api/files`.
- **Integrations**: `/api/me/apps/*`, `/api/me/mcp/*`, `/api/me/skills`, `/api/me/memory`, `/api/me/providers/*`, `/api/me/computer*`, `/api/transcribe`.
- **Routines**: `/api/routines`, `/api/routines/:id`, `/api/routines/:id/runs`, `/api/routines/runs/:id`, `/api/routines/approvals/:id`.
- **Realtime desktop/terminal**: iframe to an E2B noVNC URL (token and password inside the URL, from the backend) and a WebSocket to `/api/terminal`.
- Backend CORS allows `WEB_URL` (and localhost in dev) only (`apps/backend/src/auth.ts`).

### Design patterns
- Thin server pages plus large client components; `key={id}` remounts per route param.
- Plug-in style feature (routines) registering a right-panel tab through a store; hooks as module facades (`useSubagents`).
- Typed RPC client for end-to-end types; response types derived with `Awaited<ReturnType<...>>`.
- Cache-then-revalidate (IndexedDB first, then API) for chats, chat list and routines.
- Composition over inheritance with Base UI `render={}` slots.

---

## D. Features and Functionality

| Feature | Files | How | Status / limitations |
|---|---|---|---|
| Auth (email+password, Google) | `login-form.tsx`, `login/page.tsx`, `proxy.ts`, `api/auth/[...path]/route.ts`, `nav-user.tsx` | Neon Auth through proxy route and middleware | Implemented. No password reset or email verification UI in this slice; no real Terms/Privacy links |
| Streaming agent chat | `chat.tsx`, `messages.tsx`, `chat-stats.tsx`, `chat-skeleton.tsx` | eve `useEveAgent`, Streamdown markdown, steps/tool traces | Implemented. Only newest 50 messages rendered (older on demand) |
| Saved chats and history | `saved-chat.tsx`, `chat-history.tsx`, `chat-cache-owner.tsx`, `chat-not-found-toast.tsx` | Neon records plus IndexedDB cache and eve resume | Implemented. Cross-device freshness delay up to 5 min (per code comment in chat-cache). Sidebar list not paginated |
| Session recovery | `chat.tsx` | Dead-session detection, reseed | Implemented |
| Human-in-the-loop | `open-requests.tsx` | Approvals, questions, sign-in, connect_app | Implemented |
| Subagents ("Helpers") | `subagents.tsx`, `messages.tsx` | `followAgents`, `agentCallActivity` | Implemented |
| Model/mode/vision pickers, BYOK | `pickers.tsx`, `chat.tsx`, `settings-dialog.tsx` | Shared catalog plus user providers | Implemented |
| @ / slash menus (apps, MCP, skills, commands) | `prompt-menu.tsx` | Backend app catalog, Composio | Implemented. `/image`, `/video`, `/music`, `/speech` only prefill text; whether the agent supports them is unknown |
| File attach, view, download, delete | `chat.tsx`, `file-card.tsx`, `file-viewer.tsx`, `right-panel.tsx` | Presigned R2 | Implemented. No client-side size/type pre-check |
| Voice dictation and read-aloud | `voice.ts` | MediaRecorder -> backend Whisper; speechSynthesis | Implemented. No recording limit |
| Cloud computer panel | `computer-panel.tsx`, `dashboard-shell.tsx`, `right-panel.tsx` | noVNC iframe via backend | Implemented |
| Terminal | `right-panel.tsx` | xterm.js over WebSocket | Implemented. Fixed size at connect (comment), no reconnect |
| Settings (account, theme, memory, apps, skills, MCP, providers) | `settings-dialog.tsx` | Backend `/api/me/*` | Implemented. Custom connectors labeled "Test mode" |
| Routines (schedule, runs, drafts, approvals) | `features/routines/*` | Zustand store, backend `/api/routines/*` | Implemented. Scheduling is server-side (not in slice). `startTestRun` orchestrated in the browser |
| Groups sidebar | `nav-groups.tsx` | Hard-coded data | **Placeholder / unused functionality**: fake data, dead "+" and hints |
| Sidebar chat search | `app-sidebar.tsx` | Static input | **Not implemented** (input has no handler) |
| Keyboard hints "Ctrl K", "/", "Ctrl 1..4" | `app-sidebar.tsx`, `nav-groups.tsx` | Displayed `Kbd` only | No handler found in this slice. Only Ctrl/Cmd+D, P, backtick (`right-panel.tsx`) are implemented (PART 1 files such as the sidebar primitive may handle others; unknown) |
| Message thumbs up/down | `messages.tsx` | Local `useState` | **Partial**: cosmetic only |
| Error handling UX | `global-error.tsx` | Generic NextError | Minimal |

---

## E. Technical Stack

Verified from `apps/web/package.json`, `apps/web/next.config.ts`, and root `package.json`:

- **Language/tooling**: TypeScript (web `^5`; root devDependency `typescript` 7.0.2: mismatch, see F), Bun 1.4.4 (`packageManager`), Turborepo `^2.11.11`, Biome 2.6.7 (lint/format; `biome-ignore` comments throughout), Node engine `26.x`.
- **Framework**: Next.js 16.4.6 (App Router, `proxy.ts`, `reactCompiler: true` with `babel-plugin-react-compiler` 1.0.0, Turbopack), React / React DOM 19.3.0.
- **Styling**: Tailwind CSS 4.3.3 with `@tailwindcss/turbopack` 4.3.3, `tw-animate-css` ^1.4.0, `shadcn` ^4.23.0 (`shadcn/tailwind.css`), `class-variance-authority` ^0.7.1, `cn` ^0.5.2, `next-themes` ^0.4.6, `sonner` ^2.0.8, `lucide-react` ^1.73.0.
- **UI primitives**: `@base-ui/react` ^1.9.0, `@shadcn/react` ^0.3.1, `react-resizable-panels` ^4.
- **Agent/Auth/API**: `eve` 1.0.0-rc.18 (client, events, react, next), `@neon/auth` ^0.8.2, `hono` 4.13.18 (RPC client), workspace packages `backend` and `@repo/shared`.
- **Content/viewers**: `streamdown` ^2.7.1 (markdown), `@iamjariwala/react-doc-viewer` 1.9.0, `react-file-icon` 1.6.0, `heic-to` 1.6.7, `@xterm/xterm` ^6.0.0 with `@xterm/addon-fit` ^0.11.0 and `@xterm/addon-attach` ^0.12.0.
- **State**: `zustand` ^5.1.0.
- **Dev**: `agentation` ^3.1.2, `@types/react-file-icon`, `@types/node` ^20.
- **Test**: `bun:test` (one test file; the web package defines no `test` script).

---

## F. Code Quality Review

Severity scale: Critical / High / Medium / Low. "Potential risk" means speculative, with evidence cited.

### F.1 Security

1. **No Content-Security-Policy beyond `frame-ancestors`** (`next.config.ts` headers, outside slice but governs this slice). No `script-src`/`img-src`/`connect-src`. The app renders agent- and tool-generated markdown (`messages.tsx`, `subagents.tsx` via Streamdown) and loads remote images from `models.dev`, `logos.composio.dev`, signed R2 URLs. Why: defense in depth against XSS and data exfiltration is absent. Severity: Medium. Recommendation: add a CSP (nonce-based `script-src`, restricted `img-src`/`connect-src` to backend, R2, models.dev, composio logos, E2B host, frame-src for the VNC host).
2. **Markdown sanitization depends entirely on Streamdown (potential risk).** `messages.tsx:127` and `subagents.tsx:180` render model/tool output through `<Streamdown>` with no custom rehype/sanitize config in this slice. Whether Streamdown 2.7.x hardens links/images by default could not be verified (package not present in `node_modules` at the time of audit; unknown). Severity: Medium (unverified). Recommendation: confirm the library's default `rehype-harden`/allowed-protocols behavior, or set it explicitly, and add a test with `javascript:` and `data:` links and remote image tracking pixels.
3. **Unvalidated URL schemes from agent/tool/backend data used as `href`/`src`/navigation.** Examples: `messages.tsx:435` (`web_search` `r.url` in `<a href>`), `open-requests.tsx:222` (`s.url` sign-in link), `open-requests.tsx:289` and `prompt-menu.tsx:639`, `settings-dialog.tsx:499,878,893` (`window.location.href = <url from backend>`), `computer-panel.tsx:194` (iframe `src`). Why: search-result titles/URLs originate from the open web; a `javascript:` URL in `href` is a classic XSS vector (React 19 blocks `javascript:` URLs, which mitigates; not verified for all paths) and navigation targets come from responses. Severity: Low-Medium (potential risk). Recommendation: a shared `safeHttpUrl()` helper that allows only `https:` (and expected hosts for connect/noVNC).
4. **iframe without `sandbox`** (`computer-panel.tsx:194`). The src is a backend-issued noVNC URL (E2B host) with `allow="clipboard-read; clipboard-write"`. The VNC `password` and signed token are in the URL query (seen in `apps/backend/src/computer.ts`), so they may appear in browser history/dev tools/logs and `Referer` (mitigated by the `strict-origin-when-cross-origin` policy sending only origin cross-site). `view_only=true` is a client-side URL parameter only; a user can strip it (low impact since it is the user's own desktop). Severity: Low. Recommendation: add `sandbox="allow-scripts allow-same-origin allow-forms"` if compatible, and keep the token short-lived.
5. **Client-side persistence of sensitive data.** Full chat events in IndexedDB (`lib/chat-cache`), routines data in IndexedDB `k4-routines` (`data.ts`), signed file URLs in `sessionStorage` (`file-card.tsx:23-50`). Chat cache is wiped on logout and on user change, but the `k4-routines` DB is neither cleared on logout (`nav-user.tsx:46-52` only calls `clearChatCache`) nor on the forced redirect in `getToken()`; it is owner-keyed, so other users cannot read it, but data remains on disk after sign-out. `localStorage` also keeps model/mode choices. Severity: Low-Medium (shared-computer scenario). Recommendation: clear `k4-routines` and `k4.links` on sign-out; clear caches on the forced-logout path too.
6. **Token handling.** JWT decoded client-side (`data.ts` owner function, duplicated logic in `lib/auth-client.ts`) only for expiry/owner; never persisted in this slice. Token is sent as the first WebSocket message rather than in the URL (good). The `getToken()` redirect-on-failure logic lives in PART 1. Severity: Low. No issue beyond duplication.
7. **`decodeURIComponent` on text-derived data can throw** (`messages.tsx:62`): the key is parsed from user message text by regex; a malformed `%` sequence (or an edited/imported message) throws a `URIError` during render and crashes the chat to the global error page. Severity: Low-Medium. Recommendation: wrap in try/catch.
8. **File keys parsed from message text then used to request signed links** (`messages.tsx:55-64`, `file-card.tsx`). Authorization is enforced by the backend key-prefix check (`apps/backend/src/files.ts` header comment: prefix is the owner check), so this is not an IDOR in the front end; confirm that the `GET /api/files?key=` route enforces the same prefix (only the list route was verified: `files.ts:94-105`). Severity: Low (potential risk).
9. **Password handling**: `login-form.tsx` enforces `minLength=8` client-side only; the sign-up form has no confirm-password or strength feedback. Rate limit 429 is handled. Severity: Low.
10. **Provider secrets handling is reasonable** (`settings-dialog.tsx:1201-1244`: secrets live only in component state, `autoComplete="new-password"`, state cleared on success). On failed save they stay in state (acceptable). Positive note, no action.
11. **`Agentation` dev tool imported in the root layout** (`layout.tsx:4,38`). It is a devDependency imported statically and only conditionally rendered. If production installs omit devDependencies, the build may fail on the import (potential risk), and otherwise it may remain in the production graph unless tree-shaken. Severity: Low. Recommendation: load it with `next/dynamic` inside the development check, or move it to dependencies.

### F.2 Architecture, organization and duplication

12. **Oversized files.** `settings-dialog.tsx` (1,355 lines, seven unrelated sections), `chat.tsx` (770 lines, mixing persistence, upload, session recovery, UI side-effects and rendering), `prompt-menu.tsx` (752 lines, mixing data fetching/caches and rendering). Why: hard to test and review; changes ripple. Severity: Medium. Recommendation: split settings into `settings/*.tsx` per section, extract `useChatSession`/`useAttachment` hooks from `chat.tsx`, and move caches from `prompt-menu.tsx` into `lib/`.
13. **Duplicated logic.** (a) The "connect app" POST + redirect in `prompt-menu.tsx:633-641`, `settings-dialog.tsx:490-500`, `open-requests.tsx:283-291`. (b) `RUNNING` state set in `messages.tsx:163` and `subagents.tsx:90`. (c) Modes list in `chat.tsx:111` (`MODES`) and `pickers.tsx:50`. (d) Avatar-initials code in `nav-user.tsx:53-58` and `settings-dialog.tsx:216-221`. (e) IndexedDB wrapper in `data.ts:37-54` and `lib/chat-cache.ts`. (f) JWT payload decoding in `data.ts:25-36` and `lib/auth-client.ts`. (g) Duplicate `App`/`Skill` types in `prompt-menu.tsx` and `settings-dialog.tsx`. Severity: Low-Medium.
14. **Module-level mutable singletons** (`subagents.tsx` `source`, `messages.tsx` `pendingSince`, many module caches). `useSubagents` has an effect with no dependency array that sets the global and notifies every listener after every render (`subagents.tsx:37-42`), causing extra re-renders of all subscribed rows; and two simultaneously mounted `Chat` instances (not currently the case) would overwrite each other. `pendingSince` is shared global timing state. Severity: Low-Medium (potential risk). Recommendation: React context or a store keyed by chat; set the source only when `agent` identity changes.
15. **Placeholder and dead UI shipped to all users**: `nav-groups.tsx` (fake groups, dead "+", "Ctrl N" hints, forced active state), static sidebar search (`app-sidebar.tsx:82-94`), "Ctrl K" and "/" hints with no handlers, thumbs up/down with no persistence (`messages.tsx:468-509`), `ChatStats` hidden when no runs. Why: misleading UX. Severity: Medium (product), Low (technical). Recommendation: hide behind a flag or remove until built.
16. **Inconsistent `cn` import**: `login-form.tsx` and `settings-dialog.tsx` import from the `cn` npm package directly; the rest use `@/lib/utils` which re-exports it. Severity: Low.
17. **Orchestration in the browser**: `start-run.ts` creates the eve session, saves the id, and sends the prompt from the client in 3-4 sequential requests. A failure after `sessions.create()` and before the PATCH leaves an orphan session/run (the error toast shows but the run record may remain "running"; server behavior unknown). Severity: Low-Medium (potential risk).

### F.3 Type safety

18. **Casts at trust boundaries.** `events as UseEveAgentOptions["initialEvents"]` (`chat.tsx:213`), `body as Skill`, `(await res.json()) as AppsPage`, `r.repeat as Repeat`, `res.json() as { id: string }` (`create-dialog.tsx:64`), `part.input as Record<string, unknown>`, `(out as SearchOutput).results ?? []`. The RPC client already supplies types in many of these; manual casts bypass them. `Saved.events: unknown[]` loses typing in `saved-chat.tsx`. Severity: Low-Medium. Recommendation: use the inferred RPC types or Zod/valibot parsing at boundaries.
19. **TypeScript version mismatch**: web `typescript ^5` versus root `typescript 7.0.2`. Which one `next build` uses is unknown. Severity: Low (potential risk).
20. **`defaultStyles[ext as keyof typeof defaultStyles]`** (`file-card.tsx:116`) and `(e.target.value)` handler typing in `edit-panel.tsx:74` use loose types. Low.

### F.4 Error handling

21. **Unhandled rejection**: `routine-page.tsx:141-148` `toggle()` does not `.catch()` the PATCH (a network failure rejects the async click handler). Compare `decide()`/`remove()` which catch. Severity: Low.
22. **Thrown render error for load failure** (`saved-chat.tsx:77`). With no `error.tsx` in `app/dashboard`, the error bubbles to `global-error.tsx`, which replaces the whole page (sidebar included) with a generic, un-resettable "Application error" (it has no `reset`, no logging). A transient network failure opening a chat therefore breaks the entire UI until reload. Severity: Medium. Recommendation: add `app/dashboard/error.tsx` with a retry, render an inline error in `SavedChat`, and make `global-error` accept `error`/`reset` and report.
23. **Silent catches**: `catch {}` or `.catch(() => {})`/`.catch(() => [])` are used widely: `chat.tsx:156` (saveSession loop), `computer-panel.tsx:54`, `prompt-menu.tsx`, `open-requests.tsx:280`, `data.ts`. Most are intentional ("fail soft") and commented, but they hide diagnosable failures; no client-side logging or error reporting exists anywhere in the slice. Severity: Low-Medium.
24. **Upload errors lack detail**: `chat.tsx:288` shows only "Upload failed" with no reason (size, type, 413, expired link). Severity: Low.
25. **No dead-session test coverage** for the reseed flow (see F.8). Severity: Medium (risk concentrated in `chat.tsx`).

### F.5 Validation

26. Client validation is limited to HTML attributes (`required`, `maxLength`, `minLength`, `type=url`); there is no client-side file size/type check before requesting upload URLs (`chat.tsx:270-291`), no recording length limit in `voice.ts`, and no client check on the MCP URL being `https://` (the UI text says "an https:// URL" but only `type="url"` is enforced; backend enforcement is unknown). Severity: Low.
27. `useStored` accepts any `byok:`-prefixed model id from `localStorage` without checking the user's providers (`chat.tsx:242`); the agent falls back to the free model per the comment. Low.

### F.6 Performance

28. **Large client bundle surfaces.** Static imports of `eve/*`, `streamdown`, `react-file-icon`, and the doc viewer are partially mitigated: `FileViewer` and xterm/heic-to are dynamically imported. `settings-dialog.tsx` (41 KB) is statically imported into `nav-user.tsx` and therefore loaded with the dashboard even though it renders only on demand. Severity: Low-Medium. Recommendation: `next/dynamic` the dialog.
29. **Re-render hot spots (potential risk).** The per-render loop over all messages and parts in `chat.tsx:355-370`, `startOrder(agent.events)` over every event on every render (`chat.tsx:313`), and `splitTurn` in every `AssistantMessage` render. React Compiler is enabled (`next.config.ts`) which mitigates but does not eliminate this for long chats; streaming deltas trigger frequent updates. Rendering is limited to the newest 50 messages, which helps. Severity: Low-Medium.
30. **Polling**: `data.ts` polls the routine page every 4 s while a run is active or ended within 90 s (visible tab only); `computer-panel.tsx` retries every 2 s up to 15 times. These are bounded and commented. Acceptable.
31. `ChatHistory` loads all chats with no pagination; `chat-history.tsx` also rewrites the IndexedDB list on every list change. Severity: Low (grows with usage; backend limit unknown).
32. `chat.tsx:501` `key` remount: `SavedChat` keys `<Chat>` by `sessionId:events.length`, so any change in event count remounts the whole chat (drops input draft/upload state). It occurs only on load transitions (cache to fresh), but a remount mid-typing is possible. Severity: Low.
33. Stale `ChatStats` division: `lastInput / contextWindow` yields Infinity if a model reports `contextWindow` 0; the ring uses `Math.min(context,1)` but the printed percentage does not (`chat-stats.tsx:99`). Low.

### F.7 Accessibility

34. `chat.tsx:639` sets `aria-expanded` on a plain `<textarea>` without a `combobox` role (invalid ARIA usage); the menu is `role="listbox"` with button `role="option"` children and `aria-selected`, but focus stays in the textarea without `aria-activedescendant`/`aria-controls`, so screen readers do not announce the active suggestion. Severity: Medium.
35. `prompt-menu.tsx:703-717`: a `<span role="button" tabIndex={-1} onKeyDown={() => {}}>` "Connect" nested inside an option button is not keyboard-reachable and the empty key handler is a lint workaround. Severity: Low-Medium.
36. `file-card.tsx:87-93`: the compact clickable card handles only Enter (not Space) for `role="button"`. Low.
37. `computer-panel.tsx:131-135`: expanded overlay is `aria-hidden` and not a modal dialog (no focus trap; Escape works via a window listener). Low.
38. `right-panel.tsx:124-131` the tab close button is `invisible` until hover/active/focus (`focus-visible:visible` exists, good); Close buttons are only keyboard-reachable once visible. Low.
39. Positive: skeletons use `role="status"`/`aria-label`; icon-only buttons have `aria-label`; reduced-motion handled for the sweep and loader; `sr-only` text in stats. `login-form.tsx` uses `role="alert"` for errors.
40. Login heading says "Welcome back" even in Create-account mode (`login-form.tsx:55`). Low.

### F.8 Testing

41. **Only one test file** (`components/chat/split-turn.test.ts`, 3 cases) for ~45 files, and `apps/web/package.json` has no `test` script. Root `test` is `turbo run test`, which executes only packages defining one, so this test is likely not run in CI by Turbo (potential risk; whether CI invokes `bun test` directly is unknown). No tests for the session-recovery logic in `chat.tsx`, the prompt-menu token parser (`tokenOf`), `data.ts` caching/polling, `describeTiming`, or the file link cache. Severity: Medium. Recommendation: add `"test": "bun test"` to the web package and cover the pure functions first.

### F.9 Misc / dead code / consistency

42. `settings-dialog.tsx:97` `const groups = GROUPS;` is a redundant alias; `autoFocus={i === 0}` on a field lacks the `biome-ignore` used elsewhere (`settings-dialog.tsx:1302`). Low.
43. Comment markers like `// ponytail:` (e.g. `app-sidebar.tsx:82`, `computer-panel.tsx:236`, `right-panel.tsx:269`) document deliberate shortcuts, a good practice, but the shortcuts listed are open tech debt (see G).
44. `globals.css` references a `shimmer` utility that is not defined in this file (source unknown). Low.
45. Global `button:not([data-slot]):hover { opacity: .75 }` (`globals.css:255`) is a broad side-effect that components must opt out of (`prompt-menu.tsx:677` notes this). Low.
46. `run-chat.tsx` and routine pages do not verify on the client that `chatId` belongs to `routineId`; relies on the backend. Low (potential risk).

---

## G. Overall Assessment

### Done well
- Clear design commentary: nearly every non-obvious decision (Next bug workarounds, resume semantics, link TTLs, cache ownership) is explained in code comments.
- Strong chat resilience: IndexedDB-first load, ownership check against the backend, event-delta stripping, dead-session reseed, bounded retries, `followWhile` to avoid open streams.
- Sensible security touches: first-party auth cookie through proxy, bearer tokens with refresh-on-401, token in the first WebSocket message (not URL), `frame-ancestors 'none'`, secrets cleared from state, backend-signed presigned uploads, cache wipe on user change and logout, `rel="noopener"` on the sign-in link.
- Typed end-to-end API via Hono RPC; eve store as the single source of truth for conversation state.
- Good use of lazy loading for heavy libs (xterm, heic-to, doc viewer) and conservative network behavior (paused computer, visibility-aware polling).
- Reasonable accessibility basics and reduced-motion support.

### Needs improvement
- Error boundaries and error reporting (only `global-error`, no logging).
- Test coverage and CI wiring.
- Splitting very large files; de-duplicating shared patterns.
- CSP and URL-scheme validation for agent/tool-provided links.
- Accessibility of the prompt menu (combobox semantics).

### Technical debt
- Placeholder Groups and unwired search/shortcuts/votes in the sidebar and message actions.
- Module-level singletons and caches that need explicit invalidation calls (`clearApps`, `clearSkills`, `clearMcp`, `changeProviders`), easy to forget when adding writers.
- Browser-orchestrated routine start, per-feature IndexedDB boilerplate, and manual response casts.
- "Test mode" Custom connectors and several `ponytail` shortcuts (terminal resize, uptime wrap, 5-minute chat freshness, memory-lock only for the current tab).

### Weaknesses and scalability
- Rendering cost grows with chat length (full-event processing per render; pagination only limits DOM).
- Sidebar chat list is unpaginated; the settings app list is paged. Cross-tab/device staleness (5 min) is a known trade-off.
- Multi-tab consistency relies on events and caches without a shared channel (`BroadcastChannel` not used).

### Prioritized action items
1. Add `app/dashboard/error.tsx` (with retry) and make `SavedChat` fail inline; upgrade `global-error.tsx` to use `error`/`reset` and report (F.22).
2. Add a real CSP and a shared safe-URL helper for tool/agent/backend-provided links and redirects; verify Streamdown's sanitization (F.1-F.3).
3. Wire `test` script for `apps/web` and add tests for `splitTurn` edge cases, `tokenOf`, `describeTiming`, `data.ts` freshness/polling and chat-session recovery (F.41).
4. Clear all per-user client storage on sign-out and on forced re-login (`k4-routines`, `k4.links`) (F.5).
5. Refactor `settings-dialog.tsx`, `chat.tsx`, `prompt-menu.tsx` into smaller modules and extract duplicated helpers (connect-app, RUNNING set, IDB wrapper, JWT decode) (F.12-F.13).
6. Remove or flag placeholder UI (Groups, static search, fake shortcut hints, vote buttons) (F.15).
7. Fix accessibility of the prompt menu (combobox pattern, keyboard "Connect") (F.34-F.35).
8. Move `Agentation` behind `next/dynamic`/dev-only import; reconcile TypeScript versions (F.11, F.19).
9. Guard `decodeURIComponent` and add a `.catch` to `toggle()` (F.7, F.21).

---

## Coverage

### Files read completely (45)
- `apps/web/src/proxy.ts`
- `apps/web/src/app/api/auth/[...path]/route.ts`
- `apps/web/src/app/dashboard/chat/[id]/page.tsx`
- `apps/web/src/app/dashboard/chat/page.tsx`
- `apps/web/src/app/dashboard/layout.tsx`
- `apps/web/src/app/dashboard/routines/[id]/page.tsx`
- `apps/web/src/app/dashboard/routines/[id]/runs/[chatId]/page.tsx`
- `apps/web/src/app/global-error.tsx`
- `apps/web/src/app/globals.css`
- `apps/web/src/app/layout.tsx`
- `apps/web/src/app/login/page.tsx`
- `apps/web/src/app/page.tsx`
- `apps/web/src/components/app-sidebar.tsx`
- `apps/web/src/components/chat-history.tsx`
- `apps/web/src/components/chat/chat-cache-owner.tsx`
- `apps/web/src/components/chat/chat-not-found-toast.tsx`
- `apps/web/src/components/chat/chat-skeleton.tsx`
- `apps/web/src/components/chat/chat-stats.tsx`
- `apps/web/src/components/chat/chat.tsx`
- `apps/web/src/components/chat/file-card.tsx`
- `apps/web/src/components/chat/messages.tsx`
- `apps/web/src/components/chat/open-requests.tsx`
- `apps/web/src/components/chat/pickers.tsx`
- `apps/web/src/components/chat/prompt-menu.tsx`
- `apps/web/src/components/chat/saved-chat.tsx`
- `apps/web/src/components/chat/split-turn.test.ts`
- `apps/web/src/components/chat/split-turn.ts`
- `apps/web/src/components/chat/subagents.tsx`
- `apps/web/src/components/chat/voice.ts`
- `apps/web/src/components/computer-panel.tsx`
- `apps/web/src/components/dashboard-shell.tsx`
- `apps/web/src/components/file-viewer.tsx`
- `apps/web/src/components/login-form.tsx`
- `apps/web/src/components/nav-groups.tsx`
- `apps/web/src/components/nav-user.tsx`
- `apps/web/src/components/right-panel.tsx`
- `apps/web/src/components/settings-dialog.tsx`
- `apps/web/src/components/theme-provider.tsx`
- `apps/web/src/features/routines/create-dialog.tsx`
- `apps/web/src/features/routines/data.ts`
- `apps/web/src/features/routines/edit-panel.tsx`
- `apps/web/src/features/routines/routine-page.tsx`
- `apps/web/src/features/routines/routines-group.tsx`
- `apps/web/src/features/routines/run-chat.tsx`
- `apps/web/src/features/routines/start-run.ts`
- `apps/web/src/features/routines/timing.tsx`

### Binary / not text-readable
- `apps/web/src/app/favicon.ico` (15,086 bytes): binary icon, listed only.

### Read for context only (outside slice, not documented)
`apps/web/package.json`, `apps/web/next.config.ts`, `apps/web/src/lib/{api,auth-client,session,chat-ui,chat-cache,providers,utils}.ts`, `apps/web/src/lib/auth/server.ts`, root `package.json`, excerpts of `apps/backend/src/{auth,files,computer}.ts`.

### Unread / unverified items
- `.env*` files: intentionally not read (per instruction).
- `node_modules/streamdown`: not present in the checkout, so its sanitization defaults are **unknown**.
- Origin of the `shimmer` CSS class and behavior of the `components/ui/**` primitives (PART 1): **unknown**.
- Backend enforcement details for routines, `GET /api/files?key`, upload limits, MCP URL validation, and chat list size limits: **unknown** (not audited).
