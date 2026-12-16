# Proposal — the outcome story

**Status: under discussion.** Nothing here is built.

## The problem

The harness tells the middle of a piece of work's story: plan, parts, pull requests, review, proof,
release and watch. It does not say why the work exists (which outcome, which customer need, which
bet, what was tried first), or whether it helped. A clean watch means nothing broke, not that the
outcome moved.

The team works to the opportunity solution tree (Teresa Torres): an outcome, the opportunities that
could move it, the solutions (bets) for each, and the experiments that test a bet. Most of that
happens outside the harness, and the **team** owns it, in a research vault of Markdown notes:
Obsidian on OneDrive today, a git repository later. LubbDubb runs for one person in that team.

Signals were a first try. They keep what is true now, with no target, no tree, no history and no
owner but the harness. They stay as the **readings** of an outcome's metric; the vault supplies the
story around them.

## Direction

Every piece below is a mechanism the harness already has, pointed at the vault. Nothing new owns the
"why": the feature supervisor already does.

- **The vault is a source, read by a project script.** A `research-tree` `lookup` script in
  `sources.json` ([source-reads](../spec/source-reads.md#scripts)) reads the vault and answers rows
  (outcome, opportunity, bet, experiment; each with its parent, its note's link, and on a bet its
  tickets). How to read the vault is the project's, so a different vault layout changes the script,
  not LubbDubb. `freshMinutes` keeps one read for every asker; `seen: 0` reads as `unknown`, never as
  "no research"; `personal` keeps note bodies with customer quotes out of the store.
- **Feature supervisors read it as one more source** ([feature-supervisor](../spec/feature-supervisor.md#sources)).
  A Feature that no bet lists ("work with no why") or a bet with no ticket is raised as any other gap
  is ([raised, not buried](../spec/feature-supervisor.md#raised-not-buried)). The priorities turn
  gets the bet through the owner's case it already reads ([priorities](../spec/priorities.md#the-owners-case)).
- **The link lives in the vault**: a bet's note lists its tickets. The team owns it, so there is one
  copy and nothing to reconcile.
- **Did it work is a standing read.** After release, the feature supervisor registers a standing
  read of the outcome's metric script ([standing reads](../spec/source-reads.md#standing-reads)),
  with the baseline that ends at the merge ([post-merge](../spec/post-merge.md#until-and-the-baseline-that-ends-at-the-merge))
  and `forHours` covering the weeks. The verdict follows repo lessons' before-and-after rule
  ([did it work](../spec/repo-lessons.md#did-it-work)): too early, then working or not. Never a gate.
- **Writing back is a suggested record change.** The harness never edits the vault. While it is on
  OneDrive, a result, a verdict or a missing link is a `suggest_change` card
  ([suggesting a change](../spec/feature-supervisor.md#suggesting-a-change)) that the operator takes
  to the team. Once the vault is in git, the same suggestion can be a pull request on it, as repo
  lessons are — the strongest reason to back the team's move.
- **The Outcomes page** draws the tree and, for a picked bet, its story: vault notes (dated, marked
  outside) joined with the harness's record for each linked ticket and the readings. The join is
  drawn from the stored read, never by reading the vault per view. Bets with no work this harness
  holds are shown read only.

## Open questions

- **Where the vault's path comes from.** It is per machine. A general per-machine argument for a
  project script beats a `research.dir` key that sets a precedent for every outside record.
- **Reading a big vault cheaply.** Reuse the discussions folder cache and its guard against a
  half-written file ([discussions](../spec/discussions.md)); once in git, read only what changed.
- **Who keeps the vault's clone fresh** once it is a git repository: the clone upkeep covers only the
  project clone ([git](../spec/git.md)).
- **The inbox's boundary.** The inbox captures outside work into the operator's own folder
  ([inbox](../spec/inbox.md#where-it-is-kept)); the vault is the team's. Which one a captured
  experiment goes to.
- **Splitting a reading per outcome.** Only if `feature` scoping on signal entries proves too coarse;
  then a general entry key, not a hard-coded `outcome` scope.
