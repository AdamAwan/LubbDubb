# Build plan — Insights ([25](../spec/25-insights.md))

Deleted by the change that lands the last stage, with `docs/proposals/insights.md`. Each stage lands
with its spec update (markers removed), tests at the `buildSystem` seam, and a green `npm run check`.

## Stage 1 — Count, and the new page

Done: the page, agent spans, send-backs, the vitals, effort and trends, checked and fine, records,
and the old tabs, routes and builders deleted. What 25 still marks unbuilt is stages 2–5. Carried
into stage 2: the flaky-check finding needs each check's verdict with its head commit, which
nothing records yet.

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
