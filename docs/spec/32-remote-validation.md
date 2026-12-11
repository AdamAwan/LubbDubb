---
summary: "Cancelling a remote run ends the named goal's own live run, never whichever run holds the tenant"
owns:
  - src/validation/remote/run.ts
---

# 32 — Cancel is scoped by goal

v1's cancel settled "an open run" by resolving `(environment, tenant)` and finding whatever run is
live under that pair right now ([v1 36](../v1/36-remote-validation.md#the-desk)'s `liveRemoteRun`).
That is the right key for the press's own collision check and for `waitReason`, which tells a queued
OK why it is waiting — both are asking "is anything running under this tenant", the press because it
is about to become the thing running under it, `waitReason` because it is reporting the same lock.
An operator's cancel is asking a different question: "stop **my** goal's run." Reusing the
tenant-keyed lookup for it means a goal whose run is `pending` can have its cancel silently abandon a
_different_ goal's run that has since taken the same environment's tenant — and, if the tenant
resolved for that environment has since changed, the goal's own run can no longer be found by this
path at all, leaving it `pending` forever with cancel always 404ing.

This reverses that, for cancel only. The rest of [v1 36](../v1/36-remote-validation.md) still holds,
the `(environment, tenant)` lock included — nothing here changes what a press or `waitReason` ask.

## Invariants

- **Cancelling a goal's remote run ends that goal's own live run on the named environment, and never any other goal's.** → [§](#by-goal-not-by-tenant) · `test/remoteValidationPress.test.ts`
- **Cancel finds the goal's run whatever the environment's tenant resolves to now, or resolved to when the run started.** → [§](#by-goal-not-by-tenant) · `test/remoteValidationPress.test.ts`
- **`RemoteRunDesk.cancel` takes `(goalRef, environment)`; there is no tenant parameter anywhere on the path.** → [§](#no-tenant-on-the-path) · `test/desktopRemoteValidation.test.ts`
- **A goal with no live run on an environment is refused — a 404 at the route, a worded refusal on the desktop tool — and nothing is written.** → [§](#by-goal-not-by-tenant) · `test/remoteValidationOff.test.ts`

## By goal, not by tenant

`RemoteRunDesk.cancel(goalRef, environmentName)` looks the run up with
`RemoteValidationStore.liveRemoteRunForGoal(goalRef, environment)` — `SELECT ... WHERE goal_ref=?
AND environment=? AND status IN (pending, dispatched)` — rather than `liveRemoteRun(environment,
tenant)`. A goal with no live run on that environment gets `null` back and nothing is written.

## No tenant on the path

There is no tenant parameter anywhere on the path: not on `cancel`, not on the HTTP route, not on
the desktop tool. Both callers already had the goal ref in scope and simply were not passing it: the
HTTP route reads `params.number` (`issueOrigin(params.number)`, as every sibling route in the file
does), and the desktop tool's `remote_validation_run` computes `goalRef` once for the whole switch
and uses it for `ok` and `press` already.

`liveRemoteRun(environment, tenant)` itself is unchanged and keeps its two other callers: the press's
own refusal when something is already running under the tenant it is about to use
(`RemoteRunDesk.press`, `run.ts:97`), and `waitReason` reporting the same lock to a queued OK before
it spawns a probe (`run.ts:262`). Both are legitimately tenant-scoped, and this ticket does not touch
them.
