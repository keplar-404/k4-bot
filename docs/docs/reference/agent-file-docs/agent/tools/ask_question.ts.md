# apps/ai-agent/agent/tools/ask_question.ts

A three-line file that turns on eve's built-in `ask_question` tool for the K4 agent. It imports the ready-made `askQuestion` tool from the eve package and exports it as the default, so eve registers it under the file name `ask_question`. With it, the model can stop and ask the user one question instead of guessing.

## Features

- **5.2 `ask_question`**: asks the user something and waits for the answer (FEATURES.md, tools table).
- **2.13 Approval / question / connect / budget cards**: the question shows in the web chat as a question card (`apps/web/src/components/chat/open-requests.tsx`, which uses the `Questionnaire*` components).
- **Plan mode (3.x)**: `ask_question` is one of the few tools still allowed in Plan mode.
- **Computer use hand-off**: the agent instructions use it to ask the user to take over at a captcha, sign-in, 2FA or payment step.

## What's inside

| Export | What it is |
| --- | --- |
| `default` (`askQuestion` from `eve/tools/ask_question`) | eve's built-in workflow tool. The tool name comes from the file name: `ask_question`. |

Behaviour of the eve tool (from `node_modules/eve/docs/tools/human-in-the-loop.md`):

- **Input**: `{ question, options? }`. `question` is the text for the user, with enough context to answer. `options` is two or three mutually exclusive choices, each with a `label` and a one-sentence `description`. Leave `options` out for an open question. The user can always type their own answer.
- **Output**:
  - `{ status: "answered", answer }`: the user picked an option (its label) or typed an answer.
  - `{ interrupted: true }`: a new message came in that did not answer the question.
  - `{ status: "unavailable" }`: the session cannot ask for input (for example a markdown schedule), so the model goes on by its own judgment.

## How it works

1. eve loads every file in `apps/ai-agent/agent/tools/` and registers this one as `ask_question`.
2. The model calls it. Inside eve, the tool calls `ctx.ask()`, which emits an `interaction.opened` event and pauses the turn (`turn.paused`).
3. The web app sees the open request. `apps/web/src/components/chat/open-requests.tsx` draws the question card; `apps/web/src/components/chat/chat.tsx` (line 369) marks the chat as "asking" while the call is running, and keeps the Computer panel busy if the computer was used in that turn.
4. The user picks an option or types an answer (or sends a message that matches an option). The turn resumes with the same `turnId` and the model gets the result.
5. In `apps/ai-agent/agent/agent.ts` (lines 34-47) the tool is listed in `PLAN_TOOLS`, so Plan mode keeps it. It is not in `WRITE_TOOLS`, so Ask mode does not ask approval for it. eve's tool policy does not gate the built-in `ask_question` anyway.
6. `apps/ai-agent/agent/instructions.md` (line 26) tells the model to call `ask_question` when the browser hits a captcha, sign-in, 2FA or payment step, asking the user to click **Take control**, finish the step, and answer "Done".

## Connections

- **Imports**: `askQuestion` from `eve/tools/ask_question` (eve framework package).
- **Used by**: the eve runtime (auto-registered by file name); referenced by name in `apps/ai-agent/agent/agent.ts`, `apps/ai-agent/agent/instructions.md`, and `apps/web/src/components/chat/chat.tsx`.
- **External services**: none directly. Answers travel through the eve session stream to whatever client or channel is attached.

## Tech stack

TypeScript, eve framework (built-in workflow tool, `ctx.ask()` human-in-the-loop).

## Code quality

- **Strengths**: matches the documented eve setup exactly (the same file that `eve add tool/ask_question` creates). Nothing custom to break.
- **Problems**: none seen in this file.
- **Rating: 5/5**: it is the shortest correct way to add the tool, done the documented way.

## Notes

- FEATURES.md still marks 5.2 as not checked (⬜); the file itself is in place.
- The tool name is tied to the file name. Renaming the file would silently break the `PLAN_TOOLS` entry in `agent.ts`, the instruction in `instructions.md`, and the check in `chat.tsx`.
- If K4 needs a different input shape, or must act on the answer inside the same call, eve's docs say to write a custom workflow tool with `ctx.ask()` instead.
- A steering message that does not answer the question withdraws it; the model then sees "Stopped early because a new message arrived."
