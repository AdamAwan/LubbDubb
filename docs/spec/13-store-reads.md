# 13 — Store reads

How the harness keeps its synchronous store reads off the event loop's critical path. better-sqlite3
answers on the main thread, so a read that takes 300 ms is 300 ms in which no cockpit request is
answered and no socket event goes out. This extends
[`docs/v1/14-persistence.md#reads-are-timed`](../v1/14-persistence.md#reads-are-timed), whose timing
and tally still hold, and replaces the Windows half of the port lister in
[`docs/v1/23-local-runs.md`](../v1/23-local-runs.md).

## Invariants

- **A memoised read is answered from memory until a write touches a table it read.** → [§](#the-read-memo) · `test/readMemo.test.ts`
- **Any write the memo cannot place, and any other connection's commit, forget everything.** → [§](#what-forgets) · `test/readMemo.test.ts`
- **Nothing read inside a transaction is held.** → [§](#what-forgets) · `test/readMemo.test.ts`
- **A held answer is shared: its rows are frozen and each caller gets its own list.** → [§](#the-read-memo) · `test/readMemo.test.ts`
- **A hot path reads the slice it needs, on an index.** → [§](#narrow-reads) · `test/escalationReads.test.ts`
- **A goal's files are read through indexes, never a scan of every agent.** → [§](#narrow-reads) · `test/priorWorkBriefing.test.ts`
- **On Windows the port lister reads the process table only when a listening pid is new to it, or it is stale.** → [§](#the-port-lister-on-windows) · `test/localRunWatch.test.ts`
- **A held list reads what a fresh read of its table would, and a write re-reads only its own row.** → [§](#held-lists) · `test/heldLists.test.ts`
- **A store method's write goes through `prep`.** → [§](#a-write-around-prep-forgets-everything) · `test/heldLists.test.ts`
- **A blocked-loop fault names the longest timed work in its window, or says none ran long.** → [§](#what-blocked-the-loop) · `test/runtimeHealth.test.ts`
- **A state build named as a blocked loop's culprit names its slowest part beside it.** → [§](#what-blocked-the-loop) · `test/runtimeHealth.test.ts`
- **A desk's newest run is found on an index, never by reading every run's briefing.** → [§](#narrow-reads) · `test/escalationReads.test.ts`

## The read memo

The store reloaded whole tables many times over: `listPlans` alone has more than a dozen callers,
among them every cycle and every `/api/state`, and the pets scan read five tables after every cycle
and every POST. Most of those reads came between two writes to the table, so they returned what the
last one did.

`ReadMemo` (`src/store/readMemo.ts`) generalises the `listTasks` memo of v1 14 to every statement
that goes through `prep`. A `get` or `all` of a read-only statement is keyed on its SQL and its
arguments; a repeat is answered from memory. The tables a statement touches come from SQLite's own
plan: on its first call the memo runs `EXPLAIN` with the same arguments and maps every `OpenRead` and
`OpenWrite` root page to its table through `sqlite_schema`. That is read once per SQL, and it is the
reason the memo needs no parsing of SQL text.

A held answer is shared by every later caller, so its rows are frozen and an `all` returns a fresh
array each time: a caller that sorts its list cannot reorder another's, and one that edits a row
throws rather than corrupting the next reader. The memo holds at most 2,000 answers, oldest dropped
first.

A read is never held when:

- its SQL names the clock or `random()` (`'now'`, `CURRENT_TIME`, `CURRENT_DATE`);
- its statement has been put in another mode (`pluck`, `raw`, `expand`, `iterate`, `bind`): those
  change the shape of the answer for every later caller of the statement;
- its plan opens nothing the memo can place, a table-valued `pragma_…` function for one.

## What forgets

- **A write through `prep`** forgets the tables its plan opens. A `DELETE` with no `WHERE` empties
  its table with `Clear` and opens nothing to write, so a write that opens no table forgets
  everything.
- **A write around `prep`** (a `ctx.db.prepare(...)` site, `db.exec`) forgets everything. The memo
  wraps the connection's `prepare` and `exec` when it is built, which is after the migration pass.
- **Another connection's commit** forgets everything. Before each memoised read the memo reads
  `PRAGMA data_version`, which moves only when another connection has committed: a test writing
  through its own handle, or an operator with the `sqlite3` shell open on the store.
- **A transaction.** Nothing read while a transaction is open is held, so a rollback cannot leave a
  row the database never kept. A write inside the transaction forgets as it runs, as outside one.

A write forgets only once it has run: a statement that throws changed nothing.

## Narrow reads

The memo does not help a read whose table is written between every two reads, and a cold read is
still as slow as its query. So a hot path reads the slice it uses, on an index:

- **The pets scan** reads each answered escalation's id and time (`answeredEscalationTimes`), not
  every escalation's prompt and context. The per-kind count since the last hatch finds each kind's
  last hatch once, in a `WITH`, rather than once per row: the correlated form was quadratic in
  `pet_actions`.
- **A resumed agent** reads its own escalations (`escalationsOfAgent`, on `idx_escalations_agent`).
- **The feature board and standings** read the open escalations (`listOpenEscalations`, on
  `idx_escalations_status`), the only ones they draw.
- **The watch** reads each check's newest reading on each environment (`listLatestWatchReadings`),
  not the whole append-only `watch_readings` history: the window verdicts, the due windows, close-out
  and the cockpit use nothing older. The newest are found by a `GROUP BY` over the primary key's
  index, which covers it, so an older reading's `detail` is never loaded.
- **A goal's decisions** (`listDecisionsForGoal`) are found on `idx_decisions_origin`, an index on
  `json_extract(action, '$.originRef')`. Its parts' decisions are the range strictly between `ref:`
  and `ref;`, the character after `:`, which an index can walk and `LIKE 'ref:%'` could not.
- **A goal's files** (`listGoalFiles`, read on every dispatch's prior-work briefing, inside the
  cycle's plan execution) find the goal's tasks on `idx_tasks_origin` with the same `ref:`–`ref;`
  range, then each task's agents on `idx_agents_task` and their files on `idx_agent_files_agent`.
  It was `LIKE 'ref:%'` with no index on `agents.task_id`, so every dispatch scanned the whole
  `agents` table and probed `tasks` once per agent; on a long-lived database that was seconds of
  blocked loop per dispatch, enough to hold a cycle at "executing the plan" past its watchdog. The
  neighbour read beside it (`listGoalNeighbours`) finds its paths on `idx_agent_files_path`.
- **A desk's newest run** (`lastRun` on `app_error_triage_runs` and `bot_pr_risk_runs`, read on
  every pulse to tell whether anything moved) is found on an index on `created_at`, which the
  `ORDER BY created_at DESC, rowid DESC` walks backwards without a sort. Unindexed, the read scanned
  every run and sorted, and because `created_at` is stored after the `briefing` column, reaching it
  read each briefing's overflow pages: a month of runs crossed the slow-read line. The triage desk's
  daily cap (`autoSubjectsSince`) reads its day on the same index.

## Held lists

The memo answers a repeat only until a write touches the table. Some tables are written every cycle
and read whole by the cycle and by every `/api/state`: an agent's step counter moves with each tool
call, `recordIssueRun` re-stamps every live issue each cycle, `recordWorkGraph` every node it sees.
For those the memo never held, and every read hydrated the whole history again: `tasks`, `agents`,
`proposals`, `escalations`, `human_tasks`, `issue_runs`, `pr_reviews`, `plans`, `plan_parts` and
`work_nodes`. On a store a few months old, on Windows, that crossed the 250 ms slow-read line.

So the module that owns each of those tables keeps a **held list** (`RowList`,
`src/store/rowList.ts`): the table read once, hydrated, in the order its `ORDER BY` gives. Every
statement the module runs that writes one row is followed by `changed(id)`, which re-reads that one
row and moves it to where the order puts it, or takes it out if it is gone. Replaces
[v1 14](../v1/14-persistence.md#tasks)'s `listTasks` memo, which was dropped on every write.

- **The order is total.** Each `ORDER BY` ends on `rowid`, and `before` compares the same keys, so a
  patched list and a fresh read agree even when a fake clock gives every row one instant.
- **A held value is deep-frozen and each caller gets its own array**, as with the memo.
- **Anything it cannot place reloads.** A write inside a transaction drops the list rather than patch
  it, and nothing read inside one is held, so a rollback cannot leave a row behind; a bulk write wraps
  its transaction and patches each row after it commits. Another connection's commit
  (`PRAGMA data_version`) drops it too.
- **Every write to the table is in its module.** A write from elsewhere leaves the list serving rows
  as they were, with nothing red. `test/storeModules.test.ts` holds one owner per table, and
  `test/taskListReads.test.ts` checks every `tasks` writer re-reads its row.

## A write around `prep` forgets everything

A write compiled with `db.prepare` cannot name its tables, so it clears the whole memo
([what forgets](#what-forgets)). Three such writes ran on every cycle (the priority and profile
override touches and the ticket sweep's freeze), each a variable-length `IN` list, so no read was
ever held from one cycle to the next. Each now binds its list as one JSON array, `IN (SELECT value
FROM json_each(?))`, which is constant SQL and goes through `prep`. `json_each` opens no table, so the
memo forgets only the table the write names. The same holds for every store method, rare ones
included; a `db.prepare` write is left only in the boot passes, which run before the memo exists.

## The port lister on Windows

The local run's port lister ran two PowerShell processes on every ten-second tick, and
`Get-NetTCPConnection` regularly outran the command timeout on a busy machine. The listening sockets
now come from `netstat -ano -p TCP` and `-p TCPv6`, which are native and fast; PowerShell is left
reading only the process table, which `owners` needs for command lines. A listening row is told by
its remote end, `*:0`, not by its state column, which Windows translates. A command killed by the
timeout is recorded as having timed out, with the timeout that killed it, rather than as the bare
command line `execFile` reports.

`Win32_Process` itself then outran the timeout instead: WMI is slow on a busy machine, and it ran on
every tick. **The process table is now held** and read again only when `netstat` shows a listening
pid the held table does not know (`tableCovers`), or when it is five minutes old. A new listener is a
new pid, so it is never missed; a command line does not change while its process lives, so a held row
cannot go wrong except through pid reuse, which the age bound limits. When PowerShell does run, it
has thirty seconds; `netstat` keeps eight.

## What blocked the loop

Extends v1's [runtime watch](../v1/18-observability.md#the-runtime-watch), which says the loop was
blocked but not by what. A fault report carries the entry's message and nothing else, with its
numbers withheld, so a report of "blocked" alone gave nobody a place to start.

`TimingLedger` keeps the **longest timed piece of synchronous work** since the window opened, and the
watch drains it when the window closes. Two things are timed: `/api/state` builds (`state build
(whole)` or `state build (sections)`) and the agent runtime's process-tree reap (`process tree reap`
— on Windows a `spawnSync` of `taskkill /T /F`, which waits for the whole tree). A blocked window's
message ends with `; longest timed work <what> <n> ms` when that work took at least
`RUNTIME_THRESHOLDS.namedWorkMs` (250 ms), or `; no timed work ran long` otherwise — which says the
stall was in something untimed, or was not the harness's work at all (a machine waking from sleep
reads as one long stall). The names are fixed strings in the source, so they survive the fault
report's scrub and split the report by cause. Cycle steps are not candidates: a step's time includes
what it awaited, so a slow provider read would be named for a stall it did not cause.

A state build is one long piece of work, so "state build (whole)" alone still left a place to start
nobody could act on. Each build times its parts: `reads`, each of the eight sections by its
`StateSection` name, `supervisor` and `asks`. When a build is the culprit, the message goes on
`, slowest part <name> <n> ms`; part names are fixed strings and survive the scrub. The snapshot's reads are lazy and shared, so a read is charged to the
first part that asks for it: the name says where the time went in this build, which is where to
start, not which section alone is slow.
