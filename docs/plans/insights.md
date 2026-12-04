# Build plan — Insights ([25](../spec/25-insights.md))

Deleted by the change that lands the last stage, with `docs/proposals/insights.md`. Each stage lands
with its spec update (markers removed), tests at the `buildSystem` seam, and a green `npm run check`.

## Stage 1 — Count, and the new page

The smallest useful slice: the page answers "where did the week go" with true numbers, and the old
tabs are gone.

1. **`agent_spans`** — new table and store module; `AgentManager` opens a span on start/resume and
   closes it on park, end and shutdown; boot closes spans a crash left open at the agent's last seen
   time. Fallback to `agents.started_at`/`ended_at` for older rows.
2. **`send_backs`** — new table, written at each send-back: a person's review requesting changes
   (stored now rather than folded into `approved`), a verdict or proof plan sent back, a failed
   validation reading, a reopen after merge (a new `issue_reopened` world event).
3. **Counting** (pure, in `src/insights/`): agent time by goal, feature, module and kind; the four
   vitals, each with last week's value. Reuse `rollUpIssueSpend`'s origin → goal walk,
   `allowanceInsights` runway, `operatorInsights` answer times.
4. **Route** `GET /api/insights` and wire type `InsightsPage`.
5. **Trends**: the same counters run per week for twelve weeks; the verdict (better / worse /
   steady, converging / spreading); review-comment time by area and person vs bot until labels.
6. **Page**: heading, vitals, effort bars, trends, checked-and-fine (every check that will become a finding,
   drawn as fine), Records with CSV.
7. **Delete**: the eight tabs, pool scope, window bar, their routes, the Insights-only builders
   (`apiErrorInsights`, `surfaceReachInsights`, `spendTrend`, the GET half of
   `usage.ts`; `reviewLabelInsights` stays for the review trend), web helpers, `Place` fields, `demoInsights.ts` rewritten for the new read, and their
   tests. Keep `POST /api/usage/events` and the builders the pool digest, burn watch, state snapshot,
   features and tickets routes use. knip flags leftovers: drop exports.
8. Config `insights.bugLabels`. Spec 09 and v1 17's replacement noted in 25.

## Stage 2 — Scripted findings

`src/insights/findings.ts`: each detector in 25's table that needs no label, its cost, its actions,
merged by subject, ranked. Actions wired to existing controls (Needs you, priority flag, pause,
`ticketFiler` with the watch label, setup check, a job). Acting records the action on a `findings`
row. Filed by _LubbDubb_.

## Stage 3 — Labels (with roadmap stage 5)

1. Gaps: a supervisor's question reaching the operator carries a gap label and line
   (`forward_question`, the feature's and module's `forwardUnhandled`). Required argument on the
   tool, with `other` always valid; a new tool argument, not a prompt sentence.
2. Send-back reasons: the goal's supervisor labels a send-back on its next wake (`label_send_back`).
3. Review-comment kind: a label argument on the worker's thread-reply tool, stored beside
   `pr_thread_labels`; the review-comments trend stacks by it, and the rising-kind finding.
4. Provisional labels, approve / reject-and-fold on the page, caps, the `other` share finding, the
   gap finding. Roadmap stage 5 moves to Started.

## Stage 4 — Supervisors judge

1. Retire a module supervisor with no live feature (spec 24's open item, roadmap stage 4 item 4).
2. `count_tripped` events to the owner (module, feature, fleet); `finding_write` tool on each; the
   weekly look carries the module's counts. "Filed by" on each finding.

## Stage 5 — Before and after

A finding acted on becomes a 14-day check owned by its filer; one wake at the end; drawn under
checked and fine, or the finding returns.

Then: delete this plan and the proposal; update `docs/README.md` (plans none open, proposals list),
the roadmap (stage 5 progress), mission's "Not built yet", `feature-timeline.md`.
