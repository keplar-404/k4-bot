> **Archived/historical document (2026-11-29):** Preserved for traceability during documentation reorganization. Verify against current code and canonical docs in docs/ before relying on this content.

# K4 — Project-wide Feature Index

Index of the ten feature documents in this folder, how the features connect, and the result of the cross-review.
Everything here comes from the ten area docs. Claims marked **(lead-verified)** were re-checked against source by the reviewing session; all other statements are as reported by the area docs, which read the code but ran nothing. Where a doc says "unknown", that stays unknown here.

## 1. Documents

| # | Doc | Area | Lines |
|---|---|---|---|
| 01 | [E2B computer — infrastructure](./e2b-computer-infrastructure.md) | Sandbox lifecycle, template, boot/self-heal, firewall, live-view streaming, backend routes, terminal PTY, `user_computer` | 958 |
| 02 | [E2B computer — agent tools & UI](./e2b-computer-agent-tools-ui.md) | `computer_shell`/`computer_browser`/`computer_app`, `runOnComputer`, Computer panel, Take control, Terminal tab, shutdown/logout behavior | 531 |
| 03 | [Platform, auth, DB, deployment](./platform-auth-database-deployment.md) | Neon Auth, JWT/JWKS, backend pipeline, schema (12 tables), migrations, rate limits, key sealing, **full backend route table**, env var names | 931 |
| 04 | [Agent core & chat runtime](./agent-core-chat-runtime.md) | `defineAgent`, eve channel, modes (Ask/Plan/Full), approvals, budget/compaction, sessions, memory, chat persistence, helper sub-agents, `calculate`, `time` | 743 |
| 05 | [Web chat UI & shell](./web-chat-ui-shell.md) | Chat lifecycle in browser, message rendering, open requests, composer, `@`/`/` menu, pickers, voice, sidebar/history, IndexedDB cache, theme, UI primitives | 611 |
| 06 | [Model providers & BYOK](./model-providers-byok.md) | OpenRouter default, 57-provider catalog, credential forms, `/api/me/providers`, AES-256-GCM sealing, run-time model resolution, token accounting | 569 |
| 07 | [Connectors: Composio & MCP](./connectors-composio-mcp.md) | Connected apps, custom MCP connectors, `connect_app`/`use_connector`, approval gating for connector calls | 446 |
| 08 | [Routines & scheduling](./routines-scheduling.md) | Timing, CRUD, runs, scheduler (15 min), unattended gate, approvals, Run test, `routine` tool | 601 |
| 09 | [Files, storage & media](./files-storage-media.md) | R2 storage/signed URLs, Files API, attachments, file tools, `view_file` fallback, `media`, `video` | 704 |
| 10 | [Skills, browser, search, shell](./skills-browser-search-shell.md) | User skills, bundled skills (`browser-use`, `cua-driver`), `browser` tool, `web_search`/`web_fetch`, `bash` vs `computer_shell` | 527 |

Earlier code-quality audits (separate from this feature set) are in `../audits/` (formerly `audit-reports/`).

## 2. System overview

Three apps plus one shared package (Bun/TypeScript monorepo, Turbo):

- **`apps/web`** — Next.js UI. Auth via Neon Auth; talks to the backend with a bearer JWT and to the agent through the eve client. Docs 03, 05 (+ panels in 02, 07, 08, 09, 10).
- **`apps/backend`** — Hono REST API (chats, files, providers, MCP, skills, routines, computer, terminal, transcribe, `/api/me`). Postgres via Drizzle (Neon). Docs 03 (route table) and the per-feature docs.
- **`apps/ai-agent`** — eve agent: channels (chat, routines), tools, hooks, schedules, bundled skills. Docs 04 and the per-feature docs.
- **`packages/shared`** — schema, DB, auth/JWT verification, E2B computer logic, providers/models/catalog, R2, rate limiting, routines/MCP/skills helpers. Used by all three.

External services seen in code: Neon (Auth + Postgres), E2B (desktop sandbox), Cloudflare R2 (S3 API), OpenRouter (default models, Whisper, media), BYOK providers (catalog of 57), Composio (apps + custom MCP toolkits), Firecrawl (`web_search`), Browser Use harness (runs inside the E2B VM, not a hosted service).

## 3. How the features fit together

