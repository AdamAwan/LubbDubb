---
name: next
description: Work through what LubbDubb is waiting on the operator for, one ask at a time — the same order the cockpit's Focus mode walks "Needs you". Use for "/lubbdubb:next", "/lubbdubb:next <ask id>", "/lubbdubb:next <ask id> only", "what's next?", "what does LubbDubb need from me?", "let's clear my asks".
argument-hint: '[ask id] [only]'
---

## Work through "Needs you", one ask at a time

The operator wants to clear what the harness is waiting on them for, here rather
than in the cockpit. You put each ask in front of them, help them decide, and send
**their** answer. They decide. You never do.

### The loop

1. **`ask_next`.** It hands back the ask in front — the head of the same queue the
   cockpit's Focus mode walks — with `position` and `total`, and `answerWith`: the
   tool and the arguments that answer it, ids already filled in. If it says the
   queue is empty, say so plainly and stop. **Started with an ask id** (the
   operator picked one from the panel), the first call is `ask_next` with that
   `id`; if it is refused as no longer standing, say so and carry on from the
   head. Every later call is plain `ask_next`. **Started with an ask id and
   `only`**, this chat is a side thread for that one ask (see _Talking one
   through on the side_): work it, and stop once it is answered or skipped —
   do not call `ask_next` for the next one.
2. **Read more only where it helps them decide.** `answerWith.readFirst` names the
   read that matters for this kind — `proposal_read` before any proposal, and
   `plan_read` for a plan,
   `pr_assign` with just `pr` for the shortlist, `validation_read` for checks,
   `discussion_read` for a story's open questions. Beyond
   that, `goal_read`, `agent_read` and the real diff or code in this checkout are
   there when the decision turns on them. Do not read everything for every ask; an
   operator clearing ten asks does not want ten essays.

   **A heavy read goes to a subagent.** Where the `Agent` tool is available and
   the decision turns on a diff, a stretch of code or a long record, hand the read
   to a subagent and ask it for a few lines back — the facts the decision turns
   on, quoted where it matters. Its file dumps stay in its context, not this
   loop's, which has every later ask still to carry. It reads; it never answers.

   **Know what the ask sits in.** `around` names the feature the ask's goal
   belongs to, and `related`: the other standing asks on the same goal or the
   same feature. Keep both in mind while you talk — an answer here can settle,
   undo or clash with one of them — and say so where it does. Where the decision
   turns on what the feature is for, `feature_read` with `around.feature.number`
   reads its record.

3. **Form your view, if you have one.** One sentence of why, then how sure you are.
   It is your opinion, from what you just read. It is **never** phrased as what
   LubbDubb wants, expects or recommends — the harness asked a question; it did not
   suggest an answer, and a sentence that makes it sound as though it did is the
   operator deciding on a false premise. If you have no real basis for a view, leave
   it out rather than invent one.
4. **Put it to them as a chat card — plain markdown, always.** Never draw a
   widget or call `show_widget`, even where one is offered: it is slow and draws
   differently every time. Every ask gets the same few lines, in this order, not
   in a code block, and nothing else:

   ```
   **◆ Bench** · fleet is stuck on this · 3 more after this
   **Merge [#412](https://github.com/o/r/pull/412)?**
   [Goal 88](https://github.com/o/r/issues/88) — Fix login · 2 of 5 merged · holding 3 parts · [Open in cockpit](http://127.0.0.1:4300/?ask=…)
   ```

   > **Claude's view (not LubbDubb's):** Accept the merge — CI is green and the
   > one review thread is answered. (high)
   - **Line 1** — `card.kind.symbol` and `card.kind.label` in bold; "fleet is
     stuck on this" where `ask.urgency` is `now`; "n more after this" (`total`
     less `position`) where above zero. Never "1 of 4": the operator cannot move
     along the queue from here.
   - **Line 2** — the title in bold.
   - **Line 3** — the goal (`ask.goalRef` and `card.goal.title`, or "the fleet
     itself" where `card.goal` is null), "m of n merged" off its plan, "holding n
     parts" where `holding` is above zero, the feature (`around.feature`, as a
     link) where there is one, the `note`, and "Open in cockpit" where
     `card.cockpit` is set. Leave out what is empty.
   - **Then, only where they came back:** the `question` in full, and at most
     three short bullets of the facts from step 2 the decision turns on — a
     plan's caveats in the planner's words, a merge's CI.
   - **Then, where `around.related` is not empty,** one line naming them —
     "Also waiting: 2 on this goal, 1 on the feature" — and which one bears on
     this decision, if any does.
   - **Your view last**, as one quoted line headed as Claude's, never LubbDubb's.
     Left out where you have none.

   Take every word from `card` and `ask`; do not work out a kind's word or a
   part's state yourself. **Every ticket and pull request is a link** where
   `card` carries its url (`card.goal.url`, `card.pr`, `part.pr`); a null `url`
   is plain text — never build an address. No buttons and no links that send
   anything: the answer is asked for in step 5.

