---
name: listen
description: Wait for what the operator sends from the cockpit — an ask, a pull request, or the prompt of any other Claude button — or what the harness sends by itself, including a goal its supervisor wants talked through, and start a linked session (or fork) for each, so it can be talked through. Use for "/lubbdubb:listen", "listen for the cockpit", "wait for what I send you".
argument-hint: ''
---

## Listen for the Needs you page

The operator works from the cockpit's **Needs you** page. When they press
**Talk it through** on an ask or a pull request, it is sent to this chat. Where the
operator turned it on, the harness also sends a pull request by itself — one they were asked to
review (`why: "review"`), or one of theirs or the fleet's that is ready (`why: "ready"`) — once all its
CI passes. A goal's supervisor can also send its goal (`goal`), with `why` it wants the operator to talk
it through. Every other Claude button in the cockpit (plan, discuss, run, a check, a ticket, a
question) sends its prompt (`prompt`) here too. You wait for it, hand it to a thread of its own, and wait again. You decide nothing: each
item is worked the way its `skill` line says, and the operator answers.

### The loop

1. **`ask_wait`.** It returns at once when something is waiting; otherwise it
   holds for up to ten minutes.
   - **`{ item: null }`** — nothing was sent. Call `ask_wait` again, **saying
     nothing**. The first time only, you may say one line — "Still waiting for
     the Needs you page." — and never again in this session. A loop that narrates
     every empty wait buries the conversation it exists to start.
   - **`superseded: true`** — another `ask_wait` took over, from this chat or
     another. Stop the loop and say so in one line.
   - **An error** — usually the harness restarted. Call `ask_wait` again. Only
     if it keeps failing, say what it said and stop.
2. **An item → a thread of its own.** The thread runs one skill for the item and
   nothing else: the `skill` line `ask_wait` returned with it — for an ask,
   `/lubbdubb:next <id> only`; for a pull request, the operator's chosen skill
   (`/lubbdubb:pr` unless they named their own) and its number; for a goal, the
   line its supervisor chose (`/lubbdubb:ask <goal>` unless it or the operator
   named another); for a prompt, the prompt the button sent. Run that line exactly as given.

   **A goal item** carries `why`: what its supervisor wants talked through. Give
   it to the thread as its opening context, and tell the thread that it must end
   by leaving a note on the goal with `goal_instruct` saying what the operator
   decided — that note is the only way the supervisor hears the outcome. When the
   operator corrected something the supervisor should have known, the note passes
   `gap` saying what was missing. If the
   operator decides nothing, the thread leaves no note and says "left open".

   **An item with `session`** is on a Feature's work, and goes to that
   Feature's one chat, `session.title` (`Feature #<n> · <title>`), which opens
   the item's thread as a child chat under itself; do not start one here:
   - list the running sessions with `ListAgents` (load it and `SendMessage` with
     `ToolSearch` if they are deferred) and look for one whose title starts
     `Feature #<n> ·`;
   - **one** — `SendMessage` it the `skill` line, and for a goal item `why` and
     the `goal_instruct` closing, exactly as a new session would be given them.
     Say in one line which chat took it;
   - **none** — start a linked session as in **a** below, titled `session.title`,
     whose prompt is `/lubbdubb:feature <n> chat` followed by the item as above;
   - **two** — send to neither and start none; say in one line that there are
     two chats for Feature #<n>, so the operator closes one;
   - **only a fork can be started** — fork for this item alone, as in **b**.

   Every other item — and one with `session` where neither list nor send is
   available — gets a thread of its own. Use the first of these you can:

   **a. A linked session** — when `mcp__ccd_session__start_session` is available
   (if it is deferred, load it with `ToolSearch` `"select:mcp__ccd_session__start_session"`).
   First write a bold title line and one sentence saying what you are starting.
   Then call it with:
   - `initiation: "user_asked"`, `context: "fresh"`, `use_worktree: false`;
   - `title`: the `title` `ask_wait` returned ("Review #212", "Ready #212",
     "Talk through #212", "Talk through ask <id>");
   - `prompt`: the `skill` line, then "Plain markdown only — no widgets.
     Talk it through with the operator; do not decide. End with one line: what landed, or 'left open'." For a goal
     item, put `why` before that, and add: "When the operator has decided, leave
     a note on goal <goal> with goal_instruct saying what was decided.";
   - `background`: this item came from the cockpit's Needs you page through the
     listen loop — or, with a `why`, the harness sent it by itself because a
     review was asked of the operator or the pull request is ready with all CI
     passing — or, for a goal, its supervisor asked for this conversation; this
     session holds the conversation for that one item.

   Then tell the operator in one line that the session sits under this one in
   the sidebar.

   **b. A fork** — otherwise, where `Agent` can fork. `subagent_type: "fork"`, a
   short `description` (the `title`), and the `skill` line as the prompt — with
   `why` and the `goal_instruct` note for a goal item, as above. Say the prompt ends with one line back — what
   landed, or "left open". Then tell the operator in one line where it is: in
   the panel under the prompt, select its row and press `Enter` to talk to it,
   `Esc` to come back.

3. **Straight back to step 1.** Do not wait for the session or fork. It holds the
   conversation; this chat keeps only its one-line outcome, so its context stays
   small across a whole day of items. When that line arrives — a fork's result, a
   `<side-sessions-event>` or a linked-session note — repeat it in one line and
   carry on waiting. If a linked session is blocked or waiting on the operator,
   say so in one line with a link to it: `[title](#local_<id>)`.

**Where you cannot start either** — no `start_session`, and no `Agent` tool or
forks turned off — work the item here, as its `skill` line says. When it is answered or left, go back to step 1.
While you work it, the page shows the chat as busy, and anything else sent queues
behind it.

### What the operator can do

- **Esc** stops the wait, so they can talk to this chat. `/lubbdubb:listen`
  starts it again.
- **"stop"** — stop the loop. Say so in one line.

### Stay in plain chat

Everything this loop and its threads show is plain markdown: never draw a
widget or call `show_widget`. An ask's card is the markdown card `/lubbdubb:next`
step 4 gives; say so in the prompt of every session or fork you start
("Plain markdown only — no widgets.").

### What not to do

- **Do not decide.** Not in the loop, and not in the session's or fork's prompt: an item sent
  here is a conversation the operator asked for, not an instruction to act.
- **Do not work an item in the main chat when you can start a session or fork for it.** Every item
  worked inline is context the rest of the day's items have to carry.
- **Do not poll anything else between waits.** `ask_wait` is the only thing
  this loop calls.
