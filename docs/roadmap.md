# Roadmap

Where LubbDubb has been and where it is going, measured against the [mission](mission.md). Each stage
moves one step along the same line: from working through a list someone else wrote, towards
deciding what belongs on it.

| Stage                                                  | The harness…                                         | Status      |
| ------------------------------------------------------ | ---------------------------------------------------- | ----------- |
| [1 — Work through the list](#1--work-through-the-list) | delivers agreed work, gated by a person at each step | Done        |
| [2 — Decide how](#2--decide-how)                       | decides how each goal is delivered and proven        | Started     |
| [3 — Suggest what](#3--suggest-what)                   | reads the company and suggests what should change    | Started     |
| [4 — Owners at every level](#4--owners-at-every-level) | owns features and modules, not only goals            | Started     |
| [5 — Close the gaps](#5--close-the-gaps)               | learns from every correction what it was missing     | Started     |
| [6 — Earn autonomy](#6--earn-autonomy)                 | acts without sign-off where it has proven it can     | Not started |

[`feature-timeline.md`](feature-timeline.md) has the detail of what landed when. The cockpit draws this roadmap
under **Roadmap** in the bar's menu ([21](spec/21-roadmap.md)); a change here is made there too.

## 1 — Work through the list

**Done** (v1, July–November 2026). The overseer writes the tickets; the harness delivers them.

- **The pulse.** A heartbeat that snapshots the tracker, pull requests and CI, decides, dispatches
  and records why — an idle cycle as explainable as a busy one.
- **Two trackers.** GitHub and Azure DevOps, one watch label deciding what is touched.
- **The funnel.** Goal appraisal, a plan with risks and scope-outs, plan approval, parts as stacked
  pull requests, assessment of what was delivered, a retrospective per goal.
- **Pull requests.** CI handled per failing check, conflicts, review threads answered, the fleet's
  own review before a person reads.
- **Agents.** Pooled worktrees, a typed tool channel, a permission backstop, crash recovery, models
  per kind of work.
- **After the merge.** Environments, arrivals, validation, a post-deploy watch.
- **Knowledge.** One store for what agents learn, lessons the repository keeps, a cross-fleet pool.
- **The cockpit.** Needs you, Insights (what to change, ranked by the agent time it costs), the runway, config health, the error log, self-update.

## 2 — Decide how

**Started** (v2, December 2026). A supervisor per goal replaces the rule pipeline. Product knowledge
moves into the product's repository.

- **A supervisor per goal** chooses each move from what the rules offer, inside the same guard rails.
  → [02](spec/02-supervisor.md), [03](spec/03-moves.md)
- **Proof, not completion.** Each goal has a proof plan run through the project's own skills —
  on the branch before merge, with video, and after release, looking for good and usage as well as
  harm. → [04](spec/04-post-merge.md)
- **Project knowledge.** How to test, watch and prioritise a product lives in the product's own
  skills, usable without LubbDubb. → [07](spec/07-project-knowledge.md)
- **Priorities.** One fleet-wide turn orders the waiting work from each feature's and module's case
  for it, checked against whatever signals the project's skill names — customer insights, logs,
  company objectives. → [14](spec/14-priorities.md)
- **The inbox.** Calls, chats, Teams and screenshots captured, split into items, and placed on the
  story they belong to or parked for later. → [16](spec/16-inbox.md)
- **Reaching the overseer.** Needs you as the home page, the feed of every decision, shelving a
  worker left waiting, a daily standup, releases named and tagged, and a fleet supervisor for news no
  goal owns. → [05](spec/05-reaching-the-operator.md), [06](spec/06-feed.md),
  [11](spec/11-needs-you.md), [15](spec/15-shelving.md), [17](spec/17-standup.md),
  [18](spec/18-releases.md), [19](spec/19-fleet-supervisor.md)

**Left over from this stage:**

- Urgent asks and the owners' cases, proven on a real `claude`.
  → [14](spec/14-priorities.md#urgent-asks), [14](spec/14-priorities.md#the-owners-case)
- For teams working without LubbDubb: results saved in the project repository, then the pane
  beside the chat. → [07](spec/07-project-knowledge.md#without-lubbdubb)

## 3 — Suggest what

**Started.** The harness reads the company, not only the tracker, and brings the overseer
suggestions to validate. Agreed work still comes from the tracker; anything new is a suggestion.

Built: priorities that read the project's sources, the inbox capturing conversations onto stories,
and suggested changes to stories from a feature's supervisor.

- **More sources** — partly built. Company goals and usage logs are standing sources: the signals
  turn keeps a summary of each for the priorities and standup turns ([20](spec/20-signals.md)).
  Meeting transcripts come in by pasting them into the inbox: the official Teams MCP server reads
  chats, not transcripts. Still to build: email into the inbox.
  → [16](spec/16-inbox.md#not-built-yet)
- **Suggested changes to stories** — started. A feature's supervisor suggests a story's new
  description with its source, as a card; accepted, the tracker is updated and a comment says why
  ([22](spec/22-feature-supervisor.md#suggesting-a-change)). Suggestions from other sources, and
  changes beyond the description, are still to build.

To build:

- **Concerns and conflicts.** Stories that pull against each other, against a company goal, or
  against what a customer asked for, raised before the work starts.
- **Ideas.** Work the sources point to that is not on the tracker yet, proposed with its reason.
- **Better matching.** A model-judged match between what is captured and the story it belongs to,
  in place of word overlap. → [16](spec/16-inbox.md#not-built-yet)

## 4 — Owners at every level

**Started.** → [22](spec/22-feature-supervisor.md), [24](spec/24-module-supervisor.md), [proposals/bosses.md](proposals/bosses.md)

A **FeatureBoss** owns a feature's requirements and keeps its goals on course; a **ModuleBoss** owns a
module's architecture so its features stay consistent. Context flows down to the goals, questions
flow up before they reach the overseer, and new information goes to whoever owns it. Names are
placeholders.

- **FeatureBoss** — done, as the feature supervisor. The feature's ticket and its notes are handed
  to every goal under it, and an edit to the ticket wakes them, a
  goal's question goes to it first, a shared inbox entry on one of its stories reaches it, it
  suggests story changes, and it queries the sources the operator shares with it. The operator can
  correct its notes from the cockpit.
  → [22](spec/22-feature-supervisor.md)
- **Who owns what** — the feature is an extension slot, the parent Feature by default. The module
  comes only from a project's extension, the `moduleOf` slot: no extension, no modules.
- **ModuleBoss** — first slice built, as the module supervisor: the module's document in the
  repository, read fresh on every wake, is its source; its notes reach every feature in it; a
  feature's question goes to it before the overseer; it suggests changes to the document as a card;
  a new feature, a feature's question or notes, a merged pull request, an arrival, a shared inbox
  item and a weekly look wake it; with no live feature left it retires, passing its open questions
  to the overseer first. Not built: writing an accepted document change.
  → [24](spec/24-module-supervisor.md)
- **Source reads** — done: a supervisor reads a source through a query, a script or a question the
  harness runs and records, now or on a cadence, with no model turn per reading; a proof plan's watch
  item that names a check script is read by the harness; a goal hands a read up to its feature once
  signed off. The cockpit lists every read and script, stops any, and promotes a local script into
  the project. → [26](spec/26-source-reads.md)
- **Signals as the watcher** — done: a signal splits into entries by feature or module, and a
  refresh that changes one wakes its owner with a `source_changed` cue, and the turn is handed the live features and modules to scope by; an unscoped entry wakes every
  module supervisor. → [20](spec/20-signals.md#who-it-wakes)
- The bosses above a goal suggest and advise; they never dispatch.

Next, in order:

1. **Prove sources on a real `claude`.** Two `--mcp-config` files and an unlisted tool refused under
   `--permission-mode dontAsk` are tested only against a fake spawner.
2. **Tidy the ModuleBoss**: show each question waiting on a feature or module supervisor in the
   cockpit, with how long it has waited, and let the overseer answer it there. Decided: a question
   may wait up to an hour (30 minutes at the feature, 30 at the module) on that condition. Retiring a module's supervisor with no
   live feature, including after a rename in the extension, is done
   ([24](spec/24-module-supervisor.md#one-more-supervisor)).

## 5 — Close the gaps

**Started.** → [25](spec/25-insights.md#labels) Every correction the overseer makes is treated as a missing source.

- **Record a correction as a gap**: what the agent did not know, and where it should have come from.
  Built first: a question a feature or module supervisor passes on to the overseer carries a gap
  label from a short list, with one line (`other`, with the question's first line, where none judged
  it); a send-back carries its goal supervisor's reason, and a review thread the kind of comment.
  Labels can be proposed and are approved or folded on the Insights page. Still to build: a
  correction made in a conversation or a declined plan, and where the missing thing should have come
  from as its own field.
- **Show the gaps**: which sources are missing most often, so the overseer knows what to connect
  next. Built first: gaps are recorded and shown — Insights finds three gaps with the same label in a
  week and offers a goal to put it on the ticket template.
- **Check a gap is closed**: a correction made twice for the same reason is surfaced, not repeated.
  Built first: acting on a finding opens a fortnight's before and after; a count that did not move
  brings the finding back, saying what was tried ([25](spec/25-insights.md#after-you-act)).

## 6 — Earn autonomy

**Not started.** As sources are connected and gaps close, sign-off moves from every decision to the
ones that matter.

- **Approval by class.** The overseer lets a kind of decision through without asking — small story
  tweaks, low-risk ideas — where the record shows the harness gets it right.
- **A track record per class**: how often its suggestions were accepted unchanged, so widening
  autonomy is a decision made on evidence.
- **Within policy.** What company policy requires a person to sign off stays signed off, whatever
  the record says.
