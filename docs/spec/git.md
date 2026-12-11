---
summary: 'The git shell-out corner: deadlines, the read-only observer, bounded fetches, the clone upkeep'
area: core
owns:
  - src/git/**
---

# Git

`src/git/` is the whole git-shell-out corner.

## Invariants

- **Every `runGit` call carries a deadline, and the deadline reaps the whole subtree and settles the promise itself.** One git that never exits holds `cycleInFlight` true and stops the fleet with nothing red. → [§](#a-git-that-never-exits) · `test/gitTimeout.test.ts`

## The module

- **`runGit(repoRoot, args, opts?)`** — the one place `cwd: repoRoot` lives, and the one place a git
  subprocess is given a deadline. See [below](#a-git-that-never-exits).
- **`fetchRemote(repoRoot)`** — `git fetch --prune origin`. `--prune` so a deleted remote branch stops
  reading as present. **Serialised per `repoRoot`** through `runSerial` (`serialQueue.ts`): several
  components share the one clone and each refreshes on its own schedule, and git updates a
  remote-tracking ref as a compare-and-swap against the value it read when the fetch began. Two
  overlapping fetches therefore make the second fail the whole fetch with `cannot lock ref … is at X
but expected Y` — on a ref the first has already moved to the right place. The queue chains
  callers rather than sharing one in-flight fetch, so every caller still gets a fetch that started
  after it asked; a failing fetch rejects its own caller only and the next in line still runs. A caller
  arriving while a fetch is **queued and not yet started** joins that one rather than queueing a
  second: it still starts after both asked, and a slow remote then costs one fetch running and one
  waiting, never a chain of them.
- **`resolveCommit(repoRoot, ref, opts?)`** — resolves to a **SHA**, trying `refs/remotes/origin/<ref>`, then
  `refs/heads/<ref>`, then `<ref>^{commit}`. **`origin/` wins over the local ref**: the harness's clone
  never checks the integration branch out, so its `refs/heads/main` is frozen at clone time while the
  remote-tracking ref moves. It returns a SHA rather than a ref name on purpose — handing
  `git worktree add -b` a remote-tracking ref would set the new branch's _upstream_ to it, so a later
  bare `git push` would aim at the base.
- **`GitObserver`** (`gitObserver.ts`) — the read-only seam: `presence(branch)`,
  `divergence(branch, base)`, `hasCommitsBeyond(branch, base)`, `contains(commits, heads)`
  ([24](../v1/24-environments.md#asking-the-clone)) and `changedFiles(commit)` — the paths a commit changed
  against its first parent, `null` when the clone cannot say, and refused without running `git` for
  anything that is not a commit id ([39](../v1/39-app-errors.md#frames-against-diffs)). Deliberately
  **fetch-free**; how often to refresh is the caller's decision.
  `FakeGitObserver` is the test implementation.

New observer methods must stay read-only and fetch-free — which means passing `noLazyFetch` on
every `runGit` they make, not merely declining to run `git fetch`
([below](#a-read-only-call-never-opens-a-socket)).

## A git that never exits

**Every `runGit` call carries a timeout, and none may be given `timeout: 0`.** `promisify(execFile)`
with no `timeout` turns a git process that never exits into a promise that never settles, and every
caller in this repo is awaited from somewhere that cannot survive that: the `updates` pass of the
[reconcile phase](pulse.md#the-pulse-registry) awaits `readBuildStanding`, which awaits a
`cat-file` — so a single spinning git holds `cycleInFlight` true for good and the fleet stops
dispatching with [nothing red](pulse.md#when-a-cycle-does-not-come-back). A
`git cat-file -e <sha>^{commit}` against a partial clone (promisor remote, `blob:none`) can live-lock
for hours on a full core, while `cat-file -t` on the same object in the same repository answers
instantly.

`gitOrNull` and the `try`/`catch` around every other call already handle a git that _fails_. The
timeout is what turns a git that neither fails nor finishes into one that fails.

Two deadlines, picked off the subcommand:

- **`GIT_TIMEOUT_MS`, two minutes** — the default, for the plumbing reads: `rev-parse`, `rev-list`,
  `cat-file`, `log`, `status`, `config`, `symbolic-ref`, `diff`, `add`, `commit`.
- **`GIT_SLOW_TIMEOUT_MS`, fifteen minutes** — for the ones that legitimately take their time:
  anything touching a remote (`fetch`, `clone`, `pull`, `push`, `ls-remote`, `submodule`) and the
  worktree-sized local writes (`checkout`, `clean`, `gc`, `reset`, `stash`, `switch`, `worktree`).

The subcommand is the first argument that is not a flag and is not a flag's value, so `-c` and `-C`
prefixes do not shadow it. A caller that knows better passes `timeoutMs`; a caller that wants to
cancel passes `signal`.

The kill is **`SIGKILL`**, because the failure this exists for is a git that is not answering. A
process killed that way is re-thrown as an error naming the command and the deadline — `git cat-file
-e … did not exit within 120000ms in /path` — rather than a bare signal report, so the error log says
what wedged. An `AbortSignal` abort is left alone: it rejects as itself, not as a timeout.

### The deadline reaps the subtree, and settles its own promise

**A deadline that signals only the process it started is not a deadline.** `runGit` is `spawn`
rather than `execFile` for two reasons, and both of them are this:

- **The child is its own process group** (`detached`, off Windows), so the deadline can signal the
  whole subtree through `killProcessTree` (`src/agents/processTree.ts`) — the same reaper the agent
  runtimes use, for the same reason ([10](../v1/10-agent-runtimes.md#reaping-the-process-subtree)).
  `execFile` drops the `detached` option, which is why the timeout it offers could not do this.
- **The promise settles at the deadline itself**, not when the pipes close. A git that hands its
  stdio to something it spawned keeps those pipes open after it has exited, so a settle keyed on the
  stdio closing waits for the grandchild — the deadline passes, the child is killed, and the caller
  still waits. The timer resolves the promise on its own and reaps behind it.

A git in this repo is never a leaf. The failure this was written for is a **promisor clone**: a
`blob:none` partial clone answers a question about an object it does not hold by fetching it, so a
plumbing read spawns `git fetch` → `git-remote-https` → `index-pack` → `git pack-objects`
underneath itself. Killing the `rev-list` alone left a 400,000-object fetch running on the pipes, the
`environments` pass holding `cycleInFlight` for minutes at a time, and — because a lazy fetch is
spawned inside another git — `runSerial('fetch:<repoRoot>')` bypassed, so concurrent fetches raced
each other's ref updates.

### A read-only call never opens a socket

The reap bounds that failure; `noLazyFetch` removes it. **`runGit` called with `noLazyFetch` puts
`GIT_NO_LAZY_FETCH=1` in the spawn environment**, and every call `GitObserver` makes carries it —
`presence`, `divergence`, `diff`, `contains`, and the `resolveCommit` behind them. A commit the
checkout does not hold is then simply an object git declines to look for, answered locally and at
once, which is the case the observer's three-valued contract already covers
([24](../v1/24-environments.md#the-three-verdicts)).

It is deliberately not the default. `fetchRemote`, the worktree writes and the pool's clones may
legitimately talk to a remote; what may not is the read-only seam. That is the same rule as
"`GitObserver` is fetch-free", one layer down: fetch-free has to mean _git does not fetch_, not
merely _the harness did not ask it to_.

A probe that genuinely could not answer is routed through `errors.record` rather than swallowed, so
a deployment reading `unknown` everywhere has something red to read
([18](../v1/18-observability.md)).

### A missing base is refused, never fetched for

`WorktreeManager.startPoint` resolves a dispatch's base with `noLazyFetch` too. A worktree write may
talk to a remote — checking a tree out on a `blob:none` clone fetches the blobs it needs — but asking
_which commit to start from_ must not. On a partial clone a lazy fetch is
`git -c fetch.negotiationAlgorithm=noop fetch origin --filter=blob:none --stdin`: noop negotiation
tells the server nothing about what the clone has, so asking for one commit returns **its whole
history** as a new pack. A SHA the clone does not hold is therefore a refusal naming it — a branch
arrives with the next `fetchRemote`, and a bare commit id has to be reachable from a ref that has been
fetched. `branchExists`, the setup probe's `commitFor` and the Build reading's
`cat-file`/`rev-list`/`log` over an upstream SHA (`src/selfUpdate/buildStanding.ts`) carry the same
flag for the same reason; the last was a lazy fetch of the upstream's entire history on every pulse
that found the project behind, ahead of the real `git fetch` that follows it.

## A fetch the cycle does not wait for

A `fetchRemote` against a slow remote — or a large clone resolving a thin pack — can take minutes, and
the two callers inside the cycle await it: the plan reconciler ([08](../v1/08-planning.md#git-fetch)) and
the executor ahead of a read-only checkout. With the cycle sitting behind it,
[the watchdog](pulse.md#when-a-cycle-does-not-come-back) reports it and nothing dispatches.

So both are wrapped in `boundedFetch` (`src/git/boundedFetch.ts`): the caller waits **at most
`CYCLE_FETCH_WAIT_MS` (30 s)**, then carries on against what the clone already holds while the fetch
finishes behind it. A failure inside the wait is the caller's, exactly as it was; one after it is
recorded by the wrapper, once per distinct message, since the caller has moved on. The reading may be
one fetch stale. That is the same posture as a fetch that failed — every caller already fails open on
one — and a stale `origin/<default>` is a better reading than a fleet that dispatches nothing. While a
fetch is running **past** its wait, a further call through the same wrapper returns at once rather
than waiting another 30 s on a remote already known to be slow, so a cycle with several read-only
dispatches pays the wait once, not once each.

## A git killed mid-fetch

`runGit`'s deadline, an abort, or an output overflow reaps the subtree
([above](#the-deadline-reaps-the-subtree-and-settles-its-own-promise)). When the git it reaped was
fetching — `fetchRemote`, a lazy fetch underneath a plumbing read, a worktree checkout pulling blobs —
its `index-pack` dies too, and leaves its work in `objects/pack`: a `tmp_pack_*` the size of whatever
it had received, and the `.keep` it writes while the refs are not yet updated
(`fetch-pack <pid> on <host>`). Nothing in git ever removes either, and a stale `.keep` is worse than
the disk it costs: **a kept pack is never repacked**.

So the reap clears up behind itself — unless the reaped git ran with `noLazyFetch`, which cannot have
fetched anything and so has nothing to clear. `afterReap` finds the clone's common git directory from the
`cwd` by reading `.git` / `commondir` (`commonGitDir`, `src/git/packStore.ts` — no git, so a wedged
repository cannot wedge the cleanup), waits five seconds for the killed processes to go, and then
`clearOrphans` removes:

- a **`.keep` naming a process on this host that is no longer alive.** A `.keep` whose content is not
  git's `<who> <pid> on <host>` is somebody's deliberate decision and is left alone; so is one naming a
  live pid, or another host.
- a **`tmp_pack_*` / `tmp_idx_*` / `tmp_rev_*` written since the reaped git started and not growing**
  across those five seconds — the killed fetch's own — and any nothing has written to for an hour, which is a
  git that died without the harness seeing it. A file still growing is a live fetch in another process
  (an agent's own git shares the object store) and is never touched.

Each reap is kept in a short in-process list per git directory (`takeReaps`, the last 50 each, so
reaps in another repository cannot push this clone's out), and the clone upkeep pass
([below](#the-clones-object-store)) records it through `errors.record` on its next pulse, naming the
command, why it was killed and what was removed. `runGit` itself holds no `ErrorRecorder`; the list is
how a reap anywhere in the process reaches the error log of the system whose clone it was.

## The clone's object store

**The harness owns the project clone's housekeeping, and does not trust `git maintenance --auto` with
it.** `git fetch` runs `maintenance run --auto` behind itself, and on the deployment this was written
for it exited in a tenth of a second without repacking a store of ~7,200 packs and 234 GB for a
history of 1.4 GB. Part of it is that `gc --auto` does not count a pack with a `.keep` against
`gc.autoPackLimit`, so the orphaned `.keep` files [above](#a-git-killed-mid-fetch) hide packs from it;
the rest is not understood, and the harness does not depend on finding out.

`CloneUpkeepDesk` (`src/git/cloneUpkeep.ts`) is the pulse pass `cloneUpkeep`, in the `afterAgents`
phase because what it needs to know is whether the fleet is idle. Its git is behind `CloneKeeper`
(`GitCloneKeeper` for real), and each pass:

1. **Records the reaps** that landed against this clone since the last pass ([above](#a-git-killed-mid-fetch)).
2. **At most once a minute, reads the pack store** — off the filesystem (`readPackStore`), not
   `git count-objects`, so a reading costs a directory listing: pack count, bytes (packs and tmp files),
   and how many packs carry a `.promisor` marker. Before reading it sweeps orphans the same way a reap
   does, without the `since` window — a dead fetch's `.keep` and an hour-stale tmp file — and records
   what it removed.
3. **Detects a partial clone** from the `.promisor` packs, and only then asks git for the
   `remote.*.partialclonefilter`. It is recorded once per boot and drawn as the setup `clone` check
   ([26](../v1/26-setup.md#the-checks)).
4. **Repacks when the fleet is idle above the limit**: more than `CloneKeeper.packLimit` packs (100 —
   twice git's own `gc.autoPackLimit`), no agent `starting` or `running`, and an hour since the last
   attempt. `git repack -A -d -q` — `-A` rather than `-a`, so an object only an old pack held is
   loosened for `gc`'s expiry to judge instead of deleted on the spot — with a two-hour deadline, started **without awaiting it** so the
   cycle never waits on a repack; the next one is not started while it runs. A failure is recorded and
   retried an hour later. The result — when, packs before and after, and why it failed — rides on the
   standing.

`standing()` is what the setup reading reads; it is `null` until the first read, which draws no row.
The desk is wired only when none of `worktrees`, `gitObserver`, `backend` or `streamSpawner` is
injected — a test that fakes git or the agent transport gets no housekeeping against the checkout it
happens to run in — and a test injects `cloneKeeper` to
drive it against a throwaway repository (`test/cloneUpkeep.test.ts`).

**A partial clone is supported, and warned about.** Every path the harness controls is safe on one —
read-only probes and base resolution carry `noLazyFetch`, and a reaped fetch is cleaned up — but an
agent's own git in its worktree is not the harness's to flag, and a blob fetched lazily for a
checkout is a new pack every time. So the setup check says what it costs and offers the conversion to
a full clone, rather than refusing to run on one.
