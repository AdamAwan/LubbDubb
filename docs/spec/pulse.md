---
summary: "Per-pass cadence, what each pass did, and the scan countdown's card"
area: core
owns:
  - src/system/{pulseDesks,pulseLedger}.ts
  - web/src/console/PulseTip.tsx
  - web/src/view/pulseView.ts
---

# The pulse

The pulse is the harness cycle ([v1 04](../v1/04-harness-cycle.md)): one read of the tracker, then
every pass in `PULSE_PIPELINE` (`src/system/pulseDesks.ts`) in phase order, the dispatch decision
and the execution. v2 keeps all of that and changes two things. A pass can run **less often than
every cycle**, and the harness **records what each pass did**, which the cockpit shows when you
hover over the scan countdown.

Everything here not restated behaves as v1 04 says.

## Invariants

- **A pass runs when it is on, the cycle has the read it needs, and its cadence has come round, and only then**; the first check that fails is the reason recorded. → [§](#when-a-pass-runs) · `test/pulseCadence.test.ts`
- **A pass with a cadence runs on the first cycle after boot.** A cadence delays the repeat, never the first run. → [§](#cadence) · `test/pulseCadence.test.ts`
- **Every pass names the dependency whose absence turns it off, or says it needs none, and the harness is handed every one of them.** A pass whose dependency is never handed is off for good without anything failing. → [§](#off) · `test/pulseCadence.test.ts`
- **A pass that paces itself is never counted as run by the cockpit.** The card lists it under _own clock_, not among the passes that ran or the slowest. → [§](#in-the-cockpit) · `test/pulseView.test.ts`
- **The ledger is in memory.** A restart runs every pass with a cadence on its next cycle. → [§](#what-each-pass-did) · `test/pulseLedgerRestart.test.ts`

## When a pass runs

For each entry of the phase being walked, `runPulse` asks in order:

1. **Off?** The entry's `uses` names a `PulseDeps` member (by default the one named like the pass
   itself; `null` for a pass that reads only the store). If that member is absent the pass is `off`.
2. **No read?** A `readWorld: true` pass on a cycle that did not read the tracker is `noRead`, as
   in v1.
3. **Not due?** A pass with `every` that ran less than `every` ago is `notDue`.

Otherwise it runs, and the harness records when it started and how long it took.

## Cadence

Cadence lives on the registry entry, not in the desk. A desk that keeps its own finer clock declares
`pacesItself` so the cockpit does not read it as running every cycle. No test can hold this: a clock
kept inside a desk is invisible from the registry.

`every` is in milliseconds. Two passes have one. `pool` (five minutes) fetches the shared pool
document on every pass, and nothing it reads moves faster than that. `trackerFields` (a minute)
writes a goal's fields onto its tracker item ([tracker-fields](tracker-fields.md#the-desk)).

Most passes that make their own outside reads already keep their own clock inside the desk, and
are marked `pacesItself`: `schedules` and `botPrRisks` (cron), `updates`
(`selfUpdate.checkIntervalMs`), `environments` (the health interval), `appErrors` (its read
interval), `discussionPulls` (five minutes per discussion), `retention` and `recordingRetention`
(daily), `cloneUpkeep` (a minute, repack hourly) and `areaPaths` (an hour, retried sooner after a
failure). They run every cycle and return at once when not due.

`reviewedElsewhere` has no clock: it runs the configured command once per pull request needing
review, on every cycle that read the tracker. It is left so because it runs before the dispatch
decision on the same cycle, and a cadence would let a new pull request be dispatched for review
before it is checked.

## Off

The v2 cut left three entries (`notices`, `graduations`, `clusters`) whose desks no longer exist;
they were removed from the registry rather than shown as off for ever.

## What each pass did

`PulseLedger` (`src/system/pulseLedger.ts`), built with the foundation and handed to the harness as `pulseLedger`, keeps for
each pass its last outcome (`ran`, `notDue`, `noRead`, `off`), when it last ran, how long that took,
and for a pass with a cadence when it is next due. `/api/state` ships it as `pulse`, beside the last
cycle's timings (v1 18).

## In the cockpit

Hovering over (or focusing) the scan countdown in the top bar opens a card
(`web/src/console/PulseTip.tsx`, summarised by `web/src/view/pulseView.ts`):

- the countdown's own line: next scan, paused, or held;
- how long the last scan took, and whether it read the tracker or used the last read;
- how many passes ran, with the three slowest, leaving out any that paces itself;
- the passes that pace themselves and were called, under _own clock_: called is all the registry
  can see of them, not whether their own clock let them work;
- how many were skipped, by reason;
- the passes with a cadence that are due soonest;
- the slowest step of the last cycle.