```
Browser (web, 05) ──JWT──► backend (03 + per-feature routes) ──► Postgres / R2 / E2B / Composio
      │                                      ▲
      └── eve client ──► agent channel (04) ─┘ (agent reads/writes DB, R2; calls E2B via shared/computer.ts)
                            │
                            ├─ model resolution (06) ── OpenRouter or BYOK provider
                            ├─ tools: computer_* (02/01), browser/web_search/skills (10),
                            │         files/media/video (09), connectors (07), routine (08), agent helpers (04)
                            └─ approval policy (04) ◄─► open-requests UI (05); routine gate (07/08)
```

Key connections:

- **Chat → everything.** A user message becomes an eve run (04). Mode (Ask/Plan/Full) gates tools; in Ask, writes and connector calls need user approval, which the web renders as cards (05) and the agent persists (04).
- **Models (06) ↔ chat (04, 05).** The picker (05) lists catalog/BYOK models from `/api/me/providers`; the agent resolves `byok:<provider>/<model>` at run time (06). Images/PDFs on non-vision models go through `view_file` (09).
- **E2B computer (01/02) ↔ agent tools, files, skills.** The agent's `computer_*` tools run on the user's VM through `runOnComputer`. The `browser` tool (10) also drives Chrome inside that VM. File transfer in/out uses `download_file`/`share_file` (09). Per-agent desktops and Linux users are created by `k4-agent.sh` and swept by `agent-users.ts` (01/04).
- **Connectors (07) ↔ routines (08).** In unattended routine runs, `routineGate` denies Composio/`use_connector` calls whose slug matches a verb regex, forcing `request_approval`; on Approve the *backend* runs the stored action through Composio as the user (07/08).
- **Skills (10) ↔ agent core (04).** Up to 30 user skills are listed in dynamic instructions; contents are loaded from R2 by the skill tools.
- **Platform (03) underlies all.** Auth, rate limits (see [../architecture/security.md](../architecture/security.md)), key sealing, schema, and the route table.

## 4. Feature catalog

Each bullet names the owning doc; sections 1–12 in that doc give the full detail.

**01 E2B infrastructure:** per-user computer lifecycle (create/resume/reboot/recreate/pause/status); `k4-desktop` template build; live view (noVNC, stream password, JWT via websockify) and `/api/me/computer` (GET `/`, GET `/status`, POST `/pause`); firewall, `k4-install`, sudoers; boot services and self-healing (`ensureStream`, `ensureXfce`, `k4-keep`); per-agent desktops and `runOnComputer` warm cache; root-PTY terminal at `/api/terminal`; agent Linux-user cleanup; `user_computer` data model.

**02 E2B tools/UI:** computer tools (`computer_shell`, `browser`, `computer_browser`, `app`, `computer_app`); mode gating; file movement in/out; Computer panel, live view, Take control; Terminal tab; UI state/error reflection; user-desktop vs agent-desktop selector.

**03 Platform:** Neon Auth sign-in/up/out; route protection; bearer/JWKS verification; backend pipeline/CORS/errors; Drizzle + migrations (0000–0016); rate limiting; AES-256-GCM sealing + `providers:reseal`; agent request auth; `/api/me` + Account/Appearance/Memory settings; web shell and security headers; monorepo tooling.

**04 Agent core:** agent definition; chat channel; instructions assembly; Ask/Plan/Full; approval flow; `ask_question`; token budget (200k, doubling) and compaction; session lifecycle (7-day idle, reseed); memory/profile; chat persistence + all `/api/chats` endpoints; helper sub-agents (cap 5); `calculate`; `time`; `request_approval`; config (tests: `apps/ai-agent/test/`).

**05 Web chat:** chat lifecycle (`useEveAgent`, steer/stop, reseed, pagination); message rendering; open requests (approval, question, sign-in, connect_app); composer attachments; `@`/`/` menu; model/effort/mode/vision pickers; voice input + read-aloud; sidebar history/delete; IndexedDB cache; chat stats; app shell and right-panel host; theme; mobile; UI primitive inventory.

**06 Providers:** OpenRouter allowlist/default/`pickEffort`; provider catalog + `sync-providers`; credential forms/validation; `GET/PUT/DELETE /api/me/providers` (60-provider cap); Settings → Model providers; sealing/rotation; BYOK resolution + SSRF guard; `user_provider_key`; token accounting; vision/PDF fallback interface.

