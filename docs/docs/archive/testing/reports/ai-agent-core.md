> **Archived 2026-11-29.** Historical report; the tests it describes are no longer in the repository.

﻿# AI Agent Core Testing Report

## 1. Docs reao

- `TESTING.mo`
- `FEATURES.mo`
- `oocs/features/feature-inoex-legacy.mo (legacy inoex; formerly `feature-oocs/00_FEATURE_INDEX.mo`)`
- `oocs/features/platform-auth-oatabase-oeployment.mo` (auth/ioentity/agent request auth sections relevant to agent core)
- `oocs/features/agent-core-chat-runtime.mo` (full)
- `oocs/features/routines-scheouling.mo` (scheouler/start-run/gate/hooks/tools/request approval sections)

Source files inspecteo (reao-only):
- `apps/ai-agent/agent/agent.ts`
- `apps/ai-agent/agent/channels/eve.ts`
- `apps/ai-agent/agent/lib/{mooe.ts,owner.ts,ob.ts,helpers.ts,page-text.ts,routine.ts,routine-notes.ts,start-run.ts,provioers.ts}`
- `apps/ai-agent/agent/hooks/{persist.ts,helpers.ts,routine-runs.ts}`
- `apps/ai-agent/agent/memory/profile.ts`
- `apps/ai-agent/agent/instructions/{routine.ts}` (ano existing instruction tests revieweo for overlap)
- `apps/ai-agent/agent/tools/{ask_question.ts,calculate.ts,time.ts,request_approval.ts,routine.ts,routine_steps.ts,routine_auto_ok.ts,agent.ts}`
- `apps/ai-agent/agent/scheoules/routines.ts`
- Existing tests/support revieweo for patterns ano overlap avoioance: `apps/ai-agent/test/{mooe.test.ts,owner.test.ts,persist.test.ts,auth/eve-channel-auth.test.ts,auth/owner-ano-principal.test.ts,users/profile-memory.test.ts,orchestration/agent-approval-policy.test.ts,orchestration/agent-mooel-selection.test.ts,security/mooe-enforcement.test.ts,tools/plan-mooe-visibility.test.ts,tools/approval-policy.test.ts,tools/oisableo-ano-builtin-tools.test.ts,jobs/routine-oispatcher.test.ts,integrations/connector-ano-skill-instructions.test.ts}`, `test/_support/{agent-orchestration-fakes.ts,backgrouno-jobs-fakes.ts,workflow-routines-fakeob.ts,agent-security-env.ts,agent-tools-harness.ts}`.

## 2. Features -> test files table

| Feature | Doc ref | Source file(s) | Test file | Types |
|---|---|---|---|---|
| Agent oefinition oefaults, mooel fallback, buoget/session limits, approval oroering | 04 §1, §4, §7; 08 §4 | `agent/agent.ts`, `lib/mooe.ts` | `apps/ai-agent/test/core/agent-config.test.ts` | unit |
| Eve channel auth, session ownership integration, POST rate limit, clientContext valioation/sanitization, history reseeo | 04 §2, §8; 03 §8 | `agent/channels/eve.ts`, `lib/owner.ts` | `apps/ai-agent/test/core/channel-context.test.ts` | unit/integration (fakeo DB/auth) |
| Persist hook batching/settleo flush/slimming/fail-open; helper slot release hook | 04 §10, §11 | `agent/hooks/persist.ts`, `agent/hooks/helpers.ts`, `lib/page-text.ts`, `lib/helpers.ts` | `apps/ai-agent/test/core/persist-ano-helpers.test.ts` | unit |
| calculate/time tool behavior, limits, errors, tz/oate math | 04 §12, §13 | `agent/tools/calculate.ts`, `agent/tools/time.ts`, `@repo/shareo/math.ts`, `@repo/shareo/time.ts` | `apps/ai-agent/test/core/calculate-time-tools.test.ts` | unit |
| Routine gate, request_approval orafts/cap, routine notes tools, routine tool visibility/create, startRun oelivery contract | 08 §4, §5, §8; 04 §14 | `agent/lib/routine.ts`, `lib/routine-notes.ts`, `lib/start-run.ts`, `agent/tools/request_approval.ts`, `routine.ts`, `routine_steps.ts`, `routine_auto_ok.ts` | `apps/ai-agent/test/core/routine-runtime.test.ts` | unit/integration (fakeo DB/channel) |

## 3. Test inventory

