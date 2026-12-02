# 06 — The feed

Every wake writes a few plain lines: why it woke, what it read, what it chose and when it will look
again. They stream to the cockpit as they are written. The feed is how an operator comes to trust a
supervisor, and how a bad decision is traced.

> **Not yet built:** [streaming](#streaming), [the cockpit](#in-the-cockpit) and retention. Built:
> the table and `SupervisorFeed`, and the rows written by `goal_read`, `notes_write`, `hold` and
> every refused call. Paths in italics do not exist yet.

## Invariants

- **A feed row is written by the harness as a side effect of the tool call or wake step it describes**, never by the supervisor reporting on itself. → [§](#rows) · _no test_
- **The feed is append-only**; a row is never edited and is removed only by retention. → [§](#rows) · _no test_
- **A feed row's text is the reason the supervisor gave**, not its reasoning; the transcript of a turn is not shipped. → [§](#rows) · _no test_
- **A new row reaches an open cockpit without a refetch of anything else.** → [§](#streaming) · _no test_

## Rows

Table `supervisor_feed`: an increasing id, when, the goal, the wake it belongs to, a kind and the
text.

| Kind      | Written when                                          | Text                                  |
| --------- | ----------------------------------------------------- | ------------------------------------- |
| `woke`    | A wake starts                                         | The events, each in a few words       |
| `read`    | `goal_read` is called                                 | What was read                         |
| `action`  | A move is picked or a free dispatch is made           | The move, then the reason             |
| `asked`   | A card is raised or a conversation is opened          | Which, then the reason                |
| `decided` | `hold`, a timer, a proof plan, a verdict, the notes   | The decision, then the reason         |
| `refused` | The harness refused a call, or the budget held a wake | What was refused, and why             |
| `error`   | A wake failed or wakes are paused on a limit          | What failed                           |
| `slept`   | A wake ends                                           | The next timer, or that there is none |

`SupervisorFeed` (`src/supervisor/feed.ts`) is the one writer. It emits `appended` with the row.

Rows older than `supervisor.feedRetentionDays` are removed by the retention desk.

## Streaming

- The hub broadcasts each appended row as a typed event, `supervisor:feed`, carrying the row.
- The snapshot has a section, `supervisor`, holding the newest 200 rows and one line per supervisor:
  its goal, status, last wake, next timer and pending picks. A client that connects late reads the
  section and then follows the events.
- `GET /api/supervisor/feed?goal=<n>&before=<id>` pages back through older rows.

## In the cockpit

- **Feed**, a top-level tab: every goal's rows, newest first, each a time, a goal reference, a kind
  mark and the text. A goal filter narrows it. New rows arrive at the top without the page jumping
  while the operator has scrolled down.
- **On the goal page**: the same rows for that goal, with the supervisor's status, next timer and
  what it has picked.

Rows are drawn through the cockpit's own tokens and its reference component, like every other
surface (`web/CLAUDE.md`).
