# Proposal — the inbox: capture now, work later

**Status: under discussion.** Nothing here is built. It builds on discussion files
([40](../v1/40-discussions.md)).

## The problem

Work turns up in conversations long before anyone wants to start it: a call, a Teams thread, a
meeting transcript. Some of it is work to do; some is feedback on something planned, a decision, or
a preference someone holds. Today it has two homes, both wrong for it:

- **A ticket.** Too early. A ticket with the watch label is work LubbDubb will dispatch for, and one
  without is a ticket nobody reads.
- **A discussion file.** Right for what it says, but a file belongs to one story or feature
  ([40](../v1/40-discussions.md#where-the-files-live)), and most of this has no story yet.

So it lives in the operator's head or notes app, and is missing when the work finally starts.

## Direction

Four steps: capture, sort, park, come back.

### 1. Capture

An **Inbox** tab in the cockpit with one box: paste notes, a chat, a transcript, or attach a
transcript file. Optional "who it came from" and "about" (a story or feature number). Saving stores
the text **as-is**, with its source and date. Nothing is dispatched.

- Each drop is one Markdown file under _`<discussionsDir>/<repo>/inbox/`_. Like discussion files, the
  file is the record and the store keeps no copy ([40](../v1/40-discussions.md#what-it-is-not)). With
  `discussionsDir` unset, the Inbox tab is not drawn, the same way the Discussion pane is not.
- The same capture is a desktop tool, so "remember this for later" from a Claude conversation lands
  in the same place.

### 2. Sort

A cheap, one-shot agent turn reads a new drop and splits it into **items**. Each has a kind and a
suggested home:

| Kind       | Suggested home                                                                 |
| ---------- | ------------------------------------------------------------------------------ |
| Work       | An existing story's discussion as an idea, else parked                         |
| Feedback   | The story or feature it is about, as a note, else parked                       |
| Decision   | A standing decision on a feature or story, **only once the operator confirms** |
| Preference | The feature it touches, else parked (preferences are often cross-cutting)      |

The operator checks each item: **accept** the suggestion, **park** it, **make a ticket**, or
**drop** it. Until they do, the drop shows in the Inbox with "Check N items".

- Accepting writes through the existing discussion writer, which re-reads and appends without
  clobbering ([40](../v1/40-discussions.md#writing-without-clobbering)). Each entry links back to its
  drop.
- **Decisions stay the operator's.** The sorter only proposes one; fleet agents are already refused
  `kind: 'decision'` ([40](../v1/40-discussions.md#what-fleet-agents-write)).
- "Make a ticket" goes through `/lubbdubb:file` and `ticketFiler`, like turning an idea into a story
  today ([40](../v1/40-discussions.md#turning-an-idea-into-a-story)). Type, labels and parent go in
  `IssueCreateInput`, never in the sorter's prompt.

### 3. Park

Parked items go to one file, _`<discussionsDir>/<repo>/later.md`_, in the discussion-entry format with
state `parked`. The **Later** list in the cockpit reads it: filter by kind, search, and per item make
a ticket, move to a story, or drop. It is plain Markdown, so the operator can edit it in Obsidian.

### 4. Come back

When a goal is planned or picked up, its supervisor looks through Later for items that bear on it
and, for each, either pulls it into the goal's discussion file or puts it in front of the operator
on the goal page ("From Later — 2 parked items look related", with **Pull in** / **Not related**).

- A strong match is pulled in by the supervisor and shown as done; a weak one waits for the operator.
- Once in the discussion file, the item reaches the planner, coder and reviewer through the existing
  prompt section ([40](../v1/40-discussions.md#what-agents-read)). Nothing new is interpolated into a
  template.
- **A suggestion never holds work.** Unlike an open question, an unanswered "looks related" does not
  stop the planner. A forgotten item must never become a stuck goal.
- "Not related" is remembered for that goal, so it is not offered again.

## Sources beyond pasting

**Teams via the Microsoft 365 MCP**, later, as one more way to fill the inbox. A scan reads the
chats the operator names, over a window they choose, and makes one drop per chat. Most messages are
chatter; the drop says how many were skipped. It runs on demand at first, and on a schedule only if
the on-demand version earns it. Email and meeting transcripts would come in the same way.

Start with paste. It proves the sort and come-back steps without bringing in another integration's
reach and privacy questions.

## Known problems to settle first

- **Matching cost.** Reading all of Later on every goal pickup grows with Later. Likely needs a
  cheap pre-filter (feature, words, people) before the model sees anything.
- **Sorter mistakes.** A wrong "accept" writes into a discussion file. Undo is easy while the item
  is on screen; after that the operator edits the file. Is that enough?
- **Cross-cutting preferences.** "Sam prefers feature flags" applies to many goals. Pull it into
  each, or keep a short project-wide list that every prompt gets? The second is closer to project
  knowledge ([07](../spec/07-project-knowledge.md)).
- **Stale items.** Does Later need an age at which items are offered for dropping?
- **Personal data in drops.** Transcripts name people and can hold things that should not reach an
  agent's prompt. The raw drop never goes into a prompt; only sorted items do. Is that enough?
- **Which supervisor moment.** "Planned or picked up" needs pinning to a real event in
  [02](../spec/02-supervisor.md) so the check runs once, not on every wake.

## UI mock

A clickable mock of the four screens (Inbox, sorting one drop, Later, a goal page with items that
came back) was shared alongside this proposal.
