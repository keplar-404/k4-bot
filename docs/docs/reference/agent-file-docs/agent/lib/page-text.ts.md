# apps/ai-agent/agent/lib/page-text.ts

A small helper that shrinks tool results before the agent's event log is saved to the database. The model has already read the full result, so the stored copy only keeps what the chat UI needs to show: web search results lose their scraped markdown, page text and command output are cut short, and any other very large result is replaced by a short preview.

## Features

- **Chat history / persistence**: keeps stored session events small, so reopening a chat (which reads every event row back from Neon) stays fast. The file's comment cites one chat where a single search plus one `web_fetch` made 185 KB of a 372 KB chat.
- Supports the **web search**, **web fetch**, **computer use (`computer_*` tools)** and **MCP / app tools** features by limiting how much of their output gets stored.

## What's inside

| Name | Exported | What it does |
|---|---|---|
| `cap(text, max)` | no | Returns `text` unchanged if it is `max` characters or shorter; otherwise the first `max` characters plus `… (trimmed)`. |
| `MAX_STORED` | no | `20_000`. The largest JSON size (in characters) of a tool's `output` that is stored whole. |
| `withoutPageText(data: unknown): unknown` | yes | The entry point. Runs `slimOutput`, then, if the result has an `output` whose `JSON.stringify` is longer than `MAX_STORED`, replaces `output` with `{ trimmed: true, preview: "<first 2000 chars of JSON>…" }`. Values without an `output` key (or `null`) come back as they are. |
| `slimOutput(data: unknown): unknown` | no | If `data.output` is an object, returns a copy of `data` with a shallow copy of `output` where: `results[]` items lose `markdown` and have `snippet` capped at 500 chars (web_search); `content` is capped at 2000 (web_fetch and similar); `stdout` is capped at 2000 and `stderr` at 1000 (computer_* tools). Otherwise returns `data` unchanged. |

## How it works

1. `apps/ai-agent/agent/hooks/persist.ts` is an eve hook on every event (`"*"`). For each event it builds a row and sets `data: withoutPageText(event.data) ?? null` (line 57), then batches rows to Neon.
2. `withoutPageText` calls `slimOutput`, which looks for a known shape in `data.output` and trims the bulky fields listed above. The input is never mutated; new objects are made with spread.
3. Back in `withoutPageText`, the (possibly slimmed) `output` is serialized. If it is still over 20,000 characters (for example a big MCP server answer), it is replaced with a 2,000-character preview and `trimmed: true`.
4. The returned value is what gets written to the database row.

## Connections

- **Imports**: none.
- **Used by**: `apps/ai-agent/agent/hooks/persist.ts` (event persistence hook).
- **External services**: none directly; its output is stored in Neon Postgres by the persist hook.

## Tech stack

TypeScript, plain JavaScript object/array operations and `JSON.stringify`. No libraries. Runs inside the eve agent runtime.

## Code quality

**Strengths**
- Tiny, pure, side-effect free, never mutates its input.
- Comments explain *why* (real sizes measured in production) not just what.

**Problems**
- Line 26: `typeof output !== "object"` lets arrays through, and line 27 `{ ...output }` turns an array `output` into a plain object with keys `"0"`, `"1"`, … . A tool whose `output` is an array would be stored with its shape changed.
- Line 30: `slim.results.map(({ markdown: _, ...r }) => …)` destructures each item; a `null` or `undefined` entry in `results` throws a `TypeError`, which would break the persist hook for that event. Primitive entries (e.g. strings) would also be turned into objects.
- Line 15: `JSON.stringify` throws on circular structures or `BigInt` values; there is no `try/catch`, so such an output would throw inside the persist hook.
- Minor: `cap` and the preview slice by UTF-16 code units, so they can split an emoji or other surrogate pair at the cut point. The 20,000 limit is measured in characters, not bytes.

**Rating: 4/5.** Clear and focused. It loses a point for the unguarded edge cases above (array output, null result items, non-serializable output), which are unlikely but would either corrupt a stored row or throw in a hook that runs on every event.

## Notes

- Trimming only affects the stored copy; the model and the live stream see the full result. Anyone reading old chats from the database will see trimmed text (`… (trimmed)`) or `{ trimmed, preview }` objects, so UI code must handle those shapes.
- The field names it trims (`results`, `markdown`, `snippet`, `content`, `stdout`, `stderr`) are matched by name for any tool, not just the ones named in the comments. A new tool using these keys gets trimmed too.
- Limits (500 / 2000 / 1000 / 20,000 / 2000 preview) are hardcoded constants.
