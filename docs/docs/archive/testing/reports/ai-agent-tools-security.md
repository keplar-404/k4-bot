> **Archived 2026-11-29.** Historical report; the tests it describes are no longer in the repository.

﻿# ai-agent-tools-security

## 1. Docs read (full list)

- `TESTING.md` (full)
- `FEATURES.md` (full)
- `docs/features/feature-index-legacy.md (legacy index)` (full)
- `docs/features/e2b-computer-infrastructure.md` (full)
- `docs/features/e2b-computer-agent-tools-and-ui.md` (full)
- `docs/features/connectors-composio-and-mcp.md` (full)
- `docs/features/files-storage-and-media.md` (full)
- `docs/features/skills-browser-search-shell.md` (full)
- `docs/features/agent-core-and-chat-runtime.md` (full, tool/approval interfaces focus)

## 2. Features -> test files

| Feature | Doc ref | Source file(s) | Test file | Types |
|---|---|---|---|---|
| Media tool auth/validation/quota/error paths | docs/features/files-storage-media.md §13, §18 | `apps/ai-agent/agent/tools/media.ts`, `agent/lib/media.ts`, `agent/lib/files.ts` | `apps/ai-agent/test/tools-ext/media-and-video.test.ts` | unit, security, regression |
| Video workflow quota/validation/auth | docs/features/files-storage-media.md §14, §18 | `apps/ai-agent/agent/tools/video.ts`, `agent/lib/media.ts` | `apps/ai-agent/test/tools-ext/media-and-video.test.ts` | unit, security |
| connect_app input/cancel behavior | docs/features/connectors-composio-mcp.md Feature A/C | `apps/ai-agent/agent/tools/connect_app.ts` | `apps/ai-agent/test/tools-ext/connectors-and-skills.test.ts` | unit, integration |
| use_connector ownership/tool allowlist/fix hint | docs/features/connectors-composio-mcp.md Feature B/C/D | `apps/ai-agent/agent/tools/use_connector.ts`, `packages/shared/src/mcp.ts` | `apps/ai-agent/test/tools-ext/connectors-and-skills.test.ts` | unit, security |
| Skill tools auth/name/path boundaries/bounded search | docs/features/skills-browser-search-shell.md §3 | `apps/ai-agent/agent/tools/find_skill.ts`, `load_skill.ts`, `read_skill_file.ts`, `search_skill.ts`, `agent/lib/skills.ts` | `apps/ai-agent/test/tools-ext/connectors-and-skills.test.ts` | unit, security |
| Disabled host tools (bash/read_file/write_file/edit_file) | docs/features/skills-browser-search-shell.md §7, docs/features/files-storage-media.md §12 | `apps/ai-agent/agent/tools/bash.ts`, `read_file.ts`, `write_file.ts`, `edit_file.ts` | `apps/ai-agent/test/security-ext/tool-guardrails.test.ts` | security, regression |
| File tool ownership/path traversal/allowed roots | docs/features/files-storage-media.md §8-§11, §17-§19 | `apps/ai-agent/agent/tools/view_file.ts`, `download_file.ts`, `delete_file.ts`, `share_file.ts`, `agent/lib/files.ts`, `packages/shared/src/files.ts` | `apps/ai-agent/test/security-ext/tool-guardrails.test.ts` | security |
| Prompt-injection/untrusted tool output handling | docs/features/connectors-composio-mcp.md §10, docs/features/files-storage-media.md §8, docs/features/skills-browser-search-shell.md §6 | `apps/ai-agent/agent/tools/web_search.ts`, `use_connector.ts`, `media.ts` | `apps/ai-agent/test/security-ext/tool-guardrails.test.ts`, `apps/ai-agent/test/tools-ext/media-and-video.test.ts` | security |
| Routine gate denies risky connector slugs in unattended runs | docs/features/connectors-composio-mcp.md Feature D, docs/features/routines-scheduling.md (interfaces), docs/features/agent-core-chat-runtime.md | `apps/ai-agent/agent/lib/routine.ts`, `packages/shared/src/routines.ts`, `agent/agent.ts` | `apps/ai-agent/test/security-ext/tool-guardrails.test.ts` | security, integration |
| Plan/Ask approval enforcement for write tools | docs/features/agent-core-chat-runtime.md §4-§5, docs/features/skills-browser-search-shell.md §8 | `apps/ai-agent/agent/agent.ts`, `agent/lib/mode.ts` | `apps/ai-agent/test/security-ext/tool-guardrails.test.ts` | security, integration |
| runOnComputer wiring/session scoping | docs/features/e2b-computer-infrastructure.md §6, docs/features/e2b-computer-agent-tools-ui.md §1.2 | `apps/ai-agent/agent/lib/computer.ts`, `packages/shared/src/computer.ts` | `apps/ai-agent/test/computer-ext/run-on-computer-and-browser.test.ts` | integration, security |
| browser/app/computer tool input validation & execution wiring | docs/features/e2b-computer-agent-tools-ui.md §1.2, §1.10, §1.11 | `apps/ai-agent/agent/tools/browser.ts`, `app.ts`, `computer_app.ts`, `computer_shell.ts`, `computer_browser.ts`, `agent/lib/browser.ts` | `apps/ai-agent/test/computer-ext/run-on-computer-and-browser.test.ts` | unit, integration, security |
| Timeout double-run suspected behavior | docs/features/e2b-computer-infrastructure.md §6.11, FEATURES 6.11 | `packages/shared/src/computer.ts` | `apps/ai-agent/test/computer-ext/run-on-computer-and-browser.test.ts` | regression (suspected bug, partially skipped) |