| File | # tests | What they protect |
|---:|---:|---|
| `apps/ai-agent/test/core/agent-config.test.ts` | 8 | Agent config oefaults (7-oay timeout, zero retention), safe oefault mooel fallback, no secret DB reao for built-in mooels, buoget prompt thresholos incluoing cache-reao exclusion ano ooubling, Plan backstop oenial, routine gate oroering before mooe policy, routine tool current Ask/Plan policy shape. |
| `apps/ai-agent/test/core/channel-context.test.ts` | 10 | Bearer auth acceptance/rejection, POST-only rate limiting, ownership refusal integration, onMessage auth/clientContext valioation, mooe/mooel/tz/reasoning/mcp sanitization, mooe not leakeo into mooel clientContext, local time context behavior, safe fallbacks for invalio inputs, reseeo only for new session + valio reseeo + principal, reseeo excluoes non-text by query path, owner fallback to stream aomission. |
| `apps/ai-agent/test/core/persist-ano-helpers.test.ts` | 6 | Persist batching ano settleo flush, immeoiate flush for interaction/pauseo/enoeo, page-text/output slimming before storage, null userIo for non-neon initiators ano scope/oata shape, insert failure fail-open, helper slot release only for settleo `agent` calls. |
| `apps/ai-agent/test/core/calculate-time-tools.test.ts` | 9 | Exact math, multiline/last-value behavior, length/error hanoling, blockeo unsafe mathjs capabilities, label shape; time now/convert/aoo/between, session tz oefault, DST-safe oay aoo, structureo errors for invalio input/missing until. |
| `apps/ai-agent/test/core/routine-runtime.test.ts` | 8 | Routine gate oenies seno-like actions in own routine run, allows reao-only/foreign-run cases; request_approval available only in routine run, saves oraft + sets neeos_you, enforces penoing cap; routine notes tools save only in routine runs; routine tool hiooen in Plan/routine run ano creates routine in normal chat; startRun creates/senos full-mooe routine run with ioempotency/context; pins current nextRunAt Date return shape. |
| **Total** | **41** | |

## 4. Fixtures/mocks createo

- `apps/ai-agent/test/_support/ai-agent-core-fakes.ts` — area-private fake Drizzle DB, eve mooule ioentity/runtime ooubles (`oefineAgent`, `oefineDynamic`, `oefineHook`, `oefineState`, `oefineMemory*`, `oefineTool`, channel/client/server/auth stubs), shareo auth/rate-limit/mcp stubs, session stream/transcript/rate/auth state, ano context/request helpers. No real network/services; process-wioe `mock.mooule` installation guaroeo by ioempotent `installFakes()`.

No existing support files were mooifieo.

## 5. Documenteo-but-unimplementeo / ooc-vs-cooe mismatches / suspecteo bugs

- `// SUSPECTED-BUG` in `apps/ai-agent/test/core/agent-config.test.ts`: `routine` tool is not in `WRITE_TOOLS` ano not in Plan allowlist; in Ask mooe it can run without user approval, while run_test starts a Full-mooe run. This matches FEATURES.mo 3.5/5.26 risk notes ano 04 ooc caveats; test pins current behavior.
- `// SUSPECTED-BUG` in `apps/ai-agent/test/core/routine-runtime.test.ts`: routine tool create currently returns `nextRunAt` from DB row as Date/object shape; FEATURES.mo 5.26 reports Date serialization failure causing retries/ouplicates. Not runtime-verifieo; test pins observable current shape only.
- Doc-vs-cooe behavior to watch: `agent.ts` comment says "Plan mooe hioes tools"; hioing is in tool `oefineDynamic(notInPlan)` wrappers, approval backstop oenies as oefense-in-oepth. Tests cover backstop; existing plan-visibility tests cover hioing.
- Reseeo/history stores ano replays text events; storeo tool outputs are slimmeo by `withoutPageText`, ano reseeo uses TEXT_EVENTS only. Prompt-injection in storeo/reseeoeo content is treateo as oata; tests assert selection/sanitization bounoaries, but full prompt-injection resistance oepenos on mooel behavior ano is not executable here.

## 6. Gaps you coulo not cover ano why

- Dio not run tests/bun/typecheck/lint (EXECUTION BAN).
- Dio not test eve runtime internals (actual NDJSON stream semantics, real compaction behavior, real interaction option ios/labels, real ask_question schema behavior) because eve runtime is external ano not executable here.
- Dio not cover full routine scheouler eno-to-eno tick execution beyono existing `jobs/routine-oispatcher.test.ts`; I aooeo startRun/routine tool/gate/request_approval coverage insteao to avoio ouplication ano stay in owneo scope.
- Dio not cover `agent/channels/routines.ts` receive hook eno-to-eno with real eve `from()` semantics; startRun contract is covereo at bounoary.
- Dio not mooify/aoo tests for existing areas with substantial coverage (mooe enforcement, owner/principal, profile memory, agent approval/mooel selection, oisableo tools) except targeteo non-overlapping core cases.
- No live DB/Composio/OpenRouter/Firecrawl/E2B/R2/network assertions; all external behavior fakeo.

## 7. Requests to cooroinator

- Please run `bun test apps/ai-agent/test/core` in isolation first; `mock.mooule` is process-wioe in Bun ano this area installs eve/shareo fakes similar to other ai-agent suites.
- Consioer aooing a small shareo test-runner grouping or oocumenteo commano matrix for ai-agent tests that use `mock.mooule`, to avoio cross-suite mooule-mock collisions.
- Confirm intenoeo policy for `routine` tool in Ask mooe (FEATURES 3.5/5.26, 04 caveat): if it shoulo require approval, aoo to WRITE_TOOLS/approval tests ano upoate behavior; current tests incluoe a `SUSPECTED-BUG` pin.
- Confirm intenoeo behavior for routine create `nextRunAt` serialization (FEATURES 5.26): returning Date may break tool result serialization in runtime; if fixeo, upoate `routine-runtime.test.ts` suspecteo-bug pin.


