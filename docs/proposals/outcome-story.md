# Proposal — the outcome story

**Status: under discussion.** Nothing here is built.

## The problem

The harness tells the middle of a piece of work's story: plan, parts, pull requests, review, proof,
release and watch. It does not say why the work exists (which outcome, which customer need, which
solution, what was tried first), or whether it helped. A clean watch means nothing broke, not that
the outcome moved.

The team works to the opportunity solution tree (Teresa Torres): an outcome, the opportunities that
could move it, the solutions (bets) for each, and the assumptions and experiments that test a
solution. Most of that happens outside the harness, and the **team** owns it, in a research vault of
Markdown notes: Obsidian on OneDrive today, a git repository later. LubbDubb runs for one person in
that team.

Signals were a first try. They keep what is true now, with no target, no tree, no history and no
owner but the harness. They stay as the **readings** of an outcome's metric; the vault supplies the
story around them.

## Direction

Every piece below is a mechanism the harness already has, pointed at the vault. Nothing new owns the
"why": the feature supervisor already does.

- **The vault is a source, read by a project script.** A `research-tree` `lookup` script in
  `sources.json` ([source-reads](../spec/source-reads.md#scripts)) reads the vault and answers rows
  in the shape below. How to read the vault is the project's, so a different vault layout changes
  the script, not LubbDubb. The script may read the notes, or an index the team's own tooling
  already builds from them. `freshMinutes` keeps one read for every asker; `seen: 0` reads as
  `unknown`, never as "no research"; `personal` keeps note bodies with customer names and quotes
  out of the store.
- **Feature supervisors read it as one more source** ([feature-supervisor](../spec/feature-supervisor.md#sources)).
  A Feature that no solution reaches ("work with no why"), or a solution with no ticket, is raised as
  any other gap is ([raised, not buried](../spec/feature-supervisor.md#raised-not-buried)). The
  priorities turn gets the solution through the owner's case it already reads
  ([priorities](../spec/priorities.md#the-owners-case)).
- **The link lives in the vault.** The team owns it, so there is one copy and nothing to reconcile.
  It may sit on any node, as the next section says.
- **Did it work is a standing read.** After release, the feature supervisor registers a standing
  read of the outcome's metric script ([standing reads](../spec/source-reads.md#standing-reads)),
  with the baseline that ends at the merge ([post-merge](../spec/post-merge.md#until-and-the-baseline-that-ends-at-the-merge))
  and `forHours` covering the weeks. The verdict follows repo lessons' before-and-after rule
  ([did it work](../spec/repo-lessons.md#did-it-work)): too early, then working or not. Never a gate.
  An outcome whose metric is only words has no script to read: its verdict is `no reading`, and
  the missing script is raised as a gap, never guessed from nearby signals.
- **Writing back is a suggested record change.** The harness never edits the vault. While it is on
  OneDrive, a result, a verdict or a missing link is a `suggest_change` card
  ([suggesting a change](../spec/feature-supervisor.md#suggesting-a-change)) that the operator takes
  to the team. Once the vault is in git, the same suggestion can be a pull request on it, as repo
  lessons are — the strongest reason to back the team's move.
- **The Outcomes page** draws the tree and, for a picked solution, its story: vault notes (dated,
  marked outside) joined with the harness's record for each linked ticket and the readings. The join
  is drawn from the stored read, never by reading the vault per view. Solutions with no work this
  harness holds are shown read only.

## The rows the script answers

A real vault does not hold a tidy four-level tree, so the row shape is general enough to carry what
teams actually keep. One row per node:

| Field     | Holds                                                                                                                                         |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `kind`    | `outcome`, `group`, `opportunity`, `solution`, `assumption` or `experiment`. The vault's own word for it (bet, theme, pain point) is `label`. |
| `id`      | The node's stable id in the vault. The join key: never the file name or the title, both of which change.                                      |
| `title`   | The current name.                                                                                                                             |
| `parents` | Zero or more parent ids. A node may sit under more than one parent, and under more than one outcome.                                          |
| `fit`     | Per parent, how well the node fits it, in the vault's words, when the vault says. Optional.                                                   |
| `tickets` | Tracker items the node links to, each with the item's level as the tracker gives it. Optional on every kind.                                  |
| `metric`  | On an outcome: the metric as the team wrote it, its owner, and the script that reads it if there is one.                                      |
| `status`  | The vault's status, as written. Optional.                                                                                                     |
| `link`    | The note's link, opened from the cockpit.                                                                                                     |
| `updated` | When the note last changed.                                                                                                                   |

What this has to carry, from looking at a real vault:

- **The outcome and its tree can be separate notes.** The outcome, its metric and its owners sit on
  one page; the tree that hangs off it on another. The script joins them; LubbDubb sees one
  `outcome` row.
- **Levels the method does not name.** A tree may be cut by journey step, or by theme, between the
  outcome and its opportunities. Those are `group` rows: drawn, never treated as work.
- **Opportunities nest to any depth**, and the tree may hold only opportunities. Solutions then
  point up at their opportunity from their own note rather than sitting in the tree. `parents` covers
  both.
- **An unplaced node is still a node.** An opportunity no outcome holds yet, or a solution whose
  parent is still to be decided, is a row with no parents. It is shown as loose, not dropped.
- **The ticket link can sit at any level.** A solution may name a tracker Feature rather than its
  stories, or an opportunity may name a Feature page that names the tickets. A link to a Feature
  covers the stories under it, as the feature supervisor already reads them.
- **Layers can be empty.** Few assumption or experiment notes is normal early on. An empty layer is
  shown as empty, never as "tested".
- **Copies are the same node.** A synced folder leaves conflict copies: two files with one id. The
  script answers the id once and says which files share it, so a copy is never counted as a second
  opportunity.

## Open questions

- **Where the vault's path comes from.** It is per machine. A general per-machine argument for a
  project script beats a `research.dir` key that sets a precedent for every outside record.
- **Reading a big vault cheaply.** Hundreds of notes is normal. Reading the team's own index, where
  there is one, is cheapest. Otherwise reuse the discussions folder cache and its guard against a
  half-written file ([discussions](../spec/discussions.md)); once in git, read only what changed.
- **Who keeps the vault's clone fresh** once it is a git repository: the clone upkeep covers only the
  project clone ([git](../spec/git.md)).
- **The inbox's boundary.** The inbox captures outside work into the operator's own folder
  ([inbox](../spec/inbox.md#where-it-is-kept)); the vault is the team's. Which one a captured
  experiment goes to.
- **Splitting a reading per outcome.** Only if `feature` scoping on signal entries proves too coarse;
  then a general entry key, not a hard-coded `outcome` scope.
- **Ticket levels across trackers.** A link to a Feature, an Epic or a single story needs one rule
  for which goals it covers, whatever the tracker calls its levels.
