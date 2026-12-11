---
summary: 'The database: reads kept off the loop, transcripts and briefs as files, the connection, retention, and retiring a table'
area: core
owns:
  - src/store/{readMemo,rowList,textFiles,migrate}.ts
  - src/retention/**
---

# The store

How the store stays small and fast enough to answer on the event loop, and how a table leaves it.
better-sqlite3 answers on the main thread, so a read that takes 300 ms is 300 ms in which no cockpit
request is answered and no socket event goes out. This extends
[`docs/v1/14-persistence.md#reads-are-timed`](../v1/14-persistence.md#reads-are-timed), whose timing
and tally still hold. Transcripts and briefs are text written once and read whole by one id, never
searched or joined, so they live in files beside the database; this replaces the `agent_transcripts`
and `task_prompts` rows of v1's [module table](../v1/14-persistence.md#shape) and the transcript and
prompt parts of its [history retention](../v1/14-persistence.md#history-retention).

## Invariants

- **A memoised read is answered from memory until a write touches a table it read.** → [§](#the-read-memo) · `test/readMemo.test.ts`
- **Any write the memo cannot place, and any other connection's commit, forget everything.** → [§](#what-forgets) · `test/readMemo.test.ts`
- **Nothing read inside a transaction is held.** → [§](#what-forgets) · `test/readMemo.test.ts`
- **A held answer is shared: its rows are frozen and each caller gets its own list.** → [§](#the-read-memo) · `test/readMemo.test.ts`
- **A hot path reads the slice it needs, on an index.** → [§](#narrow-reads) · `test/escalationReads.test.ts`
- **A goal's files are read through indexes, never a scan of every agent.** → [§](#narrow-reads) · `test/priorWorkBriefing.test.ts`
- **A held list reads what a fresh read of its table would, and a write re-reads only its own row.** → [§](#held-lists) · `test/heldLists.test.ts`
- **A task's brief is kept apart from its row, so the task list never reads a brief.** → [§](#a-tasks-brief-is-not-in-its-row) · `test/taskListReads.test.ts`
- **Every goal's environment reach is read off one pass over the graph, landings and readings, never one pass per goal.** → [§](#a-cold-read-is-not-the-only-slow-part) · `test/environments.test.ts`
- **A read that answers for every goal, part or branch builds its indexes once per call, never once per item.** → [§](#one-pass-per-build-not-one-per-goal) · `test/issuePickup.test.ts`
- **A store method's write goes through `prep`.** → [§](#a-write-around-prep-forgets-everything) · `test/heldLists.test.ts`
- **A blocked-loop fault names the longest timed work in its window, or says none ran long.** → [§](#what-blocked-the-loop) · `test/runtimeHealth.test.ts`
- **A state build named as a blocked loop's culprit names its slowest part beside it.** → [§](#what-blocked-the-loop) · `test/runtimeHealth.test.ts`
- **A desk's newest run is found on an index, never by reading every run's briefing.** → [§](#narrow-reads) · `test/escalationReads.test.ts`
- **An agent's transcript and a task's brief are each one gzip file under `<dbPath>-files/`, never a row.** → [§](#the-files) · `test/historyRetention.test.ts`
- **An older database has its transcripts and briefs written to files and both tables dropped on the next boot, and a boot interrupted part-way writes the same files again.** → [§](#moving-an-older-database) · `test/historyRetention.test.ts`
- **A database whose `auto_vacuum` is not incremental is vacuumed once at boot, so the retention sweep can hand freed pages back.** → [§](#the-connection) · `test/historyRetention.test.ts`
- **The decision log has its own retention window, `decisionRetentionDays`, 30 days by default.** → [§](#retention) · `test/historyRetention.test.ts`
- **Retention removes a retired agent's transcript file whole, and the brief file of every finished task past the window or with no task row.** → [§](#retention) · `test/historyRetention.test.ts`
- **The task list is read on `idx_tasks_created`, newest first with no sort, and loaded once before the runtime watch starts.** → [§](#the-task-list) · _no test_
- **A retired table's name is reused only behind a guarded drop**, which removes the old table before the schema pass when it has the old shape and leaves the new one alone. → [§](#the-guarded-drop) · `test/retiredTableDrop.test.ts`
- **A table a build stops creating goes on a drop list in the same change; no retired table is left in an upgraded database.** → [§](#what-is-still-in-the-field) · `test/retiredTableDrop.test.ts`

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

## A task's brief is not in its row

A held list still reads its whole table once per process, and on a store a few months old that read
was the slow one: a deployment with 8,761 tasks logged it at 0.5–1.9 s, each time within about a
minute of a restart. The time was not the rows the list wants. `prompt` was the fourth column, and
a brief runs to kilobytes, so every row with one spilled onto overflow pages; reaching the columns
stored after it read each brief whole. Most of the table was briefs (64 MB of a 70 MB table), and
after a restart none of those pages were cached. An index covering the list's columns did not help:
it copied the overflow along with the summaries.

So a task's brief lives apart from its row, and `tasks` holds only what the list reads: it is a
file per task ([the files](#the-files)).
`getTask` and the other reads that hand out a whole `Task` read it back, `''` where there is none,
and only a non-empty brief is written. Compacting a finished task's brief
([retention](#retention)) removes its file rather than blanking a column, so the
task's own row is never written and the held list is not touched. At that deployment's shape the
scan reads a tenth of the pages, about 30 ms warm against 90.

A store from before this is rebuilt once at boot (`TASK_REBUILDS`, keyed on `tasks.prompt`). Every
row is copied with its `rowid`, which the list's order ends on, every column the old table had is
carried and any it lacked is null, and each non-empty brief has already been written to its file by
then ([moving an older database](#moving-an-older-database)). At 8,761 tasks
this takes about a second, once, before the server listens. Because the new table declares every
column, `tasks` has no `ColumnMigrations` entry; a column added later needs one again.

## A cold read is not the only slow part

The same deployment's state builds took 4–12 s with the server up for twenty minutes, so a warm
store, with nothing left for the memo to save. A CPU profile of one build against a copy of its
store (2,850 work nodes, 224 landings) put most of the goals part in `allGoalReach`. For each goal,
and every issue in the work graph is one, it called `unattributedMerges`. That rebuilt the PR→goal
index over the whole graph and walked every node, so the work grew with goals × nodes. It also
re-filtered the readings into a per-environment map for each goal, and re-scanned every landing,
plan and part.

`allGoalReach` now builds each of those once per call: unattributed merges counted per goal in one
walk (`unattributedMergesByGoal`), each environment's readings keyed by commit, and the landings
and owed parts grouped by goal. Each goal's answer is what it was. `unattributedMerges` and
`goalReach` are still there for a single goal, answered from the same code. At that shape it went
from about 250 ms to 2 ms a call. It runs on every state build, every `GET /api/features`, the
goal-record read, and every environment desk pulse.

## One pass per build, not one per goal

The fix above was one case of a pattern, and the blocked-loop faults kept naming the state build
after it, with its slowest part now `plans` (3 s) or `goals` (6.6 s). A benchmark seeding a store
at scale (`issues × parts × tasks`) and profiling `buildStateSnapshot` found four more readers that
did the whole-table work once per item:

- **`planScopeDrift`** grouped every task and every written file, once per plan. It now takes the
  tasks and files and returns a reader for one plan, so the grouping is done once (`plans` part).
- **`environmentGateHold`** re-read every arrival into the opened-goal sets, once per delivered goal.
  `environmentGateHolds` reads them once and answers each goal; `stuckGoals` uses it, and groups
  landings by goal and readings by environment once as well.
- **`localRunRefFacts`** filtered every task by branch, for each option of each issue. It now takes
  the tasks already grouped by branch (`tasksByBranch`), grouped once per build (`harness` part).
- **`issuePickupStatus`** scanned the tasks (three times), plans, all plan parts, runs, deliveries
  and appraisals for each issue, and it runs per issue twice in a build: the goals' enrichment and
  the runway. It now looks each up in an index built once per list. The index is held against the
  list itself (a `WeakMap`), so every caller that reuses one context — the snapshot, the runway, the
  dispatcher — gets it without changing what it passes; a list whose length has changed is
  re-indexed. Each lookup keeps the old answer: the _first_ row that matched.

Every answer is unchanged. At 400 issues × 6 parts × 2 tasks (4,800 tasks) a whole build went from
about 300 ms to 80 ms; at 1,200 issues (14,400 tasks), from about 1,100 ms to 200 ms. The rule for
a new reader is the same as for `allGoalReach`: if it answers for each of many goals, it is handed
the whole lists once and indexes them, rather than being called once per goal with the whole lists.

## A write around `prep` forgets everything

A write compiled with `db.prepare` cannot name its tables, so it clears the whole memo
([what forgets](#what-forgets)). Three such writes ran on every cycle (the priority and profile
override touches and the ticket sweep's freeze), each a variable-length `IN` list, so no read was
ever held from one cycle to the next. Each now binds its list as one JSON array, `IN (SELECT value
FROM json_each(?))`, which is constant SQL and goes through `prep`. `json_each` opens no table, so the
memo forgets only the table the write names. The same holds for every store method, rare ones
included; a `db.prepare` write is left only in the boot passes, which run before the memo exists.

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

## The files

`src/store/textFiles.ts` keeps one gzip file per id in a folder named after the database:
`.lubbdubb/lubbdubb-v2.sqlite-files/transcripts/` and `…/task-prompts/`, beside the `-wal` and `-shm`
files. A back-up of the store copies that folder with the database. An id that is not a plain file
name (letters, digits, `_`, `-`) is written base64url-encoded behind a `~`, so no id can name a path
outside the folder.

A transcript is appended to, and each flush of the buffer (still 16 KB) adds a gzip member to the end
of the file. A file of several members is one valid gzip stream, so a read is one `gunzip`. A brief is
written whole, to a temporary name and then renamed, before its task's row: a crash in between leaves
a file with no row, which retention removes, never a row whose brief is missing. The task store holds
the last 256 briefs it read in memory, since a brief never changes once written.

A `:memory:` store, as tests build, keeps the same text in memory.

## Moving an older database

`moveTextOutOfTables` runs first in the migration pass. It writes each agent's chunks, joined in `seq`
order, as one file; each `task_prompts` row, and each non-empty brief in v1's `tasks.prompt` column,
as one file; and then drops `agent_transcripts` and `task_prompts`. Every file is written whole, so a
boot that stops before the drop writes the same files again on the next one. v1's `tasks` rebuild
(which drops the `prompt` column) no longer copies briefs anywhere, since they are in files by then.
The move is the drop [retiring a table](#retiring-a-table) asks for: neither name is in a drop list, because
the move must read the rows first.

## The connection

`openDatabase` sets, on every connection:

| Pragma        | Value         | Why                                                                                   |
| ------------- | ------------- | ------------------------------------------------------------------------------------- |
| `cache_size`  | 64 MiB        | The default, 2 MiB, held almost none of a store this size, so warm reads went to disk |
| `mmap_size`   | 256 MiB       | Reads come from the OS page cache without a copy                                      |
| `synchronous` | `NORMAL`      | Safe with WAL: a power cut can lose the last commits, never corrupt the file          |
| `temp_store`  | `MEMORY`      | A sort or temporary index stays off the disk                                          |
| `auto_vacuum` | `INCREMENTAL` | As before                                                                             |

`auto_vacuum = INCREMENTAL` only takes effect on a new file or after a `VACUUM`, so a store created
before it was set had it off, and `reclaimFreePages` did nothing: the measured store carried 76 MB of
free pages. After the migration pass, a file store whose `auto_vacuum` is not incremental runs one
`VACUUM`. That rewrites the file once (a few seconds on a large store, and it needs free disk about
the size of the database) and is never needed again.

## Retention

The history sweep ([v1 14](../v1/14-persistence.md#history-retention)) still runs once a day off
`historyRetentionDays`, with these differences:

- **Transcripts.** Each retired agent past the window has its file removed whole. The sweep's tally
  counts files, `transcripts`, not chunks.
- **Briefs.** The sweep lists the brief files and removes each one whose task is finished and was last
  touched before the window, or has no task row at all, keeping any task an open escalation or a
  recovery still holds.
- **Decisions.** The decision log grows by about two thousand rows a day, far faster than anything
  else, so it is pruned on `decisionRetentionDays` (30 by default; 0 keeps every decision) rather than
  `historyRetentionDays`. The sweep only runs while `historyRetentionDays` is above 0.

Removing a file frees no pages, so the incremental vacuum still follows only the row deletes.

## The task list

The held task list ([held lists](#held-lists)) reads every task newest first. It scanned
the table and sorted it; `idx_tasks_created` (`created_at DESC`, and the rowid tie-break comes with
it) gives the rows in order. Every logged slow read of it came shortly after a restart, when the list
is first loaded, so `main.ts` loads it once before the runtime watch starts: the cost is paid at boot,
not inside the first cycle or cockpit request.

## Retiring a table

A table whose `CREATE TABLE IF NOT EXISTS` is deleted stays in every database from before the
deletion, so it is dropped on boot and its name is never reused without a guard
([v1 14](../v1/14-persistence.md#retiring-a-table), whose last two paragraphs this replaces; the rest
of that section holds). A reused name without the drop stops the store from opening: on an older
database the schema pass skips the new table, because one by that name exists, and an index over a
column only the new table has then fails.

### The guarded drop

A plain `dropRetiredTables` entry cannot serve a reused name: it runs on every boot, so it would drop
the new table each time. `dropRetiredShapes` (`src/store/migrate.ts`) drops a table only when its
columns match the old shape, so the new table is left alone. It runs in `migrate` (`src/store/store.ts`)
before the schema pass, so the schema pass creates the new table on the same boot.

`CLAIM_FOLD_RETIRED_SHAPES` drops the old `findings` (it has `agent_id` and no `subject`), and
`CLAIM_FOLD_RETIRED_TABLES` drops `lessons`, whose name nothing reuses. Both were copied into
`knowledge_facts` by the claim fold before they were retired, and nothing has read them since, so their
rows are derived.

### What is still in the field

Nothing. Every table a build stopped creating is now on a drop list. `UNDROPPED_RETIRED_TABLES`
(`src/store/store.ts`) drops the ones that were retired with no drop:

- `connector_events` and `pr_review_intake`, which nothing has read since they were retired.
- The knowledge tables (`knowledge_facts`, `knowledge_asks`, `knowledge_contradictions`,
  `knowledge_corroborations`, `knowledge_graduations`, `knowledge_similarities`). v1 kept these because
  they held facts an operator vouched for. The operator asked for them to go: nothing has read them
  since the claim store was retired, and a table left behind is a name a later table can collide with.
