---
summary: "Transcripts and briefs as files, the connection's pragmas, the decisions window, the task list"
owns:
  - src/store/textFiles.ts
  - src/retention/**
---

# 39 — Text out of the store

How the store keeps its database small enough to read quickly. A measured store was 477 MB, and
three tables held 340 MB of it: agent transcripts, the decision log and task briefs. Transcripts and
briefs are text written once and read whole by one id, never searched or joined, so they now live in
files beside the database. The decision log is searched, so it stays, with a shorter window of its
own. This replaces the `agent_transcripts` and `task_prompts` rows of v1's
[module table](../v1/14-persistence.md#shape), the transcript and prompt parts of its
[history retention](../v1/14-persistence.md#history-retention), and the brief half of
[13 — A task's brief is not in its row](13-store-reads.md#a-tasks-brief-is-not-in-its-row).

## Invariants

- **An agent's transcript and a task's brief are each one gzip file under `<dbPath>-files/`, never a row.** → [§](#the-files) · `test/historyRetention.test.ts`
- **An older database has its transcripts and briefs written to files and both tables dropped on the next boot, and a boot interrupted part-way writes the same files again.** → [§](#moving-an-older-database) · `test/historyRetention.test.ts`
- **A database whose `auto_vacuum` is not incremental is vacuumed once at boot, so the retention sweep can hand freed pages back.** → [§](#the-connection) · `test/historyRetention.test.ts`
- **The decision log has its own retention window, `decisionRetentionDays`, 30 days by default.** → [§](#retention) · `test/historyRetention.test.ts`
- **Retention removes a retired agent's transcript file whole, and the brief file of every finished task past the window or with no task row.** → [§](#retention) · `test/historyRetention.test.ts`
- **The task list is read on `idx_tasks_created`, newest first with no sort, and loaded once before the runtime watch starts.** → [§](#the-task-list) · _no test_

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
The move is the drop [29](29-retired-table-names.md) asks for: neither name is in a drop list, because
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

The held task list ([13](13-store-reads.md#held-lists)) reads every task newest first. It scanned
the table and sorted it; `idx_tasks_created` (`created_at DESC`, and the rowid tie-break comes with
it) gives the rows in order. Every logged slow read of it came shortly after a restart, when the list
is first loaded, so `main.ts` loads it once before the runtime watch starts: the cost is paid at boot,
not inside the first cycle or cockpit request.
