# Roadmap

Where LubbDubb has been and where it is going, measured against the [mission](mission.md). Each stage
moves one step along the same line: from working through a list someone else wrote, towards
deciding what belongs on it.

| Stage                                                  | The harness…                                         | Status      |
| ------------------------------------------------------ | ---------------------------------------------------- | ----------- |
| [1 — Work through the list](#1--work-through-the-list) | delivers agreed work, gated by a person at each step | Done        |
| [2 — Decide how](#2--decide-how)                       | decides how each goal is delivered and proven        | Done        |
| [3 — Suggest what](#3--suggest-what)                   | reads the company and suggests what should change    | Started     |
| [4 — Owners at every level](#4--owners-at-every-level) | owns features and modules, not only goals            | Proposed    |
| [5 — Close the gaps](#5--close-the-gaps)               | learns from every correction what it was missing     | Not started |
| [6 — Earn autonomy](#6--earn-autonomy)                 | acts without sign-off where it has proven it can     | Not started |

[`feature-timeline.md`](feature-timeline.md) has the detail of what landed when. The cockpit draws this roadmap
under **Roadmap** in the bar's menu ([20](spec/20-roadmap.md)); a change here is made there too.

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
- **The cockpit.** Needs you, insights, the runway, config health, the error log, self-update.

## 2 — Decide how

**Done** (v2, December 2026). A supervisor per goal replaces the rule pipeline. Product knowledge
moves into the product's repository.

- **A supervisor per goal** chooses each move from what the rules offer, inside the same guard rails.
  → [02](spec/02-supervisor.md), [03](spec/03-moves.md)
- **Proof, not completion.** Each goal has a proof plan run through the project's own skills —
  on the branch before merge, with video, and after release, looking for good and usage as well as
  harm. → [04](spec/04-post-merge.md)
- **Project knowledge.** How to test, watch and prioritise a product lives in the product's own
  skills, usable without LubbDubb. → [07](spec/07-project-knowledge.md)
- **Priorities.** One fleet-wide turn orders the waiting work, reading whatever signals the
  project's skill names — customer insights, logs, company objectives. → [14](spec/14-priorities.md)
- **The inbox.** Calls, chats, Teams and screenshots captured, split into items, and placed on the
  story they belong to or parked for later. → [16](spec/16-inbox.md)
- **Reaching the overseer.** Needs you as the home page, the feed of every decision, shelving a
  worker left waiting, a daily standup, releases named and tagged, and a fleet supervisor for news no
  goal owns. → [05](spec/05-reaching-the-operator.md), [06](spec/06-feed.md),
  [11](spec/11-needs-you.md), [15](spec/15-shelving.md), [17](spec/17-standup.md),
  [18](spec/18-releases.md), [19](spec/19-fleet-supervisor.md)

**Left over from this stage:**

- The cockpit draws what the rules offered a supervisor and it did not pick. → [03](spec/03-moves.md)
- Reasons for an urgent ask come from the project's judgement, not only demo fixtures.
  → [11](spec/11-needs-you.md)
- The pane beside the chat for teams working without LubbDubb, and results posted to one shared
  place. → [07](spec/07-project-knowledge.md)

## 3 — Suggest what

**Started.** The harness reads the company, not only the tracker, and brings the overseer
suggestions to validate. Agreed work still comes from the tracker; anything new is a suggestion.

Built: priorities that read the project's sources, and the inbox capturing conversations onto
stories.

To build:

- **More sources.** Email and meeting transcripts into the inbox, and company goals and usage logs
  reachable as standing sources, not only through a priorities skill.
  → [16](spec/16-inbox.md#not-built-yet)
- **Suggested changes to stories.** A proposed edit to an existing story — a tweak to satisfy a
  customer request — with its source, for the overseer to accept into the tracker.
- **Concerns and conflicts.** Stories that pull against each other, against a company goal, or
  against what a customer asked for, raised before the work starts.
- **Ideas.** Work the sources point to that is not on the tracker yet, proposed with its reason.
- **Better matching.** A model-judged match between what is captured and the story it belongs to,
  in place of word overlap. → [16](spec/16-inbox.md#not-built-yet)

## 4 — Owners at every level

**Proposed.** → [proposals/bosses.md](proposals/bosses.md)

Today only a goal has an owner. A **FeatureBoss** owns a feature's requirements and keeps its goals on
course; a **ModuleBoss** owns a module's architecture so its features stay consistent. Context flows
down to the goals, questions flow up before they reach the overseer, and new information goes to
whoever owns it. Which module and feature an item belongs to is an extension slot — Azure DevOps
area paths and parent Features by default. Names are placeholders.

- FeatureBoss first, then ModuleBoss.
- The bosses above a goal suggest and advise; they never dispatch.

## 5 — Close the gaps

**Not started.** Every correction the overseer makes is treated as a missing source.

- **Record a correction as a gap**: what the agent did not know, and where it should have come from.
- **Show the gaps**: which sources are missing most often, so the overseer knows what to connect
  next.
- **Check a gap is closed**: a correction made twice for the same reason is surfaced, not repeated.

## 6 — Earn autonomy

**Not started.** As sources are connected and gaps close, sign-off moves from every decision to the
ones that matter.

- **Approval by class.** The overseer lets a kind of decision through without asking — small story
  tweaks, low-risk ideas — where the record shows the harness gets it right.
- **A track record per class**: how often its suggestions were accepted unchanged, so widening
  autonomy is a decision made on evidence.
- **Within policy.** What company policy requires a person to sign off stays signed off, whatever
  the record says.
