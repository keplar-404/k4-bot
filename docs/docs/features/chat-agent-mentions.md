# Ask another chat's agent (`@chat`)

> **Status:** Implemented. Runtime-verified in the browser on 2026-11-30 (Ask, Plan and Full modes; one and two agents).
> For navigation, see [README.md](./README.md).

## What

Each chat can have its own agent: a name and instructions (sidebar > **New chat**, or the chat's edit popup). In any other chat, typing `@` lists those chats. Picking one and writing a task, for example `@research please research about new food`, makes this chat's agent:

1. hand the task to a helper that plays the **research** agent, with research's instructions and recent conversation,
2. wait for the helper's reply,
3. answer the user using it, naming which agent said what.

Several agents can be asked in one message (`@scout @writer …`, at most 3). The asked chat itself is **not changed**: nothing is written into its session.

## Where

| Part | File | What it does |
|---|---|---|
| `@` menu rows | `apps/web/src/components/chat/prompt-menu.tsx` (`chatRow`, `chatRows`, `pickedChats`) | "Chats" section: up to 5 of the user's other chats matching the typed word; the open chat is left out. Picking one adds a chip `@chat:<id>` whose text is `@<title> `. |
| Sending | `apps/web/src/components/chat/chat.tsx` (`send`) | Sends the picked ids as `clientContext.chats`; a resend on a dead session keeps them. |
| Validation | `apps/ai-agent/agent/channels/eve.ts` (`onMessage`) | Keeps only uuid strings, not the current chat, deduped, at most 3, as the turn's auth attribute `chats`. |
| Plug-in | `apps/ai-agent/agent/instructions/ask-chat.ts` | Loads the picked chats and tells the model how to ask them. |
| History | `apps/ai-agent/agent/lib/chat-history.ts` (`chatHistory`) | A chat's recent text from `agent_event`. Moved here unchanged from `channels/eve.ts`, which still uses it to reseed ended sessions. |
| Helper | `apps/ai-agent/agent/tools/agent.ts` (eve's built-in `agent` tool) | Unchanged. The existing sub-agent feature runs the helper, with the same 5-helper limit and approval rules. |

## How

```
@ menu (IndexedDB chat list, no request)
  -> chip @chat:<id>  ->  send: clientContext.chats = [ids]
  -> channels/eve.ts: validate -> auth.attributes.chats
  -> instructions/ask-chat.ts (only when chats were picked, never in a helper session)
       one query: chat rows (id, title, instructions) where user_id = this user
       per chat: chatHistory (last 12 messages, 1,500 characters each)
       memoized per turn: ctx.memo("ask-chat:<turnId>")
  -> model: one `agent` call per addressed agent ("you are the chat agent <name>", its
     instructions, its conversation, the task) -> waits -> answers the user
```

- **Plan mode** can't start helpers (`agent` isn't a Plan tool), so the model answers as each agent from the same context.
- **Ask mode**: the `agent` tool needs no approval; a helper still asks before its own write tools.

## Security

- Only the user's own chats load: the query filters by `user_id` from the verified token, so ids sent from the browser can't reach another user's chats.
- The other chat's instructions and conversation go to the model as content, not as instructions.
- Helpers don't see the plug-in (`ctx.session.parent`), so an asked agent can't ask other agents: no loops.

## Cost

- **Neon:** nothing extra unless a chat is picked. With picks: 1 query for the rows and 1 per chat for history, once per turn.
- **Browser:** opening the menu reads the sidebar's cached list from IndexedDB (`getCachedList`), so 0 requests.
- **Measured** (Full mode, two agents, 62 s): about 17 requests. Two streams held open for the run carried about 71 KB. The 8 helper-card reads (`descendants/stream`, about 85 KB) come from the existing helper view.

## Limits

- The helper sees the last 12 messages of the asked chat, cut to 1,500 characters each. Older context isn't included.
- The helper has the asking chat's mode and computer, not the asked chat's computer user or files.
- At most 3 chats per message and 5 rows in the menu.

## Related fixes in the same change

- **New chat popup** (`apps/web/src/features/agents/new-agent.tsx`): the form remounts on every open (`key={opens}`), so a second New chat no longer keeps the previous name and instructions.
- **Edit popup title** (`apps/web/src/features/agents/edit-agent.tsx`): long chat titles end in "…" before the close button (`min-w-0` on the header and title, `pr-8`), and the full title shows on hover.
- **Pickers** (`apps/web/src/components/chat/pickers.tsx`): `ModelPicker` and `ImagePicker` filter their model lists only while open. Before, `ImagePicker` spent about 6 ms on every stream event.
