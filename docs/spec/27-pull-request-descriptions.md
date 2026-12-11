---
summary: "A description belongs to the pull request it describes, so a part's second one starts undescribed"
owns:
  - src/store/prDescriptions.ts
  - src/store/schema/prDescriptions.ts
  - src/server/routes/prDescriptions.ts
  - web/src/components/{PrDescription,partDescriptions}.tsx
---

# 27 — Pull request descriptions belong to a pull request

A description belongs to **the pull request it describes**, not to the part that opened it.

v1 keyed every description record on the part's origin ref, because a part is a pull request
([v1 07](../v1/07-pull-requests.md#the-operator-writes-the-description)). A part is a pull request
_at a time_: restart it from the plan sheet, or close its pull request on the provider so it goes
back to `ready`, and the same part opens a second one. Everything the first carried — the operator's
text, the push and check stamps, the agent's draft — was then read as the second one's, so the second
was never described: nothing was pushed to it, nobody was asked about it, nothing was checked against
its diff, and "Use the agent's draft" was refused as already described.

This document respecifies that keying. It replaces the part-keyed reading in v1 07
[The operator writes the description](../v1/07-pull-requests.md#the-operator-writes-the-description)
and [The agent's draft](../v1/07-pull-requests.md#the-agents-draft); everything else those sections
say — when a description may be written, what refuses one, how it is checked, how it is composed
above the footer — is unchanged and still read there.

## Invariants

- **A part's new pull request starts undescribed**: versions, push and check stamps, and the draft of an earlier pull request of the same part are never read as the new one's. → [§](#a-part-with-a-second-pull-request) · `test/prDescriptions.test.ts`
- **A version is written for the pull request the part has open when it is written**, or for none, and the one it was written for never changes. → [§](#which-pull-request-a-version-is-for) · `test/prDescriptions.test.ts`
- **A version written before any pull request opened reaches the first one that does.** → [§](#which-pull-request-a-version-is-for) · `test/prDescriptions.test.ts`
- **`version` counts the part's whole chain and `supersedes` only the current pull request's**, so a second pull request's first version is numbered without colliding and supersedes nothing — and nothing shows `version` to a person as a count of rewrites. → [§](#the-chain) · `test/prDescriptions.test.ts`
- **Re-recording the same pull request's body changes nothing**: not the chain, not the draft, not the open time the ask is aged by. → [§](#a-part-with-a-second-pull-request) · `test/prDescriptions.test.ts`
- **An earlier pull request's versions are kept, pinned to it**, because what shipped stays readable. → [§](#the-chain) · `test/prDescriptions.test.ts`

## Which pull request a version is for

`pr_descriptions.pr_number` is the pull request a version was written for. It is stamped at the
write from `pr_description_bodies` — the record `open_pr` writes at the open, which is the only
mapping either direction reads — and is **null** where the part has no pull request open.

Null is not unknown: it means _the part's current pull request_, whichever that turns out to be. A
description written from the plan sheet before the part has opened anything is pushed to the first
pull request that opens, which is the behaviour v1 already has
([v1 07](../v1/07-pull-requests.md#it-is-written-against-an-open-pull-request-never-before-one)) and
is why the part, not the pull request, stays the key of the table.

So every read of a version is scoped to the part's current pull request: in scope when the version
names that pull request, or names none. The scope is composed once in `src/store/prDescriptions.ts`
rather than spelled out at each of the eleven reads, because one read left unscoped is this bug alive
on exactly one surface and nothing typechecks that. The join to `pr_description_bodies` is a **left**
one: a part with no body row has nothing out of scope.

### No backfill

The column is nullable and gets no backfill, which is the exception to the rule that a column whose
null means something needs one (`src/store/CLAUDE.md`). Null reads as "the part's current pull
request", and that is what every row written before this change was: a part's description state only
ever belonged to one pull request, because nothing distinguished them. A backfill would write a
number that the reads already infer.

## A part with a second pull request

When `open_pr` records a body for a part that already has one, against a **different** pull request:

- every version of that part not yet stamped is pinned to the pull request coming off record. They
  are the chain that pull request carried, and they stay readable;
- the agent's draft for that part is dropped — `open_pr` records the new one straight after — which
  also clears the hand-over that kept the part from being asked about;
- the body record then names the new pull request, its tail and the time it opened.

All of it in one transaction, because a pinned chain beside an unpinned body record is the same bug
with state that looks fixed.

Dropping the draft row drops with it the sighting the usage metric kept of a draft the operator took
for the first pull request ([v1 34](../v1/34-usage-metrics.md)). That is a count, not a decision, and
a part that restarts inside the digest window loses a day's agent side of it; keeping the row would
mean a hand-over on record for a pull request that is no longer the part's, which is the state the
operator was shown as "already described".

The new pull request therefore has no version in scope: it is undescribed, it appears on the rail as
an ask under its own number, its page offers the agent's draft, and nothing is written above its
footer until somebody describes it.

Recording the **same** pull request again changes none of this — not the chain, not the draft, and
not the time it opened, which is what the describe ask is aged by. A repeated `open_pr` is not a new
pull request, and pinning the live chain to it would strand it: never pushed, never asked about
again.

## The chain

`UNIQUE (origin_ref, version)` is over the part, so `version` keeps counting the part's whole chain
across its pull requests — numbering a second pull request's first version 1 would collide with the
first one's. What the chain _means_ is carried by `supersedes`, which points at the newest version
written for the same pull request and is null for the first of each. So "the first description
somebody wrote for a pull request" is `supersedes IS NULL`, which is what the usage metric counts
([v1 34](../v1/34-usage-metrics.md)).

So `version` is not "the nth rewrite of this pull request's description", and nothing drawing it for
a person may read it that way: a second pull request described once holds version 2 with no history
behind it. What a reader wants there is the length of the chain in scope, which is what the pull
request's page counts.

An earlier pull request's versions are kept. The table is append-only for the reason v1 gives — what
shipped on a pull request stays readable after it has been rewritten — and deleting them on a new
open would discard the text that shipped.

### A version owed to a pull request that was replaced

A version written for the first pull request and never pushed — written while it was open, then the
part restarted before the next pulse — is pinned to that pull request and drops out of the push for
good: never pushed, and never stamped `pr_closed_at` either, because nothing closes a pull request
that is only no longer the part's.

That is deliberate and it is the same answer v1 reaches by another route: a pull request nobody is
going to review is owed nothing
([v1 07](../v1/07-pull-requests.md#a-closed-pull-request-is-owed-nothing)). The alternative is
writing text somebody wrote about one diff onto a different one.

## What the check reads besides the diff

The description check is also handed the stored signal entries on the goal's feature and module and
the unscoped ones, appended to its prompt, and may raise a `gap` tagged `reach` or `missing` from
one. That respecifies the check's inputs in v1 07; how and what it reads is
[20 — Who reads them at review](20-signals.md#who-reads-them-at-review).

## The answers under it

Once a pull request is described, the harness answers the four questions under the description, in
a marked block inside the footer. `descriptionInBody` drops that block as it drops the plan, so it is
never adopted as the operator's text, and every description push composes it back in. That is
[41 — The four questions, answered on a pull request](41-answers-on-a-pull-request.md).
