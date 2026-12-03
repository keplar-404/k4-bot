<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": true` in the root `turbo.json` or `turbo.jsonc` to opt in; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.
<!-- END:turborepo-agent-rules -->


## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.
## Always use CodeGraph

This repo is indexed by CodeGraph (`.codegraph/`). For any code in `apps/` or `packages/`, use the `codegraph_explore` MCP tool first: to find, read, or understand code, and before every edit (it returns the verbatim source plus callers and blast radius). Do not grep, `sed`, or `cat` project source instead.

Use the terminal only for what CodeGraph does not index: `node_modules` (library code and types), config files, docs, and git. If the MCP tool is unavailable, run `codegraph explore "<query>"` in the shell.

## Project context

- `PROJECT.md` — short, current overview (features, folders, done / not done). Read first.
- `docs/docs/README.md` — docs hub; feature details in `docs/docs/features/`.
- Before a review or audit: `docs/docs/audits/settled-findings.md` lists what is by design or already fixed. Don't re-report those.
- Docs can lag the code: verify a listed bug in code before acting on it. Keep `PROJECT.md`, the feature doc and `settled-findings.md` updated in the same change as the code.
