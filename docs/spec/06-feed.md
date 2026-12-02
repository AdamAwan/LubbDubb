# 06 — The feed

Every wake writes a few plain lines: why it woke, what it read, what it chose and when it will look
again. They stream to the cockpit as they are written. The feed is how an operator comes to trust a
supervisor, and how a bad decision is traced.

## Invariants

- **A feed row is written by the harness as a side effect of the tool call or wake step it describes**, never by the supervisor reporting on itself. → [§](#rows) · _no test_
- **The feed is append-only**; a row is never edited and is removed only by retention. → [§](#rows) · _no test_
- **A feed row's text is the reason the supervisor gave**, not its reasoning; the transcript of a turn is not shipped. → [§](#rows) · _no test_
- **Rows older than `supervisor.feedRetentionDays` are removed by the retention desk**, at most once a day. → [§](#retention) · `test/supervisorFeed.test.ts`
- **A new row reaches an open cockpit without a refetch of anything else.** → [§](#streaming) · `test/supervisorFeed.test.ts`
- **The section is shipped empty, never absent, when `decider` is `rules`.** → [§](#streaming) · `test/supervisorFeed.test.ts`
- **Streamed rows live in their own store, read only by the components that draw rows**, so a row arriving never redraws the cockpit. → [§](#in-the-cockpit) · `test/feedCockpit.test.ts`
- **The cockpit's navigation offers six tabs** — Needs you, PRs, Work, Feed, Tickets, Insights — whatever the deployment has switched on. → [§](#navigation) · `test/console.test.ts`
- **No page draws the queue rail**; Needs you is the queue. → [§](#navigation) · `test/needsYouPage.test.ts`
- **The goal page's Supervisor tab is not an obligation**: no environment carries it, and it is drawn only where supervisors decide. → [§](#in-the-cockpit) · `test/feedCockpit.test.ts`

## Rows

Table `supervisor_feed`: an increasing id, when, the goal, the wake it belongs to, a kind and the
text.

| Kind      | Written when                                        | Text                                  |
| --------- | --------------------------------------------------- | ------------------------------------- |
| `woke`    | A wake starts                                       | The events, each in a few words       |
| `read`    | `goal_read` is called                               | What was read                         |
| `action`  | A move is picked or a free dispatch is made         | The move, then the reason             |
| `asked`   | A card is raised or a conversation is opened        | Which, then the reason                |
| `decided` | `hold`, a timer, a proof plan, a verdict, the notes | The decision, then the reason         |
| `refused` | The harness refused a call, or a budget held a wake | What was refused, and why             |
| `error`   | A wake failed or wakes are paused on a limit        | What failed                           |
| `slept`   | A wake ends                                         | The next timer, or that there is none |

A row has no goal only when the fleet's wake budget held every goal ([02](02-supervisor.md#budget)).
The `slept` row names the next timer's time and the first line of its note.

`SupervisorFeed` (`src/supervisor/feed.ts`) is the one writer. It emits `appended` with the row.

## Retention

Rows older than `supervisor.feedRetentionDays` (default 30) are removed by the retention desk,
`HistoryRetentionDesk` (`src/retention/historyRetention.ts`), on its own window and at most once a
day, whatever `historyRetentionDays` says. A value of 0 or less keeps every row.

## Streaming

- The hub (`src/server/hub.ts`) broadcasts each appended row as a typed event, `supervisor:feed`,
  carrying the row. Nothing else is refetched for it.
- The snapshot has a section, `supervisor` (`src/server/stateSupervisor.ts`, wire shapes in
  `src/wire/supervisor.ts`): the `decider`, the newest 200 rows, newest first, and one line per
  supervisor that is not retired — its goal, status, last wake, turns, failed wakes in a row, next
  timer and pending picks. In `rules` mode it is shipped with no rows and no lines. A client that
  connects late reads the section and then follows the events.
- A line changes when a wake starts or ends, a move or a decision is made, or an event is enqueued.
  The hub dirties the `supervisor` section on a `woke`, `action`, `decided`, `error` or `slept` row
  and on every `enqueued` event; that is coarse on purpose, and a `read`, `asked` or `refused` row
  moves no line.
- `GET /api/supervisor/feed?goal=<n>&before=<id>&limit=<1..200>` pages back through older rows,
  newest first, answering `{ rows, more }`. Each parameter refuses by name.
- `GET /api/supervisor/goal/:goal` answers the goal's line (null where no supervisor was born), its
  pending picks and timers, its newest proof plan, its evidence and its newest 100 rows. The goal
  page's pane reads it. Both routes are in `src/server/routes/supervisor.ts`.

## In the cockpit

- **Feed**, a top-level tab (`web/src/components/FeedPage.tsx`): every goal's rows, newest first,
  each a time, a goal reference, a kind mark and the text. A kind mark is a tag whose label names
  the kind and whose tone, fill and dash differ, so it reads without colour. A strip above the rows
  holds one line per supervisor — the goal, idle or waking, the next look, the picks waiting, and a
  red mark when its wakes are failing — each with a control that narrows the tab to that goal. The
  filter is `Place.feedGoal` (`?fgoal=`). "Load older" pages with the feed route.
- New rows arrive at the top. Once the operator has scrolled into the list, rows newer than the
  newest one then in view are held back and a "N new" control shows how many; pressing it draws
  them and returns to the top, so the page never jumps under a reader.
- With no rows, the tab says supervisors write here as they wake, and says that `decider` is `rules`
  where that is why.
- **On the goal page**, a Supervisor tab (`web/src/components/SupervisorPane.tsx`), drawn only where
  `decider` is `supervisor` and never an obligation: the supervisor's line, what it has picked and
  its timers, the newest proof plan (its items, its status and the operator's note), the evidence
  with each reading's raw output folded, and the goal's rows. It polls the goal route and reads it
  again as soon as a row for the goal streams in.
- Streamed rows are held in `SupervisorFeedStore` (`web/src/cockpit/supervisorFeed.ts`), outside the
  root state, as agent output is: the snapshot's rows, the streamed ones and older pages are merged
  there by id, and only the components that draw rows subscribe.

## Navigation

This replaces the tab list and the queue rail in `docs/v1/17-cockpit.md`.

- The top bar offers Needs you, PRs ([11](11-needs-you.md#pull-requests)), Work, Feed, Tickets and Insights. The overview
  ([11](11-needs-you.md#home)), Features, Errors and Bot PRs are no longer in it, whatever `featureBoard`, `appErrors` and `botPrs` say.
- **No page draws the queue rail** (the left-hand list of asks). Needs you is the queue, so every
  other page uses the full width. An ask with no goal page still opens in the ask panel.
- The Needs you page draws no "Handled for you" line. The focus overview still draws the pets on
  its floor.
- Only the ways in are removed. The pages (`?tab=features`, `errors`, `bots`, `handled`, `pets`,
  `reviewers`) still open from a link, and cards that lead to one still do.

Rows are drawn through the cockpit's own tokens and its reference component, like every other
surface (`web/CLAUDE.md`). The demo world (`npm run demo`) carries three supervisors, their rows,
and a goal with a proof plan and evidence (`test/support/supervisorFixtures.ts`).
