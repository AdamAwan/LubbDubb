---
summary: 'Finding a ticket, a pull request or a phrase across everything the harness has recorded: what is searched, matching, the route and the box'
area: cockpit
owns:
  - src/search/**
  - src/wire/search.ts
  - src/server/routes/search.ts
  - web/src/apiSearch.ts
  - web/src/view/search.ts
  - web/src/components/SearchModal.tsx
---

# Search

One box finds a pull request by its number, a ticket by its number, or any words, across what the
harness has recorded. It answers "where did we deal with this": the goal, with the plan, the asks, the
decisions and the evidence under it.

## Invariants

- **Search reads the store and nothing else; it never asks the tracker.** A result costs no API call and the box works with the provider down, at the price of [what was never recorded](#what-is-not-searched). → [§](#what-is-searched) · _no test_
- **Search reads through each domain module's own list, never by SQL of its own**, because a table is named by exactly one module. → [§](#what-is-searched) · `test/storeModules.test.ts`
- **A record is placed on its goal through the job it stands in for and the pull request it was raised on**, or a CI fix on a goal's pull request is a result with no goal. → [§](#grouping) · `test/search.test.ts`
- **A number is matched whole.** `#413` is never found in `#4130` or `1.413s`. → [§](#a-number) · `test/search.test.ts`
- **What was cut is said.** A group that shows only its first matches, and an answer that shows only its first groups, each give the count left out. → [§](#grouping) · `test/search.test.ts`
- **A result that leads nowhere is not drawn as a button.** → [§](#where-a-result-leads) · `test/search.test.ts`

## What is searched

`readSearchInputs` (`src/search/records.ts`) reads the lists and `searchRecords` turns each row into one
`SearchRecord`: a kind, a title, the texts that can match, and where it belongs.

| Kind            | Read from                                                                                                                                                               |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ticket`        | the ticket mirror, open and closed: title, labels, parent. The description is added for an issue in the current world and for one the harness has [run](store.md)       |
| `pr`            | open pull requests and the [closed archive](store.md#the-closed-pull-request-archive): title, description, branch, author, labels and review threads as last read       |
| `plan`          | plans and their parts                                                                                                                                                   |
| `ask`           | escalations, human tasks, and the questions goals put to Feature and module supervisors, each with its answer. A question that became an escalation is listed only once |
| `decision`      | supervisors' picks with their reasons, and decisions on the review across a goal's parts                                                                                |
| `investigation` | bug investigations                                                                                                                                                      |
| `verdict`       | conclusions, deliveries, shortfalls and appraisals                                                                                                                      |
| `review`        | the fleet's pull request reviews                                                                                                                                        |
| `evidence`      | proof-plan evidence, validation checks with their results, and each goal's latest local validation                                                                      |
| `retro`, `note` | retrospectives, and notepad entries                                                                                                                                     |
| `job`, `run`    | jobs with their prompts, and dispatched tasks                                                                                                                           |

The records are rebuilt for every search rather than indexed. The store memoises
its rows, so the cost is parsing the closed pull request archive and the world, then one pass over the
text. An index would be a second copy of every table to keep in step.

### What is not searched

- **A closed ticket's description**, where the harness never worked it: the mirror does not keep bodies.
- **Tracker comments on a ticket**, which are not stored.
- **Agent transcripts and task prompts**, which are files beside the database, large and mostly tool output.
- **Evidence captures**, standups, the supervisor feed and the rule pipeline's decision log.
- **Application errors**, which have [a search of their own](app-errors.md#in-the-cockpit).

## Matching

`runSearch` (`src/search/search.ts`) is pure. It reads the query as a number or as words.

### A number

`413`, `#413`, `!413`, `PR 413`, `ticket 413` and `AB#413` are numbers. `PR` and `!` mean a pull request,
`ticket`, `issue`, `story`, `bug`, `feature` and `AB` mean a ticket, and a bare or `#` number means
either: on Azure DevOps a ticket and a pull request can share one, and both come back.

The thing the number names is first, then **every record on its goal**, whether or not it mentions the
number. After those come other goals' records that mention it. A bare number matches wherever it stands
alone; a named one only where the text names it too (`#413`, `PR 413`, `/pull/413`), so looking for a
pull request does not turn up every HTTP 413.

### Words

Every word must be in one record, in its title or its text, in any case and any order. The whole phrase
in a title ranks first, then every word in a title, the phrase in the text, and the words apart. Nothing
in a query is a pattern: `100%` and `(a*b)` are text.

### Grouping

Results are grouped by goal. A record's origin is read through
[the job it stands in for](cockpit.md#a-job-origin-stands-in-for-other-work), and a pull request's goal is
the plan part that opened it, else its root in the work graph, the issue or run linking it, or an
`issue/<n>/…` branch (`prGoalsFromAll`, `src/graph/prGoals.ts`). A pull request no goal owns is its own group, and records tied to neither share one
last group.

Groups are ordered by their best match, then by the newest. A group shows its first 6 matches, or 40
where the number names it, and an answer its first 25 groups; `more` on each carries the rest.

A match carries a **snippet**: the line that matched, cut around the match, or the record's first line
where it was found by its goal.

## The route

`GET /api/search?q=` answers `SearchPayload`. `q` is trimmed and is 1 to 200 characters; anything else is
a 400. It is rate limited, at 240 a minute. `refUrls` carries the tracker's address for every goal and
pull request in the answer, since most of them are closed and not in the cockpit's snapshot.

## The box

The top bar's **Search**, or **Ctrl+K** (Cmd+K) anywhere, opens `SearchModal`. It is a modal because it is
something to do: type, pick, gone. It searches a quarter-second after typing stops. Down and Up move
through the results and Enter opens the one in focus, or the first from the field. It opens over
an open drawer, which keeps a reply being written there; opening a result shuts both.

**The text is on `Place`, as `find`**, so Back from a result returns to the results, and a search can be
linked to. Going anywhere shuts the box (`leavesSearch`), and retyping replaces the history entry rather
than adding one (`retypesSearch`), so Back leaves the search in one step.

### Where a result leads

`searchDoor` (`web/src/view/search.ts`) picks the first that holds:

1. The record's own surface: an ask still in the queue, an agent still in the snapshot, the
   retrospective, or the notepad.
2. The page of the pull request or goal it is about, on the Plan, Validate or Supervisor tab where the
   kind has one.
3. That pull request or ticket on the tracker, where the cockpit no longer draws it.

With none of these the row is plain text.