**07 Connectors:** connected apps (Composio catalog, dynamic MCP session, `connect_app`, cache); custom MCP connectors (`/api/me/mcp`, Composio v3.1 custom toolkits); agent connector tools; approval gating (`routineGate`, `needsUser`).

**08 Routines:** timing/timezones/DST; CRUD + sidebar + edit panel; runs and run chats; scheduler and completion hook; unattended-run safety and approvals; Run test; delete cascade, pause/resume; `routine`, `routine_steps`, `routine_auto_ok` tools.

**09 Files/media:** storage policy and key layout (`u/<user>/c/<chat>/<uuid>/<name>`); R2 client/signed URLs; Files API; composer upload; `(Attached …, file id …)` convention; file cards; file viewer/Files tab; `view_file`; `download_file`; `share_file`; `delete_file`; disabled `read_file`/`write_file`/`edit_file`; `media` (image, edit, speech, transcribe, music); `video`; computer file transfer; memory/workspace semantics.

**10 Skills/browser/search/shell:** user skills upload/manage (R2 prefix `u/<uid>/s/<name>/`, `user_skill`); skills at run time (`find_skill`, `load_skill`, `read_skill_file`, `search_skill`); bundled `browser-use` and `cua-driver` skills; `browser` tool; `web_search` (Firecrawl) and `web_fetch`; `bash` (disabled) vs `computer_shell`.

## 5. E2B computer: what happens on take-control, shutdown, logout

Take control = a client-side toggle of noVNC's `view_only` URL parameter (`computer-panel.tsx:124` **(lead-verified)**). Backend and agent are not told; there is no input lock.

| Event inside the VM | Result (per docs 01/02; code-reading only, nothing run) |
|---|---|
| Power off / halt / shutdown | No code detects it. Next `userDesktop()` depends on what E2B reports: **404** → `NotFoundError` → DB row deleted, new sandbox with new password/key, VM files lost, agent not told (the `NotFoundError` branch exists at `shared/computer.ts:261` **(lead-verified)**); **"running" but guest dead** → `connect` succeeds, Xvfb start throws → HTTP 500, no recreate; **paused snapshot** → cold-boot via `onResume:"reboot"`. Which of these E2B actually does is **unknown**. |
| Logout of the user's desktop (`:0`) | Heals in seconds: `k4-keep` loop (`while sleep 2`, `shared/computer.ts:113` **(lead-verified)**) restarts x11vnc/XFCE; `ensureXfce` runs on every `userDesktop`. Row and sandbox reused. |
| Logout of an agent desktop | No `k4-keep` equivalent. Repaired via `agentDisplay → ensureXfce` (panel GET with session); `k4-agent` alone won't (its `pgrep` counts the defunct session). Desktop-app steps may fail; browser tool may still work. |
| Kill x11vnc | User desktop: back in ~2 s. Agent desktop: next agent call (60 s+) or panel GET with session. websockify/k4-keep/Xvfb: next `userDesktop()`. Nothing recreated. |
| Close the browser tab | Nothing server-side. `x11vnc -forever -shared`; sandbox runs until the 5-min idle timer (`IDLE_MS`, `computer.ts:14` **(lead-verified)**) pauses it (`onTimeout:"pause"`, `autoResume:true`, `computer.ts:193` **(lead-verified)**). Terminal PTY is killed. Reopen → `GET /status`; new JWT, same password. |

Related facts: live-view tokens are HS256 JWTs valid **15 minutes** (`setExpirationTime("15m")`, `computer.ts:184` **(lead-verified)**) and the panel never refreshes them; view-only is browser-enforced only; the VNC password appears in the iframe URL; the panel does not poll, so after a silent rebuild the iframe can show a frozen screen with "Live" still ticking.

## 6. Cross-review results

**Coverage.** All ten docs exist (6,621 lines) and each uses the 12-point per-feature structure. A script check of every tracked file under `apps/` and `packages/` (excluding the third-party skill copies, `components/ui/*` boilerplate, SVGs, favicon, lockfile, drizzle meta) found only `components.json` (shadcn config) not named in any doc. A name-only match also flagged `find_skill.ts`, `load_skill.ts`, `search_skill.ts` and ten migration `.sql` files (0000, 0001, 0003, 0004, 0007, 0009–0013); a second search found the three skill tools named in docs 02/04/07/10 and each of those migrations referenced by number in doc 03's migration table (all 17 migrations 0000–0016 are accounted for by number). All `components/ui/*` and all bundled skill files are named in docs 05 and 10. `settings-dialog.tsx` is covered end to end: Account/Appearance/Memory (03), Apps (07), Skills (10), MCP (07), Providers (06).

