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

A snooze is the goal pause v1 built for Features ([`docs/v1/06-issue-pickup.md`](../v1/06-issue-pickup.md#pausing-a-feature-which-is-not-un-watching-one)),
reached from any goal and taken further. This document replaces that section where the two differ:
a pause may now carry an end date, and it reaches the asks and the asks vital as well as pickup.

## Invariants

- **A snoozed goal is not picked up**, nor is anything under it: a snooze is the goal pause, and cascades as it does. → [§](#what-a-snooze-does) · `test/featurePause.test.ts`
- **A snooze lasts until the operator wakes the goal or, where it has one, until its date**; a dated snooze that has passed holds nothing. → [§](#how-long-it-lasts) · `test/snooze.test.ts`
- **A snoozed goal's asks are not standing**: they leave Needs you, the top bar's count, the one-at-a-time order and Claude Code's queue, and are still shipped, marked `snoozed`. → [§](#its-asks) · `test/snooze.test.ts`
- **A snoozed goal stays on the line, dimmed, last in its group, with a sleeping mark in place of its signal** that opens the goal. → [§](#on-the-line) · `test/snooze.test.ts`
- **Time an ask's goal spent snoozed is not counted as a wait** in the asks vital, its trend, its finding or its records table. → [§](#the-asks-vital) · `test/snooze.test.ts`
- **Every stretch a goal was snoozed is kept after it ends.** → [§](#the-record) · `test/snooze.test.ts`

## What a snooze does

A snooze is a `goal_pauses` row on the goal's root origin (`issue:<n>`), the same row the feature
board's pause writes. So everything v1 says the pause does still holds: nothing is picked up for the
goal or any story under it, its tracker labels are untouched, and pickup reads it as `paused`. What
v2 adds is where the snooze shows: on the goal (`Issue.snoozed`, its own or a container's),
on its asks and on the line.

It does not shelve a worker parked on one of the goal's questions. Only the goal's supervisor
shelves ([shelving](shelving.md)); a worker that is still out keeps its badge on the line.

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
- a 💤 mark stands where its dot or signal would, with a count where more than one ask is set aside.
  Pressing it opens the goal, where _Wake_ is;
- it sorts after the other goals of its feature, so the trains that need the operator come first;
- it carries no signal, so none of its asks is put in front.

## The goal page

_Snooze_ sits in the goal header's _Steer the work_ row beside _Prioritise_
(`web/src/console/goalSnooze.tsx`): a menu of the three lengths. On a snoozed goal it is _Wake_,
whose title says when the snooze ends.

## The asks vital

Each ask record carries the stretches its goal was snoozed, its own and a container's
(`snoozeStretches`, `src/goalPause.ts`), named through the escalation's task origin, the human task's
origin or the proposal's ref. `waitedMs` (`src/insights/askRecords.ts`) is raised to settled, less
the snoozed part; an ask whose goal is still snoozed stops its clock from the snooze on. The vital's
median, its oldest open wait, the trend, the records table and the _asks wait_ finding's parked cost
all read it ([insights](insights.md#vitals)).

## The record

`goal_pause_spans` keeps one row per stretch: when it began and when it ended, which is the snooze's
date until it is woken early. The pause row itself is deleted on wake; the spans are what the asks
vital reads.
