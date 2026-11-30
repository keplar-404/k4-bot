# apps/ai-agent/agent/tools/browser.ts

This file defines the eve tool `browser`. It is the simple, everyday way for the K4 agent to drive its own Chrome. It has five plain actions (`open`, `read`, `click`, `type`, `back`). Each action returns plain text: the page title and URL, the page text, and a numbered list of the links, buttons and fields on the page. The design targets small models, which can act by number and do not need screenshots or coordinates. Each action is turned into a short Python script for the Browser Use harness and run through `runBrowser` in `apps/ai-agent/agent/lib/browser.ts`.

## Features

- **Browser control / computer use**: the agent browses websites in a real Chrome that the user watches live. Anything this tool cannot do is left to the more general `computer_browser` tool.
- **Shared logins**: this comes from `lib/browser.ts`, not this file. Cookies from a shared jar are loaded before every action and saved back afterwards, so sign-ins carry over between calls.
- **Plan mode**: the tool is hidden while the session is in plan mode (`notInPlan`), so a planning turn cannot browse.
- **Live "using computer" status in chat**: `apps/web/src/components/chat/chat.tsx` (line 360) treats a tool part named `browser` as computer use when it shows the computer steps.

## What's inside

| Item | Kind | What it does |
|---|---|---|
| `READ` | Python source string (not exported) | Defines `__k4_read()`. It waits for the page to load, then runs JavaScript in the page. The JavaScript collects up to 80 visible interactive elements (`a[href]`, `button`, non-hidden `input`, `textarea`, `select`, `[role=button]`, `[role=link]`, `[contenteditable=true]`), clears old `data-k4` marks, and tags each element with `data-k4="<n>"`. It builds a line `[n] kind: label` for each one, using the first of aria-label, innerText, placeholder, value, name or title, cut to 80 characters. It also reads the body text, with runs of blank lines collapsed and the total cut to 4000 characters. The function prints `Page: title - url`, the text, and the element list. |
| `ACTIONS` | object of script builders (not exported) | Maps each action name to a function that returns a Python snippet. Every snippet ends with `__k4_read()`, so each action returns the fresh page. |
| `ACTIONS.open({url})` | builder | If the current tab has a real URL, it calls `goto_url(url)`. If the tab is blank or there is no tab, it calls `new_tab(url)`. |
| `ACTIONS.read()` | builder | Only calls `__k4_read()`. |
| `ACTIONS.click({element})` | builder | Finds `[data-k4="n"]`, scrolls it to the centre, gets the centre of its box, and does a real mouse click with `click_at_xy`. If the element is gone, it prints "Element n is not on the page any more: call read again." |
| `ACTIONS.type({element,text,submit})` | builder | Finds the element, scrolls it into view, focuses it, sets `value = ''` if the element has a `value`, clicks it, and inserts the text with CDP `Input.insertText`. If `submit` is true, it also sends an Enter keyDown and keyUp through `Input.dispatchKeyEvent`. |
| `ACTIONS.back()` | builder | Runs `history.back()` in the page, then reads the page. |
| `tool` | `defineTool(...)` | Holds the description the model sees, the zod input schema, the progress label and `execute`. |
| input schema | zod | `action`: one of `open`, `read`, `click`, `type`, `back` (required). `url`: a URL of at most 2000 characters, used by `open`. `element`: an integer from 1 to 80, used by `click` and `type`. `text`: at most 5000 characters, used by `type`. `submit`: a boolean, used by `type`. |
| `label.start` | function | Gives the status text the user sees: "Open <url>", "Click element n", "Type into element n", "Go back" or "Read the page". |
| `execute(input, ctx)` | async function | Checks that `open` has a `url` and that `click`/`type` have an `element`. If one is missing, it returns `{ error: "<action> needs url/element" }`. Otherwise it returns `runBrowser(ctx, READ + ACTIONS[action](input))`, which gives back the script's output. |
| default export | `defineDynamic(notInPlan(tool))` | A dynamic tool. It returns `null`, so the tool is not offered, when the session is in plan mode (`lib/mode.ts`). In any other mode it returns the tool. |

## How it works

