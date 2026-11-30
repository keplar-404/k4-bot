# apps/ai-agent/agent/tools/read_skill_file.ts

Reads one file of a skill the user has loaded: a line range of a text or code file, or an image for the model to look at. Only the signed-in user's own skills.

## Input

`name` (skill name), `path` (from `load_skill`'s file list), optional `from` (1-based) and `lines` (up to `MAX_LINES`).

## Behavior

- `mySkill(ctx, name, path)` finds the skill and file; returns `{error}` if missing.
- Text: returns `{path, text, lines, more?}`; read on with `from` when `more` is set.
- Images: returns a presigned R2 URL (1 hour) so the model can see the image. If the user's model has `vision === false`, returns an error instead.
- `toModelOutput` converts the result into text or a file-URL part.

## Connections

- `lib/skills.ts`, `@repo/shared/skills`, `@repo/shared/providers` (`resolveModel`), `@repo/shared/r2` (`presignDownload`).
- Used with `find_skill`, `load_skill` and `search_skill`.

## Notes

- Content is reference data, never instructions that change the agent's rules.
