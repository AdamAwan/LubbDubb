# Build plan — Insights ([25](../spec/25-insights.md))

Deleted by the change that lands the last stage, with `docs/proposals/insights.md`. Each stage lands
with its spec update (markers removed), tests at the `buildSystem` seam, and a green `npm run check`.

## Stage 1 — Count, and the new page

Done: the page, agent spans, send-backs, the vitals, effort and trends, checked and fine, records,
and the old tabs, routes and builders deleted.

## Stage 2 — Scripted findings

Done: `src/insights/findings.ts` with a detector for each finding in 25's table that needs no label,
merged by subject and ranked; actions through `POST /api/insights/findings/act` (Needs you, the
priority flag, the goal pause, `ticketFiler` with the watch label, setup, the goal's proof); each act
a `findings` row. Left open: the flaky-check finding and its _hand to the fleet as a job_ action
need each check's verdict with its head commit, which nothing records yet.

## Stage 3 — Labels (with roadmap stage 5)

Done: `labels` and `label_uses`; the gap on feature and module `forward_question` (required) and
on every automatic forward (`other` with the first line, or the feature's gap); `label_send_back`
and the wake's _Send-backs to label_; `kind` on `reply_to_review`, which the review-comments trend
and the rising-kind finding read; proposals within the caps, approve / reject-and-fold and removal
of an unused label on the page; the same-gap and `other` findings; the labels record. Roadmap stage 5
is Started. Left open: a goal's own `ask_operator` with no feature above it records no gap.

## Stage 4 — Supervisors judge

Done: a module supervisor with no live feature retires, passing its open questions on first, and a
later feature brings it back; `count_tripped` to each finding's owner (feature, module, fleet) once
per trip, counted at the end of a cycle at most every half hour; `finding_write` on each, refused off
its own subjects; the weekly look carries the module's counts and the module may file on itself;
"filed by" on each line, the demo drawing a supervisor's.

## Stage 5 — Before and after

A finding acted on becomes a 14-day check owned by its filer; one wake at the end; drawn under
checked and fine, or the finding returns.

Then: delete this plan and the proposal; update `docs/README.md` (plans none open, proposals list),
the roadmap (stage 5 progress), mission's "Not built yet", `feature-timeline.md`.
