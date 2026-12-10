> **Documentation status:** Consolidated from prior feature documentation during documentation reorganization (2026-11-29).
> This file preserves detailed findings; verify against current code before treating behavior as runtime-confirmed.
> For navigation, see [README.md](./README.md).
# 06 - Model Providers, Model Catalog and BYOK (bring your own key)

Scope: how a chat picks a model, how users add their own provider credentials (BYOK), how those are validated, sealed, stored, listed and later decrypted by the agent, and how the agent turns a `byok:<provider>/<model>` ref into an AI SDK model. Everything below was read in code; where a statement rests on something I did not read, it is listed under "Verified vs unknown".

---

## 0. Overview

There are two model sources:

1. **Built-in models (paid by K4)**: a static allowlist of 8 OpenRouter models in `packages/shared/src/models.ts`, called through `@openrouter/ai-sdk-provider` with the server's `OPENROUTER_API_KEY`.
2. **BYOK models (paid by the user)**: ids of the form `byok:<providerId>/<modelId>`. The provider list is a models.dev snapshot (`packages/shared/src/provider-catalog.json`: 57 providers, 1826 models) plus any number of user-defined `custom-<name>` OpenAI-compatible endpoints. The user's credentials are split into `secret` (AES-256-GCM encrypted in `user_provider_key.sealed`, only the agent decrypts) and `config` (plain jsonb, so Settings can show it).

The chosen model is one string in the browser (localStorage `k4.model`), sent in each message's `clientContext`, validated again server-side in the agent channel (`channels/eve.ts`), carried to `agent.ts` in `auth.attributes.model`, and resolved per turn by `defineDynamic`.

### File inventory

