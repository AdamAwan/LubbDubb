---
summary: 'Setting a goal aside: no pickup, its asks out of the queue and its wait not counted, dimmed on the line'
area: core
owns:
  - src/goalPause.ts
  - src/store/pauses.ts
  - src/store/schema/pauses.ts
  - web/src/console/{goalSnooze,goalLineSnooze}.tsx
  - web/src/view/snooze.ts
---

# Snooze

An operator sometimes leaves an ask unanswered on purpose: a plan waits for approval, but the goal
is not a priority right now. Left alone, that ask stays in Needs you and its wait is counted against
the operator as a slow answer. A **snooze** says the true thing instead: _mine, but not now_.

A snooze is a **goal pause**: the hold the feature board's pause writes, reached from any goal. It
may carry an end date, and it reaches the asks and the asks vital as well as pickup.

## Invariants

- **A snoozed goal is not picked up**, nor is anything under it: a snooze is the goal pause, and cascades as it does. → [§](#what-a-snooze-does) · `test/featurePause.test.ts`
- **A snooze lasts until the operator wakes the goal or, where it has one, until its date**; a dated snooze that has passed holds nothing. → [§](#how-long-it-lasts) · `test/snooze.test.ts`
- **A snoozed goal's asks are not standing**: they leave Needs you, the top bar's count, the one-at-a-time order and Claude Code's queue, and are still shipped, marked `snoozed`. → [§](#its-asks) · `test/snooze.test.ts`
- **A snoozed goal stays on the line, dimmed, last in its group, with a sleeping robot in place of its signal** that opens the goal. → [§](#on-the-line) · `test/snooze.test.ts`
- **Time an ask's goal spent snoozed is not counted as a wait** in the asks vital, its trend, its finding or its records table. → [§](#the-asks-vital) · `test/snooze.test.ts`
- **Every stretch a goal was snoozed is kept after it ends.** → [§](#the-record) · `test/snooze.test.ts`
- **The pause set is folded into the pickup policy on every cycle, never snapshotted at boot.** A boot-time copy would keep dispatching under a Feature the operator paused ten minutes ago. → [§](#the-pause-set-is-folded-in-per-cycle) · `test/featurePause.test.ts`
- **A pause is its own standing, `paused`, never folded into `unwatched`, and writes no tag anywhere.** Un-watching and pausing are the two readings a pause exists to keep apart. → [§](#a-pause-is-not-un-watching) · `test/featurePause.test.ts`

## What a snooze does

A snooze is a `goal_pauses` row on the goal's root origin (`issue:<n>`), the same row the feature
board's pause writes. Nothing is picked up for the goal or any story under it, its tracker labels are
untouched, and pickup reads it as `paused` ([below](#a-pause-is-not-un-watching)). The snooze also
shows on the goal (`Issue.snoozed`, its own or a container's), on its asks and on the line.

It does not shelve a worker parked on one of the goal's questions. Only the goal's supervisor
shelves ([shelving](shelving.md)); a worker that is still out keeps its badge on the line.

## A pause is not un-watching

An operator with ten Features on the go wants a way to say **"mine, but not now"**, and un-watching is
the wrong instrument for it. A pause is a separate statement, and the difference is not cosmetic:

|                 | Watch tag                                                                 | Pause                                                       |
| --------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------- |
| Where it lives  | a label on the tracker, visible to everyone                               | a row in the harness's own database (`goal_pauses`)         |
| What it answers | is this the fleet's work at all                                           | it is the fleet's work, just not right now                  |
| On a container  | cascades the tag onto every descendant                                    | cascades the **hold**, and writes no tag anywhere           |
| Undoing it      | re-tags every descendant, flattening whatever per-story tagging was there | changes nothing but the row: every tag is exactly as it was |
| Expiry          | —                                                                         | a person, or the date a snooze was given                    |

The last two rows are the whole argument. Un-watching a Feature strips the tag off its stories, so
re-watching hands back a subtree tagged uniformly rather than the way the operator had it; and the
board draws an un-watched story as `unwatched` — the standing that means _nobody has looked at this_ —
which is the wrong sentence about work somebody deliberately parked. A pause leaves the tags alone and
says the true thing.

`goalPauseOrigin(n)` is the ref (`issue:<n>`) and `pausedIssueNumbers(pauses, issues, containerTypes)`
(`src/goalPause.ts`) expands the rows into the numbers actually held — the Feature and, through
`cascadeToChildren`, every descendant beneath it. A paused ref the world snapshot no longer holds
still pauses itself: the hold works over an aged-out world, exactly as the watch toggle does.

**That cascade is shared with the priority flag** (`src/issueRelations.ts`, over `watchCascadeTargets`),
and deliberately: a Feature paused and a Feature expedited have to name the same span of work.
→ [dispatch](dispatch.md#a-flag-on-a-container-covers-the-work-under-it)

The gate is `policy.pausedIssues` on `IssuePickupPolicy`, read by `isIssuePickupEligible` and by
`issuePickupStatus`, which answers with its **own** status word, `paused` — never folded into
`unwatched`, because those are the two readings a pause exists to keep apart.

## The pause set is folded in per cycle

`RuleDispatcher.stageContext` builds `pausedIssues` from `ctx.goalPauses` on **every** cycle rather
than reading it off the boot-time policy, and `stateSnapshot` does the same for the cockpit's lens. The
policy is assembled once in `src/system/system.ts` and lives for the process; a pause snapshotted into it
would leave the fleet dispatching under a Feature an operator paused ten minutes ago, and nothing about
that is red — it is the same shape as the worktree pool's cap, which is read by reference for the same
reason ([worktrees](worktrees.md#exhaustion)).

## A pause withholds work, so it is said out loud

Withholding is the quietest failure this harness has ([story-sequencing](story-sequencing.md#fail-open)), so a
pause is countable everywhere it acts: the goal's pickup status names it, and the board's header
carries `· N paused` beside the feature count. A pause with no date has **no expiry** — a clock that
un-paused on its own would put a Feature back on the fleet with nobody having asked — which is exactly
why the count has to be visible: the only thing that ends it is a person seeing it.

The feature board's toggle is `POST /api/features/:number/pause`
([http-api](http-api.md#post-apifeaturesnumberpause)); any goal is snoozed from its own page
([below](#the-goal-page)).

**A pause holds issue pickup, and nothing else.** Pull requests already open under a paused Feature go
on being worked, because what is acted on there is the PR's own watch tag ([pull-requests](pull-requests.md)),
and abandoning an open PR mid-flight is not what "pause" says. The hold is on new work starting.

## How long it lasts

The goal page offers three lengths: _until tomorrow_ and _for a week_, each ending at 9am local
time on the day it lands on, and _until I wake it_. A dated snooze ends on its own: `listGoalPauses`
reads only the rows whose `until` is null or still to come, so nothing needs to clear it. Its asks
coming back to Needs you is the announcement that it ended. _Wake_ ends it early.

`POST /api/issues/:number/snooze` with `{ snoozed: true, until? }` snoozes (no `until`, or null,
until woken), and `{ snoozed: false }` wakes. An `until` that is not in the future is refused (400).
Snoozing a goal already snoozed replaces its end date.

## Its asks

`buildAskQueue` (`src/asks/queue.ts`) marks every ask whose `goalRef` names a snoozed goal
`standing: false` with `snoozed: { until }`. Every reader that drops a row that is not standing —
the cockpit's Needs you, the queue Claude Code walks, the listener — drops these without knowing
about snoozes. The line reads them back off the shipped `asks` to say how many are set aside.

## On the line

On Needs you a snoozed goal's train ([needs-you](needs-you.md#the-line)) has the state `snoozed`:

- its run is a dim, dashed grey, and its label is faded with _snoozed_ or _snoozed until Tue 15 Dec_
  beside the name;
- a dim robot stands where its dot or signal would (`Asleep`), eyes shut, in a nightcap, with small z's
  drifting off it, and a count where more than one ask is set aside. Pressing it opens the goal, where
  _Wake_ is. Where a worker is still out its badge keeps the station and the sleeping robot stands to the
  right of it. Under reduced motion the z's hold still;
- it sorts after the other goals of its feature, so the trains that need the operator come first;
- it carries no signal, so none of its asks is put in front.

## The goal page

_Snooze_ sits in the goal header's _Steer the work_ row beside _Prioritise_
(`web/src/console/goalSnooze.tsx`): a menu of the three lengths. On a snoozed goal it is _Wake_,
whose title says when the snooze ends.

## The asks vital

Each ask record carries the stretches its goal was snoozed, its own and a container's
(`snoozeStretches`, `src/goalPause.ts`), named through the escalation's task origin (else the `originRef` in its context, which a
supervisor's card carries), the human task's origin or the proposal's ref. `waitedMs` (`src/insights/askRecords.ts`) is raised to settled, less
the snoozed part; an ask whose goal is still snoozed stops its clock from the snooze on. The vital's
median, its oldest open wait, the trend, the records table and the _asks wait_ finding's parked cost
all read it ([insights](insights.md#vitals)).

## The record

`goal_pause_spans` keeps one row per stretch: when it began and when it ended, which is the snooze's
date until it is woken early. The pause row itself is deleted on wake; the spans are what the asks
vital reads.
