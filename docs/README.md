# LubbDubb documentation

`spec/` is the **specification of LubbDubb v2**. Every statement in it describes behaviour the
application is supposed to have, in the present tense. If the code does something other than what a
spec says, one of the two is wrong and the discrepancy must be resolved rather than tolerated —
**unless the spec has marked that behaviour as not yet built**, which is the one honest reason for
the two to differ.

- **Unbuilt behaviour is marked where it is described**, at the top of the document or the section
  that carries it. An unmarked statement is a claim about running code.
- **A path that does not exist yet is written in italics** — _src/thing/notYetWritten.ts_ — where a
  real one is backticked. `test/docsReferences.test.ts` asserts that every backticked repo path
  exists.
- **A marker is removed by the change that makes it true**, in that change and not later.
- **Every spec opens with `## Invariants`** — the few rules a change could break without noticing,
  each linking the section that explains it and the test that fails if it breaks, or saying
  `_no test_`.
- **A spec owns a subsystem, not a change.** A change edits the spec that owns the behaviour; a new
  spec is only for a new subsystem. Present tense only, removals in one _Removed_ list, and each fact
  in one spec that the others link to. → [10](spec/10-development.md#what-a-spec-is)

## The specification

Read in order; each builds on the ones before it.

| Document                                                                         | What it specifies                                                                                                |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| [01 — Overview](spec/01-overview.md)                                             | What v2 changes, the three parts, the fence, what is inherited                                                   |
| [02 — The supervisor](spec/02-supervisor.md)                                     | One saved conversation per goal: its life, events, wakes and budget                                              |
| [03 — Moves](spec/03-moves.md)                                                   | The menu the rules offer, free moves, picks, and the arbiter                                                     |
| [04 — After the merge](spec/04-post-merge.md)                                    | The proof plan, evidence, timers, the maximum watch, the verdict                                                 |
| [05 — Reaching the operator](spec/05-reaching-the-operator.md)                   | A card or a conversation, chosen by the supervisor                                                               |
| [06 — The feed](spec/06-feed.md)                                                 | Every wake and decision streamed; the Orchestrator tab, transcripts                                              |
| [07 — Project knowledge](spec/07-project-knowledge.md)                           | The skills and scripts a project supplies, with or without LubbDubb                                              |
| [08 — The agent runtime](spec/08-runtime.md)                                     | One stream-JSON runtime; the terminal runtime removed                                                            |
| [09 — Configuration](spec/09-configuration.md)                                   | The `supervisor.*` keys, the v2 database                                                                         |
| [10 — Development](spec/10-development.md)                                       | Where a change is specified, and what keeps the documents honest                                                 |
| [11 — Needs you](spec/11-needs-you.md)                                           | The home page: the line of goals, their signals, and the ask in front                                            |
| [12 — The look](spec/12-look.md)                                                 | How the cockpit is drawn: rounded corners, the calm palette, spacing                                             |
| [13 — Store reads](spec/13-store-reads.md)                                       | The read memo, narrow reads on indexes, and the Windows port lister                                              |
| [14 — Priorities](spec/14-priorities.md)                                         | One fleet-wide turn that orders the work waiting for a slot, and why                                             |
| [15 — Shelving](spec/15-shelving.md)                                             | A supervisor frees a slot a worker holds waiting on an unanswered ask                                            |
| [16 — The inbox](spec/16-inbox.md)                                               | Capture now, work later: drops, sorting, Later, and coming back                                                  |
| [17 — Standup](spec/17-standup.md)                                               | The daily update the supervisors and orchestrator write for standup                                              |
| [18 — Releases](spec/18-releases.md)                                             | Every deploy kept, its release name, and work items tagged with it                                               |
| [19 — The fleet supervisor](spec/19-fleet-supervisor.md)                         | One supervisor for news no goal owns: errors on no goal, stalls                                                  |
| [20 — Signals](spec/20-signals.md)                                               | One turn that keeps summaries of the project's slow-moving signals                                               |
| [21 — The roadmap panel](spec/21-roadmap.md)                                     | The roadmap in the cockpit: stages, features, and why each exists                                                |
| [22 — The feature supervisor](spec/22-feature-supervisor.md)                     | One supervisor per feature: its requirements, questions, story changes                                           |
| [23 — The pulse](spec/23-pulse.md)                                               | Per-pass cadence, what each pass did, and the scan countdown's card                                              |
| [24 — The module supervisor](spec/24-module-supervisor.md)                       | One supervisor per module: its conventions, its features' questions                                              |
| [25 — Insights](spec/25-insights.md)                                             | What should you change: vitals, findings, effort, trends, labels, who judges, before and after                   |
| [26 — Source reads](spec/26-source-reads.md)                                     | Queries, scripts and questions the harness runs for supervisors                                                  |
| [27 — Pull request descriptions](spec/27-pull-request-descriptions.md)           | A description belongs to the pull request it describes, so a part's second one starts undescribed                |
| [28 — A fresh cockpit after an upgrade](spec/28-cockpit-freshness.md)            | Cache headers for the bundle and the open tab reloading onto a new build                                         |
| [29 — Reusing a retired table's name](spec/29-retired-table-names.md)            | A guarded drop before a retired table's name is reused; the old `findings` and `lessons` dropped                 |
| [30 — A tenant's name is its name](spec/30-remote-validation.md)                 | A `tenantEnv`'s value is the tenant's name: the lock, the cockpit and the brief all carry it                     |
| [31 — Setup's agent runtime check](spec/31-setup-health.md)                      | Four outcomes for `claude --version` instead of one `null`, resolved the way the launcher does                   |
| [32 — Cancel is scoped by goal](spec/32-remote-validation.md)                    | Cancelling a remote run ends the named goal's own live run, never whichever run holds the tenant                 |
| [33 — The setup skill](spec/33-the-setup-skill.md)                               | `/setup-lubbdubb`, and where the harness points a new operator at it                                             |
| [34 — An author reads as a name](spec/34-author-names.md)                        | Azure authors read as display names, never email addresses; identity still compares `uniqueName`                 |
| [35 — Ejection is removed](spec/35-ejection-removed.md)                          | v1's ejection, its holds, routes, tools, table and config keys, gone                                             |
| [36 — The plan on a pull request](spec/36-the-plan-on-a-pull-request.md)         | A pull request shows the plan it was built from until somebody describes it                                      |
| [37 — The local queue](spec/37-the-local-queue.md)                               | One queue for the one local environment, its supervisor, hard limits and tab                                     |
| [38 — An unanswered story order holds](spec/38-unanswered-story-order.md)        | A story a proposed order would hold waits for the answer: no planning, plan ask or dispatch                      |
| [39 — Text out of the store](spec/39-text-out-of-the-store.md)                   | Transcripts and briefs as files, the connection's pragmas, the decisions window, the task list                   |
| [40 — Tracker fields](spec/40-tracker-fields.md)                                 | The plan, proof, watch and arrival on Azure DevOps fields, in place of comments, when named                      |
| [41 — The four questions, answered](spec/41-answers-on-a-pull-request.md)        | One agent answers the four questions under a described pull request's description, per head commit               |
| [42 — Previews](spec/42-previews.md)                                             | Whether a pull request is worth running locally for screenshots and a video, asked and recorded apart from proof |
| [43 — One review across a goal's pull requests](spec/43-review-across-parts.md)  | The supervisor decides each review point once across its parts before any worker answers                         |
| [44 — Snoozing a goal](spec/44-snooze.md)                                        | Setting a goal aside: no pickup, its asks out of the queue and its wait not counted, dimmed on the line          |
| [45 — A machine's comment under a person's account](spec/45-machine-comments.md) | A marker in the comment or an Azure thread property counts a review thread as a bot's                            |

## What v2 inherits: `v1/`

[`v1/`](v1/README.md) is the complete v1 specification, **frozen**. Everything v2 does not respecify
— the world model, providers, persistence, worktrees, worker agents, the tool channel, asks, the
cockpit, validation, environments — behaves as it says. It is never edited; where it disagrees with
`spec/` or the code, it is wrong.

## Layout

| Path                  | What it holds                                                                                                                           |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `spec/`               | The v2 specification. Numbered by the order the documents build on each other.                                                          |
| `v1/`                 | The v1 specification, frozen. What v2 inherits, and never edited.                                                                       |
| `trying-v2.md`        | How to run the v2 branch beside a v1 install, and what to look at first.                                                                |
| `mission.md`          | Why the harness exists: the right work, done right; what the overseer validates; where autonomy is heading.                             |
| `roadmap.md`          | Where the harness has been and where it is going, stage by stage against the mission.                                                   |
| `finish-list.md`      | The work already started, in the order it is finished, and what "done" means. One item at a time.                                       |
| `ideas.md`            | The parking lot: ideas written down so nothing starts until the finish list is empty.                                                   |
| `workflow.md`         | The end-to-end workflow the harness is built to run, and where a different one slots in.                                                |
| `operating.md`        | The operator's guide: what changes about the job, and the five decisions that stay yours.                                               |
| `operating.html`      | The same guide as a page to skim — open it in a browser. Kept in step with `operating.md`.                                              |
| `feature-timeline.md` | What landed when, from the walking skeleton onwards — features, not commits.                                                            |
| `prompt-templates/`   | Ready-to-copy samples of the rule dispatcher's built-in prompt bodies, one file per prompt id.                                          |
| `project-skills/`     | The starting set of skills and scripts a team copies into its product repository ([07](spec/07-project-knowledge.md#the-starting-set)). |
| `plans/`              | Build plans for specs still marked unbuilt, while one is open. Each is deleted by the change that finishes it.                          |
| `proposals/`          | Design proposals under discussion: the options weighed before a spec is written or changed.                                             |

`spec/` holds the specification and nothing else. A **design proposal** — the options weighed before
a feature is built or changed, and the one recommended — lives under `proposals/` **while it is being
discussed**. It is not a description of the application and must not be read as one: the moment the
work it argues for lands, the reasoning that is still load-bearing moves into the spec document that
owns the behaviour and the proposal is **deleted by that change**, for the reason build plans are —
two documents describing the application, and a reader cannot tell by looking which is true. A
proposal that is declined is deleted too; the rest is in the git history. Two of them are
follow-ups to the validation page an operator answers once ([36](v1/36-remote-validation.md#the-ok)):
[`proposals/watch-length.md`](proposals/watch-length.md) and
[`proposals/owed-telemetry.md`](proposals/owed-telemetry.md). A third,
[`proposals/video-proof.md`](proposals/video-proof.md), records several goals in one hosted run. A fourth,
[`proposals/bosses.md`](proposals/bosses.md), holds what is still open about the feature and module
supervisors. A fifth, [`proposals/spec-shape.md`](proposals/spec-shape.md), says what a spec is and
how it is kept true: slugs, an ownership map, and the checks that hold it.

A **build plan** — the staged order a spec still marked unbuilt gets built in — lives under `plans/`
while it is being worked and is **deleted by the change that finishes the last stage**, for the same
reason: once the code has landed it is a second document describing the application, and a reader
cannot tell by looking which of the two is true. None is open.

## `CLAUDE.md` and `spec/` — the division of labour

The two are split by **when they are read**, and that is the whole rule.

[`CLAUDE.md`](../CLAUDE.md) is loaded into **every agent's context on every dispatch**. Its length is
therefore a recurring, fleet-wide cost and its accuracy is a correctness concern rather than a
tidiness one: a stale line there is a false instruction handed to every agent before it reads any
code. So it holds one genre only — the things that, not knowing them, get something broken
**silently**: a failure `npm run check` does not catch, that is not obvious at the call site, and
that no test surfaces. `StreamJsonSession.kill()` setting status before signalling qualifies; the argument
for why proposals are a table rather than columns on `escalations` does not. An edge that belongs to
one directory lives in a `CLAUDE.md` beside that code (`src/agents/CLAUDE.md` holds that one), which
Claude Code loads only when an agent works there; the root keeps the edges that can be tripped from
anywhere and lists every directory note.

`spec/` is read **on demand**, by whoever is changing that subsystem. It carries the full
description _and_ the reasoning behind it — which is what stops a later change re-litigating a
settled decision badly, and is exactly why it must not be deleted for being long. A sharp edge that
survives in `CLAUDE.md` links to the document that argues it.

Neither file is a place to record what the other owns. A passage that starts as an operating note
and grows an argument belongs in a spec, with a one-line pointer left behind. `CLAUDE.md`'s length
is asserted rather than intended (`test/docsReferences.test.ts`), because it grew to 2,222 lines
once by nobody noticing.

## Keeping these documents honest

Prose about code cannot be typechecked, and its failure mode is confident wrongness — nobody
notices, so it is acted on. `test/docsReferences.test.ts` closes the one class that is both common
and mechanically decidable: a backticked repo-relative path that no longer names anything. What is
deliberately left unchecked, and why, is in
[19 — Development](v1/19-development.md#what-holds-the-documentation-honest).

## The v1 documents

| #                                  | Document                   | Covers                                                                                                                                                                          |
| ---------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [01](v1/01-overview.md)            | System overview            | What the harness is, its components, the pulse, the seams, the standing invariants                                                                                              |
| [02](v1/02-configuration.md)       | Configuration              | Every config key, its default, precedence, env overrides, path resolution                                                                                                       |
| [03](v1/03-world-model.md)         | World model                | Domain types, the world snapshot, the ref vocabulary, world diffing, closed PRs                                                                                                 |
| [04](v1/04-harness-cycle.md)       | The harness cycle          | Heartbeat, pulse ordering, coalescing, the world baseline, headroom, exclusion                                                                                                  |
| [05](v1/05-dispatcher.md)          | Dispatch                   | The dispatcher seam, the rule book, ranking, the Up next queue, cooldowns, actions                                                                                              |
| [06](v1/06-issue-pickup.md)        | Issue pickup and labels    | The watch tag, priority, workflow states, the per-issue pickup verdict                                                                                                          |
| [07](v1/07-pull-requests.md)       | Pull requests              | Health predicates, conflicts, stacks, inherited CI, the merge gate                                                                                                              |
| [08](v1/08-planning.md)            | The planning funnel        | Plans, parts, the plan document, reconciliation, replan                                                                                                                         |
| [09](v1/09-execution.md)           | Action execution           | The executor's gates, outbound authority, task materialisation, worktrees, git                                                                                                  |
| [10](v1/10-agent-runtimes.md)      | Agent runtimes             | Sessions, sentinels, PTY and stream runtimes, transcripts, resume, usage                                                                                                        |
| [11](v1/11-mcp-tools.md)           | The MCP tool channel       | The tools, identity, transport, launch flags, degradation, the operator's Claude Code plugin                                                                                    |
| [12](v1/12-artifacts-and-files.md) | Artifacts, files, overlaps | Flag sentinel, the file-events hook, artifact serving, file-overlap detection                                                                                                   |
| [13](v1/13-jobs-and-tickets.md)    | Jobs, tickets, human tasks | The operator job queue, schedules, filing a tracker item, and work only a person does                                                                                           |
| [14](v1/14-persistence.md)         | Persistence                | The SQLite schema, migrations, the Store API surface, durability rules                                                                                                          |
| [15](v1/15-integrations.md)        | Integrations               | The connector/sink seams, and the fake, GitHub and Azure DevOps providers                                                                                                       |
| [16](v1/16-http-api.md)            | HTTP and WebSocket API     | Every route, the state snapshot, the event stream                                                                                                                               |
| [17](v1/17-cockpit.md)             | The cockpit                | The console: the queue rail, goal pages, the overview, the backlog, live updates                                                                                                |
| [18](v1/18-observability.md)       | Observability              | The error log, decision log, activity feed, usage accounting, debug logging                                                                                                     |
| [19](v1/19-development.md)         | Development and quality    | The `check` gate, test seams, the smoke run, build outputs                                                                                                                      |
| [20](v1/20-validation.md)          | Validation                 | Test plans written after delivery, the plan's intent hint, resources, the verdict, and the close-out flag                                                                       |
| [21](v1/21-self-update.md)         | Self-update                | The harness's own build: the watch, the drain, the handoff, the supervisor                                                                                                      |
| [22](v1/22-pets.md)                | Pets                       | The vivarium: the eggs an operator's actions drop, hatching, beats, growth, the corner                                                                                          |
| [23](v1/23-local-runs.md)          | Local runs                 | The machine's one dev environment: which goal is in it, the process, the panel                                                                                                  |
| [24](v1/24-environments.md)        | Environments               | Where landed work has got to: merge attribution, the probe, the three verdicts, the lens                                                                                        |
| [25](v1/25-supply.md)              | Supply and the runway      | Whether there is work left for the fleet, and whether the reason there is not is you                                                                                            |
| [26](v1/26-setup.md)               | Configuration health       | The checks that catch a silently-misconfigured harness, the fixes they carry, and the sheet that points it at a project                                                         |
| [28](v1/28-cross-fleet-pool.md)    | The cross-fleet pool       | One namespace per fleet, and the shared digest of what each one spent                                                                                                           |
| [29](v1/29-post-deploy-watch.md)   | The post-deploy watch      | Whether shipped work behaves: the hint, the checks, sources, the window, the verdicts and the outcome                                                                           |
| [32](v1/32-local-validation.md)    | Local validation           | The fleet driving that environment: the plan, the browser, the reading, and the fix it schedules                                                                                |
| [33](v1/33-story-sequencing.md)    | Story sequencing           | The order the stories under a Feature are worked in, where it comes from, and the hold it puts on a story; a proposed order now holds ([38](spec/38-unanswered-story-order.md)) |
| [34](v1/34-usage-metrics.md)       | Usage metrics              | What the harness asks of a person and what they do about it: the ledger, surface reach, the digest section                                                                      |
| [35](v1/35-ejection.md)            | Ejection                   | Removed in v2 ([35](spec/35-ejection-removed.md))                                                                                                                               |
| [36](v1/36-remote-validation.md)   | Remote validation          | The sheet a goal's arrival assembles: its three row kinds, the gate, the runner contract, and what a `spec` reading is                                                          |
| [37](v1/37-bot-prs.md)             | Bot pull requests          | The separate read of a dependency bot's pull requests, how an update's size is read, and the tab that draws them                                                                |
| [38](v1/38-bug-investigation.md)   | Bug investigation          | The investigate label, the read-only investigator, the hold on the planner, and the three ways its findings are resolved                                                        |
| [39](v1/39-app-errors.md)          | App errors                 | The errors nobody declared: the `errors` command, its contract, states, the key, linking, the tracker lock, the Errors tab — partly built                                       |
| [40](v1/40-discussions.md)         | Discussions                | Notes, ideas, decisions and open questions per story and feature, kept as Markdown in the operator's folder, talked through in Claude — partly built                            |
| [41](v1/41-repo-lessons.md)        | Repo lessons               | A miss the fleet keeps repeating, drafted as a fix on the worked-on repository and ruled on as a pull request: the grouping, the draft, the ruling, the pool section            |
| [42](v1/42-extensions.md)          | Extensions                 | A project's own code loaded at boot to answer named slots: the file, loading and its refusals, calling a slot, adding one                                                       |
| [43](v1/43-handled-for-you.md)     | Handled for you            | The small asks the harness answers itself, the fixed list of them, the record, the undo, and the page the rail opens — partly built                                             |
| [44](v1/44-needs-you.md)           | Needs you                  | The new tab: the asks and the pull requests waiting on the operator, and the listen loop that hands one to a Claude chat                                                        |
| [45](v1/45-ado-overlay.md)         | The Azure DevOps overlay   | Experiment: a bookmarklet that badges the Azure DevOps pull request list with the agents on each, through a hidden bridge page                                                  |

## Conventions used throughout

- **Present tense, indicative mood.** "The dispatcher ranks candidates", not "should rank". This
  holds for unbuilt behaviour too — the marker says it is unbuilt, so the prose does not have to
  hedge, and a section written in "will" has to be rewritten to become true rather than unmarked.
- **Defaults are stated explicitly** wherever a behaviour is configurable.
- **Identifiers are exact.** File paths, config keys, table names, rule ids, tool names and event
  names are written as they appear in the code — backticked once they exist, italic until then.
- **"Pure"** means a function with no I/O, no clock and no store access — testable in isolation.
- **A "seam"** is an interface with more than one implementation, at least one of which is a test
  fake.