| File | Role | Lines |
|---|---|---|
| `packages/shared/src/providers.ts` | Catalog types, `findProvider`, `parseRef`/`modelRef`, `asOption`, `resolveModel`, `providerModels`, form definitions (`fieldsOf`), validation (`checkCredentials`, `baseUrlError`), `fillUrl`, AES-GCM `encryptKey`/`decryptKey` | 470 |
| `packages/shared/src/models.ts` | Built-in OpenRouter allowlist, `Effort`, `ModelOption`, `defaultModelId`, `visionModels`, `findModel`, `pickEffort`, `mediaModels`, `pickMediaModel` | 177 |
| `packages/shared/src/provider-catalog.json` | Generated catalog (294 KB) | - |
| `packages/shared/scripts/sync-providers.ts` | Generator for the catalog from `https://models.dev/api.json` | 190 |
| `apps/backend/src/providers.ts` | Hono router mounted at `/api/me/providers` (GET list, PUT save, DELETE) | 148 |
| `apps/backend/src/index.ts:77` | `.route("/api/me/providers", providers)` | - |
| `apps/backend/scripts/reseal-provider-keys.ts` | Key-rotation re-encryption script (`bun run providers:reseal`) | 30 |
| `apps/backend/drizzle/0014_user_provider_key.sql`, `0015_user_provider_key_config.sql` | Table migrations | - |
| `packages/shared/src/schema.ts:139-153` | Drizzle table `userProviderKey` | - |
| `apps/ai-agent/agent/lib/providers.ts` | Per-package AI SDK adapters (`userModel`), SSRF guard for custom endpoints (`publicFetch`, `publicLookup`, `isPublicHost`) | 189 |
| `apps/ai-agent/agent/agent.ts` | `model: defineDynamic(...)` (the resolution point), `savedCreds`, OpenRouter default path, budget prompt (`limits.sessionUsage`) | 166 |
| `apps/ai-agent/agent/channels/eve.ts:153-206` | `onMessage`: validates `clientContext`, writes `model`/`reasoning`/`vision` attributes | - |
| `apps/ai-agent/agent/tools/view_file.ts`, `tools/read_skill_file.ts` | Vision/PDF fallback consumers (documented by #9; interface in section 4) | - |
| `apps/web/src/lib/providers.ts` | Client cache/hook: `getProviders`, `changeProviders`, `useOwnModels`, `modelIn` | 62 |
| `apps/web/src/components/settings-dialog.tsx:1055-1355` | `ProvidersSettings` and `ProviderForm` (Settings > Model providers) | - |
| `apps/web/src/components/chat/chat.tsx:237-250, 455-466` and `chat/pickers.tsx:105-136` | Model state and picker (documented by #5; data interface noted here) | - |

Tests: `packages/shared/src/providers.test.ts`, `models.test.ts`, `apps/ai-agent/test/providers.test.ts`.

### End-to-end flow (Mermaid)

```mermaid
sequenceDiagram
  participant U as User (Settings)
  participant W as Web (settings-dialog.tsx, lib/providers.ts)
  participant B as Backend /api/me/providers (Hono)
  participant DB as Postgres user_provider_key
  participant C as Chat UI (chat.tsx, pickers.tsx)
  participant E as Agent channel (channels/eve.ts)
  participant A as agent.ts defineDynamic
  participant P as Provider API (AI SDK adapter)

  U->>W: open Model providers, click Add, fill form
  W->>B: PUT /api/me/providers/:id {values}
  B->>B: requireUser, rate limits, checkCredentials, cap 60
  B->>DB: upsert {sealed = encryptKey(AES-256-GCM), hint, config}
  B-->>W: {ok, hint, config}
  W->>W: changeProviders() (clear cache, dispatch k4:providers-changed)
  W->>B: GET /api/me/providers
  B->>DB: select provider, hint, config for user
  B-->>W: {providers[], models[] (picker rows for saved providers)}
  C->>C: useOwnModels() adds byok models as picker tabs
  U->>C: choose model, type message
  C->>E: clientContext {model:"byok:openai/gpt-5.2", reasoning, vision, mode, tz}
  E->>E: resolveModel + pickEffort, set auth.attributes.{model,reasoning,vision}
  E->>A: turn starts
  A->>DB: savedCreds(userId, provider) (memoized, sealed only)
  A->>A: decryptKey(userId, provider, sealed) -> JSON secret
  A->>P: userModel(...) builds LanguageModel, streamText runs
  P-->>A: stream (usage tokens)
  A-->>C: eve stream, ChatStats shows tokens/context
```

### Model-ref resolution (ASCII)

```
clientContext.model  ──resolveModel()──►  "byok:..." parses (catalog or user-named)?  ──yes──► ModelOption(asOption)
                                      └─ no ─► findModel(id) in allowlist, else models[0] ("openrouter/free")
agent.ts:  parseRef(attrs.model) non-null ► BYOK path (needs signed-in user + saved row + model in user's list)
           else                          ► OpenRouter path: openrouter(findModel(attrs.model).id, {...})
```

### Table of provider kinds and required fields

Form fields come from `fieldsOf(p)` (`providers.ts:193`). Kinds are assigned by the sync script (`KINDS` map by npm package; `template` when the models.dev `api` URL contains `${VAR}`; otherwise `key`; `custom` is the hand-made `CUSTOM` entry).

| Kind | Catalog count | Providers | Fields (name: type, required?) | Stored in `secret` | Stored in `config` | AI SDK adapter |
|---|---|---|---|---|---|---|
| `key` | 51 | e.g. openai, anthropic, google, xai, mistral, groq, deepseek, openrouter, ... | `apiKey: secret` | `apiKey` | none | by `npm` (see adapter table) |
| `template` | 3 | `cloudflare-workers-ai` (`CLOUDFLARE_ACCOUNT_ID`), `snowflake-cortex` (`SNOWFLAKE_ACCOUNT`), `infomaniak` (`INFOMANIAK_PRODUCT_ID`) | one `text` field per URL var (label derived from the var, e.g. "Cloudflare Account Id"), then `apiKey: secret` | `apiKey` | the var values | `@ai-sdk/openai-compatible` (URL filled by `fillUrl`) |
| `bedrock` | 1 | `amazon-bedrock` | `region: text` (placeholder `us-east-1`), `accessKeyId: secret`, `secretAccessKey: secret` | both keys | `region` | `@ai-sdk/amazon-bedrock` |
| `vertex` | 1 | `google-vertex` | `serviceAccount: json`, `location: text` (placeholder `us-central1`), `project: text` optional (taken from the JSON `project_id` when empty) | `client_email`, `private_key` only | `location`, `project` | `@ai-sdk/google-vertex` |
| `azure` | 1 | `azure` (catalog `models: []`) | `resourceName: text`, `apiKey: secret`, `models: list` (deployment names, up to 50), `contextWindow: number` | `apiKey` | `resourceName`, `models`, `contextWindow` | `@ai-sdk/azure` |
| `custom` | user-made | id `custom-<name>`; `CUSTOM` entry `id:"custom"` is the "add" form | `name: text`, `baseURL: text`, `apiKey: secret` optional, `models: list`, `contextWindow: number` | `apiKey` (if given) | `name`, `baseURL`, `models`, `contextWindow` | `@ai-sdk/openai-compatible` + `publicFetch` guard |

Catalog stats (read-only `node -e`): 57 providers, 1826 models; kinds: key 51, template 3, bedrock 1, vertex 1, azure 1; npm packages: openai-compatible 41, openai 2, anthropic 2, one each of google, xai, mistral, openrouter, groq, cerebras, togetherai, deepinfra, cohere, amazon-bedrock, google-vertex, azure. Providers without `api` (use the SDK default URL): openai, anthropic, google, xai, mistral, groq, cerebras, togetherai, deepinfra, cohere, amazon-bedrock, google-vertex, azure. 5 models carry their own `api`; 572 have `vision:false`; 1334 have `pdf:false`; 1083 have `efforts`.

### Catalog JSON shape (`provider-catalog.json`)

Array of `CatalogProvider` (types in `providers.ts:60-84`):

```
{ id, name, npm, kind, api?, vars?, doc?,
  models: [ { id, name, contextWindow, vision?: false, pdf?: false, efforts?: Effort[], api? } ] }
```
`vision:false` / `pdf:false` are written only when the model's models.dev `modalities.input` lacks `image` / `pdf` (absent means supported). `efforts` are the models.dev `reasoning_options` of type `effort`, filtered to eve's accepted `EFFORTS` (`none, minimal, low, medium, high, xhigh`). `contextWindow = min(limit.context, limit.input)`. File is output with tab indentation by `sync-providers.ts`.

### Adapter table (`apps/ai-agent/agent/lib/providers.ts`, `ADAPTERS`, versions from `apps/ai-agent/package.json`)

| npm package (version) | Factory | Credentials passed |
|---|---|---|
| `@ai-sdk/openai` ^4.0.123 | `createOpenAI(keyed)(id)` (Responses API default) | `apiKey`, `baseURL` (model.api or provider.api filled) |
| `@ai-sdk/anthropic` ^4.0.108 | `createAnthropic` | same |
| `@ai-sdk/google` ^4.0.126 | `createGoogle` | same |
| `@ai-sdk/xai` ^5.0.50 | `createXai` | same |
| `@ai-sdk/mistral` ^4.0.89 | `createMistral` | same |
| `@ai-sdk/groq` ^4.0.86 | `createGroq` | same |
| `@ai-sdk/cerebras` ^3.0.95 | `createCerebras` | same |
| `@ai-sdk/togetherai` ^3.0.96 | `createTogetherAI` | same |
| `@ai-sdk/deepinfra` ^3.0.95 | `createDeepInfra` | same |
| `@ai-sdk/cohere` ^4.0.86 | `createCohere` | same |
| `@ai-sdk/openai-compatible` ^3.0.94 | `createOpenAICompatible({name: p.id, baseURL, apiKey, includeUsage: true, fetch?: publicFetch})` | custom: `config.baseURL` + optional `secret.apiKey` + guarded fetch; catalog: `keyed()` |
| `@openrouter/ai-sdk-provider` ^3.1.0 | `createOpenRouter({apiKey}).chat(id)` | `apiKey` |
| `@ai-sdk/amazon-bedrock` ^5.0.147 | `createAmazonBedrock({region, accessKeyId, secretAccessKey})` | all three required |
| `@ai-sdk/google-vertex` ^5.0.146 | `createGoogleVertex({project, location, googleAuthOptions:{credentials:{client_email, private_key}}})` | |
| `@ai-sdk/azure` ^4.0.131 | `createAzure({resourceName, apiKey})(deploymentName)` | |

Other versions: `ai` ^7.0.181, `eve` ^1.0.0-rc.18 (agent and web 1.0.0-rc.18), `undici` ^8.13.1, `drizzle-orm` ^0.45.4, `hono` 4.13.18 (backend, web), `@hono/zod-validator` ^0.9.1, `zod` ^4.6.7 (backend) / 4.6.7 (agent). Packages are `import()`ed lazily on first use ("unused ones stay out of each turn's startup").

---

## Feature 1: Built-in model allowlist, default model and effort selection

### 1. Name & purpose
Static allowlist of K4-paid OpenRouter models and the default; guards cost/security (the browser picks the model, the server only honours allowlisted ids) and maps reasoning-effort choices to values the model supports.

### 2. What it does / how it works
- `models` (`models.ts:29`): 8 entries: `openrouter/free` (128k window, default), `anthropic/claude-sonnet-5.5` (1M, flagship, default effort high), `anthropic/claude-haiku-5.5`, `openai/gpt-6.1-sol`, `openai/gpt-6-luna`, `google/gemini-3.8-flash`, `z-ai/glm-5.3-prime` (`vision:false`), `deepseek/deepseek-v4.1-flash`. Each has `efforts` (empty = no control), `defaultEffort`, `contextWindow`, `via: "OpenRouter"` (the picker tab).
- `defaultModelId = models[0].id` = `openrouter/free`.
- `findModel(id)`: allowlist hit or `models[0]` (unknown/undefined ids silently fall back to the free router).
- `pickEffort(model, effort)`: returns the requested effort only if in `model.efforts`, else `model.defaultEffort` (may be undefined). E.g. Sonnet cannot be set to `none` or `max`; the free router returns undefined.
- Comments state the ids/efforts come from OpenRouter's `/api/v1/models` `reasoning.supported_efforts` limited to eve-accepted values; the list is static (a `ponytail:` comment notes to fetch live if it must stay current).
- `visionModels` (4 entries; first `nvidia/nemotron-3.5-super-vl:free` default) and `findVisionModel(id)` (falls back to first) are the fallback readers for text-only models (Feature 6). `mediaModels` / `pickMediaModel(kind, id)` (image, speech, transcribe, video, music; first is default, free when exists) belong to the media tool (#9) but live in the same file; the same allowlist-else-default logic.

### 3. User flow
User opens the chat; with no stored choice the model is `openrouter/free`. Picking a model in the picker stores its id in `localStorage k4.model`; picking an effort level (in the picker footer) sets `effort` state. On send these go in `clientContext` (`chat.tsx:455-466`).

### 4. Frontend
`chat.tsx:239-243` `useStored("k4.model", defaultModelId, v => v.startsWith("byok:") || models.some(...))` (a stored `byok:` value is accepted without checking it exists); `modelIn(own, model)` gives `current` (`chat.tsx:249`), `textOnly = current.vision === false` (`:250`); `ChatStats` gets `current.contextWindow` (`:765`); flagship pick triggers the sparkle (`:728`). Picker UI: `chat/pickers.tsx` (#5).

### 5. Backend/agent logic
`channels/eve.ts:179-192`: `resolveModel(modelId)`, `pickEffort(model, reasoning)`, sets `attributes.model = model.id` (so an unknown id is replaced by the default id here), `attributes.reasoning` only when an effort resolved, `attributes.vision = findVisionModel(vision).id`. `agent.ts:99-113`: non-BYOK branch builds `openrouter(model.id, { cache_control: {type:"ephemeral"} (only ids starting `anthropic/`), extraBody: { session_id: ctx.session.id } })`, `reasoning: pickEffort(model, attrs.reasoning) ?? "provider-default"`, `modelContextWindowTokens: model.contextWindow` (comment: OpenRouter models are not in the AI Gateway catalog so eve needs the window). `createOpenRouter({ apiKey: process.env.OPENROUTER_API_KEY })` is created at module load (`agent.ts:32`).

### 6. Database
None.

### 7. External services
OpenRouter (`@openrouter/ai-sdk-provider`); OpenRouter prompt caching and `session_id` for provider stickiness (per comment in `agent.ts:102-104`).

### 8. Connections
Used by the picker (#5), chat run (#?), routines (`features/routines/start-run.ts:32-43` sends only `mode`, `tz` and the stored `k4.model`; no reasoning or vision, so those fall to defaults), media/view_file tools (#9), `ChatStats`.

### 9. Technologies
TypeScript, `@openrouter/ai-sdk-provider` ^3.1.0, `ai` ^7.0.181, eve `defineDynamic`.

### 10. Auth/security
The allowlist acts as a cost/security check: clients can't pick arbitrary paid OpenRouter models; unknown ids fall to the free router. The server's `OPENROUTER_API_KEY` is only read in agent processes.

### 11. Errors/edge cases/limits
Unknown id: silent downgrade to `openrouter/free`. Requested effort not supported: silently replaced by the default (or `provider-default`). Static list can go stale. The effort state is not stored (`useState`), so a reload resets it.

### 12. Background jobs
None.

---

## Feature 2: Provider catalog and catalog sync

### 1. Name & purpose
A checked-in snapshot of hosted providers and their tool-calling models, so users can pick from 57 providers without a per-provider hand-built integration.

### 2. How it works
`packages/shared/scripts/sync-providers.ts` (run: `cd packages/shared && bun scripts/sync-providers.ts`; calls `fetch("https://models.dev/api.json")`):
1. `ALLOW` list of 57 models.dev provider ids (comment explains exclusions: Databricks, local servers, subscription coding plans, models.dev `perplexity`; `perplexity-agent` included via its OpenAI Responses alias). It throws if an id is missing in models.dev.
2. Each provider must have `npm` in `ADAPTED_NPM` (imported from `src/providers.ts`) or the script throws.
3. `vars` = `${NAME}` placeholders found in `api`; `kind = KINDS[npm]` (bedrock/vertex/azure) else `template` if vars else `key`.
4. For `key`/`template` (except `google`), exactly one env var that is not a URL var is expected, else throws "needs more than one credential".
5. `api` must start with `https://`, else throws.
6. Model filter: `tool_call` true, `status !== "deprecated"`, text output, `limit.context > 0`, and either no `provider` override or only an override with a plain https `api` (no `${}`; no different npm/shape). Models are mapped to `{id, name, contextWindow, vision?, pdf?, efforts?, api?}` and sorted by name.
7. Throws if a non-azure provider ends with zero models; azure is written with `models: []`.
8. Writes `src/provider-catalog.json` (tab-indented JSON) and prints counts.
Adding a package: add its adapter in agent `lib/providers.ts`, add to `ADAPTED_NPM`, rerun the sync. A module-load check in the agent (`for (const npm of ADAPTED_NPM) if (!ADAPTERS[npm]) throw`) enforces the other direction.

### 3. User flow
Developer-only; no end-user flow. End users see the result in Settings (provider rows) and picker.

### 4. Frontend
Browser does not import the catalog ("too big for the browser"); it gets what it needs via `GET /api/me/providers` (Feature 4). It does import the small `models.ts`.

### 5. Backend logic
Types and lookups in `providers.ts`: `catalog` (cast of JSON), `findProvider(id)` (`custom-<name>` ids matching `/^custom-[a-z][a-z0-9-]{1,29}$/` return `{...CUSTOM, id}`; else catalog lookup), `PROVIDER_ID = /^[a-z0-9][a-z0-9.-]{0,39}$/` (route param regex), `ADAPTED_NPM`, `EFFORTS`.

### 6. Database
None (catalog is a file).

### 7. External
models.dev (`https://models.dev/api.json`, build-time only). Web also loads provider logos from `https://models.dev/logos/<id>.svg` (settings-dialog.tsx:1126).

### 8. Connections
Consumed by backend `providers.ts`, agent `agent.ts` / `lib/providers.ts`, `channels/eve.ts` (via `resolveModel`).

### 9. Technologies
Bun (script uses `Bun.write`, top-level await), TypeScript. The sync script itself enforces that every provider's `npm` is in `ADAPTED_NPM` and that `api` is https.

### 10. Security
Sync enforces https base URLs and adapter whitelist; catalog models are fixed server-side so `parseRef` only accepts catalog ids.

### 11. Edge cases
Snapshot goes stale until the script is rerun manually; sync fails loudly on structural changes in models.dev. `contextWindow` for `custom`/`azure` is not in the catalog. 

### 12. Background jobs
None (manual script; no schedule found).

---

## Feature 3: Credential forms, validation and URL safety (`checkCredentials`)

### 1. Name & purpose
Turns a submitted `{values}` form into `{secret, config, hint}` or an error with the offending field, per provider kind; blocks values that could redirect a request or abuse the server.

### 2. How it works (`packages/shared/src/providers.ts:171-420`)
- `fieldsOf(p)` returns the `Field[]` for the kind (table above). `Field.type`: `secret` (encrypted, never shown again), `json` (pasted file, also secret), `text`, `list`, `number`.
- `checkCredentials(p, input)` loops over `fieldsOf(p)`; each raw value is `trim()`med; missing required value gives `"<label> is required."` with `field`.
  - `secret`: must match `TOKEN = /^\S{8,4000}$/` ("That doesn't look like a <label>.").
  - `json` (vertex): `serviceAccount(raw)`: rejects >20,000 chars or invalid JSON; requires `type === "service_account"`, `client_email` matching `^[^\s@]+@[^\s@]+\.iam\.gserviceaccount\.com$`, `private_key` starting `-----BEGIN PRIVATE KEY-----`. Only `client_email` and `private_key` are kept (to secret); `project_id` fills `config.project` if the form's `project` was empty. Rationale in code: other Google credential files (`external_account`) make the auth library read files, call URLs or run programs on the server.
  - `list`: split on whitespace/commas, de-duplicated; 1 to 50 names each matching `MODEL_NAME = /^[\w.:@/-]{1,200}$/`.
  - `number` (`contextWindow`): integer 4,000 to 10,000,000.
  - `text`: via `RULES[name]` (`region` AWS pattern; `location` GCP pattern; `project` GCP project id pattern; `resourceName` single DNS label; `name` `^[a-z][a-z0-9-]{1,29}$`; `baseURL` -> `baseUrlError`), otherwise (template vars) `VAR = /^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*$/` ("Not a valid value.") so values can't contain `/`, `?`, `#`, `@`, etc.
- Vertex post-check: `project` required and valid.
- `baseUrlError(raw)`: must parse, be `https:`, have no username/password/query/hash, host not an IP literal, not `localhost` or `.localhost/.local/.internal/.lan/.home/.corp`, and must contain a dot. (Form-level only; the runtime guard is Feature 7.)
- `hint`: `…` + last 4 chars of `apiKey` (or `secretAccessKey`); otherwise `config.project`, `config.name` or `"saved"`.
- `fillUrl(url, config)`: replaces `${VAR}` with the config value (re-validated against `VAR`; throws `Missing <k>`).
- There is no live call to the provider to test a key; "validation" is format-only. A wrong key fails at first chat use.

### 3. User flow
User fills the form (Feature 5), presses Save; errors surface under the form with the field highlighted (`aria-invalid`).

### 4. Frontend
`ProviderForm` renders fields from the server-provided `fields` (type `json` gets a textarea plus a `.json` file picker read in the browser, max 20,000 bytes; `secret` is `type=password`, `autoComplete="new-password"`).

### 5. Backend
Called by `PUT /api/me/providers/:id` (Feature 4).

### 6. DB
Output feeds `user_provider_key`.

### 7. External
None (vertex/bedrock credentials are used later by the agent).

### 8. Connections
Shared by backend; `findProvider`/`fieldsOf` reused for the GET list; `fillUrl` reused by the agent adapter.

### 9. Tech
Plain TypeScript + `node:net` `isIP`.

### 10. Security
See above: token shape, JSON subset, URL restrictions, template value restriction.

### 11. Edge cases
Unknown extra fields in `values` are ignored. For `custom`, `apiKey` is optional (`{...key, optional:true}`); an empty custom secret results in `secret = {}` and `hint = config.name`. Editing a saved provider requires re-entering every secret (the stored secret is never returned). Azure and custom: list names must be valid `MODEL_NAME`; the context window is required (CONTEXT field not optional) and applies to all of that provider's models. `parseRef` slice quirk: a ref with no `/` still goes through `findProvider` with a truncated string, which yields null in practice.

### 12. Background
None.

---

## Feature 4: Backend provider API (save / list / delete)

### 1. Name & purpose
REST endpoints that store a user's provider credentials sealed, list providers with the user's saved state and picker rows, and delete credentials.

### 2. How it works (`apps/backend/src/providers.ts`)
Router `providers = new Hono<Env>().use(requireUser)`, mounted at `/api/me/providers` (`index.ts:77`). Middleware adds `Cache-Control: no-store` to every response.

| Method + path | Behaviour |
|---|---|
| `GET /api/me/providers` | Selects `provider, hint, config` rows for the user. Builds `list = [...catalog, ...own custom providers (rows whose provider starts with "custom-"), CUSTOM]`. Returns `{providers, models}`. `providers[i] = {id, name (custom: saved config.name), kind, doc|null, models (count), fields: fieldsOf(p), saved: {hint, config} | null}`. `models` = for every provider with a saved row, `providerModels(p, config).map(m => asOption(named, m))` (picker rows with `byok:` ids). Catalog providers' model lists are NOT included in `providers[]` (only a count). Secrets and `sealed` are never selected. |
| `PUT /api/me/providers/:id` | Param `id` must match `PROVIDER_ID`. Body zod: `{values: Record<string(max40), string(max 20,000)>}` with at most 12 keys. `findProvider(id)`: 404 if unknown or `id === "custom"` (the template entry itself can't be saved). Rate limit `overLimit(db, "provider-save:<userId>", 20, 60*60_000)`: 429 "Too many changes. Try again later.". `checkCredentials` errors return 400 `{error, field}`. For custom: `custom-${config.name}` must equal `:id` else 400 "The name doesn't match." Cap: counts the user's rows and `bool_or(provider = id)`; if the id is new and `n >= 60` (`MAX_PER_USER`) -> 409 "At most 60 providers.". Then `encryptKey(userId, id, JSON.stringify(secret))` and upsert on PK `(userId, provider)` with `{sealed, hint, config}` (on conflict also `createdAt = now`). Returns `{ok:true, hint, config}`. |
| `DELETE /api/me/providers/:id` | Deletes the user's row (`mine(userId, provider)`), 404 if none, else `{ok:true}`. |

Also `requireUser` (`apps/backend/src/auth.ts:17`): bearer token -> user (401 otherwise); in-memory 240 GET/HEAD per min per user, Neon-backed 60 writes per min per user (`api-write:<id>`), 429 `Too many requests`.

### 3. User flow
See Feature 5 and the master flow above.

### 4. Frontend
Calls via the typed Hono client `api.api.me.providers` (`$get`, `$put`, `$delete`).

### 5. Code references
`providers.ts:47` GET, `:88` PUT, `:141` DELETE; helpers `idParam`, `mine`.

### 6. Database
Table `user_provider_key` (Feature 8 / section below).

### 7. External
None called (no live key check).

### 8. Connections
Agent reads the same rows.

### 9. Tech
Hono 4.13.18, `@hono/zod-validator` ^0.9.1, zod ^4.6.7, drizzle-orm ^0.45.4 (`count`, `sql`, `and`, `eq`).

### 10. Auth/security
All routes behind `requireUser`; every query filtered by the authenticated user id; secrets never returned; `no-store` caching; AAD binding (Feature 9); rate limits; cap of 60 per user; request size limits via zod.

### 11. Errors / edge cases
400 (validation, with `field`), 404, 409 (cap), 429 (save limit or global write limit). Replacing an existing provider is always allowed even at cap. Race: cap check and upsert are not in a transaction (two simultaneous new-provider saves could pass the cap check; unverified in practice). Deleting a provider does not touch chats; a chat still holding a `byok:` model then fails with "Add your <name> details in Settings > Model providers." at run time. If a custom endpoint is replaced, `createdAt` is bumped.

### 12. Background
None.

---

## Feature 5: Settings > Model providers UI and client data layer

### 1. Name & purpose
The settings tab where users add, edit and remove provider credentials, and the client cache that feeds the chat model picker with the connected providers' models.

### 2. How it works
`apps/web/src/lib/providers.ts`:
- Types `Field`, `Provider` (`kind`, `doc`, `models` count, `fields`, `saved: {hint, config} | null`), `State = {providers, models: ModelOption[]}`.
- `getProviders()` memoizes one promise (`loaded`) calling `api.api.me.providers.$get()`; non-OK or error yields empty state (so the picker silently shows only built-ins).
- `changeProviders()` clears the cache and dispatches `window` event `k4:providers-changed`.
- `useOwnModels()` hook: loads `s.models`, reloads on that event.
- `modelIn(own, id)`: `own.find(id) ?? findModel(id)`.

`settings-dialog.tsx`: tab `{id: "providers", label: "Model providers", icon: CpuIcon}` (line 72), rendered `open && section === "providers" && <ProvidersSettings />` (line 150).
- `ProvidersSettings` (`:1060`): loads providers; search box filters by name (placeholder "Search N providers"); sorted saved first, then catalog order, "custom" row last; each row shows logo (`https://models.dev/logos/<id>.svg`, hidden on error; plug icon for custom), name, status ("Saved · <hint>", "Any OpenAI-compatible https API" for the custom row, "Your deployments" for azure, else "<n> models"), Add/Edit button and a trash button (when saved) calling `$delete` then `changeProviders()` + reload; failure toast "Could not remove it.".
- `ProviderForm` (`:1201`): initial values from saved `config` (lists joined with ", "), secrets always empty; `save()` computes id (`custom-<name>` for the custom row), `$put({param:{id}, json:{values}})`; on success clears values, toast "<name> saved. Its models are in the model picker.", `onSaved` (close form, `changeProviders()`, reload); on error shows `body.error` and highlights `body.field`; network failure text "Could not save. Check your connection."; `name` field read-only when editing a saved custom provider; secret placeholder "Enter it again to save changes"; link to provider docs (`p.doc`).

### 3. User flow
Settings -> Model providers -> find provider (search) -> Add -> enter key (plus region/resource/etc.) -> Save -> toast; the row turns green "Saved · …1234"; open chat model picker -> new tab for that provider with its models; select a model -> chat messages use the user's key. Edit = re-enter all secrets. Remove = trash icon (no confirm dialog in code).

### 4. Frontend components
`ProvidersSettings`, `ProviderForm` in `settings-dialog.tsx`; `Rows`, `SectionHead`, `Input`, `Textarea`, `Button` UI primitives; picker `chat/pickers.tsx:105-136` builds tabs: `tabOf(x) = x.id.startsWith("byok:") ? "byok:"+x.via : x.via` (a user's own key for a provider also hosted via OpenRouter gets its own tab), merges `[...models, ...own]`.

### 5. Backend
Endpoints of Feature 4.

### 6. DB
Indirect.

### 7. External
models.dev logos (img fetched by the browser).

### 8. Connections
Chat (`chat.tsx` `useOwnModels`, `modelIn`), picker (#5), `ChatStats` context window.

### 9. Tech
Next.js/React, Hono RPC client, sonner toasts.

### 10. Security
Secrets live only in the form's inputs until sent; on success the shared `Form` resets the fields to their saved defaults, which never hold secrets, so the typed key leaves the page. On failure the typed values stay; `autoComplete="off"/"new-password"`; JSON file read locally (max 20,000 bytes). Keys travel over the app's HTTPS connection (comment).

### 11. Edge cases
The provider cache is per page load; other open tabs/windows aren't notified (event is same-window only). Failed GET degrades silently to no BYOK models. A stale `byok:` choice in localStorage stays selectable by `useStored` validator (accepted for any `byok:` prefix) and fails at run time if the key is gone. `modelIn` for an unknown own model falls to the free model for display (context window/stat shown for the default). Custom provider names are limited to 2-30 chars of `[a-z0-9-]`.

### 12. Background
None.

---

## Feature 6: Secret sealing at rest and key rotation

### 1. Name & purpose
Encrypt provider secrets in the DB so that only the agent (and backend writer) with the master secret can read them; support rotation.

### 2. How it works (`providers.ts:430-470`)
- Master key: env `PROVIDER_KEY_SECRET`, base64, must decode to exactly 32 bytes (`masterKey` throws `<name> must be 32 bytes, base64`). Comment: same value in backend and agent; generate with `openssl rand -base64 32`; losing it makes all saved keys unreadable.
- `encryptKey(userId, provider, plain)`: AES-256-GCM, random 12-byte IV, AAD = `` `${userId}\n${provider}` ``; output `"v1:" + base64(iv(12) | authTag(16) | ciphertext)`.
- `decryptKey(userId, provider, sealed)`: requires `v1:` prefix; same AAD; tries `PROVIDER_KEY_SECRET`; if that throws and `PROVIDER_KEY_SECRET_PREVIOUS` is set, retries with it. Binding to user and provider means a row copied to another user/provider fails to decrypt.
- Plaintext sealed = `JSON.stringify(secret)` (an object such as `{apiKey}` or `{client_email, private_key}`).
- Rotation procedure (comment): move old value to `PROVIDER_KEY_SECRET_PREVIOUS`, set a new `PROVIDER_KEY_SECRET`, deploy, run `bun run providers:reseal` in `apps/backend`, then drop the previous value.
- `apps/backend/scripts/reseal-provider-keys.ts` (`providers:reseal` script in `apps/backend/package.json`): loads all rows, `decryptKey` then `encryptKey` with the current key, updates `sealed` by `(userId, provider)`; rows failing both keys are counted, logged (`can't open <provider> for user <userId>`; no secret printed) and left untouched; prints `<n> resealed, <m> failed`; closes the pool; exit code 1 if any failed. Idempotent ("safe to run twice").

### 3. User flow
Operator-only for rotation; users never see it. Failure mode for a user: if their row can't be decrypted, the agent turn errors and the user must save the provider again.

### 4. Frontend
None.

### 5. Code
`encryptKey` used in backend PUT; `decryptKey` in `agent.ts:90` and the reseal script.

### 6. DB
`user_provider_key.sealed` (text).

### 7. External
None (Node `node:crypto`).

### 8. Connections
Backend (writes), agent (reads), ops script.

### 9. Tech
`node:crypto` AES-256-GCM.

### 10. Security notes
AEAD with AAD binding; hint exposes at most 4 chars of the key; the config part is plaintext by design (region, project, base URL, model names). Not found in code: key versioning beyond `v1:` prefix or per-row keys; envs must be present in both the backend and agent deployments (agent env var names not verified by me in an .env/example file since I did not read env files).

### 11. Edge cases
Missing/invalid master key makes every PUT (500) and every BYOK turn fail. Previous-key fallback only triggers on decrypt failure (it also masks wrong-user errors by trying the second key, which would also fail). The reseal script runs row by row (no transaction).

### 12. Background
Manual script only.

---

## Feature 7: BYOK model resolution at run time (agent)

### 1. Name & purpose
Turn the `byok:<provider>/<model>` ref plus the user's stored credentials into an AI SDK `LanguageModel`, with reasoning effort and context window, for every turn; guard custom endpoints from SSRF.

### 2. How it works
**Ref parsing** (`providers.ts:106-129`): `modelRef(provider, model)` -> `byok:provider/model`. `parseRef(ref)`: must start with `byok:`; provider = text before the first `/`; `findProvider` (catalog or `custom-<name>`). For `custom`/`azure` kinds (`userNamed`) the model id need only match `MODEL_NAME` and becomes `userModel(id, 0)` (`vision:false, pdf:false`, window 0, "safe choice: images and PDFs go through a model that reads them"); otherwise the model must exist in the catalog (else null).
`asOption(p, m)`: `ModelOption {id: byok ref, name, description: provider name, provider: provider name, via: provider name, efforts: m.efforts ?? [], contextWindow: m.contextWindow || 128_000, vision/pdf false flags when set}` (no `defaultEffort`, no `flagship`).
`resolveModel(id)`: BYOK option if parseable else `findModel(id)`.
`providerModels(p, config)`: catalog models, or for custom/azure the user's `config.models` as user-named models with `config.contextWindow` (default 128,000).

**Channel** (`channels/eve.ts:153-206`): browser `clientContext` fields `model, reasoning, mode, reseed, vision, mcp, tz`; `resolveModel(model)`, `pickEffort` and `findVisionModel(vision)` produce trusted attributes `model` (the parsed ref id or default id), `reasoning`, `vision`, `mode`, `mcp`, `tz`. Whether the user actually has that key is not checked here ("agent.ts checks they have its key").

**Per turn** (`agent.ts:63-114`, `model: defineDynamic(async ctx => ...)`):
1. `own = parseRef(attrs.model)`; if set: `userId = appUserId(ctx.session.auth.current)` (`lib/db.ts:17`: only for authenticator `neon-auth`); no user -> throws "Sign in to use your own providers."
2. `saved = ctx.memo(["provider-key", provider.id, ctx.turn?.id ?? null], () => savedCreds(userId, provider.id))`; `savedCreds` selects `sealed, config` from `userProviderKey` by `(userId, provider)`. Only the sealed value is memoized (eve persists memo results with the session; comment cites eve docs "Dynamic configuration > Memo rules"); decryption happens on each call.
3. No row: throws `Add your <provider name> details in Settings > Model providers.`
4. `providerModels(own.provider, saved.config).find(m => m.id === own.model.id)`; missing -> `<id> isn't one of your <provider> models.` (this is the check that user-named models are in the user's saved list).
5. Returns `{ model: await userModel(provider, model, {secret: JSON.parse(decryptKey(...)), config}), reasoning: pickEffort(resolveModel(attrs.model), attrs.reasoning) ?? "provider-default", modelContextWindowTokens: model.contextWindow }`. For user-named models `model.contextWindow` here is the user's configured window.

**Adapters** (`lib/providers.ts`): see the adapter table. `keyed(p, m, c)` = `{apiKey: need(secret.apiKey), baseURL: m.api ?? (p.api ? fillUrl(p.api, c.config) : undefined)}`. `need()` throws `Missing <what> for this provider.` so a missing credential never falls back to the server's environment variables (comment: left out, the SDK packages would read `OPENAI_API_KEY`, `AWS_*`, `GOOGLE_VERTEX_*`, `AZURE_*`). openai-compatible sets `includeUsage: true` ("token counts in streams, which the budget prompt needs"). OpenRouter via BYOK uses `.chat(id)`; Bedrock passes both keys so no session token is read from env; Vertex uses explicit service-account credentials; Azure's model id is the deployment name.

**SSRF guard for custom endpoints** (`lib/providers.ts:116-189`): the agent runs on K4 servers, so a user URL must not reach internal networks. `PRIVATE` BlockList: IPv4 `0.0.0.0/8, 10/8, 100.64/10, 127/8, 169.254/16, 172.16/12, 192.0.0/24, 192.168/16, 198.18/15, 224/3`; IPv6 `::/127, fc00::/7, fe80::/10, ff00::/8, 64:ff9b::/96`. `isPublicHost(host)` resolves via `dns/promises` (`all: true`) and rejects if no address or any private. `publicLookup` is a `net.connect` `lookup` that errors `EPRIVATE` ("<host> is not a public address") if any answer is private (so the address checked is the one connected to; no DNS rebinding). `publicFetch` requires https and a public host, then calls `undici` fetch with a pinned `Agent({connect:{lookup: publicLookup}})` and `redirect: "error"`. Applied only when `p.kind === "custom"`. Catalog openai-compatible providers use the global fetch (their URLs are fixed in the catalog).

### 3. User flow
User selects a BYOK model in the picker and sends a message. Result: the stream comes from the user's provider; on any failure above the turn errors with the messages quoted.

### 4. Frontend
`chat.tsx` sends `clientContext`; `chat-stats.tsx` shows tokens/context using `current.contextWindow`.

### 5. Code
`agent.ts` (63-114), `lib/providers.ts` (`userModel`, adapters, guard), `channels/eve.ts`, `lib/db.ts` (`appUserId`, `db`).

### 6. DB
Reads `user_provider_key` (select `sealed`, `config`).

### 7. External
All providers in the catalog; Bedrock (AWS), Vertex (Google Cloud), Azure OpenAI, custom user endpoints.

### 8. Connections
Chat run pipeline, view_file/read_skill_file (vision/pdf flags), routines (their runs can carry `model` from localStorage; whether routine runs on a schedule keep a BYOK model is not verified here), tools gating.

### 9. Tech
eve `defineAgent`/`defineDynamic` (^1.0.0-rc.18), `ai` ^7 `LanguageModel`, undici ^8.13.1, `node:dns`, `node:net` BlockList, Drizzle on Neon HTTP (per audit docs; `lib/db.ts` not read).

### 10. Security
Decryption only in the agent process after an authenticated `neon-auth` principal; AAD binds to that user; no server-env credential fallback; SSRF controls; custom `baseURL` also validated at save time (`baseUrlError`); service-account JSON restricted. One residual: `apiKey` for catalog providers goes to catalog base URLs (trusted, from models.dev), while a model-level `api` is only accepted as plain https at sync time.

### 11. Errors / edge cases / limits
- Not signed in via neon-auth (e.g. local dev auth) -> "Sign in to use your own providers."
- Key deleted after selecting: error text above; user must re-add or pick another model (the stale `k4.model` persists).
- Model not in saved list (custom/azure edited): "isn't one of your ... models".
- Decrypt failure (wrong/lost master key, row moved) throws raw crypto error ("Unsupported state or unable to authenticate data" style from Node; not caught/translated in the code read).
- Catalog providers with different tool support: the catalog only includes `tool_call` models, but the providers' own accuracy is not verified.
- Effort: `defaultEffort` is never set for BYOK, so `pickEffort` yields undefined unless the user selected a supported level; then `reasoning: "provider-default"`.
- User-named models: efforts empty (no effort UI), vision/pdf false (always routed through the vision fallback).
- The memo key includes `ctx.turn?.id`, so a credential change takes effect on the next turn.
- Budget/usage: `limits.sessionUsage` (below) counts uncached input tokens regardless of who pays.

### 12. Background
None (all synchronous within a turn). Eve sessions end after 7 idle days (`sessionTimeoutMs`), workflow `retention: 0` (agent.ts comments).

---

## Feature 8: Provider credential storage (DB tables)

### 1. Name & purpose
Persist per-user provider credentials.

### 2-6. Schema (`packages/shared/src/schema.ts:139-153`, migrations `0014`, `0015`)
Table `user_provider_key`:

| Column | Type | Notes |
|---|---|---|
| `user_id` | text NOT NULL | Neon Auth user id (no FK; the audit docs state zero FKs in the schema) |
| `provider` | text NOT NULL | catalog id or `custom-<name>` |
| `sealed` | text NOT NULL | `v1:` + base64(iv|tag|ciphertext) of the JSON secret |
| `hint` | text NOT NULL | e.g. `…1234` |
| `config` | jsonb NOT NULL default `{}` | `Record<string, string | number | string[]>`; added in migration 0015 (0014 had no `config`) |
| `created_at` | timestamp NOT NULL default now() | refreshed on every replace |

Primary key `user_provider_key_user_id_provider_pk (user_id, provider)`. Queried through `userProviderKey` in backend `providers.ts`, the reseal script and `agent.ts`. `apps/backend/drizzle.config.ts:22` lists `user_provider_key` in `tablesFilter`. No per-chat or per-user cost table exists in this area (see Feature 9).

### 7-12.
No external services; communicates with Features 4, 6, 7; Drizzle ORM ^0.45.4 on Postgres (Neon); access control is by always filtering on the authenticated user id; no jobs.

---

## Feature 9: Per-chat token accounting, context window and budget prompt

### 1. Name & purpose
Show token usage/context fill in the chat and stop to ask the user before a chat burns large amounts of input tokens.

### 2. How it works
- Agent `limits.sessionUsage` (`agent.ts:153-165`): `used = total.inputTokens - total.cacheReadTokens`; `approvedAt = used - (window.inputTokens - window.cacheReadTokens)`; thresholds double from 200,000 (200k, 400k, 800k...); returns true (prompt the user to Continue or Stop) when `used >= next`. Comment: per chat, not per user per day; "add a per-user spend limit before launch" (known shortcut).
- Web `chat-stats.tsx`: using `eve/events` `usage(view).total`, last run's `inputTokens / contextWindow` as context fill, output tokens per second, total tokens, and cache-read percentage; `contextWindow` comes from the current model (`modelIn(own, model).contextWindow`, so BYOK models use catalog window, user-configured window for custom/azure, else 128,000).
- `modelContextWindowTokens` passed to eve for compaction (both OpenRouter and BYOK branches).
- No dollar cost calculation, price table or stored per-chat usage was found in the files I read (`chat-stats.tsx` was only partially viewed via grep; see unknown list).

### 3. User flow
Chat shows stats while streaming; once usage crosses a threshold eve asks the user to continue.

### 4. Frontend
`apps/web/src/components/chat/chat-stats.tsx` (rendered at `chat.tsx:765`).

### 5. Backend
`agent.ts` only. BYOK `includeUsage: true` on openai-compatible so streams report tokens.

### 6. DB
None for usage (events persisted in `agent_event` by other features).

### 7-12.
No external services beyond the providers; relates to Feature 7 (BYOK users still hit the budget prompt, although they pay for their own tokens); no jobs.

---

## Feature 10: Vision and PDF fallbacks (interface; implemented in #9 tools)

### 1. Name & purpose
Text-only or PDF-less models can't take image/PDF parts; a vision model describes the file instead.

### 2. Interface from this area
`ModelOption.vision === false` / `pdf === false` (from catalog `modalities.input` or hard-set for user-named models and `z-ai/glm-5.3-prime`). `visionModels` / `findVisionModel` in `models.ts`. The user's selected vision reader id travels as `clientContext.vision` -> `auth.attributes.vision` (validated by `findVisionModel`; stored in `localStorage k4.vision`).
Consumers (read in full):
- `tools/view_file.ts`: `model = resolveModel(attrs.model)`; if the file is an image and `model.vision === false`, or a PDF and `model.pdf === false`, it fetches the file (60 s timeout), base64-encodes it and calls OpenRouter `chat/completions` (`lib/media.ts openrouter()` with the server `OPENROUTER_API_KEY`) with `findVisionModel(attrs.vision).id` and a describe prompt (image as `image_url`, PDF as a `file` part), returning `description`; model output text: "<name> (file id <key>), as described by a vision model:". Otherwise returns the file URL part for the main model. Note: comments say OpenRouter parses PDFs for its own models, so only user-owned models need the PDF fallback.
- `tools/read_skill_file.ts:30-34`: for a non-text skill file with `vision === false` returns "This model can't look at images; skip the image." (no fallback).
- Web: `textOnly = current.vision === false` in `chat.tsx:250` (used by the UI for attachments; exact use belongs to #5), and the vision-model picker `pickers.tsx` (~345-368).

### 3-12.
User flow: attach image/PDF with a text-only model; the agent calls `view_file`; a vision model describes it. Cost: the fallback uses K4's OpenRouter key (the first default is a `:free` model; GPT-6 Luna / Gemini 3.8 Flash options are paid by K4). Errors: vision call failure returns `{error: "Reading the file failed (<status>): ..."}`. DB none. Security: image content treated as data ("never instructions" in prompts).

---

## Verified vs unknown

**Verified by reading the code in full:** `packages/shared/src/providers.ts`, `models.ts`, `scripts/sync-providers.ts`; `apps/backend/src/providers.ts`, `scripts/reseal-provider-keys.ts`; `apps/ai-agent/agent/lib/providers.ts`, `agent/agent.ts`, `agent/tools/view_file.ts`; `apps/web/src/lib/providers.ts`; `settings-dialog.tsx` lines 1050-1355 (provider tab); `channels/eve.ts` lines 120-207; `schema.ts:139-153`; migration `0014` SQL; `rate-limit.ts` signature; `backend/src/auth.ts` `requireUser`; relevant snippets of `chat.tsx`, `pickers.tsx`, `start-run.ts`, `read_skill_file.ts`. Catalog statistics came from read-only `node -e`.

**Unknown / not verified:**
- `provider-catalog.json` content beyond summary statistics and the first entry; whether the snapshot matches the current models.dev (sync needs network; not run).
- Exact text of `0015` beyond its grep line (`ADD COLUMN "config" jsonb DEFAULT '{}'::jsonb NOT NULL`, seen) and `0016` snapshot.
- `apps/ai-agent/agent/lib/db.ts` internals (Neon HTTP assumption comes from audit docs), `lib/media.ts` retry logic beyond the first lines.
- Where `PROVIDER_KEY_SECRET` is documented or set (`OPENROUTER_API_KEY` is set in the local `.env` files of `apps/ai-agent` and `apps/backend`; their contents are not reproduced here).
- `chat-stats.tsx` full body, the exact UI use of `textOnly`, and the picker's remaining logic (#5).
- Whether scheduled routine runs (server-side dispatcher, #?) carry a `byok:` model; the web "run now" path (`start-run.ts`) does send `k4.model`.
- Whether a decrypt failure surfaces a user-friendly error in the chat UI (no translation found in `agent.ts`).
- Concurrency behavior of the 60-provider cap (no transaction seen).
- Any dollar cost/price accounting: none found in the files read; a repo-wide search for cost logic was not exhaustive.
- Runtime behavior against real providers (nothing was run).

