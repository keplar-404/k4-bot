# Reference Documentation

Technical reference material that supports feature and architecture docs. Reference docs should be factual and point back to canonical feature/architecture/testing docs where appropriate.

## Contents

| Reference | Purpose |
|---|---|
| [agent-file-docs/](./agent-file-docs/) | File-by-file reference notes for `apps/ai-agent`. Older pages moved from the former `docs/files/agent` and may be stale. Pages for 18 tools (`computer_shell`, `delete_file`, `edit_file`, `media`, `read_file`, `read_skill_file`, `request_approval`, `routine`, `routine_auto_ok`, `routine_steps`, `search_skill`, `share_file`, `time`, `use_connector`, `video`, `view_file`, `web_search`, `write_file`) were added 2026-11-29 from current source. |
| [external-skills-and-tooling.md](./external-skills-and-tooling.md) | Inventory of in-repo skill/tooling documentation areas and how to treat them. |

## Notes

- `agent-file-docs/` is detailed historical/reference material. It may be stale relative to current code; verify before use.
- Skill packs under `.agents/`, `.claude/skills/`, `.commandcode/skills/`, and `apps/ai-agent/agent/skills/` are tooling/runtime assets; they are not canonical product architecture docs.


