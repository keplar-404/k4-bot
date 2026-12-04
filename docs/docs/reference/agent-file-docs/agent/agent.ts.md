# apps/ai-agent/agent/agent.ts

The root configuration of K4's eve agent. It picks the language model for every turn (a built-in OpenRouter model, or a model on the user's own provider key), runs the single approval policy that enforces the Ask / Plan / Full chat modes, routine safety and the helper-agent limit, and sets session lifetime, workflow retention and the token budget prompt.

## Features

- **Model picker / 50+ model providers (bring your own key)**: resolves the model chosen in the web picker, either from the built-in OpenRouter catalog or from the user's saved provider credentials (Settings > Model providers).
- **Reasoning effort**: passes the picker's effort choice through `pickEffort`.
- **Chat modes (Ask, Plan, Full)**: Plan mode is read-only (web + skills); Ask mode asks the user before every write tool; Full mode runs without prompts.
- **Routines / jobs**: unattended routine runs cannot send, post, merge or delete through connected apps; they must save a draft with `request_approval` (via `routineGate`).
- **Sub-agents (helpers)**: caps how many `agent` (helper) calls work at once per chat.
- **Prompt caching** on OpenRouter (Anthropic models) and provider stickiness per chat.
- **Budget prompt**: asks the user to Continue or Stop as a chat's input token use grows.
- **Chat lifetime**: a session ends after 7 idle days; history is reseeded from `agent_event` by `channels/eve.ts`.

## What's inside

| Item | Kind | What it does |
|---|---|---|
| `savedCreds(userId, provider)` (lines 19-30) | private async function | Reads the user's `user_provider_key` row for one provider. Returns `{ sealed, config }` (secret still encrypted) or `null`. |
| `openrouter` (line 32) | constant | OpenRouter AI SDK provider built from `OPENROUTER_API_KEY`. Serves all built-in models. |
| `PLAN_TOOLS` (lines 37-47) | `Set<string>` | Tools allowed in Plan mode: `web_search`, `web_fetch`, `ask_question`, the four skill tools, `time`, `calculate`. |
| `WRITE_TOOLS` (lines 49-58) | `Set<string>` | Tools that change something and need confirmation in Ask mode: `browser`, `app`, `share_file`, `download_file`, `delete_file`, `media`, `video`, `use_connector`. |
| `default export` (lines 60-166) | `defineAgent({...})` | The agent config, with the keys below. |
| `model` | `defineDynamic` | Per-turn model resolver. Input: eve context (session auth attributes `model`, `reasoning`). Output: `{ model, reasoning, modelContextWindowTokens }`. Throws user-facing errors when the user is signed out, has no saved credentials, or picked a model they did not save. |
| `approval` | async policy | Input: eve approval context (`session`, `toolName`, `callId`, `toolInput`). Output: a denial object, `"user-approval"`, or `undefined` (allow). |
| `experimental.workflow.retention` | `0` | Run data is deleted when a session ends. No custom Workflow world is set (local `.eve/` in dev, Vercel Workflow in production). |
| `limits.sessionTimeoutMs` | 7 days | Idle timeout for a chat session. |
| `limits.sessionUsage` | function | Returns `true` (ask Continue/Stop) when uncached input tokens cross the next threshold: 200k, then 400k, 800k, ... above the amount already approved. |

## How it works

### Model selection (`model`, lines 63-114)

1. Reads the auth attributes set by `apps/ai-agent/agent/channels/eve.ts` from the web picker.
2. `parseRef(attrs.model)` (`packages/shared/src/providers.ts`) checks for a `byok:<provider>/<model>` ref.
3. **Own key path**:
   - `appUserId` (`apps/ai-agent/agent/lib/db.ts`) gets the app user; no user means an error.
   - `ctx.memo` caches the sealed row per provider and per turn, so only encrypted secrets are stored with the session.
   - `providerModels` verifies the model is in the user's saved list (needed for Custom endpoints and Azure, where users name models themselves).
   - `decryptKey` decrypts the secret on every call; `userModel` (`apps/ai-agent/agent/lib/providers.ts`) builds the AI SDK model with the right adapter (OpenAI, Anthropic, Bedrock, Vertex, Azure, OpenAI-compatible with a guarded `publicFetch`, and others).
   - Reasoning effort comes from `pickEffort(resolveModel(...), attrs.reasoning)`, falling back to `"provider-default"`.
4. **Built-in path**: `findModel` (`packages/shared/src/models.ts`) resolves the catalog entry; the OpenRouter model gets `cache_control: ephemeral` for `anthropic/*` models and `extraBody.session_id` so the chat stays on one upstream provider (warm cache). The context window is passed because OpenRouter models are not in eve's AI Gateway catalog.

### Approval policy (`approval`, lines 118-144)

