# apps/web Audit, Part 1: Config, public, lib, hooks, components/ui

Scope: 57 tracked files under `apps/web` (root config, `public/*`, `src/lib/**`, `src/hooks/**`, `src/components/ui/**`). Part 2 covers `src/app/**`, `src/features/**`, `src/proxy.ts` and the non-ui `src/components/**`.
Method: every file below was read completely. No `.env` file is tracked (none appears in `git ls-files`), and none was read. Nothing was built, installed or run. Consumer claims come from grep over `apps/web/src`.

---

## A. Folder Overview

**Responsibility of this slice.** It holds the foundations the Next.js dashboard is built on:
1. Build and tooling config: `package.json`, `next.config.ts`, `tsconfig.json`, `components.json`, `.gitignore`.
2. Client and server plumbing in `src/lib`:
   - the typed Hono RPC client (`api.ts`);
   - Neon Auth client and server wiring (`auth-client.ts`, `auth/server.ts`, `session.ts`);
   - an IndexedDB chat cache (`chat-cache.ts`);
   - a zustand UI store (`chat-ui.ts`);
   - the user's model-provider loader (`providers.ts`);
   - the `cn` re-export (`utils.ts`).
3. One hook: `use-mobile.ts`.
4. 37 UI primitives in `src/components/ui`. They are shadcn "base-vega" components built on `@base-ui/react`, plus a few newer shadcn-registry chat components (attachment, bubble, message, message-scroller, questionnaire, trace, marker, code-block, empty, item, kbd, field, input-group).
5. Four unused create-next-app SVGs in `public/`.

**Connections to the rest of the monorepo.**
- `next.config.ts` wraps the config with `withEve` from the `eve` package and proxies `/eve/v1/*` to the agent in `apps/ai-agent` (`eveRoot: "../ai-agent"`).
- `lib/api.ts` imports the type `AppType` from the workspace package `backend/app` (`apps/backend`) and builds a Hono RPC client (`hc<AppType>`). The default URL is `NEXT_PUBLIC_API_URL`, falling back to `http://localhost:8787`.
- `lib/providers.ts` imports `findModel` and `ModelOption` from `@repo/shared/models`. `packages/shared/src/models.ts` exports `findModel`, `ModelOption`, `models` and others.
- `lib/auth/server.ts` and `lib/auth-client.ts` use `@neon/auth`. The server side reads `NEON_AUTH_BASE_URL` and `NEON_AUTH_COOKIE_SECRET`, and the client talks to this app's own `/api/auth` proxy. The backend and the agent are sent the JWT as `Authorization: Bearer`.
- `chat-cache.ts` and `chat-ui.ts` import types from `eve/client` and `eve/react`.

**Relation to Part 2.** Part 2's feature components (`chat/*`, `dashboard-shell`, `right-panel`, `settings-dialog`, `nav-user`, `chat-history`, and so on) and the app routes consume this slice.
- `lib/api.ts`, `auth-client.ts`, `chat-cache.ts`, `chat-ui.ts` and `providers.ts` are used mostly by `components/chat/*` and `components/*`, plus `features/routines/*`.
- `lib/session.ts` is used by `app/page.tsx` and `app/dashboard/layout.tsx`.
- `ui/*` are the building blocks for all of those.
- `src/app/globals.css` (Part 2) defines the Tailwind theme tokens and the custom utilities that `ui/*` relies on, such as `shimmer`, `scroll-fade-*`, `scrollbar-thin`, `scrollbar-none`, `no-scrollbar` and `cn-*`. It was not read in full, only grepped for `@import` lines.

---

## B. File-by-File Documentation

### B.1 Root config

#### `apps/web/package.json`
- **Contents.** The npm manifest for the private workspace package `web` 0.1.0. Scripts are only `dev`, `build` and `start`. It declares `packageManager: bun@1.4.4`, `ignoreScripts: [sharp, unrs-resolver]` and `trustedDependencies: [sharp, unrs-resolver]`.
- **Dependencies.**
  - UI and runtime: `@base-ui/react ^1.9.0`, `@shadcn/react ^0.3.1`, `class-variance-authority ^0.7.1`, `cn ^0.5.2`, `lucide-react ^1.73.0`, `next 16.4.6`, `react` and `react-dom 19.3.0`, `next-themes ^0.4.6`, `react-resizable-panels ^4`, `sonner ^2.0.8`, `streamdown ^2.7.1`, `tw-animate-css ^1.4.0`, `zustand ^5.1.0`.
  - Document and file handling: `@iamjariwala/react-doc-viewer 1.9.0`, `react-file-icon 1.6.0`, `heic-to 1.6.7`.
  - Terminal: `@xterm/xterm ^6.0.0`, `@xterm/addon-attach ^0.12.0`, `@xterm/addon-fit ^0.11.0`.
  - Auth, API and agent: `@neon/auth ^0.8.2`, `hono 4.13.18`, `eve 1.0.0-rc.18`, `shadcn ^4.23.0`.
  - Workspace: `@repo/shared`, `backend` (both `workspace:*`).
- **Dev dependencies.** `@tailwindcss/turbopack 4.3.3`, `tailwindcss 4.3.3`, `babel-plugin-react-compiler 1.0.0`, `typescript ^5`, `@types/node ^20`, `@types/react ^19`, `@types/react-dom ^19`, `@types/react-file-icon ^1.0.5`, `agentation ^3.1.2`.
- **Notes.**
  - There is no `test`, `lint` or `typecheck` script here, and no eslint config is tracked. Linting and format live at the repo root (biome 2.6.7, see E).
  - `@neon/env` is declared only in the root `package.json`.
  - `shadcn` appears in `dependencies`. `shadcn/tailwind.css` is imported from `globals.css`, so this dependency is needed at build time. No TS import of `"shadcn` exists in `src`.
  - `ignoreScripts` is not a standard `package.json` field in npm or bun. Whether bun honours it is unknown. `trustedDependencies` is a bun feature.
  - `hono` is imported only as `hono/client` in `lib/api.ts`.
  - `typescript ^5` here versus `typescript 7.0.2` at the repo root.

#### `apps/web/next.config.ts`
- **What it does.**
  - Enables `reactCompiler: true`.
  - Redirects `/dashboard` to `/dashboard/chat` (temporary, `permanent: false`).
  - Sets security headers on every path: `Content-Security-Policy: frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`.
  - Sets Turbopack `root` to the monorepo root (`path.join(__dirname, "../..")`).
  - Registers a Turbopack rule that sends `*.css` through the `@tailwindcss/turbopack` loader.
  - Exports `withEve(nextConfig, { eveRoot: "../ai-agent" })`.
- **Implementation notes.**
  - A comment records that `cacheComponents` is intentionally off because of Next.js issue #94750 (about 1 in 8 chat loads hung in `next start`). That is evidence only for what the comment says; the issue itself was not verified.
  - A comment says the redirect is a config redirect rather than `redirect()` in a page.
  - The only CSP directive is `frame-ancestors`. There is no `script-src`, `default-src`, HSTS or `Permissions-Policy`.

