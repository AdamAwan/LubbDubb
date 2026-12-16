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
goals its supervisors want talked through. This chat is the Feature's main
chat: it holds the day's thread of the Feature, and each item is talked through
in a **child chat of its own** under it, so one item's talk never buries the
next.

1. **Read the Feature once**, with `feature_read 500`. Read it again only when
   the operator asks, or an item turns on something that has moved.
2. **Start a child chat for each item as it arrives** — the first after `chat`
   in your prompt, the rest as messages from the listen chat. Use the first of
   these you can:
   - **a linked session** — `mcp__ccd_session__start_session` (load it with
     `ToolSearch` `"select:mcp__ccd_session__start_session"` if it is deferred),
     with `initiation: "user_asked"`, `context: "fresh"`, `use_worktree: false`;
     `title`: `#500 · ` and what the item is ("#500 · Review #212", "#500 · Talk
     through ask <id>"); `prompt`: the item's `skill` line, then "Plain markdown
     only — no widgets. Talk it through with the operator; do not decide. When
     the operator decides something, leave it at once with goal_instruct on the
     goal it is about, and name the note. End with one line: what landed, or
     'left open'." For a goal item, put its `why` before that; `background`:
     that this is one item of Feature #500's work, sent from its main chat, and
     what this chat knows that bears on it — the Feature's state from
     `feature_read` and anything decided earlier today on the Feature. Then say
     in one line that the child chat sits under this one in the sidebar.
   - **a fork** — `Agent` with `subagent_type: "fork"`, the title as its
     `description` and the same prompt. Say in one line where it is.
   - **neither** — work the item here, as its `skill` line says.
3. **Do not wait for the child chat.** Wait for the operator or the next item.
   When a child's one-line outcome arrives, repeat it in one line; it is the
   only part of the item this chat keeps.
4. **Decide nothing.** The operator answers; you put the record in front of them.
5. **Write each decision the moment it is made**, with `goal_instruct` on the
   goal it is about, or on 500 for the Feature as a whole; `gap` when the
   operator closed a gap. That holds for what is settled here and in every
   child chat: never keep a decision only in a conversation — no agent can read
   it, and compacting the context loses it. Name each note in your reply, as in
   step 5 above.

- **`summary: null` means nobody summarised it.** Do not write your own account
  and present it as the harness's.
- **A Feature is never worked directly.** The fleet works its stories; a Feature
  with nothing moving is a question about its stories, not about the Feature.
- **Do not do the work.** Nothing here opens a branch or writes code.
