# apps/ai-agent/agent/lib/providers.ts

Builds an AI SDK `LanguageModel` from one of the user's own model providers (catalog provider or custom OpenAI-compatible endpoint) using the credentials the user saved. It holds one adapter per supported AI SDK npm package, and a guarded `fetch` that stops a user-typed custom endpoint from reaching private or internal network addresses (SSRF protection).

## Features

- **3.4 Own model providers**: 57 catalog providers plus a custom OpenAI-compatible endpoint. This file is the agent-side piece that turns saved credentials into a callable model.
- **3.8 Budget prompt**: the OpenAI-compatible adapter sets `includeUsage: true` so streamed responses report token counts, which the budget logic in `apps/ai-agent/agent/agent.ts` needs.
- **11. Behind the scenes** (security): SSRF guard for custom endpoints.

## What's inside

| Export / symbol | Kind | What it does |
|---|---|---|
| `Creds` (exported type) | type | `{ secret: Record<string,string>; config: Config }`: the decrypted secret fields (API key, access keys, service account) and the non-secret config (base URL, region, project, ...). |
| `Make` | type | Adapter signature `(provider, model, creds) => Promise<LanguageModel>`. |
| `keyed(p, m, c)` | helper | Returns `{ apiKey, baseURL }` for single-key providers. `apiKey` is required; `baseURL` is the model's own `m.api`, else the provider's `p.api` filled with config via `fillUrl`, else `undefined` (package default). |
| `ADAPTERS` | map | npm package name to adapter. Each adapter lazily `import()`s its package and calls its `create*` factory with explicit credentials, then picks `m.id`. Packages: `@ai-sdk/openai`, `anthropic`, `google`, `xai`, `mistral`, `groq`, `cerebras`, `togetherai`, `deepinfra`, `cohere` (all via `keyed`); `@ai-sdk/openai-compatible` (catalog or custom, see below); `@openrouter/ai-sdk-provider` (`.chat(id)`, API key only); `@ai-sdk/amazon-bedrock` (region + access key ID + secret); `@ai-sdk/google-vertex` (project, location, service-account `client_email`/`private_key`); `@ai-sdk/azure` (resource name + API key; model id is the deployment name). |
| Startup check (lines 103-104) | module code | Throws at import if any package in `ADAPTED_NPM` has no adapter. |
| `need(v, what)` | helper | Returns `v` or throws `Missing <what> for this provider.` on any falsy value. |
| `userModel(p, m, creds)` | export | Entry point: dispatches to `ADAPTERS[p.npm]` and returns a `Promise<LanguageModel>`. |
| `PRIVATE` | `BlockList` | Blocked ranges: IPv4 `0/8, 10/8, 100.64/10, 127/8, 169.254/16, 172.16/12, 192.0.0/24, 192.168/16, 198.18/15, 224/3`; IPv6 `::/127, fc00::/7, fe80::/10, ff00::/8, 64:ff9b::/96`. |
| `isPrivate(address, family)` | helper | Checks one address against `PRIVATE`. |
| `isPublicHost(host)` | export | Strips `[...]`, resolves the host (or uses it if it is a literal IP), returns `true` only if there is at least one address and none is private. DNS failure returns `false`. |
| `publicLookup` | export | A `net.LookupFunction` for sockets: resolves with `all: true`, fails with code `EPRIVATE` if no answer or any answer is private, otherwise returns all addresses or the first one. |
| `publicFetch(input, init)` | export | `fetch` replacement for custom endpoints: requires `https:` and a public host, then calls undici `fetch` through one shared `Agent` whose `connect.lookup` is `publicLookup`, with `redirect: "error"`. |

## How it works

