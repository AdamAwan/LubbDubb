# 35 — GitHub provider: linking PRs from cross-references

The GitHub provider reads issue timelines to find the last PR that cross-referenced each issue. This is
used to link an issue with its PR (the linked work item), and several readers rely on that link: issue
pickup skips issues already claimed by their linked PR, and PR renames link to the wrong issue if the
linked PR number names a PR in another repository.

A GitHub timeline can include cross-references from any repository. When PR #5 from another repository
mentions this issue, the timeline includes that cross-reference. If this repository also has a PR #5,
the harness would treat this issue as already claimed by the wrong PR.

This spec replaces the `linkedPrNumber` description in [v1 03-world-model](../v1/03-world-model.md#174)
and clarifies the behaviour of `linkedPrFromTimeline` from [v1 15-integrations](../v1/15-integrations.md#626).

## Invariants

- **`linkedPrNumber` only names a PR from this repository**, not from a fork or another repository. →
  [§](#linking-prs-from-the-timeline) · `test/githubIntegration.test.ts`
- **Case-insensitive repository matching on `owner/repo`**, so `AdamAwan/LubbDubb` and `adamawan/lubbdubb`
  are treated as the same repository. → [§](#linking-prs-from-the-timeline) ·
  `test/githubIntegration.test.ts`

## Linking PRs from the timeline

`OctokitGitHubApi.listIssueTimeline` reads GitHub's timeline events for an issue and extracts
`sourcePrNumber` from cross-referenced events. A cross-reference event carries `source.issue.repository_url`,
which names the repository the PR lives in. The code checks whether that URL names this repository
(case-insensitive), and only sets `sourcePrNumber` if it does:

```typescript
if (issue && issue.pull_request && this.isThisRepo(issue.repository_url)) {
  sourcePrNumber = issue.number;
}
```

`isThisRepo` builds the expected URL from `this.owner` and `this.repo` (the repository configured in
the OctokitGitHubApi instance) and matches case-insensitively:

```typescript
private isThisRepo(repositoryUrl: string): boolean {
  return repositoryUrl.toLowerCase().endsWith(
    `/repos/${this.owner}/${this.repo}`.toLowerCase(),
  );
}
```

This keeps PRs opened _from_ a fork _into_ this repository (their `repository_url` is this repository's
after they are created as a PR in this repository). It filters out cross-references from other
repositories and forks.

`linkedPrFromTimeline` then finds the last non-null `sourcePrNumber` by iterating the timeline once,
implementing last-non-null-wins, so it returns the final linked PR number.
