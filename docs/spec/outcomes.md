---
summary: "The Outcomes tab: the team's research vault drawn as an opportunity solution tree, joined to the tracker"
area: cockpit
owns:
  - src/outcomes/**
  - src/types/outcomes.ts
  - src/wire/outcomes.ts
  - src/server/routes/outcomes.ts
  - web/src/components/OutcomesPage.tsx
  - web/src/apiOutcomes.ts
---

# Outcomes

The harness tells the middle of a piece of work's story: plan, parts, pull requests, review, proof,
release and watch. It does not say why the work exists (which outcome, which customer need, which
solution, what was tried first), or whether it helped. A clean watch means nothing broke, not that
the outcome moved.

Teams that work to the opportunity solution tree (Teresa Torres) keep that story: an outcome, the
opportunities that could move it, the solutions (bets) for each, and the assumptions and
experiments that test a solution. Most of it happens outside the harness, and the **team** owns it,
in a research vault of Markdown notes (Obsidian on a synced drive, or a git repository). LubbDubb
runs for one person in that team, so it reads the vault and never owns it.

The **Outcomes tab** draws the vault as a tree, joins each node's tracker links to the tracker
mirror, and names the gaps between the two. It is behind a flag while it is tried out.

## Invariants

- **Off, the tab is not drawn and its routes answer 404; the vault is never read.** → [§](#the-flag) · `test/outcomes.test.ts`
- **The vault is read only by the project's `research-tree` script, at most once per its `freshMinutes`** whether it answered or not, one run at a time; Read now runs it again. A `personal` script's reading is never kept. → [§](#the-read) · `test/outcomes.test.ts`
- **No script is `missing`, never an empty tree**, and a reading that did not answer is `unknown`, never "no research". → [§](#the-read) · `test/outcomes.test.ts`
- **A row with no known kind, id or title is dropped and counted; a repeated id is one node**, its files added. → [§](#the-rows) · `test/outcomes.test.ts`
- **A node with no parent, or a parent the vault does not hold, is drawn loose, never dropped.** → [§](#the-tree) · `test/outcomes.test.ts`
- **An empty layer is drawn as empty, never as tested.** → [§](#the-tree) · `test/outcomes.test.ts`
- **A node is drawn once, under its first parent; its other parents are named on it.** → [§](#the-tree) · `test/outcomes.test.ts`
- **A link to a container (a Feature) covers the stories under it**, for the join and for the gaps. → [§](#gaps) · `test/outcomes.test.ts`
- **A ticket the harness never placed reads "module not known", never blank**, and stays distinct from one placed in no module; with `supervisor.moduleExtension` off no module is drawn. → [§](#in-the-cockpit) · `test/outcomes.test.ts`
- **Insights reads only the reading the desk kept, and never triggers a read**; off, it does not ask the desk at all. → [§](#in-insights) · `test/outcomes.test.ts`
- **The tab writes nothing**: not to the vault, the tracker or the store. → [§](#what-it-does-not-do-yet) · _no test_

## The flag

`outcomesPage` ([configuration](configuration.md#feature-policies)) is off by default and live. Off,
the cockpit's snapshot says `config.outcomes: false`, the top bar leaves the tab out, and
`GET /api/outcomes` and `POST /api/outcomes/read` answer 404 without reading anything. A link to
`?tab=outcomes` while it is off draws a page saying how to turn it on, rather than a blank one.

## The read

How to read the vault is the project's: a `lookup` script named **`research-tree`** in its
`sources.json` ([source-reads](source-reads.md#scripts)) answers one row per node in the shape
[below](#the-rows). A different vault layout changes the script, not LubbDubb. The script may read
the notes, or an index the team's own tooling already builds from them. Where the vault is on disk
is the script's business, so a per-machine path is an environment variable the script reads. The
name is the contract; the script takes no arguments, and only a project script answers (a script
an agent wrote at runtime does not).

The desk (`src/outcomes/desk.ts`) reads it with `SourceReads.runUnrecorded`: the cockpit is not a
supervisor and has no owner to record a run under. It keeps the last reading in memory and
reuses it until the script's `freshMinutes` have passed, a reading that did not answer included, so
a failing script is not run again on every view and every poll. A `personal` script is read on every
view and its reading is never kept, so note bodies that carry customer names stay nowhere. **Read now** (`POST /api/outcomes/read`)
reads it again whatever its age. Two views at once share one run.

The page's `status` is:

- `missing`: the project lists no `research-tree` script. The page says to add one.
- `unknown`: the script ran and did not answer (it failed, timed out, or answered `seen: 0`). The
  page shows the script's own words.
- `answered`: drawn, with when it was read, how many notes the script saw, and how many rows were
  dropped.

## The rows

One row per node. Extra fields are ignored. A list field may arrive as a list or as JSON text,
since a script's rows are flat.

| Field     | Holds                                                                                                                                         |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `kind`    | `outcome`, `group`, `opportunity`, `solution`, `assumption` or `experiment`. The vault's own word for it (bet, theme, pain point) is `label`. |
| `id`      | The node's stable id in the vault. The join key: never the file name or the title, both of which change.                                      |
| `title`   | The current name.                                                                                                                             |
| `parents` | Zero or more parent ids, or `{id, fit}` pairs. A node may sit under more than one parent, and under more than one outcome.                    |
| `fit`     | Per parent, how well the node fits it, in the vault's words: a map from parent id to words. Optional.                                         |
| `tickets` | Tracker items the node links to: numbers, `#n`, or `{number, level}` with the item's level as the tracker gives it. Optional on every kind.   |
| `metric`  | On an outcome: the metric as the team wrote it, or `{text, owner, script}` with the script that reads it if there is one.                     |
| `status`  | The vault's status, as written. Optional.                                                                                                     |
| `link`    | The note's link, opened from the cockpit: `http`, `https`, `obsidian` or `file` only; any other scheme is dropped, never drawn as a link.     |
| `updated` | When the note last changed.                                                                                                                   |
| `files`   | How many files carry this id. Optional; a synced folder's conflict copies are one node.                                                       |

A row whose `kind` is none of the six, or that has no `id` or `title`, is dropped and counted, never
guessed at. The same id twice is one node, its `files` added and its parents and tickets joined, so a
conflict copy is never a second opportunity and a link written only in the copy is not lost. Kind is matched without case. A `label` that only repeats the kind is dropped.

What the shape carries, from looking at a real vault:

- **The outcome and its tree can be separate notes.** The script joins them; LubbDubb sees one
  `outcome` row.
- **Levels the method does not name.** A tree may be cut by journey step, or by theme, between the
  outcome and its opportunities. Those are `group` rows: drawn, never treated as work.
- **Opportunities nest to any depth**, and solutions may point up at their opportunity from their
  own note rather than sitting in the tree. `parents` covers both.
- **The ticket link can sit at any level**, on a solution, an opportunity or an experiment.

## The tree

`drawOutcomes` (`src/outcomes/outline.ts`) draws one tree per outcome, depth first. A node is drawn
under its **first parent that the vault holds**; any others are named on its row ("also under …",
with the fit), so a node under two opportunities is one row, not two that drift apart.

- **Loose nodes.** A node that is not an outcome and has no parent the vault holds is drawn under
  **Not placed yet**, never dropped: an opportunity no outcome holds yet, or a solution whose parent
  is still to be decided. Nodes left undrawn by a cycle are drawn there too.
- **Empty layers.** A solution with no assumption or experiment under it, through any of their parents, is followed by "No
  assumptions or experiments written yet. Not tested."; an assumption with no experiment by "No
  experiment yet. Not tested." Few notes in those layers is normal early on, and must not read as
  tested.

Each ticket is joined to the tracker mirror ([jobs-and-tickets](jobs-and-tickets.md)) for its title,
state and link. A ticket the mirror does not hold is still drawn, by number.

### Gaps

The page names three, each as a line in its Gaps panel:

- `no-reading`: an outcome whose metric names no script. Nothing can say whether it moved.
- `no-work`: a solution with no ticket on itself or anything under it, through any parent.
- `no-why`: an open tracker container (a type in `issueContainerTypes`) that no node reaches.

A link to a container **covers** the stories whose tracker parent it is: the join counts them. A
link **reaches** the item it names, every item below it and every item above it in the tracker, so
a story linked under a Feature under an Epic reaches both.

## In the cockpit

**Outcomes** sits last in the top bar, after Insights, when the flag is on. The address bar's
`outcome` parameter ([cockpit](cockpit.md#the-address-bar)) picks which outcome's tree is drawn,
one at a time; with none picked, the first is. The page polls every five minutes; the desk decides whether that reads
the vault.

Each outcome's head shows its metric as written, who owns it, and "Read by `script`" or a _No
reading_ tag. Each row shows its kind in dim text before its title (a group's title is dim too), the vault's own word for it in
quotes, its status and fit, its tickets as references with their level, title and how many stories
a container covers, a note when the id is in more than one file, and a link to the note.

**Modules.** With `supervisor.moduleExtension` on, each ticket reference shows its module, read
from the placements the harness has already recorded ([module-supervisor](module-supervisor.md#which-module)):
the ticket's own placement as a Feature, else its parent Feature's (in the tracker mirror, or as the
feature supervisors placed it), else its placement as a goal with no Feature. The module is decided
in one place, the tracker via `moduleOf`; the vault and the `research-tree` script never name one,
and the tab never calls the extension itself. A ticket never placed reads **module not known**,
never blank, so it cannot read as "in no module"; one the extension placed in no module reads **In
no module**, as elsewhere in the cockpit. Each outcome's head rolls up the modules its tickets fall
in, with how many are in no module and how many are not known: a roll-up of the tickets below it,
never a module of its own. Off, nothing module-related is drawn.

The tab shows only what is already recorded. `ModuleDesk` asks only about features with a live
feature supervisor and goals with no Feature, so many of the tree's tickets read "not known" until
feature supervisors read the vault and ask for themselves.

The buttons record usage events `outcomes-tab.view`, `outcomes-tab.filter` and
`outcomes-tab.refresh` ([usage-metrics](usage-metrics.md)).

## In Insights

Insights' **Right work?** asks what share of the fleet's agent time went on goals that trace to an
opportunity ([insights](insights.md#right-work)). It reads that from this tab's reading, through
`OutcomesDesk.traced()`: the goals the **last kept** reading reaches from any `opportunity` node, at or
under it through any parent, and down the tracker from each ticket those nodes link
(`tracedTickets`, `src/outcomes/outline.ts`). It never runs the `research-tree` script — Insights is
polled every five minutes, and reading the vault on that clock would be a second schedule nobody
set — so until this tab has been read since the server started, or while the last read failed, or
for a `personal` script whose reading is never kept, Insights says _no reading_. With the flag off
the route does not ask the desk, so the vault is never read for Insights either.

## What it does not do yet

**Not yet built.** Each of these is the direction, with the mechanism the harness already has:

- **A solution's story.** For a picked solution, the vault notes (dated, marked outside) joined with
  the harness's record for each linked ticket: plan, pull requests, review, proof, release, watch.
- **Feature supervisors reading the vault** as one more source ([feature-supervisor](feature-supervisor.md#sources)),
  raising a `no-why` or `no-work` gap as any other gap is ([raised, not buried](feature-supervisor.md#raised-not-buried)).
- **Did it work.** After release, a standing read of the outcome's metric script
  ([standing reads](source-reads.md#standing-reads)), with the baseline that ends at the merge, and
  a verdict by repo lessons' before-and-after rule ([did it work](repo-lessons.md#did-it-work)):
  too early, then working or not. Never a gate. An outcome whose metric is only words has `no
reading`, never one guessed from nearby signals.
- **Writing back.** The harness never edits the vault. A result, a verdict or a missing link is a
  `suggest_change` card ([suggesting a change](feature-supervisor.md#suggesting-a-change)) the
  operator takes to the team; once the vault is in git, it can be a pull request on it.

Open questions: reading a big vault cheaply (the team's own index, or the discussions folder cache
and its guard against a half-written file, [discussions](discussions.md)); who keeps the vault's
clone fresh once it is a git repository ([git](git.md)); which of the inbox and the vault a
captured experiment goes to ([inbox](inbox.md#where-it-is-kept)); and one rule across trackers for
which goals a link to a Feature, an Epic or a story covers.
