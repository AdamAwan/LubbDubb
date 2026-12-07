# 37 — The GitHub provider's detail cache

`GitHubSourceControlIntegration`'s per-PR detail cache (`src/integrations/github/sourceControl.ts`)
is keyed on a pull request's `updated_at`, which GitHub does not bump when the harness records its
own reply. The cache used to store the _built_ `reviewThreads` — the answered/ours verdict baked in
at fetch time — so a reply recorded between a fetch and the next read of the same cache entry stayed
"unanswered" until the entry's lane expired (60s hot, 5min cold — [v1 15](../v1/15-integrations.md#reading-less-before-retrying-harder)).
This replaces the caching behaviour that paragraph describes, and the last paragraph of
[v1 07's _Attribution is a record, never an identity_](../v1/07-pull-requests.md#attribution-is-a-record-never-an-identity)
that assumed a fresh derivation on every read; both documents' surrounding rules still hold.

## Invariants

- **The detail cache holds the raw review comments and threads, never the derived `reviewThreads`.** → [§](#what-is-cached) · `test/prReplyAttribution.test.ts`
- **`reviewThreads` is computed from the cache entry's raw data after the cache lookup resolves, on both a hit and a miss, using the current `pr_replies_sent` state.** → [§](#deriving-on-every-read) · `test/prReplyAttribution.test.ts`
- **The `updatedAt` equality gate, the lane expiry and the rule that a failed thread read is never cached are unchanged.** → [§](#what-did-not-change) · `test/prReplyAttribution.test.ts`

## What is cached

`CachedPullDetail` stores `comments: GhReviewComment[]` and `threads: GhReviewThread[]` — the raw
API responses — instead of a built `reviewThreads: PrReviewThread[]`. Everything else about the
entry (approvals, mergeable state, merged, changed files) is still the built value: GitHub bumps
`updated_at` for the writes that change those, so the equality gate already evicts them.

Caching raw only fixes the staleness whose answer is in LubbDubb's own tables. A thread the harness
resolves itself (`resolvePrThread`, which writes `isResolved` on GitHub without bumping the pull
request's `updated_at`) is **not** fixed by this: that bit lives in the cached raw `threads`, and
nothing re-reads it before the lane expires. Closing it needs the entry invalidated when the harness
writes to that pull request, the way the Azure provider drops its cached body after `setPullBody`
(`src/integrations/azure/sourceControl.ts`). Not built.

## Deriving on every read

`pullDetail` first resolves a `CachedPullDetail` — the cached entry on a hit, a freshly fetched one
on a miss — then calls `buildReviewThreads(entry.comments, entry.threads, ourReplyRefs(...))` on
that entry before returning. Because `ourReplyRefs` reads `pr_replies_sent` at call time, a reply
recorded after the entry was cached still shows as answered on the very next read of that same
entry, with no wait for the cache to expire.

## What did not change

The cache still returns a hit only when `p.updatedAt === cached.updatedAt`; the lane's
`hydrationMaxAgeMs` still bounds how long an entry is considered current
(`src/world/readPlan.ts`); and a failed review-thread read (`threads === null`) is still never
written to the cache. A cache hit still issues no extra GitHub API calls — the raw fetch only
happens on a miss.
