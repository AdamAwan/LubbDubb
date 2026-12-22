---
summary: 'The slot pool: leases, read-only checkouts, hand-overs, warming, exhaustion, salvage and release'
area: core
owns:
  - src/worktree/**
---

# Worktrees

`src/worktree/worktreeManager.ts`. Worktrees are a **bounded pool of directories leased to
branches** — created lazily, only when a code task needs one, and switched rather than recreated.
Desk tasks never call this.

## Invariants

- **`ensure` is reuse-first and grows the pool before it evicts.** On reuse `base` is ignored; an unresolvable `base` throws rather than falling back to HEAD; and taking a free slot still on a live branch burns the tree a CI fix would come back to. → [§](#the-pool) · `test/worktreeManager.test.ts`
- **A slot handed to a different branch is swept of processes, wiped with `git clean -ffdx`, then switched, and the reset forms are unreachable.** A weaker wipe hands another branch's build output on as the agent's own; `switch -C` silently discards a branch's commits. → [§](#handing-a-slot-over) · `test/worktreeManager.test.ts`
- **A slot is never handed to another branch while it is leased, while its branch has outstanding work, or while it carries uncommitted tracked changes.** The lease is the only thing keeping two agents out of one directory. → [§](#the-lease) · `test/worktreeManager.test.ts`
- **The pool bound is a live view of `RuntimeControl.cap` plus slack, read on every acquire.** Frozen at boot it silently becomes the fleet's real cap: a full queue, an idle fleet, nothing red. → [§](#exhaustion) · `test/worktreePoolSelfHealing.test.ts`
- **A branch name git cannot create costs no slot.** A new branch that would sit inside an existing one, or hold one inside it (`issue/<n>` beside `issue/<n>/<slug>`), fails the dispatch before any slot is touched. A read-only checkout is detached and creates no branch, so it never asks. → [§](#a-branch-name-git-cannot-create) · `test/worktreeManager.test.ts`
- **A stranded slot is reclaimed only at `ensure`'s dead end, only when nothing holds it, and only after stashing its work to `refs/lubbdubb/salvage/…`.** Nothing uncommitted is ever classified or discarded. → [§](#reclaiming-a-stranded-slot) · `test/worktreePoolSelfHealing.test.ts`

## The pool

**A branch that comes back finds its own tree again.** A CI failure to chase, a review comment to
answer, a part picked up again: each lands in the slot the branch last used, with its dependencies
still installed, rather than paying minutes of install before it can run one check. A slot left
standing on its branch keeps everything git ignores, which is where a project's build state lives —
so **warm dependencies are a consequence of a branch finding its own tree again, not something the
harness manages**. Nothing here knows what a package manager is, there is no install command and no
config key naming one; if the harness ever needs to know the project's toolchain, this has gone
wrong.

**Reuse is scoped to the branch, and nothing crosses.** A slot handed to a _different_ branch is
**wiped** back to what a fresh checkout would hold ([below](#handing-a-slot-over)). Carried across,
the previous occupant's ignored files — a `dist/`, a generated file, a dependency tree resolved from
another branch's lockfile — would read to an agent as its own branch's output, with nothing marking
them stale. The cost is the cold install on a branch's **first** dispatch: a tree is only warm for the
work that warmed it, and the work that comes back to a branch is exactly the work that would pay for
a cold one twice.

The executor depends on the `Worktrees` **interface**, not the class:
`ensure`/`ensureReadOnly`/`remove`/`deleteBranch` is the whole of what it and the reap in `system.ts`
ask for, and a seam wider than its consumer is a fake with behaviour nobody checks. `WorktreeManager` is the real implementation, wired by default;
`FakeWorktreeManager` is the injected one, and it **models the pool too** (see
[development](development.md)) — a fake still keyed on the branch would hand every branch its own path and
keep every test green while the real manager leased slots. This is git's **write** side, given the
same seam as its read side in `GitObserver` ([git](git.md#the-module)).

`ensure(branch, base?)` — and `ensureReadOnly(key, of)`, which takes the same path with one extra arm
([below](#the-read-only-checkout)):

1. `git worktree prune`, so a slot whose directory vanished stops counting against the bound.
2. A **pool slot** already checked out on the branch — or, read-only, a slot this key still holds — is
   returned as-is, and re-leased: untouched, with everything in it. This is the only arm that reuses
   anything. **Scoped to slots under `worktreeRoot`**, the way the survey is: `git worktree list`
   answers for the repository's own main worktree too, and an operator standing on `issue/12` in their
   own clone to read what an agent did is the obvious way to be standing there. Handed that as a slot,
   the next dispatch onto the branch runs an agent in the operator's working copy — committing into
   it, switching under them, and released by a `remove` that deletes nothing, so nothing puts it back.
   It is not a slot, so the bound, the eviction, the salvage, the reclaim and the exhaustion refusal
   are all blind to it as well. **The repo's own main worktree is never a slot**, at either end: this
   arm will not take it and [`deleteBranch`](#release) will not detach it. A branch checked out
   outside the pool **throws by name** rather than falling through the ladder — git will not check one
   branch out twice, so `git worktree add` would refuse the slot anyway with a `fatal:` naming a path
   and no reason; the refusal says which directory is in the way, and the whole fix is the operator
   switching their own checkout off the branch.
3. Read-only only: a free slot that is already a read-only checkout of the **same ref**. Handing it
   over costs nothing and burns nothing, so it beats both a spare and a fresh slot.
4. Otherwise a **spare** slot: free, and on an unmarked detached HEAD or a branch whose ref is gone,
   so it holds nothing anybody can come back for. Wiped and switched (below).
5. Otherwise the pool **grows**, while it is below its bound: a stale target directory is
   **reclaimed**, then `git worktree add` puts a new slot straight on the branch (or, read-only,
   `--detach` at the commit). Slot directories are `slot-<n>`, the lowest unused index.
6. Otherwise the first **evictable** slot: free, but still carrying a branch or another ref's
   read-only tree. Wiped and switched.
7. Otherwise the uncommitted work stranding the free slots is moved onto a **salvage ref** and the
   ladder is walked once more — see [reclaiming a stranded slot](#reclaiming-a-stranded-slot).
8. With none of those, it **throws** — see [exhaustion](#exhaustion).

**Minting comes ahead of eviction**, and the order is load-bearing rather than a preference. A slot
handed to another branch is wiped either way, so taking one that still carries a live branch burns
that branch's tree and buys nothing a fresh slot would not have given — and that tree is exactly what
a CI fix or a review comment on the branch comes back to. The consequence is that a quiet deployment
grows to its full pool size over time instead of churning one directory: disk is still bounded by the
pool, and what the extra slots hold is the warm state of the last few branches worked.

A branch that does not exist yet starts at a commit: `base` resolved through `resolveCommit`, or the
repo root's HEAD when there is no `base`. The start point is named **explicitly** even in the HEAD
case, because a pooled slot's own HEAD is the previous occupant's and forking implicitly off it would
silently mis-base every branch cut into a reused slot. A base that resolves to nothing **throws**
rather than quietly falling back to HEAD — silently picking an incidental base is the bug the
parameter exists to fix. It is resolved before the slot is touched, so that failure leaves the slot
exactly as it was rather than cleaned and half-prepared. The executor's `catch` audits it as a
rejected dispatch.

**Reuse comes first, and `base` is then ignored entirely.** `ensure(branch, base)` does not guarantee
the branch is based on `base`; it only decides where a branch that did not exist starts. You do not
move an in-flight agent's branch out from under it. Two tasks on one branch therefore share a
checkout rather than fighting over it.

## The lease

**A pooled directory is not tied to one branch**, so nothing implicit keeps two agents out of one
checkout: the lease does, and it is checked on every hand-out. Getting it wrong puts two agents in one directory on different branches,
which is worse than anything `fileOverlap` reports — `sameWorktree` at least assumes they agree on
the branch.

A slot is **held** while either is true, and the two arms cover windows the other cannot:

- **This run leased it**, and `remove` has not released it. A task is settled the moment its agent
  reports done, but the agent's _process_ is still sitting in that directory until `reaped` fires,
  and cleaning and switching a tree out from under an exiting process is the damage that shows up as
  an `EBUSY` two days later. `system.ts` releases on `reaped`, the honest end of "something is still
  in there". This is also the arm `deleteBranch` has to ask about and the reap's own guard cannot see
  — see [Release](#release).
- **The branch it is checked out on still has outstanding work** — `Store.findActiveTaskByBranch`,
  the same predicate the executor's [branch gate](execution.md#2-branch-gate--deferred-code-dispatches-only)
  asks. This is the half that survives a restart, where the in-memory leases are empty by
  construction: crash recovery may **restore** an orphan back into its existing directory, and
  without this the very next dispatch would clean and switch that tree under it. The mirror case is
  the release a boot needs — a `requeue` or `remove` verdict settles the task, and the slot is free
  that instant, with nothing in the manager having had to remember anything.

A slot carrying **uncommitted tracked changes** is also never handed to another branch, and that is a
correctness rule rather than tidiness: `git switch` _carries_ uncommitted edits across when they do
not conflict, so a failed agent's half-finished work would land on an unrelated branch and be
committed there by an agent with no idea where it came from. It is also what keeps a failed or killed
agent's tree readable. What it is _not_ is
permanent: a slot stranded that way is reclaimed rather than refused forever once the pool has nothing
else left to give ([below](#reclaiming-a-stranded-slot)).

## The read-only checkout

Five dispatches need a repository and no branch: the goal appraisal ([issue-pickup](issue-pickup.md)), the
**planner** ([planning](planning.md)), the assessment, a handed-over validation check
([validation](validation.md)), and a local validation ([validation](validation.md#local-validation)) — which is the one of
them cut from a **commit** rather than a branch, because the branch it is about moves while it runs
and a plan written against a different tree from the one being driven is the failure that feature's
whole pin exists to prevent. Each is told not to commit or push anything, and each is cut from the
default branch for the reason it says out loud — the state it is asked about is _on_ it.

None of them commits anything: what leaves the planner's turn is `plan_submit`, or
`.lubbdubb/plan.json` read off disk by the file-event ingestion ([planning](planning.md)), which is
gitignored.

Its prompt says so through an **appended** `readOnlyNote`, not through the template body, for
[the prompt templates' reason](dispatch.md#prompt-templates) — the other four carry the
instruction in a template, and a deployment that overrode `issue-plan` without it would otherwise
have a planner that believes it is on a branch.

A branch minted for one of these would **never be reaped**: `reapableBranches` deletes the branch of
a **merged** pull request and refuses everything else, deliberately, so a ref that never gets a pull
request is never merged and never deleted, and would accumulate for the life of the deployment.

So a read-only dispatch mints nothing. `ensureReadOnly(key, of)` leases a slot and checks it out
**detached** at the commit `of` resolves to (through `resolveCommit`, so `origin/<ref>` wins over the
local ref as everywhere else). The lease key is the name the rule would have used as a branch — it is
what the task row carries, what the [branch gate](execution.md#2-branch-gate--deferred-code-dispatches-only)
reads, and what `remove` is called with when the agent is reaped — and it never becomes a ref.

- **It is cut from a freshly fetched remote.** The executor runs `git fetch --prune origin` immediately
  before every `ensureReadOnly`, and a branch dispatch fetches nothing. Every read-only agent is
  sent to answer a question about the default branch _as it is now_, and the only other fetch is
  the plan reconciler's — floored by `planning.gitFetchIntervalMs` and skipped outright on a
  deployment with no `active`/`complete` plan ([planning](planning.md#git-fetch)). Without this the
  assessor's case is the common one: rule `issue-assess` fires on the first pulse with no open pull
  request, which is the pulse after the merge, so it stood on an `origin/<default>` that did not hold
  the merge, reported the goal not reached, and the shortfall it wrote raised rule
  `work-item-back-to-pickup`'s "move it back" card on a ticket whose work had just landed. A failed
  fetch **fails open** — the checkout is cut from what the clone holds, and the failure is recorded
  once per distinct message. So does a **slow** one: the executor waits for it at most
  `CYCLE_FETCH_WAIT_MS` and then cuts the checkout from what the clone holds
  ([below](git.md#a-fetch-the-cycle-does-not-wait-for)). Wired only with the real worktree manager; a test
  injects `remoteFetch` to observe it.
- **The lease is untouched, which is the point.** Several read-only agents pinned to one directory is
  precisely the case the lease was written to refuse, and "none of them writes" is a property of a
  _prompt_, not of the runtime. So a read-only checkout takes a whole slot, leased under its key,
  exactly as a branch does. There is no sharing and no exemption.
- **It survives a restart too.** A detached slot has no ref for `pool.held` to be asked about, so the
  slot carries a **mark** — the key it holds and the ref it is a checkout of — in `<worktreeRoot>/.read-only/<slot>`.
  `holder` reads the key off it and asks `pool.held` the same question it asks about a branch. Without
  it a restored appraiser's tree would read as a spare and be cleaned and switched under the agent
  sitting in it. The mark is beside the slots rather than inside one (where `clean -ffdx` would take
  it, in front of the agent) or in git's admin directory (which is git's, not the harness's); losing
  one degrades to a full wipe, the way losing a lease does.
- **One ref, one warm tree.** Two read-only checkouts of the same ref are the same tree to whoever
  gets it, so a hand-over between them keeps the ignored files and takes only the last agent's
  scratch (`git clean -ffd`, not `-ffdx`) — and a free one is _preferred_ over minting a slot. That is
  what stops a queue of appraisals and checks paying for a cold install each, which the pool could never
  give work that warms nothing of its own. The mark is the whole of the evidence: it is written only by
  a read-only hand-over and cleared by every other, so a tree the harness cannot vouch for is wiped.
- **What a warm tree keeps is the _source's_ build state, and never the _harness's_ own artefacts.**
  `clean -ffd` spares ignored files, which is the whole point for `node_modules/` and `dist/` — and is
  exactly wrong for `.lubbdubb/`, which target repositories gitignore and which is where an agent
  leaves what the harness reads back. So a hand-over also runs `git clean -ffdx -- .lubbdubb`,
  which takes the ignored files there too. Without it the planner's read-only slot hands the
  **previous goal's** `plan.json` to the next planner, sitting in its checkout as though it wrote it:
  ingestion fires on a write event and so never looks at it, nothing is red, and the only reader is
  the agent it misleads.
- **Files the project tracks under `.lubbdubb/` are the project's, and a hand-over leaves them.** A team
  may commit review charters or prompts there. Removing the directory outright deletes them, the switch
  does not put them back, and the agent starts without them in a tree already dirty: every slot is then
  stranded the moment its lease ends, and salvaged with nothing in it but the harness's own deletions.
- **Reuse follows the ref, not the tree.** A key coming back to its own slot after the default branch
  has moved is re-pointed at the new commit. An assessor judging "was this delivered" against
  yesterday's tip answers the wrong question — where a branch's slot going stale is just its own
  commits arriving.
- **Not a separate pool.** A read-only dispatch is an agent like any other and is bounded by
  `maxConcurrentAgents` before it ever reaches a slot; a second pool would double the disk and need a
  second number nobody can size. What it costs is one slot while it runs, and `maxConcurrentAgents`
  is the knob for that, as it is for every other slot.
- Rules never arrange this themselves: they compose the dispatch through `readOnlyDispatch`
  (`src/dispatcher/rules/readOnlyDispatch.ts`), the executor reads `action.readOnly` at the single
  `ensure` call site, and `readOnly` defaults to false — so a dispatch that writes code cannot lose
  its branch by omission. Tests: `test/readOnlyCheckout.test.ts`.

## Handing a conversation on

A read-only slot warm for the next checkout of the same ref is also the slot the **transcript** is
keyed to, and that is what makes the appraisal → planner handover possible at all: the planner is
launched into the appraiser's conversation instead of re-reading the ticket and the repository from
cold. The mechanics, the declaration of which pairs may do it, and the list of things that start the
planner cold instead are [runtime](runtime.md#handing-a-conversation-to-the-next-stage).

What belongs here is the one coupling: `claude --resume` finds a transcript only in the directory it
was written in, so the handover lands **only** when the planner is given the appraiser's own slot.
The warm arm is what usually gives it — same ref, free slot, preferred over minting — and the cwd
check is what makes the times it does not a cold start rather than an agent that dies reporting
nothing.

## The checkout a local run uses

`ensurePreview(ref)` — one fixed directory under `localRunRoot`, detached at whatever `ref` resolves
to, for the machine's one dev environment ([local-runs](local-runs.md#the-checkout)). It reports the commit
it put the checkout at as well as the directory: a ref names a branch and a branch moves, so the run
records where it stands and the watch can say how far behind it has fallen. `previewCommit(ref)` is the
same resolution with nothing touched — for a refresh to ask before it pays for a reset it may not need
([local-runs](local-runs.md#refreshing-the-code-under-a-running-environment)).

On `WorktreeManager` because this class is the only thing that hands out a directory, and **not a pool
slot** for three reasons that each matter. It is outside `worktreeRoot`, because `slots()` counts every
registered worktree under that root whatever the directory is called — so a preview checkout in there
would count toward the bound and be handed to an agent. Its ignored files survive a change of ref,
because the pool's `git clean -ffdx` is right for an agent's branch and wrong for a checkout whose
whole purpose is to be ready: it would make every swap between goals pay a cold dependency install. And
it takes no lease, because the lease exists to keep two agents out of one directory and there is
exactly one local run — the store row is what makes that true.

The sequence is existence check, `checkout --detach`, `reset --hard <commit>`, `clean -fd`, and each
step is there because a shorter one was wrong. Comparing `git worktree list` paths to decide whether the
checkout exists breaks where a short-name TEMP resolves to a different string for the same directory:
the comparison says "not registered", `worktree add` says "already exists", and the run fails on a tree
that was sitting there ready. `switch` before the tree is clean refuses outright when the last run left
a tracked file edited. And `reset --hard` on a checkout somehow standing on a branch would rewind _that
branch_ — the damage `git switch -C` is unreachable for. An unresolvable ref throws before anything is
touched, `ensure`'s rule.

## Handing a slot over

This runs **only for a branch the slot is not already on** — `ensure`'s reuse arm has taken every
other case — so everything standing in the directory belongs to some other branch. In this order, and
the order is load-bearing:

1. **The sweep** — every process the harness can find standing inside the slot is terminated, for
   the reason [below](#a-process-left-standing-in-a-slot). It runs before the wipe and never throws:
   a sweep that could not answer leaves the wipe to say so.
2. **`git clean -ffdx`** — everything untracked, ignored files included. `-x` is what takes the
   previous occupant's dependency tree and build output, and the second `-f` is for a nested
   repository inside them (a git-sourced dependency), which a single `-f` skips — leaving exactly the
   half-deleted dependency tree this is trying not to hand anyone. Nothing is excluded by name: an
   ignore list of paths to keep is the repo-specific configuration the harness refuses to grow. The
   one hand-over that keeps them is read-only to read-only on the same ref
   ([above](#the-read-only-checkout)), where the output answers the same source and `-ffd` takes only
   the last agent's scratch.
3. **`git switch <branch>`** when the ref exists, `git switch -c <branch> <commit>` when it does not,
   `git switch --detach <commit>` for a read-only checkout. The wipe must precede it because
   `git switch` refuses when an untracked file would be overwritten. The mark is cleared ahead of
   both, so a failure in between leaves a slot claiming nothing rather than claiming to be a checkout
   it is not.

**`git switch -C` and `git checkout -B` are unreachable, deliberately.** They _reset_ an existing
branch to the start point, so on a slot being handed to a branch that already has commits — a
re-dispatch, a retry, a part picked up again — they discard that work silently, with nothing red
anywhere. Existence is checked first and the create form is only ever reached for a branch that does
not exist.

A failure at either end takes the slot **out of the pool** and sends the dispatch to another one —
never a silent fall back to a fresh directory, which would put two agents in one tree. A failure at
the **wipe** condemns it [below](#a-slot-that-cannot-be-emptied); a failure at the **switch** is
first offered the one repair the harness can make — [a stale lock](#a-lock-left-behind-in-a-slot) —
and condemns the slot the same way if the retry refuses too. Both are the same refusal to share a
tree, arrived at from two sides. The switch arm must **condemn** rather than throw: a throw leaves
the slot in the survey, so the next pulse picks the same one, fails identically, and goes on doing
so for ever — a fleet with headroom, a full "Up next" queue and nothing red.

## A process left standing in a slot

An agent's own subtree is reaped when the agent ends
([runtime](runtime.md#reaping-the-process-subtree)), but a process an agent **started and walked
away from** — a dev server, a watch-mode bundler, a test UI, a language server, a browser driver —
outlives the session that launched it, and nothing can walk to it. On Windows that is not
untidiness, it is a wedge: a mapped executable image cannot be unlinked while a process holding it
is alive, so `git clean -ffdx` comes back with
`warning: failed to remove …/node_modules/…/<binary>: Invalid argument` for every binary the
survivor has open, and the slot cannot be handed to anybody. The failure is **state on disk, not a
transient**: the identical clean produces the identical failure for as long as that process lives.

So `SlotProcesses` (`src/worktree/slotProcesses.ts`) answers _what is holding this_, and the pool
sweeps at **both** ends of a slot's life — on `remove`, which is the release the agent reap and
`abandonUnstarted` both come through ([below](#release)), and again immediately before a hand-over's
wipe, because the release cannot cover a process started after it, or a slot whose previous occupant
outlived a release that never ran.
[Reclaiming an orphaned directory](#reclaiming-an-orphaned-directory) sweeps too, for the same hold
one layer down.

**It is asked twice, and the second time it is asked about a path.** A sweep before a wipe has no
path to name — nothing has been refused yet — so it asks about the slot. A wipe refused **after**
that sweep has named its own files, in git's `failed to remove <path>` lines, and the second probe
asks who holds **those**: `refusedPaths` parses them out of git's message, the probe answers for
them, what it names is swept, and the wipe is retried once before anything is concluded. The order
is therefore sweep, wipe, ask what the wipe refused, sweep that, wipe again — and only then
[condemn](#a-slot-that-cannot-be-emptied).

- **The harness's own line is excluded, and only that line.** This process and whichever of its
  ancestors are in the set are passed over; its **descendants** are not, because an agent's
  abandoned shell is exactly a descendant and exactly what this is for. The walk stops the moment it
  leaves the set, since an ancestor outside it was never a candidate to signal.
- **Children before parents.** A parent signalled first re-parents its children, and the next sweep
  has no link left to walk to them. The order is `childrenFirst`, over the parent links inside the
  set, and each one goes down through the same `killProcessTree` an agent's own reap uses — so a
  subtree reaching outside the slot goes with it.
- **What counts as holding it is per-platform, because what _refuses the unlink_ is.** On Windows it
  is a mapped image or an open handle. With no path yet, the question is which processes have the
  slot as their executable path or name it on their command line — one pass over the cheap CIM
  table, which answers for **every** process on the machine however busy it is. With a path, the
  question is who holds that file, and the **Restart Manager** answers it out of the kernel's own
  handle table: `RmStartSession`, `RmRegisterResources`, `RmGetList`, one session per refused path.
  On POSIX nothing here holds an unlink at all (it removes a running image and a live process's cwd
  quite happily), so the sweep is for the other half of the release — a watcher that would go on
  writing into the tree the next occupant is about to be handed — and reads `/proc/<pid>/cwd` and
  `/proc/<pid>/exe` where `/proc` exists, the same walk whether or not a path was named, because it
  is already complete and already cheap.
- **Nothing asks every process what it has mapped.** A `EnumProcessModules` per process costs about
  100ms whatever it finds, and the access-denied ones are the slowest, so on an ordinary developer
  machine — four or five hundred live processes is a normal day — walking the table takes the better
  part of a minute. Bounding it does not help: a budget under the process timeout gets through the
  first third, and `complete: false` becomes the **steady state** rather than the exceptional reading
  the rest of this section is written for. The Restart Manager scales with the number of paths the
  wipe was refused on instead of with the number of processes on the machine, which is the shape of
  the question actually being asked. The holder the module walk existed to catch — a `node.exe` from
  outside the slot with a `.node` binding loaded out of the slot's own `node_modules` — is precisely
  a holder of a path the wipe is refused on, so it is **named** by the second question rather than
  hunted for by the first.
- **A release is therefore the weaker half, deliberately.** `remove` has no wipe behind it, so a
  holder only the refused-path question could name is not swept there. It is swept at the next
  hand-over, where the wipe names its file — which is the moment it actually costs anything.
- **A probe that could not answer is `null`, and never an empty list.** `holding` is three-valued:
  the processes, none, or _could not tell_ — a process table that refused, a `powershell` run killed
  at `TABLE_TIMEOUT_MS`, a `ps` that was not there, a Restart Manager session that would not start.
  Fold the third into the second and the slot is condemned reading "nothing is holding it", which
  points the operator somewhere else entirely. The warning that goes with it names the **reason** —
  killed at the timeout, the exit code, the shell's own first line of stderr — because `execFile`'s
  message is the whole script and no reason at all, and a timeout arrives with an empty stderr.
- **An incomplete reading is not automatically `null`.** What it found, it found: those holders are
  swept and the hand-over goes on. It is `null` only when it found **nothing**, because then what it
  could not ask is the only thing that could have answered and the reading was never taken. A reading
  is incomplete when more paths were refused than the probe asks about (`PATHS_ASKED`), or when the
  handle table declined one of them. Either way the operator is told, separately from the failure
  sentence, because a probe that could not ask everything is not a probe that failed. Output with no
  `complete` of its own — an empty pipe, a shell that died mid-report — reads as incomplete: the
  script always prints its report, so nothing to read is a report that was never finished.
- **A reading is a report to an operator, and nothing hangs off it.** It names whom to go
  and stop. Whether a slot can be handed out is answered by the wipe, not by the probe — see
  [below](#a-slot-that-cannot-be-emptied) — so a machine where the probe can never say loses
  sentences in the error log, never slots.
- **A kill returns before the handles do.** `taskkill /F` is an ask, and the images come back as the
  process is torn down rather than as it answers. So a wipe refused after a sweep that actually took
  something — either sweep — is retried once, half a second later, before anything is concluded from
  it. A refusal neither sweep found anything to answer is not retried: nothing has changed.

## A lock left behind in a slot

A git process that dies mid-command leaves its lock file behind — `index.lock` in the slot's own
metadata directory, or a `refs/<name>.lock` — and **nothing removes it**. Git says so in the refusal
itself ("a git process may have crashed in this repository earlier: remove the file manually to
continue") and then waits for a person indefinitely. None of the machinery above can reach it:

- The **sweep** looks for a process. A stale lock is a file left by one that is already dead, so
  there is nothing to find, and the reading that comes back is _nothing is holding it_ — or, on a
  busy Windows machine, an unknown that costs the probe's whole timeout to arrive at.
- The **wipe** is `git clean`, which only touches the **working tree**. A lock under the metadata
  directory is not in it, so the wipe cleanly succeeds and the hand-over walks into the switch.

So the switch arm asks one more question before it condemns. `staleLocks.ts` reads the lock paths out
of git's own refusal (`Unable to create '<path>.lock'`), and a lock is removed and the switch retried
**once** when all three hold:

- **It is inside this slot's own git directory**, by `git rev-parse --absolute-git-dir` run in the
  slot. The refusal's path is taken as a string and never as a licence: nothing outside that
  directory is removed however git spells it.
- **It is older than `STALE_LOCK_MS`** (10 minutes). The age is the whole evidence. No git command
  the harness or an agent runs holds a lock for that long, and a lock left by a crash is days or
  weeks old — the two populations are not close enough to need a finer test.
- **Nothing is named as holding it.** The probe is asked about the **lock path**, not about the
  slot, so it is the cheap question — the Restart Manager over one path — and not the process-table
  walk. A probe that **could not say** does not block the removal: `null` is not a holder, and the
  age is what this turns on. Only a named live process keeps the lock, and that is a lock the harness
  was wrong about rather than a stale one.

A removal is recorded to the error log as the repair it is, naming the lock and its age, because a
slot needing it after every dispatch is a git process being killed mid-write in it and that is the
thing to go and find. A lock too young, held, or outside the git directory is left exactly where it
is and the slot is condemned with it named.

## A branch name git cannot create

Refs are files, not directories: git cannot create `issue/7` while `issue/7/api` exists, nor
`issue/7/api/x` while `issue/7/api` does, and refuses with `cannot lock ref '…': '…' exists`. That
refusal is about the **name**, not the slot — every slot would give the same answer — so condemning
the slot it happened in (as [the switch arm](#a-lock-left-behind-in-a-slot) otherwise would) costs one
slot per attempt and empties the pool for one bad ref.

So `ensure` asks first, before it takes any slot: for a branch that does not exist yet, is any branch
an ancestor of its name, or under it? One `for-each-ref refs/heads/<first segment>` answers both
(`clashingBranch`, `refClash.ts`). If so the dispatch fails once, naming the branch in the way
(`branchNameClash`, `slotRefusals.ts`), and no slot is touched. It is a question asked of the refs,
never a reading of git's refusal text, whose wording changes between versions and locales.

The caller is what has to change. [`run_agent`](moves.md#free-moves) is the one that used to ask for
`issue/<n>` on a planned goal; it no longer does.

## A slot that cannot be emptied

A wipe still refused after the sweep is the failure everything above exists to bound. Retrying it is
pointless by construction — nothing about the directory has changed — and until this existed the
rule that proposed the dispatch simply re-fired on every pulse, with no backoff and no ceiling.

So the slot is **condemned**: taken off the survey, recorded to the error log **once**, and the
dispatch continues to a different slot inside the same `ensure`. Each condemnation removes one slot
from the survey, so the retry terminates at the pool's size with no counter to tune.

- **Once, not once a pulse.** A standing condition recorded every pulse is a hundred rows an hour of
  one fact, in the one place where shape means "something threw once"
  ([observability](observability.md#the-error-log)) — the same reasoning that keeps the
  [repeating refusal](execution.md#a-refusal-that-keeps-repeating) off the error log and on the queue rail.
- **The fault names the processes, not the errno.** `slotUnusable` says which slot, what git refused,
  and which processes were **still** holding it after the sweep — asked, like the sweep before it,
  about the paths the wipe was refused on: the pid and the file each one has open. The operator's next move is to go and stop that process, and neither `Invalid argument` nor
  `EBUSY` contains it. Where nothing is holding it any more the message says so plainly, because
  that is a different problem — a permission, a handle from off the machine, a scanner — and points
  somewhere else.
- **The exhaustion refusal names it too.** A condemned slot is a `blocked` entry carrying the wipe's
  own first line as its reason, so a pool that has run out says which of its slots were taken out
  and why, rather than going quiet by one.
- **It comes back on its own, by trying rather than by asking.** At `ensure`'s dead end, and nowhere
  else, for the reason the [salvage](#reclaiming-a-stranded-slot) runs there: it costs a wipe per
  condemned slot and buys nothing until the alternative is a rejected dispatch. Each condemned slot
  is offered the `git clean -ffdx` it refused, and one that goes through is back in the pool with the
  return recorded. A slot deleted by hand is back too: there is nothing left to empty.
- **A condemnation the wipe does not answer carries what does.** The revival performs the pool's
  question — _can I hand this out_ — and the wipe is that question for a slot that could not be
  emptied. It is **not** that question for a slot whose switch was refused by a lock: the lock is
  metadata, so the wipe succeeds every time, and reviving on it alone puts the slot back, hands it
  the same dispatch, and condemns it again on every dead end for ever. So such a condemnation carries
  the **blockers** it was condemned with — the lock files still present — and stays out while any of
  them is there. Observed, never predicted: the file's own existence is the reading, taken fresh each
  time, so a lock cleared by hand revives the slot on the next dead end like a deleted directory
  does.
- **Revival performs the question instead of predicting the answer, and that is the whole point.**
  The pool's question is _can I hand this out_, and the wipe answers it outright — so no
  condemnation has to be excluded from the retry to stop the re-offer loop: a slot that would refuse
  again **does** refuse again, right there, and stays out. Revival is never gated on the process
  probe: on an ordinary busy Windows machine every walk is cut short, a cut-short walk that found
  nothing is `null`, and `null` is not an empty walk — so a gate on it would make `revive`
  unreachable and the pool would silently shrink over a long run, with nothing red.
- **A proposal that keeps repeating is caught one layer up, and stays there.** A dispatch rejected on
  three separate pulses running raises a `dispatch` row on the queue rail
  ([above](execution.md#a-refusal-that-keeps-repeating)), keyed on the outcome rather than on the sentence — so
  whatever the pool refuses for, and whatever it turns out to refuse for next, an operator is told
  rather than left with a queue that keeps refilling.

Tests: `test/slotProcessSweep.test.ts` and `test/staleLocks.test.ts`, the latter over a planted
lock file of each age against the real manager. `slotProcessSweep`'s acceptance case is Windows-only — a real binary copied
into the slot's `node_modules` and run, the wipe watched to fail while it lives, and the next
hand-over watched to succeed with no manual cleanup. POSIX has nothing there to reproduce.

## Warming a slot ahead of the dispatch

[Handing a slot over](#handing-a-slot-over) is the executor's long pole, and the loop it runs on is
serial: three dispatches pay for three wipes and three cold checkouts one after another, which is what
[the readying board](execution.md#what-is-being-readied) exists to make visible. Making it visible does not make it
shorter. `PrewarmDesk` (`src/worktree/prewarmDesk.ts`) does that, by moving the work to where nothing
is queued behind it.

It runs on `cycle:end` and **is never awaited by a cycle** — a pulse that waited for the warming would
have put the wait back exactly where it was taken from. One pass at a time (`inFlight`), and a pass
that throws is recorded through `errors.record` and nothing else: a slot that could not be warmed is
not a dispatch that failed, it is a dispatch that pays what it always paid.

It reads the **Up next** queue — `harness.upcoming` — and passes `Worktrees.prewarm` the branches of
the code items that are neither `unapproved` nor `superseded`, deduped and in queue order. `prewarm`
readies **at most one slot per pass**, taking the first branch that qualifies, and is `acquire` with
three things removed:

- **No lease.** Nothing is in flight on the slot, so a dispatch that wants it for another branch must
  still be able to take it first. What comes back is an unleased slot checked out on the branch, which
  `ensure`'s reuse arm hands back at once and which `survey` otherwise reads as merely `evictable` —
  behind every spare. Warming is never in the way of the work it guessed wrong about.
- **No eviction and no salvage.** Both cost another branch something, and this is a guess about what
  dispatches next. Only a `spare` is taken; with none, the pass ends having done nothing.
- **No second slot after a refused wipe.** A hand-over whose wipe fails
  [condemns the slot](#a-slot-that-cannot-be-emptied) here exactly as it does under `ensure` — that
  is real state and belongs out of the pool either way — but the pass then ends having warmed
  nothing, rather than trying the next spare. There is no dispatch waiting on this to send elsewhere,
  and a guess is not worth a second wipe.
- **No branch is created.** A branch that does not already exist locally is skipped, because
  `ensure` is reuse-first and **ignores `base` once the branch exists** — warming a name the dispatch
  would have cut from its own base would hand the agent a branch rooted at HEAD instead, with nothing
  red. The queue does not carry the base, so the only safe answer is not to guess one. A fresh issue's
  first dispatch therefore warms nothing; a re-dispatch, a retry, a CI fix and a review round — every
  repeat onto a branch that exists — is warmed.

**Minting still follows work, not the cap.** A slot is created only for a branch the queue actually
named, so [Growing the ceiling mints nothing](#exhaustion) holds exactly as before: warming brings the
slot forward in time, never into existence on a deployment that was not going to run that wide.

`prewarm`, `ensure`, `ensureReadOnly` and `deleteBranch` are **serialised on `worktreeRoot`**
(`runSerial`), which they did not need to be while the executor's serial loop was the only caller.
Warming runs between cycles and a manual cycle can start under it, so two `git worktree` mutations on
one repository are now reachable; the queue is what keeps them from being concurrent.

`prewarmWorktrees` ([configuration](configuration.md#repository)) turns it off, and warming is skipped while
dispatch is paused — there is nothing to be early for.

## Exhaustion

Pool size is the **live** agent cap plus a slack of two, and there is no setting for it: the fleet has
one size knob, `maxConcurrentAgents` ([configuration](configuration.md#repository)). Disk is bounded by it,
so twenty concurrent agents never mean an unbounded number of full checkouts.

There is no separate pool size because one could only ever be wrong in one of two ways. Below the cap
it would silently become the fleet's real limit — the failure the next paragraph describes. Above it,
it would be disk nothing could lease: a slot is only ever handed to an agent, and the cap decides how
many of those there are. The slack absorbs the gap between the two (a slot is held from `ensure`
until the agent's process is reaped, and for as long as salvaging a dirty tree takes), and a pool
that needed more than the slack would be a fleet leaking slots — a bug to fix rather than a number to
raise.

**The bound is read on every acquire, not once at boot, and it must stay that way.** The bound and
the cap are two limits over one fleet and **the lower one wins**, so a bound frozen at boot silently
becomes the fleet's real cap the moment an operator raises the other one through `POST /api/control`:
every dispatch above the old number is refused for want of a directory, audited `rejected`, and
retried on the next cycle forever. What that presents as is a full "Up next" queue, one running
agent, a cap of five, nothing paused and nothing red. So the pool's `size` is a **live view of `RuntimeControl.cap`**, the same
by-reference read the harness's headroom does. A deployment that cannot hold that many checkouts
lowers the cap, which is the same statement made where the fleet can act on it: fewer agents rather
than the same agents queueing for a directory that is never coming.

**Growing the ceiling mints nothing.** A slot is created only when a dispatch needs one and the pool
is below its bound, so raising the cap costs no disk until the fleet actually runs that wide — which
matters when one checkout of the repository is measured in tens of gigabytes. Lowering the cap does
not delete anything either: the slots already standing keep their warm trees, and the pool simply
stops growing.

With every slot unavailable and nothing left to reclaim, `ensure` **throws** and the executor audits
a rejected dispatch, which settles the task and leaves the next cycle to try again — and, if it goes
on doing that, [says so on the rail](execution.md#a-refusal-that-keeps-repeating). Rejecting is
preferable to blocking — waiting on a directory would hold the pulse. The refusal names each slot and
why it is unavailable, what the reclaim did or could not do, the two knobs, and the directories under
`worktreeRoot` that are not registered worktrees at all, because a rejection that names none of that
is a dead end in the decision log.

## Slot names and migration

Slot directories are `slot-0`, `slot-1`, … under `worktreeRoot`. There is no migration: a directory
left by a pre-pool deployment (named after a branch) is a registered worktree under the same root, so
it counts toward the bound and is leased like any other slot.

## Reclaiming a stranded slot

A slot carrying uncommitted tracked changes is refused by the survey — correctly, since a hand-over
would carry those edits onto an unrelated branch ([above](#the-lease)) — and until this existed
**nothing ever took them off it**. So the refusal was terminal: every failed or killed agent cost the
deployment one directory for the life of the process, and the pool silted up monotonically until the
fleet stopped. It is not an edge case either. On a repository whose build rewrites a **tracked**
generated file, _every_ slot an agent builds in is stranded the moment its lease ends; that is the
steady state, not the exception.

So `ensure`'s dead end reclaims instead of refusing. For each free-but-stranded slot:
`git stash push --include-untracked`, the resulting commit copied to
`refs/lubbdubb/salvage/<slot>/<sha>`, and the entry taken back off the stash stack. The slot is then
clean, so the retry reaches it as a spare or an evictable one and the dispatch proceeds.

- **Nothing is ever classified, and nothing is discarded.** Telling a build's dirtied generated file
  apart from an agent's half-finished feature is a judgement about a repository the harness does not
  have and must not grow, and being wrong destroys the only copy of somebody's work — silently, which
  is the genre this whole document exists to keep out. So everything uncommitted is kept and the
  operator decides. `--include-untracked` covers the new file an agent had not committed yet;
  **ignored** files are deliberately not stashed, since a dependency tree does not belong in a git
  object and the slot's next occupant already has rules for it.
- **Intent-to-add entries are staged first.** `git stash` refuses a tree holding a `git add -N`
  entry (`Entry '<path>' not uptodate. Cannot merge.`), and the planner's prototype step leaves
  exactly that behind (`git add -A -N && git diff …`), as can any agent. So before stashing, the
  tracked changes are staged with `git add --update`, which turns every intent-to-add entry into a
  real add. Nothing is lost: `git stash apply --index <ref>` brings them back as plain staged adds;
  all that goes is the split between a tracked file's staged and unstaged edits, which means nothing
  in an abandoned slot. A prompt telling
  agents to reset afterwards would not do instead; it is advice an override can drop, and the salvage
  must cope with any state git allows.
- **A detached HEAD needs no special case, which is why a stash and not a commit.** A stash commit's
  parent is whatever HEAD is, named or not — and two of the stranded slots in the incident were
  detached, with no branch to commit onto. Committing onto the branch would have been wrong where
  there _was_ one, too: the agent's abandoned half-work would land in its pull request.
- **A ref of the pool's own, not the stash stack.** `refs/lubbdubb/salvage/…` is outside `refs/heads`,
  so it is not a branch to anything that reads branches — not `git branch`, not a push, not the reap's
  `reapableBranches` — and it moves for nobody. The stack is the operator's: its entries shift under
  whoever reads them next, and a stray `git stash pop` in the main checkout would drop an agent's
  800-file diff into their working tree. The name is content-addressed, so salvaging one slot twice
  cannot overwrite the first. `git for-each-ref refs/lubbdubb/salvage` lists them and
  `git stash apply <ref>` puts one back.
- **It runs at the dead end and nowhere else.** A sweep on the harness pulse would shell out
  `git status` across every checkout in the pool every ten seconds to answer a question that matters a
  few times a day, and on tens of gigabytes each that is not acceptable. A pass on release or at boot
  would pay the same cost off-schedule and salvage trees nobody was waiting for — where a slot left
  standing on its branch, dirt and all, is exactly what a re-dispatch onto that branch comes back to.
  At the dead end the `git status` per slot has **already been run by the survey**, so the reclaim
  costs nothing until the alternative is a rejected dispatch.
- **The lease is never reached past.** Only slots the survey marked free _and_ stranded are touched —
  the same arm that has already established no lease and no mark holds them. A held slot is not
  reclaimable however dirty it is, which is the property that keeps two agents out of one directory.
- **It is visible.** Each reclaim is recorded to the error log naming the slot and the ref its work
  went to, since a reclaim that ran invisibly would be the same silent-failure genre as the bug. So is
  a stash git refused — that slot simply stays blocked and the dispatch is rejected as before, and the
  refusal repeats the reason. A slot needing this after every dispatch is a repository with tracked
  files a build rewrites; the log says so, because untracking them is the actual fix.

## Reclaiming an orphaned directory

An interrupted or killed agent can leave its checkout **de-registered but present** — the
`.git/worktrees/<name>` admin entry gone, the folder still on disk. The porcelain list cannot see
one, so the slot is not in the pool; the next slot path is then computed and `git worktree add`
refuses it with `fatal: '<dir>' already exists`. Because slot paths are deterministic, every retry
hits the same wall: the pool is one smaller for good, and the decision log shows nothing but
repeated `rejected` dispatches. `git worktree prune` does **not** clean it — prune is the mirror
case, an admin entry whose directory vanished, and it runs ahead of the slot scan on every `ensure`
for exactly that half.

So before minting a slot, `ensure` checks whether the target path exists on disk and is **not** in
the porcelain list, and removes it if so (`git worktree remove --force` first, its failure ignored,
in case git still half-tracks it).

- **Registered is untouchable.** The guard is the porcelain list, not the presence of a `.git` file:
  a directory git still knows about is some agent's live checkout, and yanking it mid-run is far
  worse than the collision. A registered worktree standing on the path was already surveyed as a
  slot, so it is unreachable here at all — and the `add` failing loudly is the honest answer if it
  ever were.
- Reclaiming **discards** whatever the dead orphan still held. With no admin entry there is no
  branch or commit behind those files and no workflow that could recover them; they are unreachable
  either way.
- Porcelain paths are forward-slashed even on Windows, so they are `resolve`d before comparison —
  an unresolved path would never compare equal to the resolved target.

**A lock is transient; `force` is not the flag for it.** `rmSync`'s `force` suppresses "it isn't
there" — the opposite failure. A directory another **live process** holds open still throws `EBUSY`,
and on Windows merely being a running process's cwd is enough. So the removal retries (5 × 200ms,
Node's own retry set being exactly the transient errors: `EBUSY`, `EMFILE`, `ENFILE`, `ENOTEMPTY`,
`EPERM`), which is sized to tell a file still closing apart from a process that is going to be there
all day — not to outwait the second, since a dispatch that hung on for a minute would be worse than
failing.

What it throws when the retries run out **names the cause, not the errno**.
`EBUSY: resource busy or locked, rmdir '<dir>'` is a true statement of the syscall and a dead end as a
report: it reads the same whether a scanner had the folder open for a moment or a shell an agent left
behind two days ago is sitting in it, and the operator's next move — go find that process and stop it
— is in neither reading. The retries have already ruled the transient case out by then, so the message
says the directory is held open by another process, that it is usually one an earlier agent started
and left running, and that every dispatch onto the branch will fail here until it is stopped. The
executor's `catch` puts that text in the decision log as a rejected dispatch.

This is the residue of [runtime](runtime.md#reaping-the-process-subtree): stopping an agent now
takes its whole subtree down, so the common case no longer arises — but an agent that exits by itself
leaves descendants nothing can walk to, and `reclaim` is where that shows up. It
[sweeps first](#a-process-left-standing-in-a-slot) for exactly those, which is what reaches a
descendant no subtree walk can; what survives the sweep is what the retries and this message are
still for. Tests:
`test/worktreeManager.test.ts` (Windows-only for the lock itself — POSIX permits removing a live
process's cwd, so there is nothing there to reproduce).

**Only the path being minted, and only automatically there.** The same operator's `worktreeRoot` held
eighteen directories against five registered worktrees: thirteen dead full checkouts, tens of
gigabytes, invisible to `slots()` and to the bound because git no longer knows about them, and beyond
`git worktree prune`, which is for the mirror case. They are **not** deleted automatically, and that
is a decision rather than an omission — `worktreeRoot` is an operator setting, an unguarded recursive
delete under a mistyped one is unrecoverable, and none of those directories costs the pool a slot or
blocks a dispatch. They cost disk, which is a thing to be told about rather than acted on. So the
[exhaustion](#exhaustion) refusal counts and names them (five, then a count), says that prune has
already run so nothing in the harness will ever reach them again, and leaves removing them to the
operator. The one exception is the path a new slot is about to be minted on, above, where a leftover
is not a disk cost but a wedged slot.

## Release

`remove(name)` [sweeps the slot](#a-process-left-standing-in-a-slot), releases the lease and
**deletes nothing** else. The release runs **inside the slot queue** and the lease is dropped
**after** the sweep returns, so for the whole sweep the slot still reads as taken: a hand-out
requested meanwhile — for another branch, or a re-dispatch of the same one — waits for the sweep
instead of receiving the slot and having its fresh agent reported as the old occupant's leftovers and
stopped. `reap` is already in the queue and calls the unqueued body, since the queue is not re-entrant. That is the whole change: the slot stays on
its branch (or at its commit, for a read-only checkout) with everything git ignores in it, and a
failed or killed agent's tree stays readable until the slot is reissued. A read-only checkout needs no
other ending: there is no ref for a reap to collect, which is the whole of why it exists.

`deleteBranch(branch)` — the local half of the reap after a pull request merges — releases the lease
and deletes the ref. `git branch -D` refuses a branch that is checked out anywhere, and the directory
is no longer the branch's to delete, so the slot holding it is **detached** (`git switch --detach`)
and left standing for the next occupant.

**It asks the lease first, and refuses a held slot rather than damaging it.** This is the one
`Worktrees` method that mutates a slot without handing one out, which is how it escaped
[the lease](#the-lease)'s "never reached past". Its caller's guard — `reapableBranches` skipping a
branch with an active task — is the **durable** half of the lease and only that half, so it evaporates
the moment a task settles, while the agent's process is still in the directory until `reaped` fires;
the window is widest for a killed agent, where `kill` settles the task synchronously and the process
death is asynchronous. Detaching in that window hands a live process's tree to the next dispatch,
which wipes it `git clean -ffdx` — and on Windows is the `EBUSY`-forever wedge. So both arms are
asked, and a held slot makes this **throw**: `BranchReapDesk` catches, records and continues **without**
writing the `branch_reaps` row, so the reap is retried next pulse and the remote branch is not deleted
either. One pulse held is the same trade the active-task guard already makes.

**The repo's own main worktree is exempt, and refused by name.** Detaching an operator's checkout to
reap a branch would be a rude surprise, so the branch they are standing on is one the reap leaves
alone. It stops there rather than falling through to `-D`, which was always going to fail on it: git's
`cannot delete branch … used by worktree at …` names a path and no reason, and the desk records it
once per pulse for the whole `closedPrWindowMs` window — so an operator who checked a merged branch
out to read what the agent did got the same unactionable line for six hours. The refusal instead says
which checkout is in the way, that the local ref _and_ the remote copy both stay because of it, and
that one `git switch` clears it — the same shape as the `ensure` refusal for the same checkout. The
outcome is unchanged: a throw, no `branch_reaps` row, retried next pulse.

`-D` and not `-d` for the reason it always was — `merge_pr` squashes, so `-d`'s "is this merged" test
says no for every branch this is called on.

`src/system/system.ts` listens for `agents.on('reaped')` and releases the slot when:

- the task has a branch, **and**
- no other active task shares that branch.

**Every agent status, not just `done`.** Nothing else releases a lease, so skipping the failed and
killed ones would shrink the pool by one per failure with nothing at all to say so — where under the
old manager the same condition merely left a directory on disk.

Sequencing still matters: `reaped` fires only once the process has _actually exited_, because that
process is still sitting in the directory the next occupant will clean and switch. A release failure
is recorded to the error log.

One release does not hang off an agent at all: a dispatch that got past `ensure` and threw at the
spawn holds a lease no `reaped` event will ever release, so `abandonUnstarted` gives the slot back
along with the task row it settles.