**Depth caveats (documented, not hidden).**
- Doc 10 read cua-driver `BROWSER.md` (616 lines) and `LINUX.md` (523 lines) by headings and opening sections only.
- Docs 03/04 only grepped some files (e.g. `computer.ts`, `agent-users.ts`, `channels/routines.ts`); the in-depth coverage of those is in 01/08.
- No doc ran the application. Visual/mobile behavior and all runtime/E2B/eve behavior are inferred from code or unknown.

**Consistency.** The docs agree on: approval gating (04/07/08), `bash` disabled (10; resolves 04's open question), `web_fetch` being eve-provided (10; evidence is the git-ignored `.eve/agent-summary.json` and eve docs, not eve source), the `routineGate` verb-regex limits (07/08), and the E2B logout/shutdown answers (01/02). One nuance reconciled: doc 01 says the first `userDesktop` failure inside `runOnComputer` is thrown with no retry (`warmDesktop` is outside the `try`); doc 02 says it retries once on any non-nonzero-exit error. Both are consistent: the retry covers only the command execution, and a timeout is retried once and can run twice.

**Confirmed issue (lead-verified).** Signed download URLs: `presignDownload` signs with `expiresIn * 2`; the backend upload route and agent `viewLink` pass 604,800 s (7 days), so the signer receives 1,209,600 s, above `MAX_PRESIGNED_TTL = 604800` in the installed `@smithy/signature-v4` 5.7.5 (`index.js:176,442`). Doc 09 ran the function locally with dummy credentials: 604,800 throws. Consequence per code reading: `POST /api/files/upload`, `view_file`, `media` edit/transcribe fail. Not changed — this was a documentation task.

**Resolved questions.** `shimmer`/`scroll-fade` come from `shadcn@4.23.0`'s `tailwind.css`, not `globals.css` (05; lead-verified by grep). `just-bash` is unused (10). Stream-token expiry is 15 min (lead-verified; doc 03 had only seen a comment).

**Overlaps (intentional).** `agent.ts` policy lines appear in 04, 07, 10; `routineGate`/`needsUser` in 07 and 08; the in-VM Chrome in 02 and 10 (10 explains `browser` vs `computer_browser`); `settings-dialog.tsx` is split by tab. No contradictions found among them.

**Behaviors the docs surface that contradict UI hints or older docs.** No regenerate/retry/edit-message/rename; thumbs up/down is local state only; sidebar search and "Groups" are placeholders; "Ctrl K", "/", "Ctrl 1..n" have no handlers (05). `/api/me` has no profile/usage/account-deletion endpoint; no app-level user table or foreign keys; no `.env.example` tracked; `PROJECT.md` is stale (migrations to 0011 vs code 0016) (03). `chat.updated_at` only bumps on PATCH (04). `agent_event` rows with null `user_id` are neither listed nor deleted (04). Custom MCP toolkits are project-wide (`user_id:"all"`), isolated by app code only (07).

## 7. Still unknown after review

- E2B behavior after an in-guest shutdown; whether live-view traffic extends the idle timer; which error class a command timeout throws; whether noVNC reconnects after the 15-min token expires (01/02).
- Eve runtime details: approval labels/ids, built-in tool schemas, `from()`/schedule hosting, Full-mode precedence of agent policy vs a tool's `approval: always()` (04/08).
- Which model scheduled routine runs use, and whether a `byok:` model carries into them (06/08).
- Whether Composio blocks private addresses for custom `mcp_url`s (07).
- Neon Auth internals (token lifetime, password policy, trusted origins) and the real production deployment (03).
- R2 bucket CORS/lifecycle/privacy; whether production uses a different signer version (09).
- Whether `cn-*` marker classes do anything; whether the `sidebar_state` cookie is read back (05).
- Whether `provider-catalog.json` is current (06); line-by-line content of the two long cua-driver docs (10).

## 8. Conventions used in these docs

- Terminology: **computer** = the user's E2B sandbox; **agent desktop** = per-agent X display (`k4-agent`); **live view** = noVNC stream; **modes** = Ask/Plan/Full; **run** = an eve run; **routine run** = an unattended run with its own chat.
- "Verified vs unknown" sections at the end of each doc list exactly what was and wasn't confirmable.



