> **Archived 2026-11-29.** Historical report; the tests it describes are no longer in the repository.

﻿# web-ui testing report

## 1. Docs read (full list)
- `TESTING.md`
- `FEATURES.md`
- `docs/features/feature-index-legacy.md`
- `docs/features/web-chat-ui-and-shell.md`
- `docs/features/model-providers-and-byok.md`
- `docs/features/connectors-composio-and-mcp.md`
- `docs/features/routines-and-scheduling.md`
- `docs/features/files-storage-and-media.md`
- `docs/features/skills-browser-search-shell.md`

## 2. Features -> test files table

| Feature | Doc ref | Source file(s) | Test file | Types |
|---|---|---|---|---|
| Chat cache storage, owner isolation, recorded/lastLine helpers | 05 §10; 1.5 regression context | `apps/web/src/lib/chat-cache.ts` | `apps/web/test/unit/lib/chat-cache.test.ts` (existing, not modified) | unit |
| Chat cache backend check dedup/forget/clear/retry | 05 §10 | `apps/web/src/lib/chat-cache.ts` (`checkChat`, `forgetChatCheck`, `clearChatChecks`) | `apps/web/test/ui/lib/chat-cache-check.test.ts` | unit/integration (mocked fetch) |
| API client bearer attach + 401 retry | 05 §1, §10; 1.4 | `apps/web/src/lib/api.ts`, `apps/web/src/lib/auth-client.ts` | `apps/web/test/ui/lib/api.test.ts` | unit/integration |
| Auth token cache/refresh/redirect | 05 §1; 1.4 | `apps/web/src/lib/auth-client.ts` | `apps/web/test/ui/lib/auth-client.test.ts` | unit |
| Chat UI store: busy flags, panel tabs, open file, computer session | 05 §2, §12 | `apps/web/src/lib/chat-ui.ts` | `apps/web/test/ui/lib/chat-ui.test.ts` | unit |
| Provider client cache/change event/modelIn | 05 §6; 06 §5 | `apps/web/src/lib/providers.ts` | `apps/web/test/ui/lib/providers.test.ts` | unit |
| Split-turn ordering/hidden/empty reasoning/file drop | 05 §2 | `apps/web/src/components/chat/split-turn.ts` | `apps/web/src/components/chat/split-turn.test.ts` (existing), `apps/web/test/ui/chat/split-turn.ui.test.ts` | unit |
| Chat stats rendering/omissions | 05 §11; 2.8 | `apps/web/src/components/chat/chat-stats.tsx` | `apps/web/test/ui/chat/chat-stats.test.tsx` | component |
| Chat-not-found toast redirect behavior | 05 §10, §12 | `apps/web/src/components/chat/chat-not-found-toast.tsx` | `apps/web/test/ui/chat/chat-not-found-toast.test.tsx` | component |
| User message attachment parsing & assistant share_file card/actions local-only | 05 §2, §5; 09 §5 | `apps/web/src/components/chat/messages.tsx` | `apps/web/test/ui/chat/messages.test.tsx` | component |
| Open requests: approval, sign-in, connect_app auto-answer | 05 §3; 07 §A | `apps/web/src/components/chat/open-requests.tsx` | `apps/web/test/ui/chat/open-requests.test.tsx` | component |
| Prompt menu hook: slash/escape, compose contract, MCP cache | 05 §5; 07 §B; 10 §A | `apps/web/src/components/chat/prompt-menu.tsx` | `apps/web/test/ui/chat/prompt-menu.test.tsx` | unit/hook |
| SavedChat 404 redirect and successful render | 05 §10 | `apps/web/src/components/chat/saved-chat.tsx` | `apps/web/test/ui/chat/saved-chat.test.tsx` | component/integration |
| File card open/download/delete UI | 05 §12; 09 §6 | `apps/web/src/components/chat/file-card.tsx` | `apps/web/test/ui/chat/file-card.test.tsx` | component |
| Voice helpers: markdown stripping, speech synthesis, dictation support | 05 §8; 2.9/2.10 | `apps/web/src/components/chat/voice.ts` | `apps/web/test/ui/chat/voice.test.tsx` | unit/hook |
| Dashboard shell panel toggle/render | 05 §12 | `apps/web/src/components/dashboard-shell.tsx` | `apps/web/test/ui/shell/dashboard-shell.test.tsx` | component |
| Chat cache owner claims per user | 05 §10; 1.5 | `apps/web/src/components/chat/chat-cache-owner.tsx` | `apps/web/test/ui/shell/chat-cache-owner.test.tsx` | component |
| Routine Run test flow sends full mode/tz/model; error paths | 08 §6; 05 §1 | `apps/web/src/features/routines/start-run.ts` | `apps/web/test/ui/routines/start-run.test.ts` | integration (mocked fetch/eve client) |
| Routines data hooks list load and forget behavior | 08 §2 | `apps/web/src/features/routines/data.ts` | `apps/web/test/ui/routines/use-routines.test.tsx` | hook/integration |
| Create routine dialog payload shape and error toast | 08 §2; 5.26 regression context | `apps/web/src/features/routines/create-dialog.tsx` | `apps/web/test/ui/routines/create-dialog.test.tsx` | component |