1. `apps/ai-agent/agent/agent.ts` (around line 89) handles a turn that uses one of the user's own models. It loads the saved creds (`savedCreds`, memoized), finds the model with `providerModels`, decrypts the secret with `decryptKey`, then calls `userModel(own.provider, model, { secret, config })`.
2. `userModel` looks up `ADAPTERS[p.npm]`. The adapter dynamically imports the package (so unused packages are never loaded) and builds the provider instance with credentials passed explicitly, so the packages never fall back to the server's own env vars (`OPENAI_API_KEY`, `AWS_*`, ...).
3. For `@ai-sdk/openai-compatible`:
   - If `p.kind === "custom"`, the base URL comes from `config.baseURL`, the API key is optional, and `fetch: publicFetch` is installed.
   - Otherwise the catalog URL and required key come from `keyed`.
4. When a custom endpoint is called, `publicFetch` checks protocol and host (`isPublicHost`), then connects through the undici `Agent`. The socket's own DNS lookup (`publicLookup`) refuses private answers, so the address checked is the address connected to (no DNS rebinding). Redirects are errors.
5. The URL's form is checked earlier, at save time, by `baseUrlError` in `packages/shared/src/providers.ts`; this file adds the runtime network check.

## Connections

- **Imports**: `node:dns`, `node:dns/promises`, `node:net` (`BlockList`, `isIP`); `@repo/shared/providers` (`ADAPTED_NPM`, `CatalogModel`, `CatalogProvider`, `Config`, `fillUrl`) from `packages/shared/src/providers.ts`; `ai` (`LanguageModel` type); `undici` (lazy).
- **Used by**: `apps/ai-agent/agent/agent.ts` (`userModel`).
- **Kept in sync with**: `packages/shared/scripts/sync-providers.ts`, which only keeps catalog providers whose `npm` is in `ADAPTED_NPM`.
- **External services**: whatever provider the user picks (OpenAI, Anthropic, Google, xAI, Mistral, Groq, Cerebras, Together, DeepInfra, Cohere, OpenRouter, AWS Bedrock, Google Vertex, Azure OpenAI, any OpenAI-compatible host).

## Tech stack

TypeScript on the Node.js runtime (eve agent). Vercel AI SDK (`ai`) and its provider packages, `@openrouter/ai-sdk-provider`, undici `Agent`/`fetch`, Node `BlockList` and DNS APIs.

## Code quality

**Strengths**
- Small, table-driven design; each adapter is one line where possible and comments cite the docs it follows.
- Explicit credentials avoid accidental use of server env secrets.
- Lazy imports keep startup light.
- Import-time check that every `ADAPTED_NPM` package has an adapter.
- Solid SSRF guard: https only, DNS checked at connect time (no rebinding window), redirects refused, IPv4-mapped and NAT64 ranges covered.

**Problems seen**
- Line 113: if `p.npm` is not in `ADAPTERS`, the call fails with a generic "is not a function" TypeError instead of a clear message. The sync script and the import-time check make this unlikely, but nothing guards it here.
- Lines 60 and 65: `keyed(p, m, c)` is called twice for catalog providers (harmless, just duplicate work).
- Lines 121-143: the blocklist does not cover `2002::/16` (6to4, which can embed a private IPv4 address) or IPv6 documentation/other special ranges. Low risk, but not complete.
- Line 89-90: both Vertex fields share the error text "service account", so the user cannot tell which one is missing.
- Line 107: `need` treats any falsy value (such as an empty string) as missing, which is intended here but would also reject `0`/`false` if reused generically.

**Rating: 4/5** - clean, well-commented, security-aware code; small gaps in error messages and the IPv6 blocklist.

## Notes

- To add a provider package: read its docs, add an adapter here, add it to `ADAPTED_NPM` in `packages/shared/src/providers.ts`, then run the sync script.
- The `pinned` undici `Agent` is a module-level singleton shared by all custom-endpoint requests.
- `publicFetch` resolves DNS twice (once in `isPublicHost`, once on connect); only the connect-time check is what really protects.
- Vertex `private_key` is passed as saved; if a user pastes a key with literal `\n` sequences instead of newlines, auth will fail.
