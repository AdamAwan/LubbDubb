# 36 — Linking a PR from a cross-reference

A GitHub issue's `linkedPrNumber` is read off the issue's timeline: the last pull request that
cross-referenced it. But a timeline carries cross-references from **any** repository, so a pull
request in some unrelated repository that mentions `AdamAwan/LubbDubb#1033` lands in that issue's
timeline too. v1 counted it. If this repository happens to have a pull request of the same number,
the issue reads as claimed by the wrong one: issue pickup skips an issue that nothing is working
([v1 06](../v1/06-issue-pickup.md#openprforissue)), and a rename names the wrong issue.

Only a pull request in this repository may be the linked one.

This narrows the `linkedPrNumber` reading of v1 03 [`Issue`](../v1/03-world-model.md#issue) and v1 15
[The `github` provider](../v1/15-integrations.md#the-github-provider); the stickiness that section
states is unchanged.

## Invariants

- **Only a pull request in this repository can become `sourcePrNumber`.** A cross-reference from another repository, including a fork, reads as no link at all rather than as a pull request of that number here. → [§](#reading-the-timeline) · `test/githubIntegration.test.ts`
- **The repository is matched case-insensitively.** GitHub does not case the owner or the name consistently between the configured value and the `repository_url` it reports, so a case difference must not read as a different repository. → [§](#reading-the-timeline) · `test/githubIntegration.test.ts`

## Reading the timeline

`OctokitGitHubApi.listIssueTimeline` sets `sourcePrNumber` on a `cross-referenced` event only when
the source is a pull request **and** its `source.issue.repository_url` ends with
`/repos/<owner>/<repo>` for the configured repository, both sides lowercased. Everything else maps to
`null`, which `linkedPrFromTimeline` skips on its way to the last non-null number.

A pull request opened _from_ a fork is kept: it is created in this repository, so its
`repository_url` is this repository's. What is dropped is a pull request that lives elsewhere.
