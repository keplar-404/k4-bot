# Agent avatars

Every agent (chat) has an animated face from [open-bot-avatar](https://github.com/DominikScholz/open-bot-avatar) (MIT): one SVG outline plus where the eyes sit.

## Storage

- `chat.avatar` (text, nullable): a ref `g:<gallery id>` or `u:<12-hex id>`, then `.rrggbb`, then optional `.fluffy` / `.glass`. Pattern: `AVATAR_REF` in `packages/shared/src/avatar.ts`. `null` = a shape and color picked from the chat id (`defaultRef`), so old chats cost nothing.
- `user_avatar (user_id, id, definition)`: generated or imported shapes, once per user. `id` = first 12 hex of SHA-256 of the validated JSON, so the same shape is one row and its URL never changes.
- Limits: 2 KB per shape (checked before `validateAvatar`, whose outline analysis is costly on huge paths), 30 per user, 60 saves and 10 generations a day.
- Gallery: the library's 7 examples + 16 gallery shapes ship with the app (`avatar-gallery.ts`).

## API (`apps/backend/src/avatars.ts`, `/api/me/avatars`)

- `GET /` — the user's custom shapes (Shape tab).
- `GET /by-id?ids=a,b` — shapes by id; `cache-control: private, max-age=31536000, immutable`.
- `POST /` `{ definition }` — import; validated server-side.
- `POST /generate` `{ prompt }` — OpenRouter (`google/gemini-3.8-flash`) with the library's generator prompt (`avatar-prompt.ts`); the reply must parse and validate.
- `DELETE /:id`.
- `POST/PATCH /api/chats` accept `avatar`; a `u:` ref must belong to the caller (`ownsAvatar`).

## Web

- `lib/avatar.ts`: `useAvatar(ref, chatId)` resolves gallery → memory → IndexedDB (`avatar:<id>` in `k4-chats`) → one batched `by-id` request. `stillUrl` caches still SVGs as data URIs. `setChatAvatars`/`useChatAvatarRef` share refs from the sidebar list.
- `components/bot-avatar.tsx`: still = `<img>` (the SVG can't run script); live = `mountAvatar` loaded on demand, fluffy/glass imported only when used. All live avatars share one animation loop and pause off screen or in a hidden tab.
- Live spots: the create/edit dialog preview, the empty chat, and the running turn's Steps row (`thinking` → `working`, `waiting` on an open approval). Everything else is still.
- The create/edit dialog (`features/agents/agent-form.tsx`) has two steps, **1 Look** and **2 Details**, joined by a line that fills; both panes stay mounted (the form reads every field) and slide, the hidden one `inert`.
- `features/agents/avatar-studio.tsx` (step 1): the live avatar, a sideways shape wheel (scroll-snap; side shapes shrink and fade with a CSS scroll-driven animation, `.avatar-wheel` in `globals.css`; the shape that stops in the middle is picked on `scrollend`, only after the user's own scroll), color swatches + any color, finish.

## Measured (dev, 2026-12-12)

Opening the dialog: one 171 ms long task (25 thumbnails + live mount). Color change: none. First glass switch: 78 ms (the very first in a dev session waits for the chunk to compile).

## Groups

- Sidebar group rows use `GroupAvatar`: up to four member faces in a 2x2 grid, name, then member names.
- The group dialog shows each agent's face next to its name.

## Sidebar status lines

- Agent and group rows show "Needs your approval" when interactions are open, else the agent's last reply (`statusSql` in `apps/backend/src/chats.ts`, last `content.completed` text event, 80 chars).
- Routine rows show the last run time (`lastRun`, max `started_at`).
- Groups with no reply yet show their member names (`groups.ts`, own chats only).
- Right panel: fixed Start/Files/Computer tabs, the agent peeks over its computer card, steps as a timeline, Memory card with Edit (opens the agent editor via `editAgent`).