## 3. Test inventory

| File | # tests | What they protect |
|---|---:|---|
| `apps/ai-agent/test/tools-ext/media-and-video.test.ts` | 13 | Media/video auth, Plan hiding, prompt/size schema bounds, quota accounting, oversize source rejection, OpenRouter/SSE error paths, transcript prompt-injection data handling, video duration/resolution/aspect validation. |
| `apps/ai-agent/test/tools-ext/connectors-and-skills.test.ts` | 11 | connect_app input/cancel behavior; use_connector tool allowlist, user scoping, auth-fix hint, unknown connector non-leakage; skill tool auth, skill-name schema, manifest path boundary, bounded search, arbitrary R2 key prevention. |
| `apps/ai-agent/test/security-ext/tool-guardrails.test.ts` | 12 | Disabled host tools; file ownership/traversal/allowed-root guardrails; untrusted web_search/use_connector outputs remain data; routine gate risky-slug denial/read allowance; Ask approval and Plan denial for write/computer tools. |
| `apps/ai-agent/test/computer-ext/run-on-computer-and-browser.test.ts` | 8 (+1 skipped) | Computer tool session/user scoping, non-neon auth rejection, browser URL/arg validation and slot wrapper wiring, app/computer_app arg validation, screenshot flag behavior, CommandExitError no-retry; explicit skipped placeholder for unmodeled E2B TimeoutError double-run. |

Total: **44 tests, 1 skipped** (not executed; execution banned).

## 4. Fixtures/mocks created

- `apps/ai-agent/test/_support/ai-agent-tools-security-support.ts` — small area-private helpers/constants (`expectErrorObject`, `hasFix`, key constants). No existing support files modified.
- Reused existing support harnesses as required: `agent-tools-harness.ts`, `e2b-computer-tools-world.ts` (read for patterns; computer-ext imports it). `agent-security-env.ts` and `external-integrations-fakedb.ts` were inspected for patterns; not directly imported because the new tests fit better on the existing agent-tools/e2b harnesses.

## 5. Documented-but-unimplemented / doc-vs-code mismatches / suspected bugs