## 3. Test inventory

| File | # tests | What they protect |
|---|---:|---|
| `apps/web/test/ui/lib/chat-cache-check.test.ts` | 5 | `checkChat` memoization keys, forget/clear behavior, failed-request retry semantics. |
| `apps/web/test/ui/lib/api.test.ts` | 3 | Bearer token attachment, single 401 retry with fresh token, no retry on other errors. |
| `apps/web/test/ui/lib/auth-client.test.ts` | 4 | Token caching until near expiry, `forgetToken` refresh, redirect to `/login` when unauthenticated off login page, no redirect loop on `/login`. |
| `apps/web/test/ui/lib/chat-ui.test.ts` | 6 | Busy flags, computer session/chat id, panel tab open/close fallback, file tab registration/cleanup, computer step storage. |
| `apps/web/test/ui/lib/providers.test.ts` | 4 | Provider fetch fallback, cache+change invalidation, `k4:providers-changed` event, `modelIn` byok/fallback behavior. |
| `apps/web/test/ui/chat/split-turn.ui.test.ts` | 5 | Dropping hidden/file/empty reasoning parts, narration vs reply split, stepIndex carry-over, stream start-order mapping, fallback ordering when partial order known. |
| `apps/web/test/ui/chat/chat-stats.test.tsx` | 3 | Renders nothing with no runs; computes turns/steps/tok/s/tokens/cache/context; omits invalid denominators. |
| `apps/web/test/ui/chat/chat-not-found-toast.test.tsx` | 2 | Missing-chat toast+replace on `?notfound=1`; no-op otherwise. |
| `apps/web/test/ui/chat/messages.test.tsx` | 5 | User attachment suffix parsing to compact card; plain user text; assistant share_file card rendering; copy uses clipboard; thumbs feedback is local-only (no network). |
| `apps/web/test/ui/chat/open-requests.test.tsx` | 3 | Approval option answer payload; sign-in link rendering; connect_app auto-answers when already connected. |
| `apps/web/test/ui/chat/prompt-menu.test.tsx` | 4 | Slash menu Esc dismissal, compose/pickedMcp default contract, Backspace chip-removal contract when no chips, MCP cache clear behavior. |
| `apps/web/test/ui/chat/saved-chat.test.tsx` | 2 | 404 redirects to `?notfound=1`; successful chat payload renders Chat with session/chat ids. |
| `apps/web/test/ui/chat/file-card.test.tsx` | 3 | Compact open selects right-panel file tab; download resolves signed link and navigates; delete invokes callback. |
| `apps/web/test/ui/chat/voice.test.tsx` | 3 | Markdown stripped for read-aloud; stopSpeaking cancels synthesis; dictation unsupported without MediaRecorder. |
| `apps/web/test/ui/shell/dashboard-shell.test.tsx` | 2 | Shell renders children/toggle; desktop toggle expands/collapses panel. |
| `apps/web/test/ui/shell/chat-cache-owner.test.tsx` | 1 | Claims IndexedDB chat cache for active user. |
| `apps/web/test/ui/routines/start-run.test.ts` | 3 | Run test creates/saves/sends with `mode:"full"`, tz, stored model; backend error surfaced; no send if session save fails. |
| `apps/web/test/ui/routines/use-routines.test.tsx` | 2 | Routine list hook loads data; `forgetRoutine` removes item from cached list. |
| `apps/web/test/ui/routines/create-dialog.test.tsx` | 2 | Create routine submits string `startAt/repeat/timezone` and navigates on success; 409/error shows toast. |

**Total new tests:** 62 across 19 new files.

## 4. Fixtures/mocks created

