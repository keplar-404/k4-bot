# apps/ai-agent/agent/tools/edit_file.ts

A disabled tool. The file calls `disableTool()` from `eve/tools` to switch off eve's built-in `edit_file`.

## Input

None.

## Behavior

- The agent has no sandbox-local file tools; files live in R2 (`view_file`, `delete_file`, `share_file`) or on the cloud computer (`computer_shell`).
- Present so eve does not expose its default tool of the same name.

## Connections

- `eve/tools` `disableTool`.

## Notes

- Do not add logic here.
