# From answers to config

How each answer in Step 3 becomes config. **P** = personal (`lubbdubb.config.json`), **T** = team
(`lubbdubb.project.json`). Leave a key out when the default fits. Full reference:
`docs/spec/configuration.md` and `docs/spec/configuration.md`.

## The target

| Answer                   | Key                                                         | Layer | Default / note                        |
| ------------------------ | ----------------------------------------------------------- | ----- | ------------------------------------- |
| Where the repo is        | `repoRoot`                                                  | P     | this clone; never in the project file |
| Code on GitHub           | `integrations.sourceControl: "github"`, `github.owner/repo` | T     | `fake`                                |
| Code on Azure DevOps     | `integrations.sourceControl: "azure"`, `azureDevOps.*`      | T     | `fake`                                |
| Issues on GitHub / Azure | `integrations.issues`                                       | T     | `fake`                                |
| Who they are             | `userId` — GitHub login, or Azure UPN                       | P     | unset; checked live, never guessed    |
| Integration branch       | `defaultBranch`                                             | T     | `"main"`; not auto-detected           |

## Intake and ranking

| Answer                                    | Key                                                                             | Layer | Default / note                                      |
| ----------------------------------------- | ------------------------------------------------------------------------------- | ----- | --------------------------------------------------- |
| Solo on this repo                         | `ownWorkOnly: true`                                                             | T     | `true`                                              |
| Team, everyone's tagged work is fair game | `ownWorkOnly: false` — only if one fleet works the repo                         | T     | two fleets both cut `issue/<n>` branches            |
| Their own tag name                        | `labelPrefix`                                                                   | T     | `"lubbdubb"` → `lubbdubb-watch`                     |
| Priority labels they already use          | `issuePriorityLabels` (label → weight)                                          | T     | `priority:high/medium/low`                          |
| Azure states: ready, doing, in review     | `issuePickupStates`, `issueInProgressState`, `issueInReviewState`               | T     | unset; don't list the doing state in pickup         |
| Azure states: done, not planned           | `issueCompletedState`, `issueNotPlannedState`                                   | T     | unset; neither may be a pickup state                |
| Azure process template's item types       | `issueContainerTypes`, `issueParentedTypes`, `issueFilingTypes`, `issueBugType` | T     | Agile names; Basic process: `issueBugType: "Issue"` |
| Ranking by customer impact, goals, usage  | `lubbdubb-priorities` skill; `priorities.mcpConfig`                             | T     | turn on, built-in weighting                         |

## Quality gates

| Answer                                     | Key                                                                 | Layer | Default / note                                                                          |
| ------------------------------------------ | ------------------------------------------------------------------- | ----- | --------------------------------------------------------------------------------------- |
| A check the fleet should fix               | `ci.checks[]: { match, onFailure: "dispatch", guidance? }`          | T     | `[]` = every red check gets an agent                                                    |
| A check that's flaky                       | `onFailure: "dispatch"` with guidance "reproduce first"             | T     |                                                                                         |
| A check that isn't theirs (infra, preview) | `onFailure: "ignore"` or `"escalate"`                               | T     |                                                                                         |
| Fleet reviews its own PRs first            | `review.enabled: true`                                              | T     | `false`                                                                                 |
| Bots with their own accounts               | `review.machineAuthors` (regexes over the login)                    | T     | `["\\[bot\\]$"]`                                                                        |
| Claude posts under people's own accounts   | `review.machineMarkers: ["<!-- bot -->"]`; that Claude adds it      | T     | `[]`; → `docs/spec/review-thread-authors.md#a-machines-comment-under-a-persons-account` |
| …and on Azure, stamps a thread property    | `review.machineThreadProperties` (`Key` or `Key=Value`)             | T     | `[]`                                                                                    |
| Replies to reviewers wait for approval     | `sendPrRepliesWithoutApproval: false`                               | P/T   | `true`                                                                                  |
| Commands agents may run beyond the default | `agentAllowedTools` (e.g. `Bash(cargo:*)`) — never via `claudeArgs` | T     | npm/npx/pnpm/yarn/node/git/gh + read tools                                              |

## After the merge

| Answer                                            | Key                                                         | Layer | Default / note                                    |
| ------------------------------------------------- | ----------------------------------------------------------- | ----- | ------------------------------------------------- |
| Environments, and how to read the deployed commit | `environments[]: { name, at }` — `at` prints a SHA          | T     | `[]`; file only, written by hand                  |
| What an arrival should do                         | `environments[].arrival: { opens, comment, workItemState }` | T     | → `docs/spec/environments.md`                     |
| Telemetry to watch after release                  | `watch-release` skill; `environments[].watch`               | T     | → `docs/spec/post-merge.md#the-post-deploy-watch` |
| App errors to triage                              | `environments[].errors`                                     | T     | → `docs/spec/app-errors.md`                       |
| One local dev environment to bring up             | `localRun.instruction`, `localRun.url`                      | T     | unset; → `docs/spec/local-runs.md`                |
| How long to watch at most                         | `supervisor.maxWatchMs`                                     | T     | 21 days                                           |

## Trust and cost

| Answer                              | Key                                           | Layer | Default / note                             |
| ----------------------------------- | --------------------------------------------- | ----- | ------------------------------------------ |
| First run, want to watch it         | `maxConcurrentAgents: 1`, `startPaused: true` | P     | `3`; remove `startPaused` after first boot |
| Supervisors should judge better     | `supervisor.model` (e.g. `"sonnet"`)          | P     | `"haiku"`; roughly 10× cost per wake       |
| Different models per kind of work   | `agentModels`                                 | P     | unset = no `--model` flag                  |
| Daily standup update                | `standup.enabled`, `standup.time`             | P     | → `docs/spec/standup.md`                   |
| Turn off features or modules owners | `supervisor.feature`, `supervisor.module`     | T     | `true`                                     |

## Sources and signals

| Answer                               | Key                                         | Layer | Default / note                      |
| ------------------------------------ | ------------------------------------------- | ----- | ----------------------------------- |
| MCP servers that reach their sources | `sources.mcpConfig`, `sources.tools`        | T     | → `docs/spec/feature-supervisor.md` |
| Slow-moving signals (goals, usage)   | `lubbdubb-signals` skill, `signals.enabled` | T     | → `docs/spec/signals.md`            |
| Teams chats to capture               | `inboxTeams.*`                              | P     | → `docs/spec/inbox.md`              |
