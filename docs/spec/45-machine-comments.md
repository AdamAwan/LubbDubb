---
summary: "A marker in the comment or an Azure thread property counts a review thread as a bot's"
owns:
  - src/review/authors.ts
---

# 45 — A machine's comment under a person's account

Some teams have no bot accounts. A person runs Claude, and what it posts goes up under **their own
login**. The provider reports a person, no `machineAuthors` pattern can tell the two apart, and the
Insights page counts the machine's comments as the person's
([25](25-insights.md#people-and-bots)). So a project can declare what a machine's comment carries,
rather than who posted it.

This adds two sources to v1 18 [Telling a person from a machine](../v1/18-observability.md#telling-a-person-from-a-machine),
beside the project's stamp (`review.publishedThreadProperty`); everything else that section says is
unchanged and still read there.

## Invariants

- **A thread whose opening comment matches a `review.machineMarkers` pattern, or which carries a `review.machineThreadProperties` entry, is recorded as a machine's.** → [§](#the-two-sources) · `test/reviewThreadLabels.test.ts`
- **Both are folded in at record time, like the stamp.** They are facts about the thread as the agent answered it, stored in `pr_thread_labels.author_is_bot`. A list changed later applies to threads answered from then on, not the back-catalogue. → [§](#when-it-is-read) · `test/reviewThreadLabels.test.ts`
- **Nothing declared claims nothing.** Both default to `[]`. → [§](#the-two-sources) · `test/reviewThreadLabels.test.ts`

## The two sources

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

## When it is read

`AgentToolDesk.threadAuthorIsMachine` asks, in order: the provider's own word, the stamp
(`threadStamped`), then `threadMarkedMachine`. The first that says machine wins; none saying leaves
`null`, and `review.machineAuthors` decides at read time as before. Both keys belong in
`lubbdubb.project.json` beside `machineAuthors`: what a repository's machines leave on a comment is a
fact about that repository.