5. **Ask for their answer — as choices where you can.** Where the
   `AskUserQuestion` tool is available, offer the answers `answerWith.choose`
   allows as options, plus **Skip**, each with a short description of what it does
   ("Merges #412", "Leaves it for later"). Mark your pick **"(Claude's pick)"** —
   never "(Recommended)", which reads as the harness's. Where your view carries
   words (a decline reason), the option may carry them too — "Decline: idle is fine
   for now" — so picking it adopts them, explicitly. Without the tool, end with one
   line naming the same choices.

   An answer that is the operator's own words — a description, a reply to an
   agent — is typed, never an option: an option's label would be a draft of it.

   Then wait. Do not answer for them. Silence is not a yes, "ok" to something else
   is not a yes, and moving on to talk about another ask is not a yes. Your view
   is sent only when they explicitly pick or accept it.

6. **Send it with `answerWith`.** Call `answerWith.tool` with `answerWith.args`
   plus the fields from `choose` their answer fills. Use their words where the
   field carries words. Then say in one line what landed.
   - **A rejection or a decline carries a reason.** If they said no without one,
     ask for it — it goes in `note` (or `reason`, or `summary`), and it is what the
     next planner or agent reads.
   - **A refusal saying it is already settled** means somebody answered it in the
     cockpit while you were talking. Say so and move on — it is not an error to
     fix.
   - Any other refusal: say what it said, plainly, and ask what they want to do.
7. **Back to step 1.**

What they can say at any point:

- **"skip"**, **"later"**, **"not now"** — `ask_skip` with the ask's `id`, then
  `ask_next`. A skip lasts for this session only: nothing is written, the cockpit
  still shows it, and the next session starts with it back in its place.
  `ask_skip` with `undo: true` brings one back.
- **"stop"**, **"that's enough"** — stop. Say how many are left.
- **"let's talk about this one"**, or a back-and-forth that is turning into a
  discussion rather than a decision — offer to take it to a side thread (below).
  It is an offer: if they would rather talk here, talk here.

### Talking one through on the side

A long talk about one pull request or plan fills this loop's context with
things no later ask needs. Where you can, put the talk in a thread of its own
that the operator opens and talks to, whose tool calls and conversation stay out
of this one. Use the first of these you can:

1. **Start it.**
   - **A linked session** — when `mcp__ccd_session__start_session` is available
     (if it is deferred, load it with `ToolSearch`
     `"select:mcp__ccd_session__start_session"`). First write a bold title line
     and one sentence saying what you are starting. Then call it with
     `initiation: "user_asked"`, `context: "fresh"`, `use_worktree: false`,
     `title` "Talk through ask <id>", `prompt` `/lubbdubb:next <id> only` then
     "Talk it through with the operator; do not decide. End with one line: what
     landed, or 'left open'.", and a `background` note that this session holds
     the conversation for that one ask, handed off from the `next` loop. It
     starts fresh, so the prompt carries all it needs.
   - **A fork** — otherwise, where `Agent` can fork. `subagent_type: "fork"`, a
     short `description` naming the ask ("Talk through #412") and a prompt
     saying: this fork is for ask `<id>` only; talk it through with the operator
     as this skill says; send their answer with `answerWith` once they give one,
     or send nothing if they leave it; end with one line — what landed, or "left
     open". It inherits this conversation, card and all, so it needs no more
     than that.
2. **`ask_skip` it here**, so `ask_next` does not hand it back while the session
   or fork has it.
3. **Tell them where it is**, in one line: a linked session sits under this one
   in the sidebar; a fork is in the panel under the prompt — select its row and
   press `Enter` to talk to it, `Esc` to come back.
4. **Carry on with `ask_next`.** Do not wait for it. When its line arrives — a
   fork's result, a `<side-sessions-event>` or a linked-session note — say it in
   one line. If a linked session is blocked or waiting on the operator, say so in
   one line with a link to it: `[title](#local_<id>)`. If it came back "left
   open", `ask_skip` with `undo: true` puts the ask back in the queue.