#### `apps/web/tsconfig.json`
- **Settings.**
  - `target: ES2017`, `lib: [dom, dom.iterable, esnext]`.
  - `strict: true`, `noEmit`, `moduleResolution: bundler`, `isolatedModules`, `jsx: react-jsx`, `incremental`, `allowJs`, `skipLibCheck`.
  - The `next` TS plugin.
  - Path alias `@/*` to `./src/*`.
- **Include and exclude.** It includes `next-env.d.ts`, `**/*.ts`, `**/*.tsx`, `.next/types/**` and `.next/dev/types/**`. It excludes `node_modules` and `**/*.test.ts`.
- **Consequence.** `split-turn.test.ts` is excluded from typechecking, so the only test file in this app is not type-checked by `tsc`. Part 2 owns that file.

#### `apps/web/components.json`
- **Contents.** The shadcn CLI config: `style: "base-vega"`, `rsc: true`, `tsx: true`, Tailwind CSS file `src/app/globals.css`, `baseColor: neutral`, `cssVariables: true`, `iconLibrary: lucide`, `rtl: false`, `menuColor: default`, `menuAccent: subtle`, `registries: {}`.
- **Aliases.** `components` is `@/components`, `utils` is `@/lib/utils`, `ui` is `@/components/ui`, `lib` is `@/lib`, `hooks` is `@/hooks`.
- **Notes.**
  - The Tailwind `config` is empty, which means Tailwind v4.
  - The `utils` alias points to `@/lib/utils`, but most generated ui files import `cn` straight from the `"cn"` package (see F).

#### `apps/web/.gitignore`
- **Contents.** The standard create-next-app ignore list: node_modules, `.pnp*`, `.yarn/*` (with exceptions), `/coverage`, `/.next/`, `/out/`, `/build`, `.DS_Store`, `*.pem`, debug logs, `.env*`, `.vercel`, `*.tsbuildinfo`, `next-env.d.ts`.
- **Observations.** `.env*` is ignored, which is good. `tsconfig.tsbuildinfo` exists on disk but is ignored by `*.tsbuildinfo`.

#### `apps/web/AGENTS.md`
- **Contents.** An auto-generated block from `next dev` ("This is NOT the Next.js you know"). It tells agents to read `node_modules/next/dist/docs/` before writing code.
- **Notes.** It is wrapped in `BEGIN/END:nextjs-agent-rules` markers. The file says the block is re-added by `next dev` if removed.

#### `apps/web/README.md`
- **Contents.** The unmodified create-next-app README: getting started, Geist font, Learn More, Deploy on Vercel.
- **Notes.**
  - It says to edit `app/page.tsx` (the real path is `src/app/page.tsx`).
  - It says nothing about this app's actual setup: eve, backend, Neon Auth, env vars, workspace commands. See F.

### B.2 `public/`
All four are SVG (text) files from the create-next-app template.

