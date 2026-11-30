# apps/ai-agent/agent/tools/load_skill.ts

This is an eve agent tool. It loads one of the signed-in user's saved skills by name. It returns the skill's `SKILL.md` instructions and a list of the skill's other files. The files stay in R2 and nothing is copied to the agent's computer. The model reads the other files later with `read_skill_file` or `search_skill`.

## Features

- **5.21 `find_skill`, `load_skill`, `read_skill_file`, `search_skill`**: use the user's uploaded skills. This file is the `load_skill` step.
- Supports **8.5 Skills**: skills uploaded on the web Skills page are what this tool reads.

## What's inside

- **default export**: `defineTool({...})`. In eve, the file name becomes the tool name, so this tool is `load_skill`.
  - `description`: tells the model to load a skill by its exact name when a task matches it or the user names it. It also says to read the other files only when the instructions point to them.
  - `inputSchema`: `{ name: string }`. The name must match `SKILL_NAME` from `packages/shared/src/skills.ts`, which is `/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/`.
  - `label.start`: the UI shows "Load the <name> skill".
  - `execute({ name }, ctx)` returns one of:
    - `{ error }`: when the user is not signed in, or has no skill with that name. The error comes from `mySkill`.
    - `{ name, instructions, files }`:
      - `instructions` is the result of `lines(...)`: `{ text, lines: "1-N of M", more? }`. It holds at most 400 lines and 40,000 characters.
      - `files` is the skill's file list (`{ path, size, type }`) without `SKILL.md`.

## How it works

1. eve checks `name` against the zod schema.
2. `mySkill(ctx, name)` in `apps/ai-agent/agent/lib/skills.ts` gets the verified user id from `ctx.session.auth.current` through `appUserId`. It then loads the skill row with `getSkill(db(), userId, name)` from `@repo/shared/skills`. If either step fails, it returns `{ error }`, and this tool passes that error straight back.
3. `readText(skill.prefix, "SKILL.md")` reads the text from R2 through `getText(prefix + path)` in `@repo/shared/r2`. The prefix has the form `u/<user>/s/<name>/`.
4. `lines(text)` cuts the text to the first 400 lines and at most 40,000 characters. If the text is longer, it adds a `more` hint, for example "Read on from line N".
5. The tool returns the instructions together with the file list, leaving out `SKILL.md`.

## Connections

- **Imports**: `SKILL_NAME` (`@repo/shared/skills`), `defineTool` (`eve/tools`), `z` (`zod`), and `lines`, `mySkill`, `readText` (`../lib/skills`).
- **Used by**: the eve runtime, which finds the tool by its file name. The other tools in the same skill flow are `find_skill`, `read_skill_file` and `search_skill`.
- **External services**: Cloudflare R2 for the skill files and the database for the `user_skill` rows. Both are reached through `lib/skills.ts`.

## Tech stack

TypeScript, the eve framework (`defineTool`), zod, the R2 object store and the shared database (both indirectly).

## Code quality

- **Strengths**:
  - The file is short and clear.
  - The user id always comes from the verified session, never from model input.
  - The name is checked with a regex, so the model cannot pass a path-traversal string.
  - Output is capped to protect the context window.
  - Errors come back as values instead of being thrown.
- **Problems**: I saw no clear bugs in this file. One risk: line 20 calls `readText` without a try/catch. If `SKILL.md` is missing from R2, any error from `getText` will be thrown out of the tool. Uploads are checked on the way in, so this should be rare. Whether `getText` throws or returns empty text was not checked here.
- **Rating: 5/5**. It is a minimal, correct, well-scoped tool that builds on shared helpers.

## Notes

- The `more` hint tells the model to read on. For `SKILL.md` that means calling `read_skill_file` with a starting line.
- Image files show up in `files`, but only text files can be read as lines (`isText` in `lib/skills.ts`).
- FEATURES.md still marks 5.21 as not done (⬜), even though this tool exists.
