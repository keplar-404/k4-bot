# apps/ai-agent/agent/tools/search_skill.ts

Case-insensitive text search over one of the user's skills' text and code files, so the model reads only the relevant part.

## Input

`name`, `query` (1-200 chars), optional `path` (restrict to one file).

## Behavior

- Reads each text file with `readText` and collects up to 40 matching lines (`MAX_MATCHES`), each `{path, line, text}` (text cut to 300 chars).
- Returns `{matches}` or `{matches, note: "No line matches."}`. Follow with `read_skill_file` around a match.

## Connections

- `lib/skills.ts` (`mySkill`, `isText`, `readText`), `@repo/shared/skills`.

## Notes

- Only the signed-in user's own skills are searched.