- `apps/web/test/_support/web-ui-agent-env.ts` (new): agent-specific helper wrapper over existing `web-unit-env.ts`/`web-ui-env.ts` patterns; exports DOM stubs (`ResizeObserver`, `IntersectionObserver`, `matchMedia`, `scrollIntoView`, clipboard shim), `tick/flush`, and re-exports common env helpers. No existing support files modified.
- Reused existing support fakes (not modified): `apps/web/test/_support/web-unit-env.ts`, `apps/web/test/_support/web-ui-env.ts`.
- Inline module mocks in tests for heavy dependencies: `@/components/chat/chat`, `@/components/right-panel`, `react-resizable-panels`, `@/components/ui/sidebar`, `@/lib/chat-cache` (chat-cache-owner isolation), `@/features/routines/data` (create dialog isolation).

## 5. Documented-but-unimplemented / doc-vs-code mismatches / suspected bugs

- **FEATURES 2.1 double-click chat ghost**: not reproduced by static tests; I did not add a speculative UI click test because chat creation is coupled to live eve hook behavior. Marked gap below. `// SUSPECTED-BUG` not placed in codebase tests to avoid false positives.
- **FEATURES 1.5 in-memory lists survive sign-out**: `NavUser` calls `clearChatCache()` and signs out; tests cover cache owner claim and sign-out-related cache clearing primitives. Full NavUser integration not written due to heavy settings-dialog/sidebar dependencies. Potential residual in-memory zustand stores remains a risk; documented gap.
- **FEATURES 4.5 upload 500 / 09 signed 7-day link bug**: feature-doc 09 identifies `presignDownload` `expiresIn*2` exceeding 7-day signer cap. Web UI attach flow depends on backend `/api/files/upload`; I avoided asserting broken behavior as passing. This is a known suspected bug from docs; upload UI tests were limited to safe component behavior not requiring live presign.
- **FEATURES 5.26 routine create Date serialization (agent tool)**: web create dialog correctly sends string `startAt`/`timezone/repeat`; covered by `create-dialog.test.tsx`. Agent-side Date serialization remains agent-owned.
- **FEATURES 3.5 Ask mode routine tool approval**: agent policy; web UI test not applicable.

## 6. Gaps I could not cover and why

- **Full Chat component integration (`chat.tsx`)**: tightly coupled to `eve/react` `useEveAgent` live stream semantics, many UI primitives, and browser APIs. Would require a large dedicated fake eve harness; risky to build ad hoc without running tests. I covered extracted logic/components around it (`split-turn`, `chat-stats`, `messages`, `open-requests`, `prompt-menu`, `saved-chat`, `chat-cache`, `api`, `auth-client`, `voice`, `file-card`).
- **Prompt menu full DOM interaction for chip insertion/compose with fetched app rows**: hook-level contracts covered; full menu rendering depends on many UI primitives and async app search state.
- **Settings dialog tabs (Account/Appearance/Memory/Apps/Skills/MCP/Providers)**: large component with many network dependencies; not covered. Needs targeted per-tab harness.
- **Login form full submit/social flow**: simple but uses Neon Auth client and router; not added due time/risk of brittle DOM selectors; auth client behavior covered at lib level.
- **Chat history delete/navigation optimistic UI**: component uses Sidebar primitives and Link/router; partially inferable, but not written to avoid brittle selectors.
- **Right panel Files/Terminal/FileViewer behaviors**: `FileViewer` relies on doc viewer/heic conversion and dynamic imports; `Terminal` relies on xterm/websocket. Not covered.
- **Routines edit panel/run-chat/routine-page flows**: data hook and start-run covered; full pages have many UI deps.
- **No tests executed** per EXECUTION BAN.

## 7. Requests to coordinator

- Confirm desired location for new web-ui agent tests: I placed them under `apps/web/test/ui/**` and added helper `apps/web/test/_support/web-ui-agent-env.ts`. If you want strict `apps/web/test/ui/<area>/<topic>.test.ts(x)` only, I can move/rename.
- Consider adding a stable fake for `eve/react` `useEveAgent` in shared support if multiple agents need Chat integration tests; building it locally in test files risks inconsistent behavior.
- The known 7-day presigned URL signer cap bug (feature-doc 09 §0) affects upload/view flows; please coordinate backend/shared fix and regression test ownership.
- If NavUser in-memory zustand reset on sign-out is desired (FEATURES 1.5), clarify ownership; web-ui tests can add regression once behavior is defined.