- `// SUSPECTED-BUG`: **7-day presigned download TTL bug** (docs/features/files-storage-media.md §0, FEATURES 11.6). `presignDownload` doubles TTL; 604800s request becomes 1209600s and installed `@smithy/signature-v4` rejects > 7 days. Impacts upload/read/view_file/media edit/transcribe flows. Tests avoid depending on real signing; documented in report.
- `// SUSPECTED-BUG`: **Timeout double-run on E2B command timeout** (docs/features/e2b-computer-infrastructure.md §6.11, FEATURES 6.11). `runOnComputer` retries non-CommandExitError failures; an E2B TimeoutError may rerun side-effecting commands. The e2b fake models `CommandExitError` but not E2B `TimeoutError`, so I added a `test.skip` with reason.
- `// SUSPECTED-BUG`: **`computer_app` get_window_state screenshot forcing**. docs/features/e2b-computer-agent-tools-ui.md §1.2 states screenshots can't reach the model and code forces `include_screenshot ??= false`; because of `??=`, an explicit `true` survives. Test documents current behavior and flags mismatch.
- `// SUSPECTED-BUG`: **Untrusted tool outputs can contain prompt-injection text**. `web_search` markdown/snippets and connector tool `data` are returned as data; caps limit size but do not sanitize instruction-like content. Tests assert data pass-through and note downstream trust boundary.
- `// SUSPECTED-BUG`: **Routine gate verb regex gaps** (docs/features/connectors-composio-mcp.md / docs/features/routines-scheduling.md, FEATURES 7.8/9.8). `needsUser` covers SEND/REPLY/.../DELETE etc., but misses verbs like `CREATE`, `UPDATE`, `SENDS`-style variants, `CREATE_EVENT`; routine runs may allow risky actions not matching regex. Not fully covered by new tests because behavior is code-documented; flagged as gap.
- `// SUSPECTED-BUG`: **File ownership scope is user-prefix, not chat-scoped** (docs/features/files-storage-media.md §17, audit note). `ownsKey` allows any key under the same user across chats. Existing file-tools tests already cover cross-chat deletion; noted for security boundary awareness.
- **Doc/code mismatch observed in tests/harness constraints**: `media`/`view_file` fallback paths rely on OpenRouter/file fetch behavior; harness mocks fetch generically, so tests focus on observable validation/quota/error contracts, not full provider payload fidelity.

## 6. Gaps I could not cover and why

- **E2B TimeoutError double-execution**: not executable without modeling E2B's specific TimeoutError class/behavior in the fake sandbox; added skipped test with reason.
- **Real SSRF network/DNS rebinding behavior**: execution banned and no real network; covered only policy-level expectations already present in shared/provider tests patterns. Did not duplicate existing `packages/shared` SSRF tests outside ownership except where agent tools consume them.
- **Composio toolkit hiding at session creation (`hiddenCustom`, `toolkits.disable`)**: would require testing `agent/connections/apps.ts` dynamic connection with the agent-tools harness and careful module mocking; partially covered conceptually by use_connector ownership tests, but direct connection config assertion is a gap.
- **MCP instruction injection (`instructions/mcp.ts`)**: needs a harness that can evaluate dynamic instruction modules and memoization; not added to avoid brittle overlap with existing integrations tests and because I prioritized tool/runtime guardrails. Flagged for follow-up.
- **Full video workflow polling/sleep/save path**: workflow tool uses `"use workflow"`/`"use step"` and long polling; under identity mocks it runs, but asserting complete paid-step retry semantics and 20-min timeout behavior is fragile without running. Covered auth/quota/schema and early error paths.
- **`computer_app`/`browser` sandbox effect isolation**: cannot verify actual E2B sandbox, flock, or CDP behavior without running; tests assert generated command/script wiring and validation.
- **Quota refund semantics**: docs/code indicate quotas counted before calls and not refunded; I covered count-before-block/failure observations where visible, but exhaustive refund accounting across all media kinds is incomplete.
- **Resource limits under load**: execution/load/perf banned; no load tests written.

## 7. Requests to coordinator

- Add a reusable fake `TimeoutError` (matching E2B SDK class identity/shape used by `runOnComputer`) to `apps/ai-agent/test/_support/e2b-computer-tools-world.ts` so the 6.11 double-run suspected bug can be asserted deterministically.
- Consider a small shared harness for `agent/instructions/mcp.ts` and `agent/connections/apps.ts` dynamic evaluation (memoized ctx, fake `listMcp/toolkitTools/hiddenCustom`) to cover connector hiding/instruction-injection contracts without duplicating mocks.
- Clarify expected behavior for `computer_app` `get_window_state.include_screenshot`: docs say "forced false", code uses `??= false` allowing explicit true. If docs are authoritative, fix code and convert my suspected-bug assertion.
- Clarify prompt-injection policy for tool outputs (web_search markdown, connector data, transcriptions): sanitize/label as untrusted in a central place, or document "data-not-instructions" contract and ensure all model-facing renderers preserve it.
- If routine gate should block more verbs (`CREATE`, `UPDATE`, `REGISTER`, `SCHEDULE`, `GRANT`, etc.), update `packages/shared/src/routines.ts` `NEEDS_USER` and add regression tests; current regex gap is security-relevant for unattended runs.
- No package/config changes required. All tests are unexecuted by design per `TESTING.md`.



