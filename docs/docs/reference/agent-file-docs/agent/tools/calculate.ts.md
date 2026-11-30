# apps/ai-agent/agent/tools/calculate.ts

The `calculate` tool for the K4 eve agent. It hands any math the model needs (arithmetic, units, matrices, statistics, calculus helpers) to a locked-down mathjs instance in `packages/shared/src/math.ts`, so reported numbers are computed instead of guessed. It is a thin 19-line wrapper: schema, label and an error-to-result `execute`.

## Features

- **5.4 `calculate`**: "Exact math with units (mathjs)" (FEATURES.md, section 5 Agent tools).
- **3.6 Mode Plan**: `calculate` is one of the read-only tools kept in Plan mode (listed in the read-only set in `apps/ai-agent/agent/agent.ts`, line 46), so it is also never gated by Ask-mode approval.

## What's inside

One default export, built with `defineTool` from `eve/tools`:

| Key | What it does |
|---|---|
| `description` (line 9) | Long prompt text telling the model what the tool supports: `+ - * / ^ %`, percent (`15% * 1200`), unit conversion (`4 mi to km`, `100 degC to degF`), matrices (`det`, `inv`, `transpose`, `multiply`), statistics (`mean`, `median`, `std`, `variance`, `sum`), complex numbers, `fraction`, `bignumber`, combinatorics, log/exp/trig, `derivative` and `simplify`. Multi-line input with carried-over variables; last line's value is returned. Tells the model to use it for every number it reports, and states the limits (no equation solving, no integration). |
| `inputSchema` (line 10) | Zod object `{ expression: string }`, 1 to `MAX_EXPRESSION` (2000) characters. |
| `label.start` (line 11) | UI label while running: `Calculate <first 60 chars of expression>`. |
| `execute` (lines 12-18) | Input `{ expression }`. Output `{ result: string }` on success (mathjs-formatted, 14 significant digits) or `{ error: string }` with the mathjs error message on failure. Never throws. |

## How it works

1. The model calls `calculate` with an `expression`; eve validates it against the Zod schema (length 1-2000).
2. `execute` calls `evaluateMath(expression)` from `@repo/shared/math` (`packages/shared/src/math.ts`).
3. `evaluateMath` lazily imports mathjs on first use (keeps it off cold starts), creates an instance with `number: "number"`, `precision: 64`, and overrides `import`, `createUnit`, `reviver` and `evaluate` with functions that throw, so expressions cannot load code, define units or evaluate nested strings.
4. It evaluates the text. For multiple lines mathjs returns a ResultSet; the last entry is used. If the value is a function (a definition with no call) it throws "That defines a function; call it too."
5. The value is formatted with `math.format(..., { precision: 14 })` and returned as `{ result }`.
6. Any thrown error (syntax error, unknown unit, blocked function, too long) is caught and returned as `{ error }`, so the model sees the message and can retry.

## Connections

- **Imports**: `defineTool` (`eve/tools`), `z` (`zod`), `evaluateMath` and `MAX_EXPRESSION` (`@repo/shared/math` -> `packages/shared/src/math.ts`).
- **Used by**: eve discovers it by file name under `agent/tools/` (tool name `calculate`). `apps/ai-agent/agent/agent.ts` lists it among the read-only / Plan-mode tools.
- **External services**: none. Pure in-process computation.

## Tech stack

TypeScript, eve framework tool API, Zod for input validation, mathjs (via the shared package, dynamic import).

## Code quality

Strengths:
- Very small and focused; all evaluation logic and the security lockdown live in one shared module (`packages/shared/src/math.ts`).
- Errors become a structured `{ error }` result instead of failing the turn.
- Input length is capped in both the schema and `evaluateMath`.
- The description is specific and steers the model to built-in functions and away from unsupported tasks.

Problems (minor, no bugs):
- Line 11: the label truncates at 60 characters with no ellipsis, so a cut expression looks complete in the UI.
- Line 16: `(e as Error).message` assumes an `Error`; a non-Error throw would return `{ error: undefined }`. mathjs throws real Errors, so this is unlikely in practice.

Rating: **5/5**. Does one job, safely, with nothing extra.

## Notes

- Limits stated to the model: no equation solving, no integration.
- Runs synchronously inside the agent process; the 2000-character cap is the only guard against heavy expressions (for example a large `factorial` or big matrix), there is no timeout.
- The description is long and is sent with every request that exposes this tool, which costs prompt tokens.
- A comment in `apps/ai-agent/agent/channels/eve.ts` (line 193) says "The time and calculate tools default to" the user's time zone, but this tool and `evaluateMath` never read a time zone; that comment looks stale for `calculate`.