| File | Content |
|---|---|
| `public/file.svg` | 16x16 grey (#666) document icon. |
| `public/globe.svg` | 16x16 grey globe icon with a clipPath. |
| `public/next.svg` | Next.js wordmark, 394x80, black fill. |
| `public/window.svg` | 16x16 grey browser-window icon. |

A grep for `file.svg`, `globe.svg`, `next.svg` and `window.svg` in `src` returned no references. They look like unused template leftovers.

### B.3 `src/hooks`

#### `src/hooks/use-mobile.ts`
- **Export.** `useIsMobile(): boolean`.
- **How it works.**
  - Breakpoint constant is 768. A `matchMedia('(max-width: 767px)')` listener sets state from `window.innerWidth`.
  - State starts `undefined`, so the hook returns `false` on the server and on the first client render.
  - It is stock shadcn.
- **Consumers.** `ui/sidebar.tsx` and `components/dashboard-shell.tsx`.
- **Implication.** There is a one-frame desktop-layout flash on mobile after hydration (potential risk, inferred from the code).

### B.4 `src/lib`

#### `src/lib/utils.ts`
- **Contents.** One line: `export { cn } from "cn";`.
- **Notes.** The `cn` package 0.5.2 is, per its `package.json` description, a "drop-in replacement for clsx + tailwind-merge" from shadcn-ui. Only 5 files import `cn` via `@/lib/utils`: `app/layout.tsx`, `chat/file-card.tsx`, `chat/prompt-menu.tsx`, `ui/glide.tsx`, `ui/resizable.tsx`. 36 files import it directly from `"cn"`.

#### `src/lib/api.ts`
- **Exports.** `API_URL`, `api` (typed Hono client), `CHATS_CHANGED` (`"chats-changed"`), `notifyChatsChanged()`.
- **How the client works.**
  - `hc<AppType>(API_URL, { fetch })` uses a custom `fetch`. Each call sets `authorization: Bearer <token>`, with the token from `getToken()`. If the user is signed out the header becomes `Bearer ` (empty token).
  - On a 401 it calls `forgetToken()` and retries once.
  - A comment says request bodies are JSON strings and safe to resend.
- **Event helper.** `notifyChatsChanged` dispatches a `window` event so the sidebar reloads the chat list.
- **Consumers.**
  - `API_URL` is used in `chat/voice.ts`, `right-panel.tsx`, `settings-dialog.tsx`.
  - `CHATS_CHANGED` is listened for in `chat-history.tsx`, and `notifyChatsChanged` is called from `chat/chat.tsx`.
- **Details.** `api` is used directly by `chat-cache.ts` and `providers.ts`. `NEXT_PUBLIC_API_URL` is exposed to the browser by design.

#### `src/lib/auth-client.ts`
- **Exports.** `authClient` (`createAuthClient()` from `@neon/auth/next`), `forgetToken()`, `getToken()`.
- **How token caching works.**
  - It caches the JWT in module state `{token, exp}`. `expiresAt` decodes the JWT payload with `atob` (base64url-normalised, no signature check) to get `exp` in milliseconds.
  - The cached token is reused until 60 s before expiry. A single in-flight `refreshing` promise is shared by concurrent callers.
  - On failure (no token, or an exception) it clears the cache and, if the path is not `/login`, calls `window.location.assign("/login")`, then returns `undefined`.
  - The `catch {}` is silent.
- **Consumers.** `login-form.tsx`, `nav-user.tsx`, `chat/chat.tsx`, `chat/voice.ts`, `right-panel.tsx`, `settings-dialog.tsx`, `features/routines/data.ts`, `features/routines/start-run.ts`.
- **Details.**
  - `"use client"` file, so it is browser-only.
  - A `data?.token` of `undefined` for any reason (including a transient network error) causes a hard redirect to `/login`.
  - The comment says that failure means the session cookie was refused (expired or deleted user). That is stated by the author, not verified.

#### `src/lib/auth/server.ts`
- **Export.** `auth = createNeonAuth({ baseUrl, cookies: { secret } })`.
- **How it works.** It reads `NEON_AUTH_BASE_URL` and `NEON_AUTH_COOKIE_SECRET` with `as string` casts, so there is no runtime check that they are set. A comment says this app proxies `/api/auth/*` to Neon so the cookie lives on this origin.
- **Consumers.** `lib/session.ts`. The `app/api/auth/[...path]` route (Part 2) presumably uses it. That was not read here, so this is unverified.

#### `src/lib/session.ts`
- **Export.** `getSession()` returns `{ user }` or `null`, from `auth.getSession()`.
- **Notes.** A comment says it is runtime-only (reads cookies) and must be called inside `<Suspense>`. Used by `app/page.tsx` and `app/dashboard/layout.tsx`.

#### `src/lib/chat-cache.ts`
- **Purpose.** A per-browser IndexedDB cache (`k4-chats` v1, object store `chats`) of saved chats, so reopening a chat shows it at once and only newer turns are streamed from eve. One user per browser.
- **Types.** `CachedChat { session: ClientSessionState; events: SessionStreamEvent[] }`, `CachedListItem { id, title }`.
- **Functions.**
  - `getCachedChat`, `putCachedChat`, `dropCachedChat`, `clearChatCache`, `getCachedList`, `putCachedList`.
  - `claimChatCache(userId)`. It wipes the store if the stored `__owner` differs, then writes the owner. Every other call awaits the `claimed` promise so a page cannot read another user's data first.
  - `lastLine(events)`, `recorded(events)`.
  - `checkChat(id, after?)`, `forgetChatCheck(id)`, `clearChatChecks()`.
- **Details.**
  - `request()` opens the database on every operation and closes it when the transaction completes. That costs one `indexedDB.open` per call.
  - `run()` swallows all errors and returns `undefined`. That is deliberate fail-soft per the header comment, but real failures such as quota errors are invisible.
  - `recorded()` drops `content.delta`, `call.input` and `call.progress` events before caching.
  - `checkChat` dedupes backend `GET /api/chats/:id` calls per `(id, after)` for 5 minutes, which the code marks as a "shortcut". Failed calls are evicted. Note that the cached promise holds `{status, body}` for non-ok responses too, since it only evicts on rejection.
  - The `ChatResponse` type is derived with a nested conditional on `ReturnType` of the RPC `$get`.
- **Consumers.** `chat/chat.tsx`, `chat/saved-chat.tsx`, `chat/chat-cache-owner.tsx`, `chat/split-turn.ts`, `chat-history.tsx`, `nav-user.tsx` (clear on sign-out), `features/routines/routine-page.tsx`.
- **Security note.** Chat history is stored in plaintext IndexedDB. The cache is wiped on sign-out (`clearChatCache` is used in `nav-user.tsx`) and when another user claims it.

#### `src/lib/chat-ui.ts`
- **Purpose.** A zustand store (`create`) for UI state that must survive remounts. The conversation itself stays in eve's `useEveAgent` store, per the file comment.
- **State.** `open`, `memoryBusy`, `computerBusy`, `computerSession`, `chatId`, `computerSteps` (`EveToolPart[]`), `panelTab` (default `"start"`), `panelTabs`, `viewFile`, `openFiles`.
- **Exports.**
  - Hooks: `useManualOpen(key)`, `useMemoryBusy`, `useComputerBusy`, `useComputerSession`, `useChatId`, `useComputerSteps`, `usePanelTab`, `usePanelTabs`, `useViewFile`, `useOpenFiles`.
  - Setters and actions: `setMemoryBusy`, `setComputerBusy`, `setComputerSession(session, chatId?)`, `setComputerSteps`, `setPanelTab`, `openPanelTab`, `closePanelTab` (also removes the file entry), `openFile`.
  - Type: `ViewFile {key, name, type?}`.
- **Implementation notes.**
  - It is a single global store with module-level singletons, not per-chat. Comments flag the "tab only" limitation as a shortcut.
  - `closePanelTab` falls back to `["start"]`.
  - `openFile` creates tab ids of the form `file:<key>`.
  - `useManualOpen` returns a fresh `set` closure per render.
- **Consumers.** Verified by grep: `chat/chat.tsx`, `chat/messages.tsx`, `chat/subagents.tsx`, `chat/file-card.tsx`, `computer-panel.tsx`, `dashboard-shell.tsx`, `right-panel.tsx`, `settings-dialog.tsx`, `features/routines/edit-panel.tsx`. Every export has at least one consumer.

#### `src/lib/providers.ts`
- **Purpose.** The user's own model providers (Settings, Model providers), loaded once per page load and shared.
- **Types.** `Field`, `Provider` (kinds `key | template | bedrock | vertex | azure | custom`; `saved` holds a hint and plain config, "secrets never come back"), plus an internal `State { providers, models }`.
- **Exports.**
  - `getProviders()` memoises a `GET /api/me/providers` promise and returns empty lists on a non-ok response or an error.
  - `changeProviders()` clears the memo and dispatches the `k4:providers-changed` event.
  - `useOwnModels()` is a hook that keeps the connected models fresh by listening for that event.
  - `modelIn(own, id)` looks in the user's models first, then `findModel` from `@repo/shared/models`.
- **Details.** The `r.json() as State` is an unchecked cast. Failures are swallowed into empty lists, so the UI cannot distinguish "no providers" from "request failed".
- **Consumers.** `chat/chat.tsx`, `chat/pickers.tsx`, `settings-dialog.tsx`.

### B.5 `src/components/ui` (37 files)

General: all use `data-slot` attributes and the `cn` helper from the `"cn"` package. Most wrap `@base-ui/react` primitives (the shadcn "base-vega" style), not Radix. Formatting is mixed: about 15 files use tabs and semicolons (biome-formatted), while about 22 use 2-space indent and no semicolons (shadcn-registry default). "Consumers" below comes from a grep for `components/ui/<name>"` outside the file itself. `components/ui/*` consumers are noted explicitly.

#### `ui/attachment.tsx`
- **Contents.** An attachment chip system: `Attachment` (a div with `state` of `idle | uploading | processing | error | done`, size `default|sm|xs`, orientation `horizontal|vertical`), `AttachmentMedia` (variants `icon|image`), `AttachmentContent`, `AttachmentTitle`, `AttachmentDescription`, `AttachmentActions`, `AttachmentAction` (a ghost icon `Button`), `AttachmentTrigger` (a `useRender` button overlay) and `AttachmentGroup` (a horizontal snap scroller).
- **Dependencies.** `@base-ui/react` (`merge-props`, `use-render`), `class-variance-authority`, `cn`, `Button`.
- **Notes.**
  - It is not a stock shadcn primitive (a newer registry component).
  - It uses custom utilities `shimmer`, `scroll-fade-x`, `scrollbar-none`, which must be defined in `globals.css`.
  - `AttachmentAction` has a redundant `cn(className)`.
- **Consumers.** `chat/chat.tsx`.

#### `ui/avatar.tsx`
- **Exports.** `Avatar` (sizes `default|sm|lg`), `AvatarImage`, `AvatarFallback`, `AvatarBadge`, `AvatarGroup`, `AvatarGroupCount`, built on `@base-ui/react/avatar`.
- **Consumers.** 2 files outside ui.

#### `ui/badge.tsx`
- **Exports.** `Badge` (via `useRender`, so it can render another element) and `badgeVariants`. Variants: default, secondary, destructive, outline, ghost, link.
- **Consumers.** 3 files outside ui.

#### `ui/breadcrumb.tsx`
- **Exports.** `Breadcrumb`, `BreadcrumbList`, `BreadcrumbItem`, `BreadcrumbLink` (`useRender`), `BreadcrumbPage`, `BreadcrumbSeparator`, `BreadcrumbEllipsis`.
- **Consumers.** None found. This file is unused.

#### `ui/bubble.tsx`
- **Exports.** `BubbleGroup`, `Bubble` (variants default/secondary/muted/tinted/outline/ghost/destructive; `align` start/end), `BubbleContent` (`useRender`), `BubbleReactions` (side and align variants).
- **Notes.**
  - The `tinted` variant uses CSS relative-colour syntax `oklch(from var(--primary) ...)`, which needs a recent browser.
  - Not stock shadcn.
- **Consumers.** `chat/messages.tsx` (uses `Bubble` and `BubbleContent`). `BubbleGroup` and `BubbleReactions` have no importer.

#### `ui/button.tsx`
- **Exports.** `Button` (base-ui `Button` primitive) and `buttonVariants`. Variants: default, outline, secondary, ghost, destructive, link. Sizes: default, xs, sm, lg, icon, icon-xs, icon-sm, icon-lg.
- **Notes.**
  - Passes `className` into `buttonVariants` and then through `cn` again.
  - Default size is `h-9`.
- **Consumers.** 21 files, including 8 other ui files. It is the most used primitive.

#### `ui/card.tsx`
- **Exports.** `Card` (size `default|sm`), `CardHeader`, `CardTitle`, `CardDescription`, `CardAction`, `CardContent`, `CardFooter`.
- **Notes.**
  - Uses CSS variable `--card-spacing` and `font-heading`.
  - `CardContent` has a customised `flex flex-col gap-3`.
- **Consumers.** 3 files.

#### `ui/code-block.tsx`
- **Exports.** `CodeBlock` (variants default/destructive, size default/sm), `CodeBlockHeader`, `CodeBlockTitle`, `CodeBlockActions`, `CodeBlockCopyButton`, `CodeBlockContent`, `CodeBlockLine`, `CodeBlockFooter`.
- **How it works.**
  - The copy button uses `navigator.clipboard.writeText` (errors swallowed) and an `aria-live` region that announces "Copied".
  - `CodeBlockContent` can split a string child into numbered lines.
  - The `pre` has `tabIndex={0}` (keyboard-scrollable).
- **Notes.**
  - `CodeBlockLine` `key={index}` is fine for static lines.
  - The icons are written with empty self-closing JSX spread over lines.
- **Consumers.** `chat/messages.tsx` and `chat/open-requests.tsx` use `CodeBlock` and `CodeBlockContent` only. The rest of the exports have no importer.

#### `ui/collapsible.tsx`
- **Exports.** `Collapsible`, `CollapsibleTrigger`, `CollapsibleContent` (base-ui `Collapsible`, `Panel`).
- **Consumers.** 2 files outside ui, plus `ui/trace.tsx`.

#### `ui/dialog.tsx`
- **Exports.** `Dialog`, `DialogTrigger`, `DialogPortal`, `DialogClose`, `DialogOverlay`, `DialogContent` (with an optional X close button, `showCloseButton` default true), `DialogHeader`, `DialogFooter`, `DialogTitle`, `DialogDescription`.
- **Notes.** `DialogTitle` has the class `cn-font-heading` (a non-Tailwind class that must be defined in `globals.css`, otherwise it has no effect; the css was not fully read, so this is unknown). It is the only unusual token here.
- **Consumers.** 3 files.

#### `ui/dropdown-menu.tsx`
- **Exports.** `DropdownMenu`, `Portal`, `Trigger`, `Content`, `Group`, `Label`, `Item` (variant `default|destructive`, `inset`), `Sub`, `SubTrigger`, `SubContent`, `CheckboxItem`, `RadioGroup`, `RadioItem`, `Separator`, `Shortcut`. Based on base-ui `Menu`.
- **Notes.** `DropdownMenuContent` has `w-(--anchor-width)` (menu width follows its trigger), which is a base-vega choice.
- **Consumers.** 2 files.

#### `ui/empty.tsx`
- **Exports.** `Empty`, `EmptyHeader`, `EmptyTitle`, `EmptyDescription`, `EmptyContent`, `EmptyMedia` (variants default/icon).
- **Notes.**
  - `EmptyDescription` is typed as `<p>` props but renders a `<div>`.
  - There is no `"use client"`, and `React` types are used without an import (global JSX types).
- **Consumers.** 3 files.

#### `ui/field.tsx`
- **Exports.** `Field` (orientation vertical/horizontal/responsive), `FieldSet`, `FieldLegend`, `FieldGroup`, `FieldContent`, `FieldLabel`, `FieldTitle`, `FieldDescription`, `FieldSeparator`, `FieldError`.
- **How `FieldError` works.** It dedupes messages by `message` and renders a single message or a bulleted list.
- **Notes.**
  - `FieldTitle` renders with `data-slot="field-label"` (same slot as `FieldLabel`; this is an observable quirk, possibly a stock one).
  - `FieldError` uses `==` for length comparison.
  - The `@container` queries rely on Tailwind v4.
- **Consumers.** 3 files. It imports `Label` and `Separator`.

#### `ui/glide.tsx`
- **Purpose.** A custom (non-shadcn) component. One highlight element that glides to the hovered or keyboard-focused item inside its parent.
- **How it works.**
  - It marks the parent `data-glide`, sets `isolation: isolate` and, if static, `position: relative`, and listens for `pointerover`, `focusin`, `pointerleave` and `focusout`.
  - A comment says `globals.css` turns the items' own hover background off inside `data-glide`.
  - It stays visible while a `[data-popup-open]` item exists.
  - The `items` prop is a CSS selector.
- **Details.**
  - It mutates the parent's DOM attributes and styles imperatively, with no cleanup of those attributes on unmount (only the listeners are removed).
  - `aria-hidden`, `motion-reduce:transition-none`.
  - Imports `cn` from `@/lib/utils`.
- **Consumers.** 5 files: `app-sidebar.tsx`, `chat/pickers.tsx`, `nav-user.tsx`, `right-panel.tsx`, `settings-dialog.tsx`.

#### `ui/hover-card.tsx`
- **Exports.** `HoverCard`, `HoverCardTrigger`, `HoverCardContent` (base-ui `PreviewCard`).
- **Consumers.** None found. Unused.

#### `ui/input-group.tsx`
- **Exports.** `InputGroup`, `InputGroupAddon` (align inline-start/end, block-start/end; clicking focuses the first `input` in the parent), `InputGroupButton`, `InputGroupText`, `InputGroupInput`, `InputGroupTextarea`.
- **Notes.** The addon click handler focuses `input` only, not a textarea, even though `InputGroupTextarea` exists.
- **Consumers.** `chat/chat.tsx`, `chat/pickers.tsx` (`InputGroupButton`).

#### `ui/input.tsx`
- **Exports.** `Input` (wraps base-ui `Input`, `h-9`, `text-base md:text-sm`).
- **Consumers.** 6 files, including `ui/input-group.tsx` and `ui/sidebar.tsx`.

#### `ui/item.tsx`
- **Exports.** `ItemGroup` (`role="list"`), `ItemSeparator`, `Item` (`useRender`; variants default/outline/muted; sizes default/sm/xs), `ItemMedia` (default/icon/image), `ItemContent`, `ItemTitle`, `ItemDescription`, `ItemActions`, `ItemHeader`, `ItemFooter`.
- **Notes.** `ItemGroup` has `role="list"` but `Item` is not given `role="listitem"` (a minor a11y point).
- **Consumers.** `features/routines/routine-page.tsx`.

#### `ui/kbd.tsx`
- **Exports.** `Kbd`, `KbdGroup`. The latter renders a `<kbd>` element, not a div, although it is typed for a div.
- **Consumers.** 3 files.

#### `ui/label.tsx`
- **Exports.** `Label`, a plain `<label>`.
- **Consumers.** 1 file, plus `ui/field.tsx`.

#### `ui/marker.tsx`
- **Exports.** `Marker` (variants default/separator/border), `MarkerIcon`, `MarkerContent`, `markerVariants`.
- **Notes.** `markerVariants` has no `defaultVariants`; the component supplies a default of `"default"`.
- **Consumers.** None found. Unused.

#### `ui/message-scroller.tsx`
- **Exports.** `MessageScrollerProvider`, `MessageScroller`, `MessageScrollerViewport`, `MessageScrollerContent`, `MessageScrollerItem`, `MessageScrollerButton`, and re-exported hooks `useMessageScroller`, `useMessageScrollerScrollable`, `useMessageScrollerVisibility`. All wrap `@shadcn/react/message-scroller`.
- **Notes.**
  - The viewport uses `contain-content`.
  - Items use `content-visibility: auto` with `contain-intrinsic-size`, which helps long chats but can produce scroll-position jumps (potential risk).
  - The scroll button has an `sr-only` label.
  - Uses custom utilities `scroll-fade-b`, `scrollbar-thin`, `scrollbar-gutter-stable`.
- **Consumers.** `chat/chat.tsx`.

#### `ui/message.tsx`
- **Exports.** `MessageGroup`, `Message` (`align` start/end), `MessageAvatar`, `MessageContent`, `MessageHeader`, `MessageFooter`. Layout wrappers only.
- **Consumers.** `chat/messages.tsx`.

#### `ui/popover.tsx`
- **Exports.** `Popover`, `PopoverTrigger`, `PopoverContent`, `PopoverHeader`, `PopoverTitle`, `PopoverDescription` (base-ui).
- **Consumers.** 1 file.

#### `ui/questionnaire.tsx`
- **Exports.** `Questionnaire`, `QuestionnaireProgress`, `QuestionnaireItem`, `QuestionnaireTitle`, `QuestionnaireDescription`, `QuestionnaireChoices`, `QuestionnaireChoice`, `QuestionnaireChoiceDescription`, `QuestionnaireInput`, `QuestionnaireError`, `QuestionnaireActions`, `QuestionnairePrevious`, `QuestionnaireSkip`, `QuestionnaireNext`, `QuestionnaireSubmit`. Styling over `@shadcn/react/questionnaire`.
- **Notes.**
  - Each choice contains an invisible full-size input overlay for the click target.
  - It uses `buttonVariants` for the nav buttons.
  - The file imports `type Button` as a type only, which is a type-level import of a component value (used with `React.ComponentProps<typeof Button>`).
- **Consumers.** `chat/open-requests.tsx`. This is the agent's "ask user" UI.

#### `ui/resizable.tsx`
- **Exports.** `ResizablePanelGroup` (wraps `Group`), `ResizablePanel`, `ResizableHandle` (wraps `Separator`, optional grip handle).
- **Notes.**
  - A comment says it is shadcn's names over `react-resizable-panels` v4 where numbers are pixels and percentages are strings.
  - This is customised relative to the shadcn Radix-era file. It imports `cn` from `@/lib/utils`.
- **Consumers.** 1 file.

#### `ui/separator.tsx`
- **Exports.** `Separator` (base-ui).
- **Consumers.** 4 files, including `ui/field.tsx`, `ui/item.tsx`, `ui/sidebar.tsx`.

#### `ui/sheet.tsx`
- **Exports.** `Sheet`, `SheetTrigger`, `SheetClose`, `SheetPortal`, `SheetOverlay`, `SheetContent` (side top/right/bottom/left), `SheetHeader`, `SheetFooter`, `SheetTitle`, `SheetDescription`. Built on the base-ui `Dialog`.
- **Consumers.** 2 files outside ui, plus `ui/sidebar.tsx`.

#### `ui/sidebar.tsx` (721 lines)
- **Exports.** `SidebarProvider`, `Sidebar`, `SidebarTrigger`, `SidebarRail`, `SidebarInset`, `SidebarInput`, `SidebarHeader`, `SidebarFooter`, `SidebarSeparator`, `SidebarContent`, `SidebarGroup`, `SidebarGroupLabel`, `SidebarGroupAction`, `SidebarGroupContent`, `SidebarMenu`, `SidebarMenuItem`, `SidebarMenuButton`, `SidebarMenuAction`, `SidebarMenuBadge`, `SidebarMenuSkeleton`, `SidebarMenuSub`, `SidebarMenuSubItem`, `SidebarMenuSubButton`, `useSidebar`.
- **Behaviour.**
  - Context carries `state`, `open`, `isMobile`, `openMobile` and `toggleSidebar`.
  - The `Ctrl/Cmd+B` shortcut is registered on `window`.
  - The state is persisted by writing a `sidebar_state` cookie (7 days) in `setOpen`. The cookie is written from the client without `SameSite` or `Secure` attributes.
  - On mobile the sidebar renders in a `Sheet`.
  - Tooltip on collapsed menu buttons via base-ui `Tooltip`.
- **Customisations visible.**
  - `SidebarMenuSkeleton` uses a fixed `70%` width instead of the stock random width, with a comment about hydration mismatch.
  - `SidebarMenuButton` supports base-ui `render`.
- **Notes.** Only some exports are used (see D).
- **Consumers.** 7 files outside ui.

#### `ui/skeleton.tsx`
- **Exports.** `Skeleton` (a `div`, `animate-pulse`).
- **Consumers.** 3 files, plus `ui/sidebar.tsx`.

#### `ui/sonner.tsx`
- **Exports.** `Toaster`, a wrapper over `sonner`'s `Toaster` that reads the theme from `next-themes`, sets lucide icons, and maps colours to CSS variables (`--popover`, `--border`, `--radius`).
- **Notes.** The `cn-toast` class name is passed via `toastOptions.classNames.toast`. It is not a standard Tailwind class, so it must be defined in `globals.css`; unverified.
- **Consumers.** `app/layout.tsx`.

#### `ui/tabs.tsx`
- **Exports.** `Tabs`, `TabsList` (variants default/line), `TabsTrigger`, `TabsContent`, `tabsListVariants` (base-ui).
- **Consumers.** 2 files.

#### `ui/textarea.tsx`
- **Exports.** `Textarea`, a native `<textarea>` using `field-sizing-content` (auto-grow in supporting browsers).
- **Consumers.** 4 files, plus `ui/input-group.tsx`.

#### `ui/toggle-group.tsx`
- **Exports.** `ToggleGroup`, `ToggleGroupItem` (base-ui `ToggleGroup` and `Toggle`, with a context for variant, size and spacing).
- **Consumers.** 2 files. Imports `toggleVariants` from `ui/toggle`.

#### `ui/toggle.tsx`
- **Exports.** `Toggle`, `toggleVariants`.
- **Consumers.** 1 file outside ui, plus `ui/toggle-group.tsx`.

#### `ui/tooltip.tsx`
- **Exports.** `TooltipProvider` (delay default 0), `Tooltip`, `TooltipTrigger`, `TooltipContent` (with arrow; side/align props).
- **Consumers.** 3 files, plus `ui/sidebar.tsx`.

#### `ui/trace.tsx`
- **Exports.** `Trace`, `TraceLine` (status running/error/pending, with a `shimmer` utility on running titles), `TraceIcon`, `TraceTitle`, `TraceDescription`, `TraceCollapsible`, `TraceCollapsibleTrigger`, `TraceCollapsibleContent`.
- **Purpose.** Tool-call "steps" rows for an agent transcript.
- **Notes.**
  - `TraceCollapsible` types force `open` to be paired with `onOpenChange`.
  - Content height animates via `--collapsible-panel-height`.
- **Consumers.** `chat/messages.tsx`, `chat/subagents.tsx`.

---

## C. Technical Architecture (what is implemented)

**Modules.**
- `lib/` is the data and state layer, with no React components.
- `components/ui` is a presentational primitive layer with no data fetching.
- `hooks/use-mobile.ts` is the only shared hook.

**Internal dependency graph.**
- `chat-cache.ts` and `providers.ts` import `api.ts`.
- `api.ts` imports `auth-client.ts`.
- `session.ts` imports `auth/server.ts`.
- `chat-ui.ts` has no internal imports.
- UI files import `ui/button`, `ui/input`, `ui/label`, `ui/separator`, `ui/sheet`, `ui/skeleton`, `ui/tooltip`, `ui/collapsible`, `ui/textarea`, `ui/toggle` and `hooks/use-mobile`.

**External packages in this slice.** `@base-ui/react`, `@shadcn/react`, `class-variance-authority`, `cn`, `lucide-react`, `next-themes`, `sonner`, `react-resizable-panels`, `zustand`, `hono/client`, `@neon/auth`, `eve`, `@repo/shared`, `backend`.

**Data flow and API communication.**
1. The browser gets a JWT from Neon Auth via `authClient.token()`, which goes through this app's `/api/auth` proxy.
2. The JWT is cached in module memory until about 60 s before expiry.
3. `api` (Hono RPC, typed by `backend/app`) sends it as a bearer header to `API_URL`. On a 401 it refetches once.
4. Per the `next.config.ts` comment, `withEve` proxies `/eve/v1/*` to the agent app. The consumers of that proxy are in Part 2.
5. Chat transcripts are cached in IndexedDB, and `checkChat` asks the backend whether newer lines exist at most once per 5 minutes per chat and position.

**State management.**
- zustand (`chat-ui.ts`) for panel, tab, file and busy flags.
- Module-level singletons for token cache, provider memo and chat-check memo.
- Window `CustomEvent`s as a pub-sub bus: `chats-changed`, `k4:providers-changed`.
- Sidebar open state in React state plus a cookie.
- Server conversation state lives in eve (not in this slice).

**Auth.** Neon Auth (managed Better Auth) through `@neon/auth`.
- The server side is `createNeonAuth` with a cookie secret, and `getSession()` is used by pages in Part 2.
- The client side is `createAuthClient` with token fetch.
- A missing token causes a redirect to `/login`.

**Design patterns.**
- shadcn "copy-in" primitives with `cva` variants and `data-slot` hooks.
- base-ui `useRender` and `mergeProps` for polymorphism (`render` prop).
- Context compound components (sidebar, toggle-group).
- Promise memoisation and request dedup.
- Fail-soft IndexedDB access.

**Security headers.** Set in `next.config.ts` (see B.1).

---

## D. Features and Functionality

| Feature | Files | Status / limitations |
|---|---|---|
| Typed backend client with auto token and one 401 retry | `lib/api.ts`, `lib/auth-client.ts` | Implemented. A signed-out request goes out with an empty bearer value. |
| Token caching and redirect to `/login` on failure | `lib/auth-client.ts` | Implemented. Any non-token reply (including a network error) redirects. |
| Server-side session lookup | `lib/session.ts`, `lib/auth/server.ts` | Implemented. Env vars are cast without validation. |
| Offline-ish chat cache with owner wipe | `lib/chat-cache.ts` | Implemented. A chat changed on another device can show new turns up to 5 minutes late (code comment). |
| Shared UI state (panel tabs, files, computer/memory busy flags) | `lib/chat-ui.ts` | Implemented. Single global store, "this tab's chat" only (code comments). |
| User model providers and own-model picker data | `lib/providers.ts` | Implemented. |
| Responsive sidebar with cookie, shortcut, mobile sheet | `ui/sidebar.tsx`, `hooks/use-mobile.ts` | Implemented. |
| Agent transcript UI primitives (message, bubble, trace, attachment, code-block, scroller, questionnaire) | corresponding `ui/*` | Implemented and used by `components/chat/*`. |
| Hover highlight glide | `ui/glide.tsx` | Implemented and used in 5 places. |
| Security headers, `/dashboard` redirect, eve proxy | `next.config.ts` | Implemented. |

**Unused ui files (no importer anywhere in `src`, verified by grep):** `ui/breadcrumb.tsx`, `ui/hover-card.tsx`, `ui/marker.tsx`.

**Partly used ui files.** Examples where exports have no consumer:
- `bubble`: `BubbleGroup`, `BubbleReactions`.
- `code-block`: header, title, actions, copy button, line, footer.
- `sidebar`: the grep found consumers of `useSidebar`, `SidebarInput`, `SidebarRail`, `SidebarSeparator` and `SidebarMenuAction`. I did not check every other sidebar export.
Other files' per-export usage was not exhaustively checked.

**Unused public assets:** `file.svg`, `globe.svg`, `next.svg`, `window.svg`.

---

## E. Technical Stack

| Item | Version (from `package.json`) |
|---|---|
| Language | TypeScript `^5` (app; root has `typescript 7.0.2`), TSX, `strict: true`, target ES2017 |
| Framework | Next.js `16.4.6` with React `19.3.0`, React Compiler enabled (`babel-plugin-react-compiler 1.0.0`) |
| Bundler | Turbopack (config under `turbopack`) |
| Styling | Tailwind CSS `4.3.3` (+ `@tailwindcss/turbopack 4.3.3`), `tw-animate-css ^1.4.0`, `shadcn ^4.23.0` (tailwind.css import) |
| UI primitives | `@base-ui/react ^1.9.0`, `@shadcn/react ^0.3.1`, `class-variance-authority ^0.7.1`, `cn ^0.5.2`, `lucide-react ^1.73.0`, `sonner ^2.0.8`, `react-resizable-panels ^4`, `next-themes ^0.4.6`, `streamdown ^2.7.1` |
| State | `zustand ^5.1.0` |
| API | `hono 4.13.18` (client), workspace `backend` |
| Agent | `eve 1.0.0-rc.18` (release candidate) |
| Auth | `@neon/auth ^0.8.2` |
| Other runtime deps | `@xterm/xterm ^6.0.0`, `@xterm/addon-attach ^0.12.0`, `@xterm/addon-fit ^0.11.0`, `@iamjariwala/react-doc-viewer 1.9.0`, `react-file-icon 1.6.0`, `heic-to 1.6.7` |
| Dev only | `agentation ^3.1.2` (rendered when `NODE_ENV === "development"`, per `app/layout.tsx`) |
| Package manager | bun `1.4.4` |
| Monorepo | Turborepo `^2.11.11` (root), workspaces `apps/*` and `packages/*` |
| Lint and format | Biome `2.6.7` at the repo root (`biome.json` exists; not read as it is outside my set) |
| Tests | None configured in `apps/web`; `turbo run test` exists at root. `packages/shared` has `bun test`. |
| Node engine | `26.x` (root `engines`) |

---

## F. Code Quality Review

### Findings

| # | Severity | Location | Problem | Why it matters | Recommendation |
|---|---|---|---|---|---|
| 1 | Medium | `src/lib/auth-client.ts` `getToken` catch / failure path | Any failure (including a network error or timeout) clears the cache and calls `window.location.assign("/login")`. The `catch {}` is empty. | A transient outage during an API call looks like a logout and drops in-progress UI state. | Redirect only for an explicit auth failure (e.g. a 401 from the token endpoint); otherwise return `undefined` and let callers show an error. |
| 2 | Medium | `src/lib/api.ts` fetch wrapper | When `getToken()` returns `undefined`, it sends `Authorization: Bearer ` (empty). | Pointless request that is guaranteed to fail, plus a redundant 401 retry cycle (`forgetToken` then `call()` again, which calls `getToken` and redirects again). | Skip the request or throw when there is no token. |
| 3 | Medium | `src/lib/auth/server.ts` | `process.env.NEON_AUTH_BASE_URL as string` and the cookie secret are cast with no check. | A missing env var fails late and obscurely, and a missing cookie secret could be a security issue. Potential risk: exact behaviour of `createNeonAuth` with `undefined` was not verified. | Validate at startup and throw a clear error (the repo already depends on `@neon/env` at the root). |
| 4 | Low | `src/lib/chat-cache.ts` `request()` | Opens a new IndexedDB connection per operation. | Extra latency when chat pages issue several calls; fine at current scale. | Reuse one connection promise. |
| 5 | Low | `src/lib/chat-cache.ts` `run()` | All errors are swallowed (`catch { return undefined }`). | Quota or corruption failures are invisible, so debugging cache misses is hard. | Log in development. |
| 6 | Low | `src/lib/chat-cache.ts` `checkChat` | The cache holds `{status, body}` for non-ok responses for 5 min (it only evicts on rejection). | A 404 or 5xx result could be reused for up to 5 minutes (potential risk; callers in Part 2 may call `clearChatChecks`, which `saved-chat.tsx` does). | Evict non-2xx results. |
| 7 | Low | `src/lib/chat-cache.ts` (design) | Chat transcripts are stored in plaintext IndexedDB. | Anyone with access to the browser profile can read chats. Mitigated by wipe on sign-out and on user change. | Acceptable; document it. |
| 8 | Low | `src/lib/providers.ts` | `r.json() as State` is an unchecked cast, and failures return empty lists silently. | A schema change or error is shown as "no providers". | Share a type from the backend (RPC types could provide it) and surface errors. |
| 9 | Low | `src/lib/chat-ui.ts` | A single global store keyed to one open chat (`chatId`, `computerSession`, `computerSteps`, `memoryBusy`). Authors flag the "this tab only" limit. | Two chats or windows can overwrite each other's busy flags (potential risk). | Scope by chat id if multi-chat views are added. |
| 10 | Medium | `src/components/ui/{breadcrumb,hover-card,marker}.tsx` | No importer in `src`. | Dead code to maintain and to bundle-analyse. | Delete or keep deliberately as registry copies. |
| 11 | Low | `src/components/ui/*` (various) | Exports with no consumer (e.g. `BubbleGroup`, `BubbleReactions`, most `CodeBlock*` parts). | Minor dead code. Tree-shaking mitigates the bundle cost. | Prune if unwanted. |
| 12 | Low | `src/lib/utils.ts` vs `ui/*` | `cn` is imported from the `"cn"` package directly in 36 files and via `@/lib/utils` in 5. `components.json` points `utils` to `@/lib/utils`. | Two import styles for the same helper. | Pick one, preferably `@/lib/utils` so it can be swapped in one place. |
| 13 | Low | `src/components/ui/*` formatting | Mixed styles: tabs and semicolons in about 15 files, 2-space and no semicolons in about 22. | Biome would normalise the latter; formatting churn. Whether biome ignores these files is unknown (`biome.json` not read). | Run biome format on the folder or exclude generated files consistently. |
| 14 | Low | `ui/dialog.tsx`, `ui/sonner.tsx` | Custom class names `cn-font-heading` and `cn-toast` are not Tailwind utilities. | If not defined in `globals.css` they do nothing. Not verified, because `globals.css` was not read in full. | Confirm they are defined, or remove them. |
| 15 | Low | `ui/sidebar.tsx` `setOpen` | Cookie `sidebar_state` is written without `SameSite` or `Secure`. | Low impact since it stores only a boolean; browsers default to Lax. | Add `SameSite=Lax` for explicitness. |
| 16 | Low | `ui/sidebar.tsx` | `SidebarProvider`'s `setOpen` closes over `open`; the function-update branch uses the stale `open` value. | Rapid successive toggles can be lost (potential risk; stock shadcn code). | Use a ref or functional state update. |
| 17 | Low | `ui/glide.tsx` | Mutates the parent's `data-glide`, `style.isolation` and `style.position` and never undoes them on unmount. | Harmless for list parents that are unmounted together, but leaks if the parent persists (potential risk). | Remove on cleanup. |
| 18 | Low | `ui/empty.tsx`, `ui/kbd.tsx` | `EmptyDescription` is typed as `<p>` but renders a `<div>`; `KbdGroup` is typed as a div but renders `<kbd>`. | Type and element mismatch. | Align them. |
| 19 | Low | `ui/field.tsx` | `FieldTitle` uses `data-slot="field-label"`, the same as `FieldLabel`. `FieldError` uses `==`. | Styling selectors for `field-label` also match titles. | Use a distinct slot. |
| 20 | Low (a11y) | `ui/item.tsx` | `ItemGroup` is `role="list"` but `Item` has no `role="listitem"`. | Screen readers may announce an empty list. | Add the role to `Item` when inside a group. |
| 21 | Low (a11y) | `hooks/use-mobile.ts` | Returns `false` before mount. | Brief wrong layout on mobile first paint (hydration flash). | Use CSS breakpoints for layout, or `useSyncExternalStore`. |
| 22 | Medium | `README.md` | Stock create-next-app text; mentions `app/page.tsx` (actually `src/app/page.tsx`); no setup, env var or architecture info. | Poor onboarding. | Document env vars (`NEXT_PUBLIC_API_URL`, `NEON_AUTH_BASE_URL`, `NEON_AUTH_COOKIE_SECRET`), the eve proxy and the workspace commands. |
| 23 | Low | `public/*.svg` | Four template SVGs unreferenced. | Clutter. | Delete. |
| 24 | Medium | `package.json` / tests | No `test`, `lint` or `typecheck` script in this package; `tsconfig` excludes `**/*.test.ts`. The only test in the app (`split-turn.test.ts`, Part 2) is not type-checked, and no runner is configured here. | The auth, cache and API plumbing in `lib/` has no tests. | Add a `test` script, include test files in typechecking, and add tests for `getToken`, `checkChat`, `claimChatCache`. |
| 25 | Low | `package.json` | `eve 1.0.0-rc.18` is a release candidate; `typescript ^5` here while root pins `7.0.2`; `@types/node ^20` against root engines `node 26.x`; `ignoreScripts` is not a standard field. | Version drift between packages and possible tooling confusion. | Align versions; confirm `ignoreScripts` is honoured. |
| 26 | Low | `next.config.ts` | CSP contains only `frame-ancestors 'none'`; no `script-src`, HSTS or `Permissions-Policy`. | Limited XSS defence-in-depth. The code comment names clickjacking as the goal, which is met. | Consider a fuller CSP. Check that `X-Frame-Options` is not also needed for old browsers. |
| 27 | Low | `lib/api.ts` | `API_URL` defaults to `http://localhost:8787` when `NEXT_PUBLIC_API_URL` is unset. | A production build without the env var silently targets localhost. | Fail the build when it is missing in production. |
| 28 | Low | `ui/message-scroller.tsx` | `content-visibility: auto` on every item. | Can cause scrollbar jitter for variable-height messages (potential risk; the author set `contain-intrinsic-size: auto 10rem`). | Test with long chats. |

**Categories requested but with no finding.**
- Input validation: nothing in this slice takes user input directly.
- Error handling: covered by findings 1, 2, 5, 8.
- Performance: findings 4 and 28.
- Duplication: findings 12 and 13.

---

## G. Overall Assessment

**Done well.**
- Typed end-to-end RPC (`hc<AppType>`) with token refresh, request sharing and a single retry.
- Thoughtful offline cache design: per-user ownership wipe, a gate so reads wait for the wipe, a progress-event filter, and a deduped recheck.
- Clear explanatory comments, including honest "shortcut" notes.
- A consistent shadcn base-vega approach with `data-slot` hooks.
- Explicit security headers and a documented decision about `cacheComponents`.
- The hydration-safe skeleton tweak in `ui/sidebar.tsx`.

**Needs improvement.**
- Auth failure handling (findings 1 to 3).
- Missing README and env docs.
- No tests for lib code.
- Dead ui files and assets.

**Technical debt.**
- Mixed `cn` import paths and formatting styles.
- Global singleton store.
- Release-candidate `eve` dependency.

**Weaknesses.**
- Silent failure modes in the cache and provider loader.
- Cache staleness window of 5 minutes by design.

**Scalability.** The client-side architecture is fine for one open chat per tab. Multi-chat or multi-pane views would need per-chat state in `chat-ui.ts`.

**Prioritized action items.**
1. Make `getToken` redirect only on genuine auth failure and not send empty bearer tokens (findings 1, 2).
2. Validate required env vars (`NEON_AUTH_*`, `NEXT_PUBLIC_API_URL`) (findings 3, 27).
3. Add a `test` script and tests for `lib/auth-client.ts` and `lib/chat-cache.ts`, and stop excluding tests from tsconfig (finding 24).
4. Write a real README with setup and env vars (finding 22).
5. Remove unused `breadcrumb`, `hover-card`, `marker` and the template SVGs, or document why they stay (findings 10, 23).
6. Standardise the `cn` import and ui formatting (findings 12, 13).
7. Surface errors from `providers.ts` and the cache in development (findings 5, 8).

---

## Coverage

**Read completely (57 files):**
- `apps/web/.gitignore`
- `apps/web/AGENTS.md`
- `apps/web/README.md`
- `apps/web/components.json`
- `apps/web/next.config.ts`
- `apps/web/package.json`
- `apps/web/tsconfig.json`
- `apps/web/public/file.svg`
- `apps/web/public/globe.svg`
- `apps/web/public/next.svg`
- `apps/web/public/window.svg`
- `apps/web/src/hooks/use-mobile.ts`
- `apps/web/src/lib/api.ts`
- `apps/web/src/lib/auth-client.ts`
- `apps/web/src/lib/auth/server.ts`
- `apps/web/src/lib/chat-cache.ts`
- `apps/web/src/lib/chat-ui.ts`
- `apps/web/src/lib/providers.ts`
- `apps/web/src/lib/session.ts`
- `apps/web/src/lib/utils.ts`
- `apps/web/src/components/ui/attachment.tsx`
- `apps/web/src/components/ui/avatar.tsx`
- `apps/web/src/components/ui/badge.tsx`
- `apps/web/src/components/ui/breadcrumb.tsx`
- `apps/web/src/components/ui/bubble.tsx`
- `apps/web/src/components/ui/button.tsx`
- `apps/web/src/components/ui/card.tsx`
- `apps/web/src/components/ui/code-block.tsx`
- `apps/web/src/components/ui/collapsible.tsx`
- `apps/web/src/components/ui/dialog.tsx`
- `apps/web/src/components/ui/dropdown-menu.tsx`
- `apps/web/src/components/ui/empty.tsx`
- `apps/web/src/components/ui/field.tsx`
- `apps/web/src/components/ui/glide.tsx`
- `apps/web/src/components/ui/hover-card.tsx`
- `apps/web/src/components/ui/input-group.tsx`
- `apps/web/src/components/ui/input.tsx`
- `apps/web/src/components/ui/item.tsx`
- `apps/web/src/components/ui/kbd.tsx`
- `apps/web/src/components/ui/label.tsx`
- `apps/web/src/components/ui/marker.tsx`
- `apps/web/src/components/ui/message-scroller.tsx`
- `apps/web/src/components/ui/message.tsx`
- `apps/web/src/components/ui/popover.tsx`
- `apps/web/src/components/ui/questionnaire.tsx`
- `apps/web/src/components/ui/resizable.tsx`
- `apps/web/src/components/ui/separator.tsx`
- `apps/web/src/components/ui/sheet.tsx`
- `apps/web/src/components/ui/sidebar.tsx`
- `apps/web/src/components/ui/skeleton.tsx`
- `apps/web/src/components/ui/sonner.tsx`
- `apps/web/src/components/ui/tabs.tsx`
- `apps/web/src/components/ui/textarea.tsx`
- `apps/web/src/components/ui/toggle-group.tsx`
- `apps/web/src/components/ui/toggle.tsx`
- `apps/web/src/components/ui/tooltip.tsx`
- `apps/web/src/components/ui/trace.tsx`

**Read only partly or by grep (outside my set, used only for context):** `apps/web/src/app/layout.tsx` (grep lines), `apps/web/src/app/globals.css` (grep `@import` lines only), `packages/shared/package.json` and `packages/shared/src/models.ts` (export lines), root `package.json`, root `turbo.json`, `node_modules/cn/package.json`.

**Not read:** any `.env*` file (none tracked; not read by design), `biome.json`, `bun.lock`, the on-disk `tsconfig.tsbuildinfo` and `next-env.d.ts` (untracked and ignored). Everything else in my set was text-readable. The four SVGs were read as text.