1. eve offers the tool unless the session is in plan mode. `notInPlan` in `apps/ai-agent/agent/lib/mode.ts` checks this through `modeOf(ctx.session)`.
2. The model calls `browser` with an action. eve validates the input against the zod schema and shows the `label.start` text.
3. `execute` checks the fields that action needs.
4. It joins the `READ` helper definition and the action's snippet into one Python script.
5. `runBrowser` in `apps/ai-agent/agent/lib/browser.ts` wraps the script in Python. The wrapper loads cookies from `/home/shared/.k4/cookies.json` into Chrome, `exec`s the script, merges Chrome's cookies back into the jar under a file lock, and brings the working tab to the front.
6. The wrapped script is sent as stdin to the `browser-use` harness through `onComputer` (`apps/ai-agent/agent/lib/computer.ts`). A shell prologue first takes one of four parallel "slots" (lock directories in `/tmp`), which gives each call its own harness daemon and tab. The timeout is 180 seconds, and the call honours the turn's abort signal.
7. The harness functions the script uses (`js`, `wait_for_load`, `goto_url`, `new_tab`, `current_tab`, `click_at_xy`, `cdp`, `activate_tab`) talk to Chrome over the DevTools Protocol. The printed text goes back to the model as the tool result.
8. On the next call, the model uses the numbers from the last listing. These still work because the numbers are stored on the page's DOM as `data-k4`.

## Connections

- **Imports**: `defineDynamic` and `defineTool` from `eve/tools`, `z` from `zod`, `runBrowser` from `../lib/browser`, and `notInPlan` from `../lib/mode`.
- **Used by**: eve loads it automatically as the tool named `browser`, from its file name in `agent/tools/`. `apps/ai-agent/agent/agent.ts` (line 50) lists `"browser"` in a set of tools that write or take actions. In the web app, `apps/web/src/components/chat/chat.tsx` (line 360) groups `browser` calls with computer-use steps.
- **External services**: the Browser Use harness CLI (`browser-use`) and the agent's own Chrome, reached through the Chrome DevTools Protocol, running on the agent's computer through `onComputer`. It also uses the shared cookie jar file.

## Tech stack

TypeScript (eve tool API, zod 3-style schema). Generated Python run inside the Browser Use harness. JavaScript run in the page through `js(...)`. Chrome DevTools Protocol commands: `Input.insertText`, `Input.dispatchKeyEvent`, and `Storage.*` in the wrapper.

## Code quality

**Strengths**
- The interface is small and clear, and the numbered elements suit small models well.
- Every action returns the fresh page, so the model always sees what changed.
- Element numbers are stored on the page, so they stay stable between calls. A missing element gets a clear "call read again" message.
- Clicks and typing use real input events (`click_at_xy`, `Input.insertText`), not `element.click()`. This works better with modern web apps.
- User strings (`url`, `text`) are passed into Python with `JSON.stringify`. `element` is a checked integer, so it can be placed directly into the selector.
- The tool is gated by plan mode and has user-facing progress labels.

**Problems seen**
- Line 51: `type` clears the field with `e.value = ''` but sends no `input` event. On React or other controlled inputs, the old value can come back, or the new text can be appended to the old text. `contenteditable` elements are not cleared at all, so text is added to what is already there.
- Line 22: the `kind` label marks every element that is not `A`, `INPUT`, `TEXTAREA` or `SELECT` as `button`. So a `[role=link]` div shows as "button", and a `contenteditable` editor (a text field) also shows as "button". This can make the model try to click it instead of typing into it.
- Line 51 and 57: typing into a `select` element (listed as `select`) goes through `Input.insertText`, which does not choose an option. There is no action for choosing from a dropdown.
- Lines 65 to 67: `back` runs `history.back()` and then reads the page straight away. `wait_for_load()` may run before the navigation starts, so the result can show the old page.
- Line 15: elements are found only in the top document, not inside iframes or shadow DOM. Elements in those places are never numbered.
- Line 75: `z.string().url()` accepts any URL scheme, including `javascript:`, `file:` and `chrome:`. No scheme is blocked.

**Rating: 4/5.** The tool is compact and well designed for its purpose. The rating is not higher because of the typing and clearing edge cases on controlled and `contenteditable` fields, the wrong `kind` labels, and the possible stale read after `back`.

## Notes

- The page text is cut at 4000 characters and the element list at 80 elements. On long pages, the model may need to scroll, but there is no scroll action, so it has to click or fall back to `computer_browser`.
- Each call starts a new harness run, so a series of steps costs one process start per step. Up to 4 calls can run in parallel, and a fifth fails with "All 4 browser slots are busy".
- The tool description tells the model to hand captchas and sign-ins to the user ("ask the user to take control"). The tool itself does nothing to enforce this.
- `label.start` would show "Open undefined" if `open` were called without a URL. `execute` then rejects the call.
