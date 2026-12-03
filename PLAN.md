# Group chats with agents (plan)

## Done first: per-agent memory

- Each chat agent has its own private note (`chat.memory`, migration `0019`), read at the start of every turn.
- Only that agent writes it (`chat__update`, approval every time, hidden in Plan mode and from helpers).
- No other agent or user can read or write it. The user can view and edit it in the agent's Edit dialog.
- Module: `apps/ai-agent/agent/memory/chat.ts`. Delete it to turn the feature off.

## Who is in a group

- **The user:** one per group.
- **The admin agent:** the user's existing Admin chat (`chat.admin`). There is exactly one per user.
- **Normal agents:** the user's other chats, 2–6 per group. Each keeps its own name, instructions and memory.

## What's already built that groups can reuse

- **Agents:** each `chat` row is an agent (`title` = name, `instructions` = job, `memory` = its own notes).
- **Admin-only tools:** `adminOnly()` in `agent/lib/admin.ts`, already used by `create_agent`, `edit_agent`, `delete_agent`, `list_agents`.
- **Module template:** routines are a plug-in module. Groups copy that layout:
  - Web: `features/routines/` (sidebar list, create dialog, a data store cached in IndexedDB).
  - Backend: `apps/backend/src/routines.ts` on its own route.
  - Shared: its own table file in `packages/shared/src/routines.ts`.
  - Agent: `apps/ai-agent/agent/channels/routines.ts` plus tools and instructions.
- **Sending a message to an agent from the server:** `to(channel, target).send(...)` in `agent/lib/start-run.ts`. Groups use it to wake an agent.
- **Reading another agent's context:** `agent/instructions/ask-chat.ts` loads another agent's instructions and recent messages.
- **History:** `chatHistory` turns saved events into text messages.
- **Saving:** the persist hook writes every agent event to `agent_event`.
- **Prompt bar:** `prompt-menu.tsx` already turns `@` into chips. Group members are added as mention targets.

## Feature list, version 1

1. **Group management (admin agent and user)**
   - The admin agent creates, renames, edits members of and deletes groups, with new admin-only tools (`create_group`, `edit_group`, `delete_group`, `list_groups`), like `create_agent` today.
   - The user can do the same from the sidebar.
   - Deleting a group ends its sessions and removes its rows. The agents and their 1-to-1 chats stay.
2. **Who can hand work to whom**
   - **Admin agent:** can hand a task to several agents at once.
   - **Normal agent:** can ask one other agent at a time (a normal agent or the admin) and hand it a task.
   - Every agent can talk to every other agent, like a human group.
3. **Back-and-forth caps (per pair of agents)**
   - Normal → normal: at most **10** messages.
   - Admin → normal: at most **15** messages.
   - Normal → admin: at most **10** messages.
   - When a normal agent hits its cap with another normal agent, it can't message that agent any more. It calls the admin instead.
   - The admin picks the right agent and hands it the task. When that task is done, the admin passes the result back to the agent that asked.
   - The counts are kept in the database per group, per pair and per direction, so a restart can't reset them.
4. **Privacy of group messages**
   - Group messages never appear in an agent's own 1-to-1 chat screen.
   - They do go into that agent's context, so it knows what was said in the group.
   - What the user or another agent asked one agent is not shown in that agent's own chat screen.
   - The user sees the full group conversation only on the group page.
5. **Data:** tables in `packages/shared/src/groups.ts` plus one migration:
   - `user_group`: id, user, name, created at.
   - `user_group_member`: the group, a chat id (the agent).
   - `user_group_message`: the group, the author (the user or a chat id), the recipient (a chat id, several, or everyone), the text, file ids, a reply-to id, the time.
   - `user_group_hops`: the group, from-agent, to-agent, count (the caps in point 3).
6. **Backend:** `apps/backend/src/groups.ts`:
   - List, create, rename, edit members, delete.
   - Get messages, paged by an `after` cursor like chats.
   - Post a user message, which validates mentions, saves it, then wakes the agents.
   - Rate limits with `overLimit`, like other routes.
7. **Agent:** `apps/ai-agent/agent/channels/groups.ts`:
   - Each member gets one eve session per group, separate from its own chat, so its 1-to-1 screen stays clean.
   - Each turn, its instructions are its own instructions, its own memory, the member list (who is admin) and the recent group thread.
8. **Agent tools in group sessions**
   - `group_post`: post to the group, optionally to one agent (any agent) or to several agents (admin only).
   - The tool checks and increments the cap before sending. Over the cap, it returns an error telling the agent to ask the admin.
   - Its final reply is saved as its group message by a hook on `turn.settled`.
9. **Who replies to the user**
   - `@name` gets a reply from that agent, and `@everyone` from every agent.
   - With no @, the admin replies and decides who works on it.
   - Replying to a message sends the answer to that message's author.
10. **Approvals:** group sessions run in Ask mode. When an agent needs approval, the group shows "needs you", with a link to approve. Approvals don't happen inside the thread.
11. **Web:** `apps/web/src/features/groups/`:
    - The sidebar list replaces the static placeholders in `apps/web/src/components/nav-groups.tsx`, with a "needs you" badge.
    - A New group dialog: name plus 2–6 agents (the admin is always in).
    - The page `/dashboard/groups/[id]`: a thread with author names and avatars, who each message was for, reply quotes, file cards, and "typing…" while agents work.
    - The composer reuses the prompt bar, with `@` listing the members and `@everyone`.
    - The right panel: Members and Computer.
12. **Updates and caching:** while an agent is working, the page checks for new messages every 2–3 seconds and stops when all are idle. The thread is cached in IndexedDB like chats, and only messages after the cached one are fetched, to keep Neon calls low.

## How it plugs in and out

- New: `features/groups/`, `backend/src/groups.ts`, `shared/src/groups.ts`, `agent/channels/groups.ts` plus its tools and hook.
- Changed: 2 lines (the route mount in `backend/index.ts`, and swapping `NavGroups` in `app-sidebar.tsx`).
- To remove it, delete those and put the 2 lines back. The tables can stay without causing problems.

## Cut from version 1

- Voice chat, reactions, threads, drafts.
- Other people in a group: K4 has one user per account.
- Agents messaging each other outside a group.

## Open questions

- When do the caps reset: per task (each new user message), or for the life of the group?
- Not yet checked: whether an eve channel can open many sessions with stable targets (read `channels/routines.ts` and eve's channel docs first).
- Cost: every agent reply costs tokens; caps bound it to at most 10–15 replies per pair.