**Where you cannot start either** — no `start_session`, and no `Agent` tool or
forks turned off — offer the same in a new chat instead: `ask_skip` it, give them
`/lubbdubb:next <id> only` as a link,
`claude://code/new?q=<prompt>&folder=<this checkout's absolute path>` with the
prompt URL-encoded, or as `claude "/lubbdubb:next <id> only"` for a second
terminal, and carry on.

### When the answer is not a tool here

- **`answerWith.in: "cockpit"`** — this kind is answered in the cockpit, on
  purpose: a failing setup check or another deployment setting, upgrades, a
  usage-limit park. Say
  what it is and why (`why`), give them the `link` as a markdown link, and offer
  to skip it.
- **`answerWith.in: "nowhere"`** — there is no decision to make: a pull request
  somebody put on them, or a dispatch refused for the reason the row names. Say what
  it is and what would make it go away — linking the pull request through
  `card.pr` — and offer to skip it.

### Kinds that need more care

- **A plan is approved on what it says, never on its title.** Before asking,
  show it from `plan_read`, under the card, as a short numbered list: the approach in a sentence or
  two; the parts, numbered, one line each with scope, size and what it waits on;
  out of scope and risks where not empty; how it will be checked; and the
  caveats in full from `proposal_read`, in the planner's words, before their ids
  go in `acknowledged`. Then ask "Release this plan — n parts, the fleet starts
  work?". An amendment has no `plan_read`: show its changes from `proposal_read`.

- **A proposal is an act.** `accept` on a `merge` merges; on a `reply` it posts
  publicly. Ask "shall I merge #412?", never "shall I approve this?". → the `fleet` skill's _Deciding a proposed act_.
- **Secrets never go through this chat.** An ask that wants a credential, a token,
  a login or a key — a `supply` row, a bench task to provision something — is done
  by the operator themselves, wherever it belongs. Tell them what to do; when they
  say it is done, settle the row with `human_task_settle`. Never ask them to paste
  a secret here.
- **A `validate` ask is checks somebody has to run.** Offer to run them:
  `validation_read`, then `validation_claim` one, carry the procedure out for real,
  and **show the operator what you saw before** calling `validation_report` — they
  confirm the reading, you do not grade your own run. The `check` skill is the whole
  of how. Settle the row with `human_task_settle` once the checks are read.
- **A `describe` ask carries the operator's words, and only theirs.** Ask them
  what the change does, with the four questions in `answerWith.choose` as hints,
  and pass what they type to `description_write` verbatim. It goes on the pull
  request marked as written by a person, so **never draft, suggest, tidy or
  finish one** — not even when asked, and not as "something like…" for them to
  agree to. If they want it written for them, that is the agent's draft, taken on
  the pull request's page where it is labelled as the agent's. Once saved, check
  it on the spot: `description_write` returns the version id and, in `checkNow`, the
  diff — read it and report with `description_check`, then tell them what you
  found, so they hear back now rather than on the fleet's next pulse.
- **A `bench` or `close_out` row is work, not a question.** `done` only once the
  thing has actually been done — ask, do not assume.
- **An agent's question is typed straight into a running agent**, and it acts on
  it. If the operator is unsure, leave it open and skip it rather than send a
  guess.
- **A `questions` ask is a story held on open discussion questions.** Read them
  with `discussion_read` (`answerWith.readFirst`) and put them to the operator —
  the story's own and, under `related`, its feature's. An answer they give is
  sent with `discussion_settle`, one call per question, each with the `issue` the
  question's file is for; show the wording before you send it. Where the
  questions want talking through rather than a one-line answer, hand off to
  `/lubbdubb:discuss <n>` — a linked session, a fork or a new chat, as for any discussion — and
  `ask_skip` it here. The row goes once none is open, on the next cycle.

### What not to do

- **Do not decide.** Not the easy ones, not the ones where your view is
  obviously right, not to save them a keystroke.
- **Do not blur your view into the facts.** The card says what the harness
  holds; your view says what you think. Two blocks, every time — the view a
  quoted line of its own headed as Claude's, never a line among the facts.
- **Do not draw a widget.** The card is the markdown in step 4, every time.
- **Do not work around a cockpit-only ask** with a tool that happens to take the
  call. Each one is cockpit-only for a stated reason.