Checked in this order:

1. `routineGate(ctx)` (`apps/ai-agent/agent/lib/routine.ts`): for `use_connector` and Composio execute calls inside a routine run, denies actions that need the user and tells the model to call `request_approval`.
2. `modeOf(session)` (`apps/ai-agent/agent/lib/mode.ts`; unknown counts as Ask). In Plan mode, anything outside `PLAN_TOOLS` and eve's own `eve__*` tools is denied. This is a backstop: `notInPlan` already hides those tools.
3. For `agent` (helper sub-agents), `helperSlot(callId)` (`apps/ai-agent/agent/lib/helpers.ts`) denies when the chat's limit is reached (1 helper in a normal chat, 10 in the Admin chat or a group), and otherwise records the call (freed by `hooks/helpers.ts`).
4. In Ask mode, `computer_*` tools, `WRITE_TOOLS` and any connection tool ending in `COMPOSIO_MULTI_EXECUTE_TOOL` return `"user-approval"`.
5. Everything else is allowed.

### Budget prompt (`sessionUsage`, lines 158-164)

`used` = total input tokens minus cache reads. `approvedAt` = usage before the current window (the point the user last approved). The threshold starts at 200k and doubles until it is above `approvedAt`; the prompt fires when `used` reaches it.

## Connections

- **Imports**: `@openrouter/ai-sdk-provider`; `@repo/shared/models` (`findModel`, `pickEffort`); `@repo/shared/providers` (`decryptKey`, `parseRef`, `providerModels`, `resolveModel`); `@repo/shared/schema` (`userProviderKey` table); `drizzle-orm`; `eve` (`defineAgent`, `defineDynamic`); local `lib/db`, `lib/helpers`, `lib/mode`, `lib/providers`, `lib/routine`.
- **Used by**: the eve compiler/runtime, which loads `agent/agent.ts` as the root agent definition. Tool names in the sets match files in `apps/ai-agent/agent/tools/`.
- **Upstream**: `apps/ai-agent/agent/channels/eve.ts` sets the `model`, `reasoning`, `mode` and `routineRun` auth attributes. The web app's Settings > Model providers writes `user_provider_key` rows.
- **External services**: OpenRouter (built-in models), the user's own model providers, Postgres (Neon) via Drizzle for saved keys.

## Tech stack

TypeScript, eve framework (dynamic config, memo, approval policy, runtime limits, Workflow), Vercel AI SDK provider packages, OpenRouter AI SDK provider, Drizzle ORM on Postgres, Node `process.env`.

## Code quality

**Strengths**
- One clear approval policy with an ordered set of checks, each commented with the eve doc it follows.
- Secrets handled carefully: only sealed values are memoized; decryption happens per call (lines 70-74, 90).
- Mode handling fails safe: unknown mode means Ask (via `modeOf`), and Plan mode is enforced twice (hidden tools plus denial).
- Errors thrown from `model` are written for end users.
- Prompt caching and provider stickiness are explained and scoped correctly to Anthropic models.

**Problems / things seen in the code**
- `WRITE_TOOLS` (lines 49-58) does not include `routine`, which creates a routine row and can start a test run (`apps/ai-agent/agent/tools/routine.ts`). In Ask mode that runs without confirmation. May be intentional, but it is a write.
- Lines 135-140: in Ask mode only Composio's `COMPOSIO_MULTI_EXECUTE_TOOL` is gated among connection tools. Any future eve connection whose tools write (named `<connection>__<tool>`) would run unprompted in Ask mode.
- Lines 131-134: `helperSlot` reserves a slot inside the approval policy. If a later check or the runtime rejects the call, the slot depends on `hooks/helpers.ts` to free it; nothing here releases it.
- Line 90: `JSON.parse(decryptKey(...))` has no friendly error; a corrupted or old-format secret surfaces as a raw parse/decrypt error instead of "re-save your key".
- Line 157 comment notes the budget is per chat, not per user per day, so a user can bypass it by starting new chats.

**Rating: 4 / 5.** Compact, well-documented and safety-minded, with fail-safe defaults. Held back by the hand-maintained tool-name allow/deny lists, which can drift from the tools folder (the `routine` case), and by the missing per-user spend cap.

## Notes

- Tool sets are matched by name; adding a new write tool requires adding it to `WRITE_TOOLS` (and keeping it out of `PLAN_TOOLS`) by hand.
- `sessionUsage` explicitly flags a "shortcut": add a per-user spend limit before launch.
- `retention: 0` plus the 7-day timeout means eve run data is gone after a week idle; old chats rely on `agent_event` history and `channels/eve.ts` to reseed.
- The OpenRouter key comes from `OPENROUTER_API_KEY`; if unset, built-in models fail at call time.
