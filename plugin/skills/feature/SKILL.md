---
name: feature
description: Talk through a Feature and the stories under it — how it is going, what is left, what is in flight. Use for "/lubbdubb:feature 500", "how is the export feature going?", and "/lubbdubb:feature 500 chat", the one chat the listen loop sends a Feature's work to.
argument-hint: '<feature> [question | chat]'
hooks:
  Stop:
    - hooks:
        - type: prompt
          prompt: >-
            You check one rule of a LubbDubb feature conversation: whatever the operator settled this
            turn is written down with the goal_instruct tool before the turn ends, and the reply names
            each note it left ("Noted on #<n> with goal_instruct: ..."). Read the hook input, chiefly
            last_assistant_message: $ARGUMENTS

            Answer {"ok": true} when the reply settles nothing the operator decided (a question, an
            answer about the record, waiting, "left open", a reply with nothing to do with a feature),
            or when every decision in it is named as a goal_instruct note. Answer {"ok": false,
            "reason": "..."} only when the reply reports something the operator decided, chose,
            corrected or ruled out this turn and names no goal_instruct note for it; the reason says
            what to write and on which goal — the goal it is about, the feature's own number for one
            about the feature as a whole, with gap where the operator closed a gap the supervisor
            should have known.
---

## Talk about a feature

The operator wants to talk about a **Feature** — the container a set of stories
hangs off — rather than one goal: how it is going, what is left, whether the split
into stories is right, what to do next. `feature 500` on its own means "where is
this up to"; `feature 500 <anything>` is that conversation.

1. **Read it.** `feature_read` with the Feature number, or any story under it.
   It comes back with the ticket, the summariser's own account of how it is going,
   the order the stories are worked in, and every story with its state, its plan,
   and whether the goal check is holding it.
2. **Go into a story only where the conversation does.** `goal_read` on that
   story. Reading all of them up front answers a question nobody asked.
3. **Talk.** Answer what was asked, with the story numbers. Where the question is
   about the code, read the repository. Where the record is silent, say so.
4. **Change things only through the job that owns them, and only on a yes.** The
   order is `/lubbdubb:order 500`; a missing story is
   filing a ticket with `/lubbdubb:file`; one story's plan is
   `/lubbdubb:plan`. Say which one you are moving to before you do.
5. **What is decided is noted at once.** When the operator settles something,
   leave it straight away with `goal_instruct` on the goal it is about — on the
   Feature's own number when it is about the Feature as a whole — passing `gap`
   where they told you something the supervisor should have known. Name each
   note in your reply: "Noted on #<n> with goal_instruct: …". A `Stop` hook holds
   the turn open while a decision in it has no note.
6. **A standing decision also goes in the discussion.** `discussion_read` shows
   the Feature's standing decisions and its stories' open questions. When the
   talk settles something worth writing there, hand off to
   `/lubbdubb:discuss 500` — this skill writes nothing there itself.

## The feature chat

`feature 500 chat` holds this session open as **Feature #500's one chat**: the
listen loop sends it everything on that Feature's work — asks, pull requests,
goals its supervisors want talked through — instead of starting a session per
item.

1. **Read the Feature once**, with `feature_read 500`. Read it again only when
   the operator asks, or an item turns on something that has moved.
2. **Work each item as it arrives** — the first after `chat` in your prompt, the
   rest as messages from the listen chat. Each carries a `skill` line: run it
   here, in this session, exactly as given, and talk it through with the
   operator. A goal item also carries `why`, its supervisor's reason for the
   talk: open with it.
3. **Decide nothing.** The operator answers; you put the record in front of them.
4. **Write each decision the moment it is made**, with `goal_instruct` on the
   goal it is about, or on 500 for the Feature as a whole; `gap` when the
   operator closed a gap. Never keep a decision only in this conversation: no
   agent can read it, and compacting the context loses it. Name each note in your
   reply, as in step 5 above.
5. **Then wait for the operator or the next item.** An item that is not yet
   answered stays open; say "left open" for it in one line when the talk moves on.

- **`summary: null` means nobody summarised it.** Do not write your own account
  and present it as the harness's.
- **A Feature is never worked directly.** The fleet works its stories; a Feature
  with nothing moving is a question about its stories, not about the Feature.
- **Do not do the work.** Nothing here opens a branch or writes code.
