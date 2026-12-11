---
summary: 'Who a review thread is by: an Azure author read as a display name, and a machine’s comment told apart under a person’s account'
area: integrations
owns:
  - src/integrations/azure/botPulls.ts
  - src/review/authors.ts
---

# Review-thread authors

Who a review thread, a pull request or a work item comment is by: the name an author reads as, and
whether that author is a person or a machine. This adds to v1 07
[Review threads](../v1/07-pull-requests.md#review-threads), which does not say what an author reads
as, and adds two sources to v1 18
[Telling a person from a machine](../v1/18-observability.md#telling-a-person-from-a-machine), beside
the project's stamp (`review.publishedThreadProperty`); everything else those sections say still
holds.

## Invariants

- **A review dispatch for an Azure pull request names no reviewer by email address** where Azure gives a display name. → [§](#what-an-author-reads-as) · `test/azureReviewAuthors.test.ts`
- **The display name is what is shown; `uniqueName` is what is compared.** Whose pull request it is, which reviewer is the viewer, and whether a revision was the viewer's all still compare `uniqueName`. → [§](#identity-is-still-the-unique-name) · `test/prOwnership.test.ts`
- **A thread whose opening comment matches a `review.machineMarkers` pattern, or which carries a `review.machineThreadProperties` entry, is recorded as a machine's.** → [§](#the-two-sources) · `test/reviewThreadLabels.test.ts`
- **Both are folded in at record time, like the stamp.** They are facts about the thread as the agent answered it, stored in `pr_thread_labels.author_is_bot`. A list changed later applies to threads answered from then on, not the back-catalogue. → [§](#when-it-is-read) · `test/reviewThreadLabels.test.ts`
- **Nothing declared claims nothing.** Both default to `[]`. → [§](#the-two-sources) · `test/reviewThreadLabels.test.ts`

## What an author reads as

Every author the Azure DevOps provider reports — a pull request's, a review thread's and each of its
replies', a work item comment's — reads as the person's **display name**, falling back to their
`uniqueName` only where the provider gives no display name. On Azure DevOps `uniqueName` is usually
an email address, and a project hook that refuses a prompt carrying an address would block the review
dispatch outright.

`azAuthorName` (`src/integrations/azure/botPulls.ts`) is the one reading: the display name, or the
`uniqueName` when the display name is empty or absent. `buildReviewThreads` applies it to a thread's
root and every reply, so `PrReviewThread.author`, each reply's `author` and the `PrComment.author`
folded from them carry it — and with them the review prompt and `world_read("pr", …)`. Work item
comments (`RestWorkItemComments.list`) prefer the display name the same way.

GitHub is unchanged: its author is the login, which is not an address.

## Identity is still the unique name

A display name is not unique and can change, so nothing compares one. Ownership (`viewerAuthored`),
reviewer assignment and revision authorship read `authorUniqueName` / `uniqueName`, and
whether a review reply is the fleet's stays a record, never an author
([v1 07](../v1/07-pull-requests.md#attribution-is-a-record-never-an-identity)).

## A machine's comment under a person's account

Some teams have no bot accounts. A person runs Claude, and what it posts goes up under **their own
login**. The provider reports a person, no `machineAuthors` pattern can tell the two apart, and the
Insights page would count the machine's comments as the person's
([insights](insights.md#people-and-bots)). So a project can declare what a machine's comment carries,
rather than who posted it.

### The two sources

`threadMarkedMachine` (`src/review/authors.ts`) answers both.

1. **A marker** — `review.machineMarkers`, regular expressions over the body of the thread's
   **opening** comment. The usual one is a hidden HTML comment the team's agent adds to whatever it
   posts, such as `<!-- bot -->`: neither GitHub nor Azure DevOps shows it, and it works on both. A
   pattern that does not compile is skipped. The marker has to be on every comment the agent posts:
   one without it counts as the person's.
2. **A thread property** — `review.machineThreadProperties`, Azure DevOps's per-thread property bag,
   set when the thread is created and never shown. `Key` matches any value, `Key=Value` only that
   value. GitHub has no thread properties, so there the marker is the whole of it.

Only the opening comment decides, because the author of a thread is its opening comment's author
(`PrReviewThread.author`): a reply is not what was counted.

### When it is read

`AgentToolDesk.threadAuthorIsMachine` asks, in order: the provider's own word, the stamp
(`threadStamped`), then `threadMarkedMachine`. The first that says machine wins; none saying leaves
`null`, and `review.machineAuthors` decides at read time. Both keys belong in
`lubbdubb.project.json` beside `machineAuthors`: what a repository's machines leave on a comment is a
fact about that repository.
