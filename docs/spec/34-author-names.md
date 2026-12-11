---
summary: 'Azure authors read as display names, never email addresses; identity still compares `uniqueName`'
owns:
  - src/integrations/azure/botPulls.ts
---

# 34 — An author reads as a name

Every author the Azure DevOps provider reports — a pull request's, a review thread's and each of its
replies', a work item comment's — reads as the person's **display name**, falling back to their
`uniqueName` only where the provider gives no display name.

On Azure DevOps `uniqueName` is usually an email address. v1 read pull request authors by display
name (`azAuthorName`) but review-thread and work item comment authors by `uniqueName`, so every
`pr-review-comment` dispatch, every `world_read("pr", …)` and every pulled discussion named each
reviewer by email. A project hook that refuses a prompt carrying an address then blocked the review
dispatch outright.

This adds to v1 07 [Review threads](../v1/07-pull-requests.md#review-threads), which never said what
an author reads as; everything else that section says is unchanged and still read there.

## Invariants

- **A review dispatch for an Azure pull request names no reviewer by email address** where Azure gives a display name. → [§](#what-an-author-reads-as) · `test/azureReviewAuthors.test.ts`
- **The display name is what is shown; `uniqueName` is what is compared.** Whose pull request it is, which reviewer is the viewer, and whether a revision was the viewer's all still compare `uniqueName`. → [§](#identity-is-still-the-unique-name) · `test/prOwnership.test.ts`

## What an author reads as

`azAuthorName` (`src/integrations/azure/botPulls.ts`) is the one reading: the display name, or the
`uniqueName` when the display name is empty or absent. `buildReviewThreads` applies it to a thread's
root and every reply, so `PrReviewThread.author`, each reply's `author` and the `PrComment.author`
folded from them carry it — and with them the review prompt and `world_read("pr", …)`. Work item
comments (`RestWorkItemComments.list`) prefer the display name the same way.

GitHub is unchanged: its author is the login, which is not an address.

## Identity is still the unique name

A display name is not unique and can change, so nothing compares one. Ownership (`viewerAuthored`),
reviewer assignment and revision authorship read `authorUniqueName` / `uniqueName` as before, and
whether a review reply is the fleet's stays a record, never an author
([v1 07](../v1/07-pull-requests.md#attribution-is-a-record-never-an-identity)).
