---
summary: 'The tools agents call back on, identity, transport, the desktop channel, the plugin, what is recorded'
area: core
owns:
  - src/mcp/**
  - src/plugin/**
  - src/agents/{agentToolDesk,agentVerdicts,permissionDesk,agentProgress}.ts
  - src/server/routes/plugin.ts
  - src/system/systemDesktop.ts
---

# The tool channel

`src/mcp/`. Every spawned agent is wired to a tools-only MCP server running **inside the harness**.
**Unconditional** — there is no key to turn it off. It is purely additive: it adds tools an agent may
use and changes nothing about how one is dispatched, parked or finished, and a socket that fails to
bind already degrades to the floor below, which is the only thing an off-switch ever bought.

The channel exists because the sentinels and the file-events hook are both **fire-and-forget**. An
agent can announce, but never receive a value back, never learn that what it sent was rejected, and
never ask a question. `plan.json` is the proof: a structured payload smuggled through an
artifact-detection hook, whose validation failure the planner never hears, costing a whole agent to
discover what a synchronous error would have said in one turn.

## Invariants

- **The server id, the tool names and the `mcp__<key>__<tool>` grants agree, so a tool added to `buildTools` is named in `MCP_TOOL_NAMES`.** Drift yields a connected server whose every call is refused, invisible until an agent needs it. → [§](#launch-flags) · `test/mcpChannel.test.ts`
- **A new tool is placed in `UNIVERSAL_TOOLS` or a `RULE_TOOLS` row.** Unplaced, it is built, granted and callable but in no agent's `tools/list`, and `toolsForRule` failing open means nothing catches it. → [§](#which-tools-an-agent-is-advertised) · _no test_
- **`toolsForRule` fails open — a null or unknown rule is advertised the whole set — and an unadvertised tool stays callable, with the grants left whole.** Folding null into the core alone leaves an agent unable to answer what its prompt asks. → [§](#which-tools-an-agent-is-advertised) · `test/mcpChannel.test.ts`
- **A retired tool name is never removed from `RETIRED_TOOL_NAMES`: it is advertised nowhere, answered with a refusal naming its replacement, and forwards nothing.** A name that is simply gone comes back as an unknown method — a broken channel that appears in no reading. → [§](#retired-tools) · `test/mcpChannel.test.ts`
- **No write tool takes an agent, task or issue argument; the caller is resolved from the credential in `AgentToolDesk.withCaller` and nowhere else.** A tool that re-derived the caller by hand works, right up until it works for the wrong agent. → [§](#identity) · `test/mcpChannel.test.ts`
- **A tool's advertised `inputSchema` is derived from its Zod schema by `toolSchema`, never written as a JSON Schema literal.** Two declarations of one shape drift, and the agent meets a tool that rejects what it just advertised. → [§](#the-advertised-schema-is-derived-never-written) · `test/mcpToolSchema.test.ts`
- **`description_read` and `description_check` live on the desktop channel only and never in the fleet's `buildTools`.** A dispatched agent marking its operator's description of its own change is the conflict of interest the feature removes. → [§](#what-this-channel-must-not-carry) · _no test_
- **`reply_to_review` sends nothing itself: the reply goes through `ActionExecutor.proposeReply` and its authority, and `resolved` rides on that act.** A failed resolve never costs the reply. → [§](#reply_to_review) · `test/agentPrReply.test.ts`
- **A thread whose last word is already the fleet's is refused a further reply.** → [§](#reply_to_review) · `test/reviewReplyRestraint.test.ts`
- **A pending `request_permission` is resolved as a denial when its agent dies.** Otherwise the blocked call hangs `claude` with nobody left to answer it. → [§](#request_permission) · `test/mcpChannel.test.ts`
- **The operator's plugin is installed with `--yes`, not `--json`**, which the current `claude plugin install` does not take. → [§](#installing-it) · `test/plugin.test.ts`

## The tools

`src/mcp/names.ts` lists them, a module under `src/mcp/tools/` defines each, and `src/mcp/tools.ts`
assembles them (see [How a tool is built](#how-a-tool-is-built)).

| Tool                                     | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `plan_submit`                            | Submit a decomposition verdict — the synchronous form of writing `.lubbdubb/plan.json`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `plan_not_needed`                        | The planner's other verdict: this goal is already met, so no plan is written at all. Records the delivery park, writes no plan row. Fenced to `issue:<n>:plan` origins, and refused on a replan. → [planning](planning.md#when-there-is-nothing-to-plan)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `plan_correct`                           | Propose a correction to the plan the agent is working under, when the repository does not match what it assumed. Records a proposal an operator answers; writes nothing, pauses nothing, and does not stop the agent's own part.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `escalate`                               | Ask a question and park: its supervisor hears it first, then the human. The typed form of the WAITING sentinel.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `world_read`                             | Read the harness's own view of a PR or issue.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `request_human_task`                     | Ask for work only a person can do. Files a durable work item, parks nobody, dispatches nobody.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `note_progress`                          | Say in one line what the agent is working on right now.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `link_ticket`                            | File the tracker item for a bug an operator raised: the agent hands over the title and body, or names an existing item it duplicates.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `conclude_work`                          | Say whether the **issue** the agent was dispatched for is finished — or `blocked`, with a reason, when something that is not the goal stopped the agent. The only thing that concludes a ticket in the harness's view.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `appraise_issue`                         | The gate in front of the work: say whether the issue an appraiser was dispatched to judge has a goal that can be worked from. Fenced to `issue:<n>:appraisal` origins.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `report_investigation`                   | The investigator's findings on a bug before it is planned: reproduction, root cause and confidence, locations, blast radius, and a recommendation an operator resolves. Fenced to `issue:<n>:investigate` origins. → [bug-investigation](bug-investigation.md#the-findings)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `assess_issue`                           | The second look: say whether the issue an assessor was dispatched to judge is actually delivered. Fenced to `issue:<n>:assess` origins. On `delivered` its answer asks for the goal's check set as well, where one is still owed — the half of the fold an operator's prompt override cannot drop — and for the post-deploy watch where the verdict left it owed: the verdict itself writes the `watch_plans` row owed where some environment declares a `watch` and the goal is planned and unwatched ([post-merge](post-merge.md#the-assessor-on-delivered-writes-the-checks)). → [validation](validation.md#one-agent-two-outputs)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `conclude_part`                          | Close **one plan part** that finished without a pull request — a report, or the determination that nothing needs building. Fenced to `issue:<n>:part:<slug>` origins.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `open_pr`                                | Open the pull request for the work the calling agent was dispatched to do: branch, base and title come from its own origin, the body from its arguments. → [`open_pr`](#open_pr)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `scratch_append`                         | Leave a note on the shared scratchpad for the issue — or the pull request — this agent is working. Append-only, attributed from the credential. Refused outside an issue's or a pull request's subtree. Takes `note` and an optional `topic` only, and no `decision` ([below](#forks-on-the-pad)).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `scratch_read`                           | Read that pad — every note left by every agent on the goal, oldest first, each fork with its decision. Same access rule as the write. The operator reads the same trail in the cockpit's notepad modal (`GET /api/scratchpads/:ref`), which resolves a ref through the same `padOriginFor`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `plan_prototype`                         | A part's agent reads the planner's prototype of the whole change, the interfaces the parts meet on, and every interface change a sibling has recorded under the pad topic `interfaces`. Read-only. Advertised on `plan-part`, and refused to any caller whose origin is not `issue:<n>:part:<slug>`. → [planning](planning.md#the-prototype-and-the-interfaces)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `discussion_add`                         | Add a note, idea or question to the discussion file of the story the agent is working on — the ref is its own origin, never an argument (an `issue:<n>` subtree, the story behind a `pr:<n>` origin, or the work a `job:<id>` stands in for); anything else is refused, as is `kind: 'decision'`, which is the operator's. Authored `agent <rule>#<task id>`. An open question holds the story's next dispatch. Shares its name with the desktop tool, deliberately — a change to one is checked against the other. → [discussions](discussions.md#what-fleet-agents-write)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `retro_submit`                           | Submit the retrospective for a delivered goal: what shipped, and how the run went. One document — a lesson that outlives the goal goes in the document, for the operator — plus `misses`, the goal's structured misses chosen from a remedy's lists. Fenced to `issue:<n>:retro` origins. → [jobs-and-tickets](jobs-and-tickets.md), [repo-lessons](repo-lessons.md#retrospective-misses)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `feature_summary`                        | Say where a Feature has got to, for the person who asked for it: how far along it is, where it is, what of it is usable today and where, what needs a person, what is left. Five fields, only `standing` required, and short by construction — two sentences of lede and one-line bullets, with the lengths enforced rather than advised. Fenced to `issue:<n>:summary` origins — a working agent has an opinion about one story and no view of the rest. → [cockpit](cockpit.md#the-feature-summary)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `bot_pr_risk`                            | Say how risky one dependency-bot pull request in the batch is to merge — `low`, `medium` or `high` — and a sentence or two on why. The run is resolved from the dispatch origin, so a pull request outside the batch is refused, and the verdict is written against the head the agent was shown. Advice only; nothing is approved or merged from it. → [bot-prs](bot-prs.md#the-risk-summary)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `app_error_triage`                       | Say which candidate goal probably caused one app error group in the triage run (`caused-by`, with `goalRef`), that it is `pre-existing`, or that it is `unclear` — with a confidence, two or three sentences, and the required investigation `note` for a teammate. Fenced to the run resolved from the dispatch origin and to its keys; `caused-by` is refused unless `goalRef` is one of **that group's** candidates, and the refusal names them. Stored per episode; advice drawn beside the link, read by no rule. → [app-errors](app-errors.md#agent-triage)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `app_error_detail`                       | Read the stored sample message and stack of one group in the triage run — the only way either reaches a model — and, where the group's environment declares `errors.detail`, run that query for the group (fingerprint in the env, never the command text) and return its capped output or its failure. Fenced like `app_error_triage`; every read is recorded (`app_error_detail_reads`, with whether the query ran and answered) and drawn on the Errors row. → [app-errors](app-errors.md#the-detail-query)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `dependency_outcome`                     | Say what a failing build on a watched dependency-bot pull request turned out to be: `adapted` (fixed here), `upstream-bug` (the dependency regressed; needs `upstream_url`, takes `fixed_in`), `intended-break` (adapting is a migration) or `unclear`. Advertised on `pr-ci-failing`, refused off a `pr:<n>:ci` origin or on a pull request that is not a bot's, and written against the head the world holds. Anything but `adapted` holds CI dispatches on that head. → [bot-prs](bot-prs.md#when-ci-fails-on-one)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `sequence_submit`                        | Record the order the stories under a Feature should be worked in — one entry per story that waits, the stories it waits on and why, plus the `reason` for the order and the edge the agent would most like argued with. Not priority: an edge says starting early would mean throwing the work away. Fenced to `issue:<n>:sequence` origins, validated against the Feature's own open children, and it **holds nothing** — every story stays eligible until an operator accepts the proposal. → [story-sequencing](story-sequencing.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `report_remedy`                          | Account for one return to a pull request: why CI was red or why a reviewer asked for changes, what settled it, and what would have caught it earlier. Two enums and a line. Fenced to `pr:<n>:ci` and `pr:<n>:comments` origins, which are also where its `kind` comes from. A record that gates nothing; where `lessons.minGoals` is on, its `cause` and `guard` are what the repo-lesson grouping reads. → [observability](observability.md#the-remedies-record)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `lesson_conclude`                        | Finish a repo lesson: `outcome` (`pull_request`, `ticket` or `nothing`), `fix` (`code`, `guard`, `contradiction`, `note`), `title`, `summary`, `reason`. **No `body`**: the harness renders the pull request's description — plain cause and place, every miss's report, then the agent's `summary` and `reason` under their own heading — citing every pull request as a full URL, and labels and watches it; a ticket is filed with the lesson label and no watch label. Fenced to the draft's own task on a `lessons:draft:<id>` origin, once. A `pull_request` for a group another fleet's open or merged lesson already covers opens nothing and settles `nothing`, answering with that pull request's URL. Advertised to `repo-lesson` alone. → [repo-lessons](repo-lessons.md#the-outcome)                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `validation_amend`                       | Correct the validation plan for the goal this agent is working: add or amend checks, withdraw one with a reason, declare a resource. **Merge-only** — an omitted check is untouched. Open to every agent on the goal; refused to the **validation planner**, which has `validation_plan` and speaks for the whole set. → [validation](validation.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `validation_plan`                        | Declare the **whole** validation check set for a delivered goal, with a note saying where it departed from the plan's hint. Omission is withdrawal. Two dispatches may call it — the **assessor** that has just answered `delivered`, and the **validation planner** — declared once in `checkSetAuthoringIssue`, and it is refused from any other origin **and for a goal with no standing delivery**, so a set is never written against code that may still move. Declaring no checks is a complete answer and requires `emptyReason`. Refused outright, naming the flag, where `validation.checkSets` is off — it stays in the assessor's `tools/list` there, and a set no rule would put to anybody is worse than a refusal. → [validation](validation.md#one-agent-two-outputs), [the gate](validation.md#the-authoring-gate)                                                                                                                                                                                                                                                                                                                                                                                     |
| `watch_plan`                             | Declare the **whole** post-deploy watch for a delivered goal, each check on a named source, with a `note` saying where it departed from the plan's hint, an optional per-check `changedFromHint`, and an `emptyReason` if it declares nothing. Omission is withdrawal, except a live check — the operator's own or a plan-time one — whose id it refuses. Writes only where the watch is owed — a `watch_plans` row the `delivered` verdict wrote, or a send-back — or authored and still proposed; refused to a goal with no standing delivery, to one never asked (no row), to one whose watch is already accepted, and where no environment declares a `watch` (`watchHintRequired`, the one answer the MCP deps carry). Nothing it writes is live until the operator accepts the set; each check is dry-run as it is recorded, and what comes back unproven is in the reply. Fenced, in `watchAuthoringIssue`, to the assessor and to `issue:<n>:watch-plan` origins, and advertised on `issue-assess` and `watch-plan`. `watch_declare`, which asked for the watch while the work happened, is [retired](#retired-tools) in its favour. → [post-merge](post-merge.md#the-assessor-on-delivered-writes-the-checks) |
| `local_validation_plan`                  | The test plan for a change being validated on the operator's own machine, with an optional `setup` section for the state it needs, recorded before the environment is even up so the goal's page shows it while the run is happening. → [validation](validation.md#local-validation)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `local_run_read`                         | What the machine's dev environment is doing right now — status, URL, ports, freshness and the session's tail, with the caveat that none of it is the application working. `describeLocalRun`, the same answer the desktop `local_run` gives. Reports only: it cannot start, stop or message anything.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `local_validation_report`                | The reading of a local validation: `passed`, `failed`, `blocked` — could not reach or confirm the environment, which records nothing about the goal — or, on a validation the harness started itself, `skipped` — nothing a user could see — with every state change made to set the plan up. A failure needs findings, because an agent is dispatched to fix them. Refused to every caller but that validation's own agent, by the parse of its origin. → [validation](validation.md#local-validation)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `remote_validation_report`               | Settle the one remote validation run this agent was dispatched to carry out, by saying where the runner's machine-readable report landed and where the artefacts were published — or `blocked`, a reason instead of a report, which records nothing and leaves every row as it was. **It has no field an agent could state an outcome in**: the report file is the only source of row outcomes and the exit code is never read, so a tool with a `result` field would be a tool through which a model's opinion becomes a reading. Refused to every caller but that run's own agent, by the parse of its origin. → [remote-validation](remote-validation.md#the-report-tool)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `remote_validation_listing`              | Say where the runner's own selector listing landed, taken in the read-only checkout the run is carried out in and pinned to the deployed commit, before anything is invoked. The harness parses that file and answers with the selectors that survived — which are the ones the agent then invokes the runner with, and the only ones. **It has no field naming a selector and no count**: a path says where a file is, not what is in it, which is the whole of why a denominator may come through an agent at all. Refused to every caller but that run's own agent, by the parse of its origin, and advertised beside `remote_validation_report` in `RULE_TOOLS['remote-validation']`. → [remote-validation](remote-validation.md#the-report-tool)                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `validation_report`                      | Record the reading of the one validation check this agent was dispatched to run: `passed`, `failed`, or `blocked` — could not run it, which records nothing and returns the check to the operator with the reason. Refused to every caller but that check's own agent, by name. → [validation](validation.md#the-hand-over)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `review_report`                          | Record the fleet's review of the pull request this agent was dispatched to read: `clear`, or `findings` with what it found. **The call is the review** — the merge gate reads this row and never a comment on the provider, so a run that ends without it has reviewed nothing. Refused to any caller whose own origin is not `pr:<n>:review`. → [pull-requests](pull-requests.md#the-fleet-review)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `review_route`                           | Choose which of the project's declared review modes a pull request gets — the triage's verdict, as a **name from an enum** rather than prose, because the reviewer's prompt, charter and model profile are all resolved from it before it runs. A name the project has not declared is refused. Where the project set `review.allowSkip`, it also carries `skip: true` — that the pull request needs no review at all — and that argument is offered **only** on those deployments: the one answer that waives the gate rather than sizing it is not left in front of a triage whose project never opened it. A skip and a mode together is refused, and the reason is required either way, because on a skip the row is the only account of why a change went in unread. Refused to any caller whose own origin is not `pr:<n>:review-triage`. → [pull-requests](pull-requests.md#choosing-how-to-review)                                                                                                                                                                                                                                                                                                             |
| `split_assess`                           | Say whether a pull request the harness measured past `planning.fileBudget` holds one concept or several — the answer a file count cannot give. `coherent` is a record and an ending: nothing happens and nothing asks again, so the reason is the whole account of why a wide pull request was left alone. `split` requires at least **two** named concepts, and its answer is an instruction to propose the plan that separates them with `plan_correct` in the same turn; the recording itself splits nothing, closes nothing and touches no branch. Refused to any caller whose own origin is not `issue:<n>:split:<pr>`, which is also where both the pull request and the issue are read from — the tool takes neither as an argument. → [pull-requests](pull-requests.md#how-wide-a-pull-request-is)                                                                                                                                                                                                                                                                                                                                                                                                             |
| `pr_describe`                            | Write the description of a pull request the operator handed to an agent with no draft to use. The body runs `prBodyRefusal` — the rules `open_pr`'s `body` runs — and is recorded as the part's draft, which `PrDescriptionDesk` pushes above the footer. Refused to any caller whose origin is not `issue:<n>:describe:<pr>`. → [pull-request-descriptions](pull-request-descriptions.md#the-agents-draft)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `description_review`                     | Report what a check of the operator's pull-request description against its diff found — `contradicted` and `gap` findings, the same argument `description_check` takes on the desktop channel, and never text. Recorded with `recordCheck` on the version id the prompt named. Refused to any caller whose origin is not `issue:<n>:describe-check:<pr>`, and for a version that is not that pull request's. → [pull-request-descriptions](pull-request-descriptions.md#every-description-is-checked-without-asking)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `reply_to_review`                        | Hand the harness your reply to a review thread, instead of posting it yourself — say with `resolved` whether the thread is now dealt with, which is the only thing that closes one, and with `about_comment` and `changed_code` what the thread was, which nothing else records. Raises the same `reply_on_pr` act a rule raises and sends nothing: the operator's authority, the harness's signature and the audit row all follow from that. Fenced to `pr:<n>:comments` origins. → [execution](execution.md#where-a-reply_on_pr-comes-from)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `state_declare`                          | Declare or correct the state queries that say whether the data the change writes is shaped right — each with a `presence` query proving the store holds the thing at all, both returning rows and never a count. Merge-only, keyed by id; nothing declared runs until an operator accepts it against one environment. Advertised on `plan-part` and `issue-pickup`, and refused to a caller whose origin names no issue. → [remote-validation](remote-validation.md)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `pr_answers`                             | The four answers about a pull request a reviewer must be able to give, each resting on something or `unknown` with why. Advertised on `pr-answers` alone. → [pull-request-answers](pull-request-answers.md#the-tool)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `evidence_record`                        | Record one reading against a goal's proof plan as an `evidence` event. Advertised on `supervisor-run` and `local-queue-run`. → [post-merge](post-merge.md#evidence)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `local_queue_step`, `local_queue_report` | A local-queue run's steps and its end. Advertised on `local-queue-run` alone. → [local-queue](local-queue.md#what-a-run-records)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `request_permission`                     | Harness-internal. Claude Code calls it via `--permission-prompt-tool` to route an un-allowlisted tool call to the operator. The one tool an agent never calls itself, and the one whose response is **bare** (no `_status`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

There is a **second, separate list** for the desktop channel below — `DESKTOP_TOOL_NAMES`, none of
them the fleet's. See [The desktop channel](#the-desktop-channel).

### The `_status` envelope

**Every** tool response carries `_status` — _except_ `request_permission`, whose response is the bare
`{behavior, …}` verdict Claude's permission parser expects. The envelope is what removes the need for
a polling tool: an agent
that calls anything at all learns its origin, whether a human is currently parked on it, and how its
plan is progressing.

```ts
{
  origin: string | null,
  task: { title, status },
  awaitingHuman: { prompt } | null,
  plan?: { status, parts: { slug, status }[] }   // present when the agent's issue has a plan
}
```

The plan is resolved with `issueSubtreeNumber` (`src/issueOrigins.ts`) for `open_pr`'s reason above: the roll-up is for the
agents working a plan's parts, and the planner that wrote it is the one caller that needs it least.

### `plan_submit`

Arguments `{parts, reason, validation?}` plus the narrative fields. At least one part is required — work that is one pull request is a one-part plan, not a shape of its own.
Refused unless the caller's origin is a planning origin (`planOriginIssue(task.originRef)`). Validated
with the **same** `PlanDocumentSchema` the file path uses; on rejection the reason is returned and
**nothing is written**, so the caller retries against an unchanged plan graph. On success it routes
through the shared `ingestPlanDocument`, and reports `{accepted, status, retired}`.
Wherever some environment declares a `watch`, a document with no `watchHint` is refused here and on the
file path alike — `watchHintRequired`, the test that makes `watchNote` non-empty, reaches both as
`validatePlanDocument`'s option rather than as a second copy of the rule.
→ [post-merge](post-merge.md#the-planner-at-plan-time-writes-a-hint)

A document with no `purpose` is refused here, and so is one that quotes a `criteria` entry as the ticket's
when those words are not on it. Both are this tool's alone: `plan_correct`, the desktop tools and the file
path take a document without a card and keep the one the plan has.
→ [planning](planning.md#what-the-operator-is-shown)

**Every field of the document is on the schema, and the handler passes each one through.** The
handler builds the document field by field rather than forwarding `args`, which is what keeps the
version literal and the origin out of the agent's hands — and it is why a field added to
`PlanDocumentSchema` and to the prompt but not to _both_ halves of this module is invisible. That is
the shape the `validation` block was in: the prompt taught it, the file path accepted it, the tool
advertised no such property and dropped one sent anyway — so every plan submitted the way the prompt
tells a planner to submit one landed with no checks, and an absent block is a legal document
(`ingestPlanDocument` reads absence as "leave the existing checks alone") that nothing reports.
`validation` is passed through **undefined-preserving** for that reason: an empty block is a planner
withdrawing every check, which is not what silence means. → [validation](validation.md#the-document-block)

`atoms` was the same gap a second time, and `state` was missing from `plan_correct` and the desktop
tool. Each of the three handlers that share `PLAN_DOCUMENT_SHAPE` (`plan_submit`, `plan_correct` and
the desktop plan tool) built its own copy of the document by hand, and each copy drifted. They now all
call one `planDocumentFromArgs` (`src/mcp/planDocumentSchema.ts`). It sets `version: 1`, copies every
key the shape advertises and nothing else, and defaults the list fields. Undefined stays undefined,
which is what `validation` needs. `plan_submit` adds `interfaces` and `prototype` from
`PROTOTYPE_SHAPE`. A field added to the shape is now forwarded by every handler with no further
edit. → [planning](planning.md#atoms--the-pieces-a-part-is-made-of)

### `plan_not_needed`

Arguments `{summary, detail}`. The planner's **other** verdict: what this issue asks for is already
in the repository, so there is no plan to write. Same fence as `plan_submit` — `plannerOrigin`
(`src/mcp/planNotNeeded.ts`) resolves the caller's `issue:<n>:plan` origin and refuses every other
agent **by name**, pointing each at the verdict that is its own: `conclude_work` for the agent
delivering the issue, `conclude_part` for a part agent, `assess_issue` for an assessor,
`appraise_issue` for an appraiser.

- **It exists because `PlanDocumentSchema` requires a part, and that refusal is right.** Work that is
  one pull request is a one-part plan ([planning](planning.md#a-plan-is-a-list-of-parts)); what the
  schema cannot express is _no work at all_. Without this tool a planner that reads the repository and
  finds the goal already met has three moves, and each of them spends an agent to rediscover what it
  already knows — an invented part, a part that redoes the work, or silence until the attempt cap
  escalates the issue to a person, who is handed a question the planner could have answered
  ([planning](planning.md#a-planner-that-writes-no-plan-escalates)). → [planning](planning.md#when-there-is-nothing-to-plan)
- **It records a delivery, not a plan.** `issue_deliveries` already means "what the issue asked for is
  present; schedule nothing further", and `deliveryHold` already gates `eligibleIssues` — the list
  the planner would otherwise be re-dispatched from. `by` is `planner`, a third author beside
  the assessor and the operator ([issue-pickup](issue-pickup.md#the-delivery-park-delivered)), so the cockpit and the
  close-out card can say who decided it. Nothing is written to the plan graph, and a goal parked this
  way shows no decomposition at all.
- **`detail` is required, where an assessment's is optional.** An assessor corroborates work the
  harness watched happen and its headline is read against that record; a planner is contradicting a
  ticket with no run behind it, so the evidence _is_ the verdict. A bare "already done" is not
  reviewable by the operator who has to decide whether to believe it, and the refusal says so. The
  `summary` rules are `assess_issue`'s, refusal for a newline included, so an operator learns one
  shape.
- **Two refusals are plan-aware and live at the fleet seam** (`AgentManager.recordGoalMet`), for
  `assess_issue`'s reason — a rejection the agent never hears costs a whole agent to discover.
  A **replan** is refused: the plan row would go on owning the issue while the delivery parked pickup,
  and any part already dispatched would keep running underneath a goal marked delivered. A **standing
  shortfall** is refused because writing a delivery clears it through the exclusion matrix
  ([store](store.md#issue-verdicts-and-the-exclusion-matrix)) — the harness overturning its own
  better-informed judgement with its less-informed one, silently.

It routes through `AgentManager.recordGoalMet` for the `goalMet` event, so the cockpit repaints on the
verdict rather than on the next pulse.

### `plan_correct`

An agent's way of saying **the plan is wrong** without stopping the run.

The agent working a part is the reader most likely to find out that the decomposition was written
against a repository nobody had read closely enough — a dependency the other way round, a part that
turns out to be two, a step the code already does. Without this tool the only things it could do with
that would be write it into a conclusion and hope, or park the whole goal for a replan; both cost the run,
and the second re-derives a decomposition that was mostly right.

It takes the **whole** document, like `plan_submit` and for the same reason — a part omitted is a part
you are asking to drop, and the slug is the merge key — plus a `note` saying why. It changes nothing by
itself: the row goes to `plan_amendments`, rule `plan-amendment` puts it to an operator, and the plan
carries on scheduling in the meantime, **including the part this agent is working**, which is not
stopped, held or re-dispatched by anything here. The reply says so outright and hands back the plan as
it still stands, because the one thing an agent must not infer from a successful call is that the
amended plan is in force.

It is for the plan being wrong, never for the agent's part being hard: a part it cannot finish is an
escalation, and one that turns out not to need building is `conclude_part` with a determination. →
[planning](planning.md#amending-a-running-plan)

#### Why `plan_correct` and not a second `plan_amend`

`validation_report` living on both channels is the trap — one
name over two settlements, and an edit to "the tool" that silently reaches one of them. So the third
name is deliberate, and it is not because the two acts differ: on an `active` plan they reach the same
`proposePlanAmendment` and leave the same row.

What differs is the **fence**, which is the half a shared name would erase. `plan_correct` is fenced by
the origin its caller was dispatched on — it resolves the goal from `task.originRef` and refuses an
agent that is not working a planned goal, so it can only correct the plan it is under. `plan_amend` is
fenced by the plan's status and takes the goal number as an argument, because the session holding that
credential is a person's own and may legitimately be asked about any goal. One is granted per dispatch
to every part agent; the other is a long-lived credential in the operator's home directory. They also
settle differently by status — `plan_amend` on `awaiting_approval` writes, which `plan_correct` never
does at any status.

Three names, then, for three fences: `plan_submit` writes the first document, `plan_amend` rewrites or
proposes depending on the plan's life, and `plan_correct` can only ever propose. The document schema
they genuinely do share is one export (`src/mcp/planDocumentSchema.ts`) rather than three literals, and
the object handed to `validatePlanDocument` is built once per channel rather than at each call site.

`plan_correct` is named in `MCP_PROTOCOL_ADDENDUM`, not at a point of use: an agent finds the plan wrong
part-way through work nobody dispatched it to question, which is exactly the shape of tool the addendum
exists for.

### `escalate`

Arguments `{question, situation, expected, why_you, blocking?, kind?: 'approve'|'choose'|'clarify'|'review', options?, detail?, questions?}`.
`situation`, `expected` and `why_you` are the card's brief and are required; what each says and how long it may be
is [needs-you](needs-you.md#what-an-author-must-say)'s.
Routes through `AgentManager.ask` → the same `handleWaiting` the WAITING sentinel drives, so the whitelist, the drain
and the store writes cannot diverge between the two. Whichever detector fires first owns the park; the
`parked` latch makes the second a no-op. An agent that calls `escalate` **and** prints the sentinel
raises one escalation, not two.

An agent whose goal has a live supervisor above it is heard by that supervisor before the operator
([guidance](guidance.md#an-agents-question)); the note says so, and `escalationId` is `null` with
`parked` true.

Returns `{parked, escalationId, note}`. With `parked` false, an `escalationId` of `null` means an operator whitelist rule
auto-answered it and the agent was never parked — said explicitly, rather than implying a human saw it.

`questions` is how an agent asks for several things at once: a list of `{question, detail?, options?}`,
each rendered as its own card with its own answer box, all answered in one reply. `question` stays the
headline — the line the inbox row shows — and the list is what sits behind it. Without it an agent with
three things to settle has one box, writes all three into `detail` and spends `options` on "which
shall we start with?", paying a round trip per question. Capped at ten in the handler rather than
trusted from the schema's `maxItems`, which is advice to a model; a malformed entry is dropped rather
than failing the call, and the return value carries `questionsFiled` so the agent can see how many
landed. The answers come back as one numbered message with each question restated and the ones left
blank marked as unanswered — see [http-api](http-api.md#post-apiescalationsidanswer) for the fold and
[cockpit](cockpit.md) for the modal.

`detail` is **markdown**, and the card renders it as such. This one is a description, not a
validation: unlike a raised claim there is no one-line invariant to hold, and `question` is
already the short field. Terminal output the harness captured stays preformatted — see
[cockpit](cockpit.md#agent-authored-prose).

### `world_read`

Arguments `{kind: 'pr'|'issue', ref?}`. Closes the `gh`-shell-out gap: an agent that needed a
PR's CI status or review comments had to shell out, which is provider-coupled (nothing works under
`azure`) and re-fetches what the pulse already holds.

- **The source is `Store.getWorldBaseline()`** — exactly what `Harness.recordWorldChanges` persists
  each pulse. No provider fan-out per agent, no provider-shaped payload, and the agent sees the world
  the dispatch decision was made against. It is a pulse-old reading and says so (`observedAt`). Before
  the first cycle it errors informatively rather than throwing. **This must never be routed to a
  connector** — that coupling is what the tool exists to remove.
- **Same verdicts as the cockpit, from the same functions**: `prHealth`, `basePrOf`,
  `inheritedCiFailure`, over the **unfiltered** open list so an unwatched base still attributes. An
  agent told `CI failing on base PR #7` and an operator reading the same phrase are reading one fact.
- **A closed PR is still readable** — "did the PR my branch is stacked on actually merge, or was it
  abandoned?" is exactly the question the closed-PR window answers.
- **An issue additionally carries its plan graph and its work subtree**, both of which live only in
  the store. The subtree is what the world cannot supply: `closedPullRequests` is bounded by
  `closedPrWindowMs` (6h), so a PR that delivered the issue last week is simply absent from the
  snapshot and the edge to it is in the graph or nowhere. Each node carries its `provenance`, so a
  reader can weigh "the harness watched this merge" (`observed`) against "it left the open list and
  the merge was assumed" (`inferred`) — rule `issue-assess`'s agent is the reader stage 1 recorded that
  distinction for. The lookup is `Store.listWorkSubtree`, in the tool layer rather than in the pure
  `worldRead.ts`, and nothing here imports the fold, so the dispatcher-side lens property in
  [store](store.md) is untouched.
- **`ref` is suffix-tolerant, kind-strict.** `pr:42:ci`, `issue:12:part:schema` and `issue:12:plan` all
  name their world item, so the origin ref from `_status.origin` passes back verbatim; bare `42` and
  `#42` work too. Omitting `ref` defaults to the caller's own origin. A prefix that contradicts `kind`
  is an **error**, not a guess. A miss lists the refs the harness is tracking (up to 20), so discovery
  needs no second mode.

`world_read` is **deliberately a general read, not confined to the caller's origin**, and
`test/mcpChannel.test.ts` says so. The dispatcher's own reasoning is cross-item, so an agent's is too:
a stacked PR's red CI belongs to the PR underneath it, a part's context is its siblings, a PR-fix agent
wants the issue it resolves. Fencing it would send an agent that was just told "CI failing on base PR
#7" straight back to `gh`. What structural identity protects is **writes**; a read forges nothing and
mutates nothing, and the cockpit already serves this same snapshot unauthenticated over HTTP while
this path needs a 0600 bearer token. What _is_ kept: an agent can only name items the harness already
holds, in the harness's own vocabulary — no query, no provider passthrough, no path or URL argument,
so it cannot reach another repository or project.

### Retired tools

`RETIRED_TOOL_NAMES` in `src/mcp/names.ts` lists every tool name the channel has withdrawn, and
`src/mcp/retiredTools.ts` builds one `hidden` tool per name — advertised nowhere, answered anyway, with
`retiredToolMessage` saying what stands in its place:

- **`report_finding`, `knowledge_propose`, `knowledge_notice`, `knowledge_contradict`,
  `knowledge_ask`, `raise`** — `conclude_work` with `blocked` and a reason, or `escalate` where the
  agent has no `conclude_work`. Being stopped by something that is not its goal is the one thing an
  agent cannot work around, and that is what `blocked` is for
  ([issue-pickup](issue-pickup.md#blocked-parks-the-goal-for-you)).
- **`watch_declare`** — `watch_plan`. The post-deploy watch is not declared while the work happens but
  written whole by the assessor once the goal is delivered
  ([post-merge](post-merge.md#while-the-work-happens-nothing-is-asked)); the refusal tells a
  working agent where its words go instead — the pull request description.
- **`review_pack_submit`, `review_pack_check`, `criteria_alignment`, `prediction_judge`** — nothing;
  the refusal names the feature that went.

None has a module, an entry in `MCP_TOOL_NAMES` or an `mcp__lubbdubb__*` grant. Three things turn on
keeping the names:

- **Out of `tools/list`.** A withdrawn tool must not be one of the doors a model chooses between. `hidden` on
  `McpTool` is what `handleRequest` filters the advertised set by.
- **Still dispatchable**, because a withdrawn name fails **silently**. An operator's prompt override
  may still name a retired tool; a name that is simply gone comes back as an
  unknown method, which reaches the agent as a broken channel rather than an out-of-date prompt, and
  appears in no reading anywhere. Answered, it is a sentence the agent can act on — `retiredToolMessage`
  says what stands in its place — and a **recorded call**, so the `mcp_calls` record
  ([what is recorded](#what-is-recorded)) holds the deployment still reaching for it and the Setup reading
  ([setup](setup.md#an-override-that-names-a-retired-tool)) names the file.
- **Nothing is forwarded.** A call shaped for a retired schema is not a conclusion, and quietly
  turning it into one would park a goal nobody parked with the agent believing something else had
  happened. The message is the whole of the handler.

`hidden` has a second user, and the two must not be confused. A **retired** name is a name with no
tool behind it, hidden for ever, on every dispatch, and answered with a refusal that points at what
replaced it. A tool outside the dispatching rule's advertised set
([below](#which-tools-an-agent-is-advertised)) is a **live** tool with a live handler, hidden from this
agent's `tools/list` alone and fully answered if called. Same flag, opposite meanings: one is withdrawal,
the other is economy.

**A name is never removed from this list.** It costs one string; taking one out puts that deployment
back on the silent failure the list exists to end — which is `PromptId`'s `retired: true` rule
([dispatch](dispatch.md#prompt-templates)), reached independently and for the same reason.

**A withdrawn word _inside_ a live tool is answered the same way, in the module that owns it rather
than on this list.** `validation_report`'s third verdict and `remote_validation_report`'s field take `blocked`,
the one word the three validation paths share for "could not run it", and both answer the older word
`handback` with a refusal that names `blocked` — `validateReport`
(`src/validation/report.ts`) on the `result`, the remote tool on the field. The reason is this section's
reason exactly: the prompts carrying the word are operator-overridable, so the deployments that
customised most are the ones still saying it. The difference is only that there is no `hidden` tool to
build — the channel is fine and the schema refuses the value — so the refusal lives beside the schema
that refuses it. Accepting both words was the option rejected, because an alias nothing ever retires is
two vocabularies for one fact → [validation](validation.md#validation_report).

### `request_human_task`

Arguments `{title, detail?}` plus the card's brief, and **nothing that names work**. See
[jobs-and-tickets](jobs-and-tickets.md#human-tasks) for the entity and its lifecycle. Four properties:

- **It is not `escalate`, and the description says which is which.** `escalate` is for needing an
  _answer_ to carry on: it parks the agent, holding a slot and a worktree until a human replies. This
  is for needing a person to _do something_, which may take until Tuesday — so the agent files it and
  gets on with, or concludes, whatever it can. Left to one tool, every "somebody has to flip this
  setting" would park an agent overnight.
- **It queues nothing and blocks nothing by itself**, said in the response as well as the
  description, the claim intake's discipline for its reason. The half that _can_ hold work off the
  fleet is a plan part declared `expectedKind: 'human'`, which arrives through `plan_submit` and the
  approval gate. So the capability an agent gains here is "ask a person", never "stop the fleet", and
  nothing in the dispatcher reads `human_tasks`.
- **Identity is structural.** The schema is `{title, detail?, situation, why_you, blocking?}` — the
  brief is [needs-you](needs-you.md#what-an-author-must-say)'s — and nothing that names work; `agentId`/`taskId`/
  `originRef` come from the credential. This write puts an obligation on a person under an agent's
  name, so it must say truthfully which agent asked and what it was working on.
- **`title` is one line and the boundary enforces it**, with the error naming `detail` as the field
  the rest belongs in: this string is
  a panel headline, fixable for one tool call in the agent's own turn and unfixable by the time an
  operator is reading it. `detail` is optional, because a required field an agent has nothing for
  comes back as "N/A".

Unfenced by origin: it is hard to name an agent that legitimately has no reason to need a person. It
does not require a live session either, and that matters here — the
commonest moment to realise a person is needed is the moment an agent is giving up on doing something
itself.

It routes through `AgentManager.requestHumanTask` for the `humanTask` event, so the cockpit repaints
on the ask rather than on the next pulse.

### `note_progress`

Argument `{note}`. The agent's own answer to "what is it doing, and is it stuck?".

A note an agent forgets to call is _silence_, and silence must not read as "no progress" — the same
asymmetry as `@@LUBBDUBB_DONE@@` against the `result` event. An agent that never calls it leaves a
card with no note — there is no placeholder and nothing inferred from output. The note is a claim
(durable, attributed, as old as its timestamp); the evidence beside it is the harness's own
[progress reading](#progress-the-harness-measures), and the agent's raw output is in its drawer.

- **Latest value, so a column and not a table.** One row per call would be an audit trail, and that
  trail already exists — every call is a tool use in the agent's transcript, in order, with context. A
  second lossier copy in SQLite answers nothing new. Exactly one current reading is kept: `note` +
  `noted_at` on the `agents` row, overwritten per call, riding to the cockpit inside `listAgents()`
  with no new snapshot key, route or panel. The note deliberately outlives the agent — a finished
  agent's last note is the one-line summary of the run.
- **`notedAt` is display context, never liveness.** Nothing derives a staleness or health verdict from
  it, and `test/mcpChannel.test.ts` asserts no derived field appears on the shipped agent. The longest
  gaps between notes are long test runs and big refactors — the healthiest stretches — so reading age
  as "stuck" would punish honest use and turn an optional note into a heartbeat.
- **One field.** There is no `stage` enum, because the only member that would imply an operator action
  is `blocked`, and `escalate` already owns that and does it properly. How far along an agent is comes
  from the harness instead — [below](#progress-the-harness-measures) — and never from this tool.
- **Trimmed, not rejected.** An over-long note is collapsed to one line, cut to `MAX_NOTE_LENGTH`
  (200) with an ellipsis, and **stored**, with the trim reported back. The opposite of
  a raised claim, because a claim is testimony an operator acts on while a note is a status line
  whose value is being cheap and frequent. Only an empty note is refused.

It routes through `AgentManager.recordProgress` for the `progress` event, which the `Hub` turns into a
plain `dirty` (the payload is already on the row the refetch brings).

### Progress the harness measures

Beside the note, a live agent can carry a **progress reading**: how far along it is, as the harness
measures it from records it already keeps. The agent claims nothing new and calls no extra tool, so a
reading cannot be fudged and cannot be forgotten. `agentProgress` (`src/agents/agentProgress.ts`)
derives it per snapshot and it ships as `agentProgress` beside `agents`; nothing is stored. The origin
is read through `standsFor`, so a crash recovery's requeue reads as the work it redoes.

- **A comments agent (`pr:<n>:comments`) is a count:** threads it answered out of threads there are.
  Answered is its own `pr_thread_labels` rows on that PR — written by every `reply_to_review` with a
  thread. Still waiting is the PR's unhandled `unresolvedComments` minus those, so a thread answered
  before the world refresh is not counted twice. No threads at all is no reading.
- **Issue work (`issue:<n>`, `issue:<n>:part:<slug>`, `issue:<n>:validate-local-fix:<id>`, code tasks
  only) is a stage** out of three: `Reading`, `Making changes` (the agent has a recorded file write),
  `PR open` (an open PR has the task's branch).
- **A PR fix (`pr:<n>:ci`, `:ci-gate`, `:mergeable`) is a stage** out of two: `Reading`, then
  `Making changes`. Its PR is open before it starts, so "PR open" would say nothing; a push is not
  observed.
- **Everything else has no reading.** Planning, assessing, investigating and validation agents report
  once at the end, so there is nothing to count while they run. A goal's own progress is its
  `parts merged` reading ([cockpit](cockpit.md)), not an agent's.
- **A reading is never a verdict.** Like `notedAt`, nothing derives "stuck" or "done" from it: a count
  at its total is the agent finishing up, and only the agent's end says it is done.

### `link_ticket`

Arguments `{title, body}` **or** `{ref}`. The other half of filing a **bug** the operator raised
against a story from the cockpit (see [jobs-and-tickets](jobs-and-tickets.md#filing-a-ticket)): the
agent dispatched to write it up hands over the words, and the harness files it.

- **The agent writes; the harness creates.** `title` + `body` go to `ActionSink.createIssue`
  ([integrations](integrations.md)), which decides the type the item is created as, the labels it carries, who
  it is assigned to and the relation back to its story. Said as a sentence in the prompt naming a
  `gh` / `az` flag, each could be dropped with nothing going red. None of them is an argument here,
  so none of them can be.
- **`ref` is the other arm: an item that already exists.** Every filing prompt offers linking a
  duplicate instead of filing a second, and that arm takes the existing item's ref and creates nothing.
  Passing both is **refused** rather than ranked: "this already exists" and "create this" are different
  acts, and choosing between them would be the harness deciding which of the agent's two claims to
  believe. It also keeps an override that tells the agent to run `gh` and report the ref working —
  that is exactly this call.
- **It is what completes the filing.** The route leaves the bug `filing`; this call is the only thing
  that moves it to `filed` and gives the cockpit a ticket to link. An agent that never calls it leaves
  a visible unfinished filing rather than a silent one, which is the point of the two statuses.
- **The target comes from the credential, never an argument.** `agent → task → its job:<id> origin →
the bug filing that job was created for`. There is no id to point at somebody else's, so an agent on
  any other kind of task resolves to nothing and is told so; here that is the whole access check.
  `AgentManager.filingTarget` answers it **before** the create, because the filing decides the type
  and the relation.
- **`ref` is a closed vocabulary**, parsed by `parseItemRef` (`src/mcp/findings.ts`): `issue:314`,
  suffix-tolerant, and a **bare number refused** — nothing here says whether `314` is an issue or a PR,
  and a ticket link pointing at the wrong one is worse than none. A bug must be an `issue:` ref: both
  trackers make a bug an issue, and a `pr:` ref would be a link the cockpit draws as a work item and
  the tracker knows as something else.
- **Idempotence is in the write.** `linkBugFiling` updates `WHERE job_id=? AND status='filing'`, so a
  second call links nothing and is reported as an error rather than overwriting the first item.
- **A tracker that refuses the create is handed back to the agent**, not recorded and swallowed: it is
  mid-task and is the one thing that can try again this turn. The filing stays `filing`.

It routes through `AgentManager.linkTicket`.

Two things it is **not** for. A **work item** for unrecorded work and a **brief's** ticket
are filed by the harness on the operator's request, with no agent and no job in between — their bodies
are harness- or operator-composed text, so a desk agent would be spent on one API call. See
[jobs-and-tickets](jobs-and-tickets.md#filing-a-ticket).

### `conclude_work`

Arguments `{status, note, reason?}`, where `status` is `done` | `more_work` | `blocked`. It answers the one question a
tracker state cannot: an item parked in a review state sits there both when work remains and when
everything is delivered and it is waiting on test. See
[issue-pickup](issue-pickup.md#concluding-an-issue) for the verdict and its consumers.

- **It is about the issue, not the turn.** `done` means everything the issue asked for is delivered,
  which is why only a **whole-issue origin** may call it. A part agent, a planner, a PR-concern agent
  and a job agent are each refused with their own reason — the part refusal explaining that the plan
  roll-up already concludes a decomposed issue, so no part agent has to. Refusing beats silently
  scoping the verdict to the part: an agent that got `{ok: true}` back would believe it had concluded
  the issue.
- **Silence is not "not done".** An agent that never calls this leaves the issue `undeclared`, which
  parks the ticket and surfaces it rather than re-picking it. Same asymmetry as `@@LUBBDUBB_DONE@@`
  against the `result` event: a verdict the model forgets is silence, and silence must not be read as
  a verdict.
- **The note is required and not trimmed** — the opposite of `note_progress`, and for the opposite
  reason. A progress note is a cheap frequent status line, so trimming beats refusing; a conclusion is
  a verdict an operator acts on and the next agent starts from, so an empty one is refused and an
  over-long one (>2000 chars) is refused rather than silently cut.
- **A `more_work` note reaches the next agent** for that issue, appended to its prompt, attributed and
  quoted so it reads as a report rather than as the harness's instruction. Only an _agent's_ verdict
  is carried; an operator's toggle is not, since what the operator has to say travels as an
  instruction of its own ([execution](execution.md#the-operators-own-instructions-reach-the-agent)).
- **It settles the goal's standing operator instructions**, whichever verdict it casts. The note _is_
  the answer to what was in front of the agent, and on `more_work` it reaches the next agent — an
  instruction that also survived would arrive twice, in two voices, with no way to tell whether it had
  already been acted on. Which is why the appended block tells the agent to say what it did with each
  one: an instruction it decided against is one nobody hears about otherwise.
- **It schedules nothing.** On an item parked in the review state, `more_work` asks the operator to move it back to
  pickup on a later cycle through rule `work-item-back-to-pickup` (unless a PR for it is still open) — the harness
  never moves it back itself;
  it does not dispatch. The response says so, so an agent does not assume a follow-up is queued — and
  `done` does not close the ticket in the tracker, which the response also says.

- **`blocked` takes a `reason`, required, and writes no conclusion.** It is for an agent stopped by
  something that is not the goal: the goal parks and the operator is asked to release it, and the
  reason is what reaches the next agent once they do — the whole behaviour is
  [issue-pickup](issue-pickup.md#blocked-parks-the-goal-for-you). Free text and nothing else. The tool's
  description is the agent's one account of when to reach for it, because the addendum names no
  point-of-use tool; the addendum says only _conclude it blocked, if your task is concluded with a
  status, and escalate otherwise_.

It routes through `AgentManager.recordConclusion` for the `conclusion` event, so the cockpit repaints
on the verdict rather than on the next pulse; `blocked` routes through `recordBlocked`, whose `blocked`
event is what opens the escalation.

### `assess_issue`

Arguments `{status: 'delivered'|'more_work', summary, detail?, cause?, part?}`. Rule `issue-assess`'s assessor casts its
verdict here. Identity is structural as for every other write tool — no issue argument, the origin
resolved from the credential.

- **The verdict arrives in two fields, and `validateAssessment` refuses a blob.** `summary` is one
  line, no newlines, ≤160 characters — the headline an operator reads first. `detail` is ≤2000
  characters of markdown: the account, rendered as the body of the card.

  **Refusing the newline is the load-bearing part**, and the same shape as every other headline-and-detail tool, so an operator learns one. An assessor handed a single string
  writes its sections into it as inline capitals — `PRESENT: … MISSING: … REMAINING: …` — and what
  reaches the operator is a paragraph with no seams. Refused here, it is a tool error the same agent
  fixes inside its own turn instead of something a person reads hours later. `detail` is optional: an
  assessment with nothing to add writes nothing, where a required field would be padded with "N/A".

- **`assessmentOrigin` refuses every agent that is _doing_ the work**, which is `conclusionOrigin`'s
  discipline pointed the other way. There a part agent is refused because the plan speaks for the
  issue; here a pickup, planner or part agent is refused because judging your own delivery is not an
  assessment — having someone else look is the entire point of the rule. Every refusal names the tool
  that _is_ the caller's, so an agent reaching for the wrong one is told which is right, and the three
  are three different tools: a pickup is pointed at `conclude_work`, a planner at `plan_submit`, a part
  agent at `conclude_part`. One remedy for all three would be refused by name on the next call.
- **The two verdicts land in two rows of opposite polarity.** `delivered` writes the
  `issue_deliveries` park, which **gates pickup**; `more_work` writes an `issue_shortfalls` row,
  which gates nothing and exists to _release_ work. They are mutually exclusive — writing either
  clears the other, in the store — and they are separate tables rather than one with a polarity
  column precisely because every reader of the first holds and the second must never be mistaken for
  one (see [store](store.md)).
- **Its answer on `delivered` asks for the check set**, where the goal has a plan and nobody has
  written one. The assessor writes the set in the same turn ([validation](validation.md#one-agent-two-outputs)),
  and the rule appends that instruction to the prompt — but a prompt is operator-overridable and this
  answer is not, so the ask reaches an agent whose deployment rewrote `issue-assess` years ago. It is
  the same arrangement `retro_submit`'s description has for the retrospective's three destinations,
  and for the same reason. Silent where nothing is owed, rather than asking for a set that would
  supersede one an operator may be halfway through. It asks for the **post-deploy watch** the same
  way, after the check set, where some environment declares a `watch`, the goal has a plan and its
  watch is not authored ([post-merge](post-merge.md#the-assessor-on-delivered-writes-the-checks)).
- **It never writes `issue_conclusions`.** That row is keyed `origin_ref PRIMARY KEY` and is the row
  `conclude_work` writes, so an assessor writing into it would overwrite the working agent's own
  declaration — its note, its author, its timestamp — with no precedence between the two. There are two
  records, and one resolver, which ranks a shortfall above an agent's own declaration (the assessor is later and better informed) and
  the operator's toggle above both.
- **`cause` says _what_ fell short, and it is required when the issue has a plan.** `plan`, `part`
  (with `part` naming the slug) or `goal` — see [rule `issue-shortfall`](dispatch.md) for what each routes to.
  The refusals are **plan-aware and synchronous**, which is the tool channel's whole point: a `part`
  slug that is not a live part is refused with the parts that are, `plan`/`part` on an issue with no
  plan is refused and pointed at `goal`, and a missing cause on a planned issue is refused with the
  three alternatives. This is the `plan.json` lesson applied — a structured payload whose rejection
  the agent never hears costs a whole agent to discover.
- **No cause is a fourth answer, not a default.** On an issue with no plan there is no decomposition
  to be wrong about, so "the work is just not finished" names nothing and routes to nothing: the
  verdict stands, `resolveIssueConclusion` reads it as `more_work`, and no arm fires. Folding it into
  `goal` would file an escalation claiming the ticket is wrong every time an unplanned issue fell
  short — a route invented from silence, which is what `undeclared` exists to refuse.
- **`delivered` may not carry a cause.** An assessor that filled one in has contradicted itself, and
  is refused rather than having the fields silently dropped — dropping them would leave it believing
  it had routed something.
- **`delivered` does not close the ticket**, and both the tool description and the response say so
  twice: an agent that believed it had closed the issue would stop looking at it. The description
  also says which way to err — a wrong `delivered` parks real work silently, a wrong `more_work`
  costs one more agent.

It routes through `AgentManager.recordAssessment` for the `assessment` event, so the cockpit
repaints on the verdict rather than on the next pulse.

### `appraise_issue`

Arguments `{status: 'workable'|'unclear', summary, missing?, profile?, parent?, area_path?, investigate?}`. Rule `issue-appraisal`'s appraiser casts its verdict here, with
identity structural as everywhere else — no issue argument, the origin resolved from the credential.

- **`missing` is required with `unclear` and dropped with `workable`** — one string per gap, each
  the question the author has to answer, at most eight and each at most 300 characters; blanks are
  dropped and an empty list is refused. It is what the ticket comment renders as the author's
  checklist ([issue-pickup](issue-pickup.md#what-the-appraiser-judges-against)); a refusal without it is a
  refusal with no next step, which is the shape the tool exists to make impossible. The tool's
  description carries the story rubric (`STORY_RUBRIC`) so the appraiser judges the same six things
  the prompt names, whatever template a deployment overrides the prompt with.

- **`appraiserOrigin` refuses every agent that is _doing_ the work**, and refuses the assessor too,
  each by name and pointed at the tool that is theirs. An agent already at work has answered the
  question by starting, and an `unclear` from it would park an issue it is mid-way through — so the
  refusal tells it to **escalate** instead, which reaches a human who can actually answer.
- **The verdict is stored for both outcomes.** `workable` gates nothing; it exists so the appraisal is
  not asked again for the same text — the planner's reason for persisting a plan whatever its size.
- **`unclear` is a question, not a rejection**, and the tool description and response both say so:
  nothing is closed, and the hold ends by itself when the ticket is rewritten — and on nothing else,
  so the response does not promise that a reply will do.
- The verdict is fingerprinted against the title and body **the agent was dispatched with**, read off
  its task, so an edit made mid-run is not silently swallowed.
- **`profile` is the appraiser sizing the work**, and the tool builds its `enum` and its
  description from _this deployment's_ `agentModels.profiles` — so the agent proposes from the
  operator's own vocabulary rather than a difficulty scale that would then need mapping back. It is
  required with `workable` when any profile is configured, because an optional field is one most
  agents omit and an omitted proposal is indistinguishable from "the default is right" — which the
  harness would then act on, at the default's price, having asked. It is dropped rather than refused
  with `unclear`: a goal nobody can start from has no work to size. A proposal that differs from what is
  standing is pinned by the handler after the verdict is recorded (the `handleAppraisal` seam), and
  recorded with an undo for the operator ([handled](handled.md)); the tool's own reply says so.
  → [issue-pickup](issue-pickup.md#the-gate-the-appraiser-proposes-a-human-confirms)

- **`investigate` is honoured only with `workable`** and dropped otherwise: true when the ticket reports
  a bug whose cause is not known yet. It is not stored: the handler awaits the `investigateLabel` seam,
  which puts the investigate label on the issue — once per issue ever, never by a later sweep —
  **before** recording the verdict, so the planner the verdict releases cannot beat it. → [bug-investigation](bug-investigation.md#the-label)

It routes through `AgentManager.recordAppraisal` for the `appraisal` event, so the cockpit repaints on the
verdict rather than on the next pulse.

### `report_investigation`

Arguments `{reproduction, root_cause, confidence: 'high'|'medium'|'low', locations, blast_radius,
recommendation: 'plan'|'close'|'ask'}` — a `pickup` from an out-of-date template override is recorded
as `plan` ([bug-investigation](bug-investigation.md#no-fix-without-a-plan)). Rule `issue-investigate`'s one extra tool, placed on
that rule's `RULE_TOOLS` row alone and named at its point of use. Fenced to `issue:<n>:investigate`
origins: any other run is refused and nothing is recorded. The four text fields are required and
non-blank, each at most 4 000 characters — an empty one is refused with a request to say what was
found, or what could not be.

The row is keyed on the issue (`issue:<n>`), overwritten by each report with its resolution reset, and
fingerprinted against the title and body **the agent was dispatched with**, read off its task, as
`appraise_issue` is. The recommendation is advice: the reply says the findings wait on an operator and
there is nothing further to do. It does not append `DONE_REMINDER`. → [bug-investigation](bug-investigation.md)

### `conclude_part`

Arguments `{kind, summary, evidenceRef?}`. Pure layer in `src/mcp/partOutcome.ts`; the part is
resolved from the credential (agent → task → `issue:<n>:part:<slug>`), so there is no part argument
and an agent cannot conclude a sibling's work. `partConclusionOrigin` refuses every other caller **by
name**, pointing each at the tool it actually wants — `conclude_work` for a whole-issue agent,
`plan_submit` for a planner, `assess_issue` for an assessor — because an agent handed `{ok: true}`
would reasonably believe it had closed something.

`kind` is `report` or `determination`. **`code` is refused, with its reason given**: a code part
finishes by merging a pull request, which the world observes, so accepting `code` here would let an
agent declare its own work finished with no PR behind it — the false terminal that ruled derivation
out entirely (see [planning](planning.md)). The tool covers exactly the two outcomes that have no outside
world.

`summary` is required, non-empty, bounded at 2000 characters and **refused rather than trimmed** when
over-long — `conclude_work`'s rule, for its reason: a terminal an operator reads to decide what the
plan achieved must not be silently truncated, and for a determination it is the entire record of why
no code was written. `evidenceRef` is optional and must be `flag:<id>` or `finding:<id>`; requiring it
was rejected because a write-up landing at a path `classifyArtifact` does not promote would leave the
part unable to close, reintroducing the parked-plan bug in a narrower case.

Idempotence is in the write: `Store.concludePlanPart` updates `WHERE id=? AND status IN
('dispatched','in_review')` and returns null when no row changed, so a second call is refused and a
merged or retired part cannot be re-labelled. It routes through `AgentManager.recordPartOutcome` for
the `partOutcome` event, so the cockpit repaints on the verdict rather than on the next pulse.

### `open_pr`

Opens the pull request for the work the calling agent was dispatched to do.
Arguments `{summary, type?, scope?, body?}` — and **nothing that names work**.

- **Identity is structural, with full force.** Branch, base, issue and stack position all resolve from
  the credential's origin (`resolveOpenPr`, `src/mcp/openPr.ts`), so an agent cannot open a pull
  request against another agent's work however it phrases the call. The same discipline
  the claim intake rests on, and with more reason: this write puts a pull request into the world under
  the operator's account.
- **Base selection reuses `partBase`.** Two answers to "what does this part stack on" is the drift
  class the branch gate and the reconciler already avoid by sharing one.
- **The plan behind the origin is found with `issueSubtreeNumber` (`src/issueOrigins.ts`), never `planOriginIssue`.** The part
  arm is the only one that needs the plan and a part origin is the only shape `planOriginIssue`
  refuses — it is named after the _planner's_ ref, and confines plan ingestion to it. Reached for
  here it would resolve every part agent's plan to `null`, and every one would open its pull request by
  hand: on the default branch rather than the rung beneath it, un-stacked, unseeded and unlinked.
- **Every other origin is refused by name**, and told which tool it actually wants — a PR-concern
  agent already has a pull request; a planner, appraiser, assessor or desk job writes no code. Refusing
  beats silently scoping: an agent handed a target it did not ask for would open a PR for work it is
  not doing.
- **A repo lesson is refused with "call `lesson_conclude`"**, never "open it yourself": a lesson pull
  request opened by hand carries no marker, no label and no evidence, and nothing would ever settle its
  draft. → [repo-lessons](repo-lessons.md#the-prompt)
- **The branch must already be pushed, and that is stated in three places.** Nothing in the harness
  pushes — `src/git/gitCli.ts` has no push path and `WorktreeManager` has none either; `git push` is
  the agent's, and the branch handed to `git worktree add` is deliberately given no upstream so a
  bare push cannot aim at the base. So an agent that commits and calls this tool is refused by the
  provider, not by the harness. The precondition is in the tool's own description, in
  `MCP_PROTOCOL_ADDENDUM` (appended, so an operator's prompt override cannot drop it), and in the
  failure the tool returns.
- **The change is simplified before it is opened.** The description says to run `/simplify` first;
  the rule itself lives in the base protocol, so a by-hand pull request is covered too. →
  [runtime](runtime.md#the-sentinel-protocol)
- **An unpushed head is diagnosed rather than quoted.** GitHub answers
  `{"resource":"PullRequest","field":"head","code":"invalid"}`, which says nothing an agent can act
  on — and the generic failure then advises opening the pull request _by hand_, which fails
  identically while the commits are only local. `openPrFailure` (`src/mcp/openPr.ts`) matches the two fields — not
  the prose or the docs URL, which are GitHub's to reword — and answers with `git push -u origin
<branch>` and _call again_, withholding the by-hand fallback that is right for an unwired tool and
  wrong for an unpushed branch. Azure words an absent source branch differently and falls through to
  the generic arm, deliberately: a wrong diagnosis is worse than none.
- **The title comes from `pr-title`** (see [pull-requests](pull-requests.md)); `type` and `scope` are the one
  thing the agent knows and the harness does not.
- **The footer is appended, and its reference is never a closing keyword.** `renderPrFooter`
  (`src/pr/prFooter.ts`) writes a rule, the work the pull request belongs to — `Part <n>/<m> of
#<issue> — <title>` for a part, `Relates to #<issue> — <title>` for a whole-issue pickup — and
  `🤖 Automated PR from LubbDubb`. Whether a PR closes its issue is the agent's judgement, and a
  harness-written "closes" would shut a ticket whose remaining parts are open, so the prompts keep
  telling the agent to write `closes #<n>` / `part of #<n>` itself. Nothing else is added above the
  footer: what the agent wrote is the whole of the description.
  → [pull-requests](pull-requests.md#the-footer)
- **The work-item link is written too, not just the reference.** The body's `#<issue>` is a link on
  GitHub and prose on Azure, where a work item and a pull request are joined only by an artifact
  relation — so the tool links it through `linkPrWorkItem` the moment the provider returns a number,
  the same shared-write-path arrangement `seedPrWatch` has. Without it an Azure deployment's pull
  requests are born blocked by the **Check for linked work items** policy, and clearing that cost a
  code agent rediscovering the number this handler is holding.
  → [pull-requests](pull-requests.md#linking-the-work-item)
- **The `body` argument's schema description states a shape** — a bullet list, five bullets at most,
  why first, one line each, no headings and no prose paragraphs. Unlike the title, the body ships as
  the agent wrote it (the reference is appended and nothing is rewritten), so the schema is the only
  place a form is expressible at all. Left unsaid, agents write thirty lines under `##` headings.
- **And the shape is checked, because a description is a request.** `prBodyRefusal`
  (`src/pr/prBody.ts`) runs before anything resolves, and a body that breaks the form is a
  `toolError` rather than a pull request: every line a bullet, at most `PR_BODY.bullets` of them,
  none past `PR_BODY.bulletChars` characters, and the plainness rules and reading-ease floor
  ([pull-requests](pull-requests.md#plain-words)) over the bullets. Asked politely for five bullets, agents write five paragraphs with a dash
  in front of each. Refused rather than trimmed — a cut bullet reads as a finished thought that is
  wrong — and the refusal quotes the line it caught, so the agent fixes that line.
  → [pull-requests](pull-requests.md#the-body-is-not-templated)
  It states the **sigil a pull request takes** on the configured provider too (`!12` on Azure DevOps,
  where `#12` is work item 12). The harness writes the issue reference itself, but a stacked part
  naming the rung beneath it is the agent's own prose, and this description is the last thing it reads
  before writing one. → [pull-requests](pull-requests.md#naming-a-pull-request)
- **It is named in `MCP_PROTOCOL_ADDENDUM`, and that is load-bearing.** No dispatch prompt names it at
  its point of use, so without the addendum nothing names it anywhere and every dispatched agent
  shells out to `gh`/`az` instead — wired, allow-listed, unused. `test/mcpChannel.test.ts`
  classifies every entry of `MCP_TOOL_NAMES` as named in the addendum or named at its point of use,
  so the same gap cannot open again silently.

**The floor.** Unwired — no sink, a `listen()` that failed, a `claude` that ignores the
server — the tool is still advertised (so `names.ts` stays honest) and reports that it is unavailable,
and every prompt still tells the agent how to open its own pull request. `test/mcpChannel.test.ts`
asserts that rather than intending it.

### `reply_to_review`

Hands the harness the reply an agent has written for a review thread. Arguments
`{body, about_comment, changed_code, thread?, resolved?, correction?}` — and, like every tool here, **nothing that
names a pull request**: it comes from the caller's origin.

- **It sends nothing.** The handler calls `ActionExecutor.proposeReply`, which raises the same
  `reply_on_pr` act a dispatch rule raises, and returns. Calling `ActionSink.postPrReply` from here
  would look identical from the agent's side and skip every one of: the hold that suppresses a second
  ask about one thread, the rejection the operator already gave, the `reaskContext` that names it, the
  authority (the config key, or a pending question), the sign-off applied in
  `CompositeConnector.signed`, and the escalation raised when a send fails.
  → [execution](execution.md#where-a-reply_on_pr-comes-from)
- **Fenced to `pr:<n>:comments`** (`replyOrigin`, `src/dispatcher/reviewThreads.ts`) — the review
  dispatch. A CI agent is answering a red check, and a reply from it lands on a thread another agent
  is working; a planner, appraiser or desk job has no review at all. Every other origin is refused by
  name and told what to do instead, because the thing being displaced is the agent doing it by hand.
- **The `thread` is the id the prompt already handed it.** Omitted, the reply is on the pull request
  rather than in a thread — said in the schema, since an unthreaded answer to a threaded question is
  one nobody reading the thread sees. The id is what `replyProposalRef` keys the hold on, so two
  agents on two threads of one review do not hold each other.
- **`resolved` is how a thread gets closed, and it is the only way.** It rides on the same
  `reply_on_pr` act, so the operator authorizing the reply authorizes closing the thread the reply is
  about — one question, not two — and the executor resolves it through `ActionSink.resolvePrThread`
  once the reply lands ([execution](execution.md#resolving-the-thread-the-reply-answers)). Without it the
  routing of replies through the harness would leave every thread the fleet dealt with open in front of
  the reviewer: an agent has no credential of its own to click resolve with, and the prompt tells it not
  to reach for the operator's. The schema says **when not to set it** as plainly as when to — a
  defence of an approach the reviewer may still reject, or an answer that leaves them something to
  decide, is their thread to close — because an agent told only that the flag exists resolves the
  threads it is arguing with. Ignored with no `thread`: a reply on the pull request itself closes
  nothing, and the call reports `resolveRequested: false` rather than letting the agent believe
  otherwise.
- **`about_comment` and `changed_code` are not part of the reply**, and no reviewer ever sees them.
  They are the fleet's own record of what the thread was: whether what the reviewer raised was about a
  **code comment** — one missing, stale, wrong, badly worded, or one that should not be there — rather
  than about the code, and whether the agent changed code for it or defended what was there. **Both
  are required.** Optional, they would be omitted far more often than they would be answered false,
  and an omission read as false is a number that deflates with nothing red; required, every reply
  carries a verdict. They are per thread and not per dispatch, which is the whole reason they ride
  here rather than on `report_remedy`: one dispatch answers every unhandled thread on a pull request
  and files **one** remedy, so a cause counts dispatches where this counts threads. The two readings
  are orthogonal — `report_remedy` says _why_ the fleet came back, this says _what the thread was
  about_. → [observability](observability.md#which-part-of-the-code-a-review-thread-was-about)
- **The body is at most 600 characters** (`MAX_REPLY_CHARS`). Given room, agents fill it with
  verification logs, test counts, restructurings tried and reverted, apologies and repeats of their
  earlier replies — a wall the reviewer reads once per thread. The schema says what to write: lead
  with the outcome ("Fixed in `<sha>`" / "Keeping it, because …"), one reason, and put the evidence in
  the commit message. Over the limit is a refusal, not a truncation.
- **A thread whose last word is already the fleet's is refused.** The handler reads the stored world
  (with operator reopens folded in, as the pulse sees it) and refuses a reply on a thread in state
  `answered` — the newest message is the fleet's own, recorded in `pr_replies_sent`, and the reviewer
  has not written since. It is waiting on them, and another reply is noise. The refusal names the
  thread and points at `correction`. A thread the stored world does not hold yet (one that arrived
  mid-dispatch) is let through: refusing it would block the very arrival the re-check exists to
  catch. → [pull-requests](pull-requests.md#attribution-is-a-record-never-an-identity)
- **`correction: true` edits the fleet's last reply instead of appending one.** Without it, an agent
  that got something wrong could only post "I owe you a correction" on top of the wrong reply. With
  it, the act carries `edits` — the id of that reply — through `reply_on_pr`, the proposal and
  `ActionSink.postPrReply`, and the provider rewrites the comment in place
  (`GitHubApi.updatePullReviewComment`, `AzureDevOpsApi.updateThreadComment`). It is allowed **only**
  where the fleet holds the last word, and refused otherwise: editing a reply the reviewer has since
  answered rewrites what they were answering. An edit records no new `pr_replies_sent` row — the
  comment it edits is already recorded — and still goes through the same hold and authority as any
  reply. The send re-reads the stored thread (`lastWord`, `src/pr/prThreads.ts`, from
  `sendAuthorized`): a correction whose target is no longer the last word — the reviewer wrote while
  it was held, or the thread is gone — is **skipped and nothing posted**, never turned into a new
  reply, since its body and `resolved` were written for the thread as it was. The read is the last
  pulse's snapshot, so a reviewer reply newer than that is not seen.
- **A reply with no `thread` is labelled nowhere.** It is a comment on the pull request rather than on
  a review thread, so there is no thread for a row to be about, and inventing one would put a comment
  on nothing into whichever area came first.
- **The reply comes back with the executor's own account of what happened** — proposed and waiting, or
  sent — rather than a second wording of it here. Either is a finished call: nothing is waiting on the
  agent afterwards.
- **It is named at its point of use**, in `pr-review-comment`'s appended block rather than in
  `MCP_PROTOCOL_ADDENDUM`: only one kind of agent ever calls it. That block also tells the agent **not
  to post to the thread itself** — with `gh`, `az`, the provider's REST API or any shell — which the
  tool's existence does not accomplish on its own. The prompt hands out thread ids, a deployment's
  `agentAllowedTools` commonly reaches the tracker's CLI, and the instruction to defend an approach
  reads as an instruction to answer _somewhere_. → [dispatch](dispatch.md#prompt-templates)
- **The floor is not the agent posting it itself.** Unwired, the tool says so and tells the agent to
  put the reply in the summary it finishes with. That is the one degradation floor here that is
  deliberately _not_ "do what you did before the tool existed": doing it by hand is the behaviour the
  tool exists to end.

**It is not on the desktop channel.** `DESKTOP_TOOL_NAMES` does not carry it and should not: the
operator's own Claude Code is the operator, replying as themselves, and there is nothing for the
harness to sign or to put to anybody. The two channels are separate lists for exactly this reason —
editing one is not editing "the tool".

### `request_permission`

The permission backstop. Arguments `{tool_name, input, tool_use_id}` — but the
agent never supplies them: Claude Code calls this tool through `--permission-prompt-tool` when a tool
request is covered by neither `agentAllowedTools` nor the permission mode. It is the one tool an agent
is not told about and does not call itself.

- **It blocks.** The handler returns a Promise that resolves only when the operator decides. So a
  blocked agent holds its concurrency slot until answered (or killed) — deliberately, since the
  allow-list covers the mechanical happy path and the backstop fires only on genuinely unusual
  commands, the ones that _should_ wait for a human. There is no auto-timeout-deny: a silent timeout
  would tell the agent a command is forbidden when the operator merely hadn't looked.
- **`PermissionDesk` (`src/agents/permissionDesk.ts`), not a `Proposal`.** A permission request is
  ephemeral and single-shot — the agent is blocked on an open socket _now_, and if the harness
  restarts the blocked call dies with the process — the opposite of a durable re-read-every-pulse
  verdict with settle windows. The desk is a small in-memory `Map<escalationId, resolve>`. It reuses
  the **escalation inbox** purely as the visible "Needs you" surface (`context.permission` marks it),
  filing an `approve_change` escalation with the command as its prompt and `['Allow','Deny']` options.
- **The verdict is bare.** The handler returns `toolJson({behavior:'allow', updatedInput})` /
  `{behavior:'deny', message}` directly — never `ok()` (its `_status` envelope breaks Claude's
  permission parser) and never `toolError` (Claude reads an error as a tool _failure_, not a deny).
- **Settled out of band.** `POST /api/escalations/:id/permission {allow, note?}` → `PermissionDesk.decide`
  resolves the blocked call and settles the inbox item through `EscalationInbox.settleResolved`, which
  never types into the session — the agent is blocked in a tool call, not parked at a prompt, so the
  "answer" is the return value. The ordinary `/answer` route **409s** a permission escalation and names
  the permission route (the same pattern it uses for a pending proposal). The **same live agent** then
  continues (allow) or reads the denial (deny); a refusal does not orphan the task.
- **Deny on death.** `PermissionDesk.denyAll(agentId)` resolves any request an agent was blocked on as
  a denial. It hangs off `McpBridgeServer.release(token)` — the one choke point every terminal path
  (kill / crash / shutdown) already hits — so a dead agent never leaves Claude blocked.
- **No off-switch.** The backstop is unconditional: the alternative to routing an un-allowlisted call
  to the operator is Claude's headless default, a silent deny, which is a worse answer to the same
  question. Where the channel itself is unavailable the tool is unwired and denies rather than
  blocking, which is the floor below rather than a setting.

## Forks on the pad

`scratch_append` takes `note` and `topic` only, and its description asks for no reasoning. Asking an
agent to record what it chose, why, and the alternatives it rejected trips the model API's safeguards
(`[reasoning_extraction]`, [observability](observability.md#api-errors)), so neither a prompt nor a tool
argument asks for it. Forks already recorded are kept, so nothing written is lost;
`test/witnessLog.test.ts` holds what is left:

- **The column.** `scratch_entries.decision` holds a `PadDecision` as JSON, null on a note, with its
  `ColumnMigrations` entry, `SCRATCH_COLUMNS` ([store](store.md#migrations)). No new row gets one.
- **The readers.** A stored fork is still drawn apart from a note in the notepad modal
  ([cockpit](cockpit.md#the-notepad-modal)), replayed by `padTestimony`, and read by the retrospective.

**The pad has a second family for the agents the issue pad refuses.** `padOriginFor` resolves
`issue:<n>` subtrees, and refuses to reach an issue's pad from a `pr:<n>:*` origin on purpose:
`linkedPrNumber` is sticky, so reaching an issue's pad through a pull request would let an agent write
onto a goal it was not sent to. But the CI-fix and review-comment agents are `pr:<n>:*` origins, and
they are exactly the agents whose pushes move a head. So a `pr:<n>:*` origin resolves to a pad of its
own, `pr:<n>`, that no issue agent reads and no issue agent can reach — and the resolution is by the
origin's own first segment, never by a join, so the sticky `linkedPrNumber` still reaches nothing.
`scratch_read` and `GET /api/scratchpads/:ref` resolve the same way
([http-api](http-api.md#get-apiscratchpadsref)). A desk agent on a pull request — the triage, the fleet
reviewer — may write there too, and rarely has reason to.

Two things the pull request's pad does **not** yet do: it is not replayed into the next agent on the
pull request the way `priorWorkBriefing` replays an issue's pad — a CI fixer reads it with
`scratch_read` — and the cockpit draws no way into it, since the notepad is opened from a goal's page
alone ([cockpit](cockpit.md#the-notepad-modal)).

**Do not ask an agent for its reasoning.** No prompt and no tool description asks an agent to record
why it chose one approach over another or which alternatives it rejected.

## Identity

**Identity is structural, not argued — for every write.** No write tool takes an agent, task or issue
argument. The credential minted at spawn resolves `token → agent → task → origin`, so an agent cannot
name itself and therefore cannot address another's work.

The token is a **bearer credential**: it lives in the 0600 launch-config file, never in argv (where
`ps` would show it), and it is revoked on kill, interrupt and reap. A resume mints a fresh one for the
same agent row.

**The `agent → task` half of that chain is resolved in exactly one place**, `AgentToolDesk.withCaller`
(`src/agents/agentToolDesk.ts`, private to the desk `AgentManager` composes and forwards the tool seam
to), and every tool-facing method on the fleet runs its body through it. The operator's `lift` and
`resumeParked` reach the same wrapper through the desk's `forCaller`; nothing else resolves a caller. Copied into each method, the
channel's one security-relevant step would hold once per method by inspection rather than once by
construction: a method written from scratch, or one that dropped the `!task` check because its store
call happens to take only an `agentId` (as `recordProgress`'s genuinely does), would inherit nothing
and fail nothing. It is a **wrapper**, not a `resolveCaller()` a caller may forget
to check — the body cannot run without a resolved `{agent, task}` in hand — and it deliberately does
not check liveness, because a finding, a note or a verdict cast on an agent's last breath is still
true. `ask` is the one caller that needs a live session, and tests for it itself.

The tool layer's half is the same property one level up: the caller reaches a tool body on its
**context**, never in `args` (see [How a tool is built](#how-a-tool-is-built)).

## How a tool is built

`src/mcp/names.ts` declares the names, **one module per tool** under `src/mcp/tools/` carries its
description, schema and handler, and `src/mcp/tools.ts` is the assembly and nothing else — the same
shape `DISPATCH_PIPELINE` + `STAGES` gives the dispatch rules, for the same stated reason: one function
whose scope every tool shared would make "add a tool" a change to a function nobody could read end to
end, with each tool's origin fence an `if` somewhere inside it.

Three things carry the split:

- **A tool module does not carry its own name.** The registry is a `Record<McpToolName, ToolFactory>`
  keyed on `MCP_TOOL_NAMES`, and a factory returns everything _except_ the name. So a name with no
  module is a compile error, and a module cannot name itself something `--allowedTools` never granted —
  the "connected server whose every call is refused" trap, closed at compile time rather than by an
  array index literal per module.
- **`ToolContext` is the seam** (`tools/context.ts`): the deps, the resolved `{agent, task}`, and the
  `ok()` that folds in the `_status` envelope. Everything a tool may reach is named there, which is what
  makes "the caller is on the context, never in `args`" a property of the type rather than of the
  reading.
- **The origin fence is declared in the tool's own module.** Only `plan_submit` has one at this layer
  (`plannerIssue`, pure — it resolves nothing but the issue number). The others — `conclusionOrigin`,
  `partConclusionOrigin`, `padOriginFor`, `retroSubmitOrigin`, `assessmentOrigin`, `appraiserOrigin` —
  are asked at the fleet seam because each _resolves_ something out of the store as it refuses (the
  part, the pad, the issue), so a copy in the tool layer would be a second answer to a question already
  answered next to the write it guards.

`test/mcpChannel.test.ts` asserts both halves structurally: the caller resolution appears once across
every file in `src/agents/`, in the file declaring the private `withCaller`, and `tools.ts` declares no schema and no handler with one module per advertised
tool. Neither is a property any behavioural test can fail on — a tool that re-derived the caller by
hand works, right up until it works for the wrong agent.

### The advertised schema is derived, never written

A tool declares its arguments **once, as a Zod schema**, and `inputSchema` is derived from it by
`toolSchema` (`src/mcp/schema.ts`). No tool writes a JSON Schema literal, on either channel.

Two declarations of one shape drift, and nothing keeps them in step. A handler that validates with a
`.strict()` Zod object beside a hand-written schema with no `additionalProperties` and no `minLength`
tells an agent through `tools/list` that an extra field is acceptable and an empty note is a string,
then refuses both. The drift is invisible from either file — each is correct on its own — and it
reads to the agent as a tool that rejects what it just asked for. Deriving one from the other makes that shape impossible to write.

Two things follow from the derivation and are load-bearing:

- **Strictness is read off the schema, not declared beside it.** `toolSchema` renders through Zod's
  own `z.toJSONSchema` in `input` mode, which emits `additionalProperties: false` exactly where the
  validator rejects unknown keys (`.strict()`) and nothing for the default strip mode. A
  hand-maintained "is this one strict" flag would be the second copy again, one layer down.
- **A schema JSON Schema cannot express throws, rather than advertising `{}`.** `toolSchema` runs
  with `unrepresentable: 'throw'`, so a tool whose input cannot be described fails where it is built
  instead of telling every agent that anything is acceptable.

What this does **not** yet do is collapse every tool's advertised schema onto the domain validator
behind it. `validation_report` and the plan document (`PLAN_DOCUMENT_SHAPE`, shared by `plan_submit`,
`plan_correct` and the desktop channel's `plan_amend`) are one declaration each; elsewhere the
validator carries transforms and refinements that make its input shape different from what the tool
advertises, and those remain two objects that happen to agree.

## Transport

A **Unix domain socket** (named pipe on Windows), never a TCP port — the cockpit's HTTP surface is
already unauthenticated on `0.0.0.0`, and a second one with fleet-wide write access to the store is not
a trade worth making.

- Socket path: `<tmpdir>/lubbdubb/mcp-<pid>.sock`, or `\\.\pipe\lubbdubb-mcp-<pid>`. Per-pid, so two
  harnesses on one machine do not fight, and under the OS tmpdir to stay inside the ~104-character
  POSIX limit on socket paths.
- Launch configs: `<tmpdir>/lubbdubb/mcp/<token>.json`, written with mode `0600`.
- `bridge.mjs` (spawned by `claude`, shipped as plain `.mjs`) is a **byte-transparent
  pipe with no protocol logic**, so `initialize` / `tools/list` / `tools/call` / validation all live in
  `protocol.ts` and `tools.ts` and are testable with no transport at all.
- A connection that does not hand over a token first is **dropped unanswered**. The handshake line is
  `{"lubbdubb":1,"token":"…"}`; everything after it is newline-delimited JSON-RPC 2.0.

`src/mcp/socketChannel.ts` is the listening half — bind, handshake, frame — and **both** channels use
it. A second copy of "a connection that does not identify itself gets nothing" would be a second
place for the only rule between a local process and the whole store to drift.

How a path already in use is treated is the one thing the two channels differ on, and it is
load-bearing both ways:

- **The fleet socket carries the pid**, so nothing else can want that exact path and a file on it is
  debris from a crashed run. It is removed before binding — binding is the only way to tell a dead
  socket from a live one.
- **The desktop socket is stable**, which is what lets the MCP server be registered once. A _live_
  socket on it therefore belongs to another harness, and unlinking it would silently steal every
  future desktop session from a running process. So the path is probed with a connect first: a live
  one is refused with a message naming the conflict, and only a dead one is cleared.

## The desktop channel

### What this channel must not carry

**`description_read` and `description_check`** are on this channel and must never be on the fleet's.
They are how the operator's own Claude Code checks a pull-request description the operator wrote
against the diff it is sitting on. A dispatched agent that could mark its own operator's description
of its own change is the conflict of interest the feature exists to remove, so the fleet's
`buildTools` does not carry them and should not grow them.

`description_check` takes marks and findings and **no text**, which is the invariant rather than an
omission: a session that hands back a rewritten description gets it accepted, and the pull request
then carries an account that reads as the operator's and is not.
→ [pull-request-descriptions](pull-request-descriptions.md#it-contradicts-it-never-drafts)

`src/mcp/desktop.ts`. A second socket, for the operator's **own** Claude Code rather than for a
spawned agent. Seven jobs go there — four about one goal, two about a Feature, and
[one about the harness itself](#watching-and-steering-the-fleet): a validation check needing a browser and a login the fleet does
not have, run at their keyboard and reported onto the same row; a conversation about a plan, held
where there is room to have one; asking for the application itself to be brought up, which most
checks need before their first step is possible — the harness runs that one, so the tool asks rather
than instructs ([local-runs](local-runs.md#three-triggers-one-owner));
[a question about a goal](#answering-a-question-about-a-goal), which is the only one of the four that
settles nothing; and the order the stories under a Feature are worked in, which has no
drag-to-reorder anywhere and is amended — or a proposed one answered — by talking about it
([story-sequencing](story-sequencing.md#amending-it)); and [a conversation about a Feature as a whole](#talking-about-a-feature). **Unconditional** — every start binds the stable socket, mints the
credential at `validation.desktopCredentialPath` (`0600`) and rewrites [the plugin](#the-plugin) beside
it, on a deployment that configured none of it. That footprint is the whole of what the channel costs
a deployment that never uses it, and it is the price of the cockpit's deep links reaching something. [validation](validation.md#the-desktop-channel) owns the check behaviour
and [the run](validation.md#getting-the-application-up);
[planning](planning.md#discussing-a-plan) owns the plan one;
[Answering a question about a goal](#answering-a-question-about-a-goal) below owns the fourth;
[story-sequencing](story-sequencing.md#amending-it) owns the Feature one, and
[Watching and steering the fleet](#watching-and-steering-the-fleet) the sixth.

| Tool                     | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `goal_read`              | The harness's whole record of one goal, for answering a question about it. Records nothing.                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `validation_read`        | Read a goal's validation plan, or one check's full procedure. Records nothing.                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `validation_claim`       | Take the one check this session is about to run. One claim at a time, harness-wide.                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `validation_report`      | Record what was seen: `passed`, `failed`, or `blocked`. Reported against the claim, not an argument.                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `remote_validation_read` | A goal's [remote validation](remote-validation.md) sheets, one per deployed environment: the OK standing, the tenant by name and its freshness, the run, every row's latest reading. Folded by `snapshotRemoteSheets`, the cockpit's own. Records nothing.                                                                                                                                                                                                                                                                                              |
| `remote_validation_run`  | Have the harness run them: `ok` (the OK), `press`, `cancel`, or `prepare_tenant` — the sheet's controls through the same desks. A reseed is refused until `confirmTenant` names the tenant it destroys. [Below](#remote-validation-from-the-desktop).                                                                                                                                                                                                                                                                                                   |
| `plan_read`              | Read a goal's delivery plan: the verdict, the parts and their slugs, the agenda, and — where an environment declares a browser suite — the test-part bar the planning prompts carry. Records nothing.                                                                                                                                                                                                                                                                                                                                                   |
| `plan_amend`             | Amend it after talking it through. On `awaiting_approval` a rewrite that withdraws the stale card; on `active` a proposal, with a required `note`. Refuses on anything else.                                                                                                                                                                                                                                                                                                                                                                            |
| `sequence_read`          | Read the order the stories under a Feature are worked in: the edges, why the sequencer said so, and whether anybody accepted it. A story number resolves to its parent. Records nothing.                                                                                                                                                                                                                                                                                                                                                                |
| `sequence_amend`         | Rewrite that order, as the whole order rather than a patch — what is sent replaces what stands. Lands `accepted`, so it holds work immediately; an empty order releases everything the last one held.                                                                                                                                                                                                                                                                                                                                                   |
| `sequence_answer`        | `accept` or `decline` the order that stands, as written — the card's two answers, through the store write `POST /api/features/:number/sequence` makes, attributed to the session's label. Refused where no order stands.                                                                                                                                                                                                                                                                                                                                |
| `feature_read`           | A Feature as the harness holds it: its ticket, the summariser's account, its story order, and every story with its state, plan and any appraisal hold. A story number resolves to its parent. Records nothing.                                                                                                                                                                                                                                                                                                                                          |
| `discussion_read`        | A story's or Feature's discussion file — every entry, the open questions first, and for a story its Feature's standing decisions and open questions, for a Feature its stories'. Records nothing. → [discussions](discussions.md#the-desktop-tools)                                                                                                                                                                                                                                                                                                     |
| `discussion_add`         | Write a note, idea, question or **decision** — the one place a decision can be written — authored `operator (via Claude)`, or `Claude (suggested)` for an idea with `suggested: true`.                                                                                                                                                                                                                                                                                                                                                                  |
| `discussion_settle`      | Answer a question; accept, park or drop an idea; supersede a decision.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `discussion_publish`     | Post the summary the operator approved, verbatim, as one comment on the ticket; again edits the same one. Composes nothing.                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `discussion_pull`        | Pull the ticket's new comments into the file now, rather than on the cycle.                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `watch_reading`          | The open asks for readings only a person can take — checks on a `runBy: operator` source — each the cockpit's own `WatchAskView` (its `taskId` is what an answer names, its `closesAt` when an unanswered closing ask reads unknown) with its query ready to run; and recording an answer, as rows or one number, through `WatchAsks`, the object the cockpit's paste box answers through, `read_by: 'operator'`. The operator's own Claude holds the credential the harness does not. → [post-merge](post-merge.md#a-source-only-the-operator-can-run) |
| `local_run`              | The machine's dev environment: what is running and its readings; given a goal, start it on that goal's code; given a `message`, type it into the session holding the environment.                                                                                                                                                                                                                                                                                                                                                                       |
| `fleet_status`           | The whole fleet in one read: cap, pause, headroom, every live agent, the cycle in flight, the Up next queue and why each row is held, queued jobs, the account's usage windows, open counts, failures.                                                                                                                                                                                                                                                                                                                                                  |
| `attention_read`         | "Needs you" as one list — questions, blocked tool calls, proposals, human tasks, orphaned runs — each row naming its own kind and what settles it. Records nothing.                                                                                                                                                                                                                                                                                                                                                                                     |
| `agent_read`             | One agent close up: its row, the files it wrote, the tail of its transcript, and any question it is parked on. Records nothing.                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `fleet_control`          | The three live dispatch controls: `cap`, `paused`, and `pulse`. In memory, exactly as the cockpit's are.                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `queue_control`          | The Up next queue's three verbs: replace the pin set, cancel a still-queued job, and price one row with `origin` + `profile`.                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `escalation_answer`      | Settle one inbox row: `response`/`answers` for a question, `permission` for a blocked tool call, `dismiss` to clear one unanswered. Refuses the other two kinds, naming `proposal_decide` and `recovery_decide`.                                                                                                                                                                                                                                                                                                                                        |
| `human_task_settle`      | Settle one bench row — work only a person can do: `done` once it has been, `declined` with a required note. Not an escalation, and not answered as one.                                                                                                                                                                                                                                                                                                                                                                                                 |
| `goal_control`           | The three standing marks on a goal: `watched` (the tracker tag, cascading), `priority` (the harness's own queue mark) and `profile` (the model tag, which also answers the appraiser's profile question).                                                                                                                                                                                                                                                                                                                                               |
| `goal_gate`              | The escape hatches a blocking gate has to have: override an `appraisal`, `overrule` a standing shortfall, release or re-apply the `environmentGate`.                                                                                                                                                                                                                                                                                                                                                                                                    |
| `goal_placement`         | The two placement questions: `parent` and `areaPath`. Either sent with no value answers "this goal wants no such thing" and settles it.                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `goal_instruct`          | Say what you want on a goal, in your own words — it stands in front of every later dispatch and restarts the goal. `withdraw` takes one back.                                                                                                                                                                                                                                                                                                                                                                                                           |
| `proposal_read`          | One proposed act in full: its kind, what accepting it would actually do, and the caveats that gate it. Records nothing.                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `proposal_decide`        | `accept` performs the act; `reject` performs nothing; `close_ticket` / `hold_ticket` are a plan's two verdicts about the **ticket**. `declined` strikes rows from a validation check set being accepted.                                                                                                                                                                                                                                                                                                                                                |
| `pr_assign`              | Answer the assign ask on a ready pull request: no argument reads the shortlist, `person` assigns anyone the tracker knows **on the tracker** (the shortlist is a hint; off it, the tracker's search resolves the name), `decline` answers "nobody". Through `PrAssignDesk`, the routes' own.                                                                                                                                                                                                                                                            |
| `description_dismiss`    | **Leave it as is** on the findings a check raised about the operator's pull-request description — the stamp `POST /api/prs/:number/description/dismiss` writes. Takes no text.                                                                                                                                                                                                                                                                                                                                                                          |
| `description_read`       | Read the description the operator wrote for one part's pull request, by `issue` and `part`, to check it against the diff in the checkout the session is in. → [pull-request-descriptions](pull-request-descriptions.md#it-contradicts-it-never-drafts)                                                                                                                                                                                                                                                                                                  |
| `description_check`      | Report what checking that description against the diff found — `contradicted` and `gap` findings on the version id, an empty list when nothing is real — and never text. → [pull-request-descriptions](pull-request-descriptions.md#it-contradicts-it-never-drafts)                                                                                                                                                                                                                                                                                     |
| `description_write`      | A pull-request description the operator typed in the conversation, saved verbatim as a new version (`written_via: claude-code`) — the same act as `POST /api/prs/:number/description`. Carries their words and never the session's; answers with `checkNow` so the session checks it at once. → [pull-request-descriptions](pull-request-descriptions.md#relayed-through-claude-code)                                                                                                                                                                   |
| `recovery_decide`        | `restore` / `requeue` / `remove` a run a crash orphaned.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `ticket_target`          | Where a ticket filed from here lands and what it will carry: tracker, watch tag, assignee, default type and the other known types (`filingTypes`), container types, pickup states, and what would stop a filed item being picked up. Records nothing.                                                                                                                                                                                                                                                                                                   |
| `job_create`             | Put work to the harness — filed as a watched ticket where a tracker is configured, queued directly otherwise. An optional `type` files it as another Azure work item type; refused on a tracker without types. Answers with the tracker, the tag and the type the item actually carried.                                                                                                                                                                                                                                                                |
| `agent_control`          | The six verbs on a live agent: respond, interrupt, complete, kill, extend a stall park, resume a usage-limit park.                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `ask_next`               | The ask in front of "Needs you", in Focus mode's order, with its place in the queue and `answerWith` — the tool and pre-filled arguments that answer it here, or the cockpit page where it is answered instead. Records nothing.                                                                                                                                                                                                                                                                                                                        |
| `ask_skip`               | Pass over one ask for the rest of this connection; `undo` brings it back. Held in memory on the connection — nothing written, the cockpit unchanged.                                                                                                                                                                                                                                                                                                                                                                                                    |
| `ask_wait`               | Wait for what the cockpit's Needs you page sends: returns `{ item }` at once if one is queued, else holds up to `LISTEN_WAIT_MS` and returns `{ item: null }`; a newer call answers the older with `superseded: true`. Each item is handed out once, with the `skill` line to run and the session `title`. → [needs-you](needs-you.md#the-wait)                                                                                                                                                                                                         |
| `pr_read`                | The harness's record of one **open** pull request — title, body, branch, url, CI checks and `ciVerdict`, review threads and unresolved comments with their replies, `attention`, why it is on the operator (`onYou`), `assignAsk`, and the goal it delivers. Refuses one that is not open. Records nothing. → [needs-you](needs-you.md#the-pull-request-skill)                                                                                                                                                                                          |

### Answering a question about a goal

The other three jobs are steps in a piece of work. This one is a person wanting to understand one:
_what did we actually do here, which pull request was it, why did it take four goes, is it on hallway
yet._ Every one of those is answerable from rows the harness already holds, which without `goal_read`
means reading the cockpit, reading the repository, and joining the two by hand.

`goal_read` takes a goal number and answers with the record. It is the widest read on either channel
and that is what being a read buys: it settles nothing, schedules nothing and claims nothing, so the
argument that fences every other tool on this socket — which check is this report about — has nothing
to fence. It carries the goal's standing `appraisal` verbatim — verdict, summary, `missing`, who cast
it — because the `clarify` skill ([validation](validation.md#the-skill)) is that list worked through
with the author, and it has to read the list from somewhere.

**The history is the dossier the retrospective agent gets, through the same read and the same
rendering.** `goalRecord` (`src/retro/record.ts`) is the one assembly of "what happened on this goal"
and `retroDossier` is the one rendering of it; `goal_read` and the retrospective briefing in
`src/executor/dispatchBriefing.ts` are its two callers. A second gather beside the first is the obvious
way to build this — each caller wants a different shape — and what it produces is two answers to one
question, free to disagree the next time the subtree predicate or the escalation matching changes.
The reading is shared; the rendering is the caller's.

**What rides beside the dossier is what the dossier does not carry, and only that**: the ticket's own
text, the validation checks and their readings, where the work has reached in each environment, the
retrospective if one was written, and the tail of the scratchpad. The plan, the parts, the pull
requests, the decisions, the escalations, the claims, the cost and the verdicts are all in the
dossier already, and a second rendering of any of them in the same reply would be two accounts of one
row that the next change to either is free to separate.

**An environment verdict is passed through three-valued.** The fold is `allGoalReach`
([environments](environments.md#the-lens)) — the cockpit's own, so an operator asking their Claude and an
operator reading the panel get one answer — and `unknown` is never folded into `absent` on the way
out. Both the tool's hand-back note and the `ask` skill say what the distinction means,
because the failure is a sentence: a session told `absent` reports in the operator's words that the
work has not shipped, when what happened is that a probe could not answer.
→ [environments](environments.md#the-three-verdicts)

**It refuses a number the harness holds nothing about** — no plan, no decisions, and absent from the
last world snapshot. An empty account is what a typo produces far more often than a goal, and it
reads exactly like a goal nothing has happened on yet.

**`plan_amend` is deliberately not a second `plan_submit`.** They write the same document through the
same `ingestPlanDocument`, and they share the schema as one export (`src/mcp/planDocumentSchema.ts`)
rather than two literals that could describe a field differently to a planner and to a desktop
session. What they must not share is the _name_: `validation_report` living on both channels is the
trap, where editing one and believing you have edited "the
report tool" leaves the other on the old behaviour with nothing red. Different names is the whole of
the defence. What actually differs is who may write — the fleet's is fenced by the planning origin it
was dispatched on, this one by the plan's own status — and what settles afterwards: `plan_amend`
withdraws the superseded approval card (status write first, so `refusePlan` no-ops rather than
retiring every unstarted part) and runs a cycle to put a fresh one up.

### Talking about a feature

`/lubbdubb:feature 500` is a conversation about a **Feature** rather than one goal — how it is going,
what is left, whether the split into stories is right. The cockpit's feature page carries a deep link
to it ([cockpit](cockpit.md#the-feature-page)). `feature_read` (`src/mcp/desktopFeature.ts`) is its one
read: the Feature's ticket, the summariser's `FeatureSummary` passed through as written, the stored
order, and one line per story — state, plan status, and the appraisal summary where the goal check is
holding it. It resolves a story to its parent through the same `featureFor` as `sequence_read`, so the
two tools can never disagree about which Feature a number means.

**It changes nothing, and the skill hands off rather than acting** — apart from the `goal_instruct`
note it leaves for each decision the operator settles, as the feature chat below does, so a decision
made in plain feature talk reaches the supervisors too. Reordering is `order`, a missing
story is `file`, one story's plan is `plan` — each of which already owns its write and its
caveats. A second door to any of them here would be a second copy of the rules that fence it.
**A null summary is passed through as null**, and the skill says so rather than composing one: an
account the session wrote itself, presented beside the harness's record, reads as the summariser's.

### The feature chat

`/lubbdubb:feature <n> chat` is the same skill held open as **the feature's one chat**: the session the
listen loop sends everything on that feature's work to ([needs-you](needs-you.md#the-feature-chat)).
It reads the feature once with `feature_read`, then starts a **child chat** for each item that
arrives — the first in its prompt, the rest as messages from the listen chat: a linked session under
itself (a fork where only a fork can be started, the item worked in place where neither can), whose
prompt is the item's `skill` line and whose background is what the feature chat knows that bears on
it. It does not wait for the child; it keeps the child's one-line outcome and goes back to waiting for
the operator. The feature chat is the feature's main chat and holds its day; the items' talk lives in
the children, so a day of items does not fill one context. It decides nothing, as every listen-loop
thread, and nor do its children.

**What is decided is written as it is decided, never held in the chat.** The chat's memory helps the
operator; no agent can read it, and a summary of it is lost when the context is compacted. So each
decision is left at once with `goal_instruct` on the goal it is about, which reaches the goal's
supervisor and, from there, the feature's ([feature-supervisor](feature-supervisor.md#decisions-travel-up));
one about the feature as a whole, on the feature's own number, which reaches the feature supervisor
directly. A gap the operator closed passes `gap`. A child chat is told the same rule in its prompt,
and leaves its own notes; the `Stop` hook below is the feature skill's, so it does not hold in a child
that runs another skill.

The skill holds a `Stop` hook in its frontmatter (`plugin/skills/feature/SKILL.md`): a prompt hook
that blocks the turn's end when the operator settled something this turn and no `goal_instruct` note
recorded it, with a reason saying what to write and on which goal. It is the arrangement behind the
rule above rather than the chat's account of having kept it. Two things about it follow from what
Claude Code offers ([hooks](https://code.claude.com/docs/en/hooks#prompt-based-hooks)):

- **It judges the turn's final reply, not its tool calls.** A prompt hook is one model call over the
  hook input, which for `Stop` carries `last_assistant_message` and only the transcript's path, which it
  cannot open. So the skill names every note it left in its reply ("Noted on #<n> with goal_instruct:
  …"), and the hook reads a decision in the reply with no such line as unrecorded. An agent hook could
  read the transcript itself, but agent hooks are experimental.
- **It holds from the skill's first run to the end of the conversation**, not only in chat mode: a
  skill's frontmatter hooks are registered when the skill runs and stay until `/clear` or `/resume`. So
  the rule is the skill's in every mode — plain feature talk notes what is settled with `goal_instruct`
  too — and the hook allows every reply that settles nothing.

### Remote validation from the desktop

A check against a deployed environment's tenant is **the harness's to run, never the session's**.
A session asked to validate a goal on `acceptance` with no way to ask the harness tries to do it
itself — running the project's suite or state query from this machine, against a tenant the
`(environment, tenant)` lock does not know is in use, producing a reading no sheet ever sees ([remote-validation](remote-validation.md#uniqueness-is-environment-tenant-enforced-in-sql)).

`remote_validation_read` and `remote_validation_run` (`src/mcp/desktopRemote.ts`) are the sheet's
controls on this channel. They reach the harness through one adapter, `DesktopRemoteValidation`,
built by `desktopRemoteValidation` in `src/system/systemDesktop.ts`: the read is `snapshotRemoteSheets`
— the cockpit's fold, so the session and the cockpit draw one standing — and the four actions are
`RemoteIntentDesk.give`, `RemoteRunDesk.press`, `cancel` and `beginPrepareTenant`, the routes' own
desks. Whether `prepare_tenant` has anything to run, and whether it must be confirmed, is the desk's
`tenantSteps` — the same answer the press runs on, so an extension tenant
([remote-validation](remote-validation.md#a-tenant-from-the-projects-extension)) is prepared here like a command one. `ok` and `press` run a cycle afterwards, for the press route's reason; every write broadcasts
the section its route does.

- **The tenant is drawn as the gate draws it.** The read carries `TenantStanding.tenant`, the one
  string a tenant shape resolves to ([remote-validation](remote-validation.md#one-string-not-two)).
- **A reseed needs the tenant typed back.** The gate's `ConfirmButton` names the tenant it wipes
  ([remote-validation](remote-validation.md#reseeding-is-destructive-and-the-gate-says-so)); here that is
  `confirmTenant`, and a call without it is refused with the name, so the session has to ask the
  operator rather than click through. An environment declaring only `ensureTenant` destroys nothing
  and asks for nothing.
- **A queued or running page is not a reading.** The tools say so, and `/lubbdubb:check` sends the
  session back to `remote_validation_read` rather than reporting.

### Watching and steering the fleet

The other four jobs are about **one goal**. This one is about the **harness**: what it is running,
what it is waiting on a person for, and the handful of things an operator changes between goals.

It exists because the cockpit is a browser tab on one machine. An operator who wants their own agent
keeping an eye on the fleet — noticing a park overnight, answering a question, lowering the cap when
the account's five-hour window is nearly spent — would otherwise have the bearer token and forty
hand-rolled endpoints, or nothing.

Four reads, and verbs for the rest. The reads:

- **`fleet_status`** is the read, and it is one call rather than three because the decision it serves
  is one decision. An operator's agent checking in is nearly always asking _is there room to run
  more, or should the cap come down_, and the cap, the live count and the account window are the
  three numbers that answer it. Split across tools, a session would routinely act on two of them.
  **`headroom` is shipped rather than left to be derived**: a paused fleet with four free slots
  dispatches nothing, and `cap` minus `running` is a reading that says there is room. **The account
  window is three-valued in effect** — `null` means nothing has reported one since this harness
  started, which is not the same as room to spare, and the hand-back note says so. **The cycle in
  flight is shipped for the same reason the other two are**: an empty queue and idle agents are the
  reading a wedged harness gives, and `cycle.overdue` is the one field that tells the two apart
  ([pulse](pulse.md#when-a-cycle-does-not-come-back)). `cycle` is null between cycles, which is
  the ordinary case.
- **`attention_read`** is the inbox, and every row names its own `kind` and its own `settledBy`. The
  four kinds share a panel in the cockpit and are four different objects: a question an agent parked
  on, a permission request it is blocked _inside_, an act proposed for approval, and a run orphaned
  by a crash. The **human tasks** come back beside them as their own list, and they name
  `human_task_settle` — see [below](#a-bench-row-is-not-an-escalation-and-does-not-answer-to-one).
  So do the **amendments with no card** (`uncardedAmendments`), settled on the goal's plan sheet in the
  cockpit ([needs-you](needs-you.md#an-amendment-nobody-was-asked-about)).
- **`agent_read`** is one agent close up, and it returns the **tail** of the transcript with the total
  length beside it. A long run's transcript is megabytes; the question a session is answering — why is
  this parked, what is it stuck on — is in the last few thousand characters, and an agent judged on a
  truncated transcript it believed was whole is the failure worth naming in the payload.
- **`proposal_read`** is the fourth, and it exists because of what its verb can do — see
  [below](#what-it-may-do-and-what-it-may-not).

The verbs are `fleet_control`, `queue_control`, `goal_control`, `goal_gate`, `goal_placement`,
`goal_instruct`, `escalation_answer`, `human_task_settle`, `proposal_decide`, `recovery_decide`,
`pr_assign`, `description_dismiss`, `description_write`, `job_create` and `agent_control` — and, about a Feature,
`sequence_answer` ([story-sequencing](story-sequencing.md#answering-it-from-claude-code)). `ask_next` and `ask_skip` walk
"Needs you" one ask at a time and settle nothing themselves — see
[the next-ask loop](#the-next-ask-loop).

#### What it may do, and what it may not

The line sits where it does for the whole point of the channel — **the cockpit is a browser tab on one
machine**, and an inbox with rows that can only be cleared there is an inbox that fills up while the
operator is away:

**What this channel may do** is what the operator's own hands do in the cockpit: read everything,
steer the queue and the cap, settle every row in "Needs you", put a brief in, and drive a live agent.

**What it may not do** is the _fleet's_ surface. No tool here concludes a goal, writes a plan
document, opens a pull request, or reports a validation reading on work it did itself. Those stay
behind the origin an agent was dispatched on, because they are an agent's account of work it
performed and this session performed none of it. `validation_report` is the one apparent exception
and is not one: it reports a check this session **claimed and ran at the keyboard**, which is the
whole reason the channel exists.

**`job_create` is not a dispatch**, and the distinction is load-bearing rather than pedantic. A code
brief on a deployment with a tracker is **filed as a watched ticket** and enters the planning funnel
like any other issue — appraisal, plan, parts — so the harness still decides whether and when to work
it. That is `POST /api/jobs`' behaviour, reached through the same `submitBrief`
(`src/jobs/brief.ts`) rather than a second account of it. The tool says so in what it hands back,
because a session told only "created" would report that the work had started.

**Two proposal kinds publish**, and this is the sharpest edge on the channel. `ProposalDesk.accept`
is one door for six kinds: `plan` releases a decomposition, `plan_amendment` replaces a running
plan's document, `shortfall` sends a goal back, `validation_plan` releases a goal's check set — and
`reply_draft` **posts a comment** while `merge` **merges the pull request**. The last two reach outside the machine and cannot be taken back. The
failure worth preventing is not a refusal but a session that accepts a `merge` believing it approved
a plan, so `proposal_read` exists beside `proposal_decide` and answers exactly that in those words;
both tools' descriptions say it, and so does every reply. **The caveat gate is not bypassed**: a plan
that raises caveats is refused until the verdict names each id, and the refusal is a JSON reply
carrying the unticked ones rather than an error, because the caller did nothing wrong and the next
step is exact. `answers` rides beside `acknowledged`, one `{id, answer}` per caveat the operator
said something about: the choice they made or the question they still have, kept on the plan for the
agents that work it and never a replan ([planning](planning.md#a-tick-can-carry-words)). It does not
satisfy the gate — an answered caveat still needs its id in `acknowledged` — and a session that puts
the caveats to an operator in their own words should pass back what they said as well as that they
read it. `declined` is the check set's row-by-row answer, the cockpit's struck rows: each
`{letter, reason}` reaches `ProposalDesk.accept` as the route's body does, so a set declined whole is
sent back rather than released empty ([validation](validation.md#declining-a-single-row)), and the reply
says `sent_back` rather than `accept`. It is refused on any other kind or verdict.

**`agent_control` is the one place this channel touches a live process.** Its `respond`, like `goal_instruct`, records a [step-in](step-ins.md#what-counts), as the cockpit's own do. Each verb is
`AgentManager`'s own, reached as the cockpit's button reaches it — `respond` through `respond`, which
is also what clears the park, rather than writing to the session and leaving the agent answered and
still parked. Each refuses an agent with no live session, and names the row's status rather than the
map lookup that failed: a typo and an agent that has ended are different answers.

The `connector` dep is still narrowed method by method rather than taking the whole `ActionSink` —
`setIssueLabel` for the watch tag and the model pin, `canPlaceWorkItem` / `setWorkItemParent` /
`setWorkItemAreaPath` for `goal_placement`. That is not undone by the above: each name widens the
fence by exactly one verb, and every one of them is an operator answering a question the harness put
to them about their own tracker item — which is a different thing from `mergePr`, `postPrReply` or
`createIssue` sitting one line away from a channel whose whole claim is that it steers the fleet and
never acts for it. A merge reached through `proposal_decide` is the same distinction from the other
side: an act **the harness itself proposed** and an operator is approving, not a tool that can merge
anything it names.

#### Every write goes through the object the cockpit's click goes through

`RuntimeControl.apply`, `EscalationInbox.answer` / `dismiss`, `PermissionDesk.decide`, `ProposalDesk.accept` /
`reject` / `backOut`, `RecoveryDesk.decide`, `AgentManager`'s six verbs, `submitBrief`,
`Store.setPriorityOverrides`, `Store.cancelJob`, `Store.setGoalPriority`, `applyIssueWatch`,
`applyProfilePin`, `settlePlacement`, `overruleShortfall`, `writeGoalInstruction` /
`withdrawGoalInstruction`, `PrAssignDesk.assign` / `decline`, `sequences.answerFeatureSequence`,
`prDescriptions.dismissFindings`, `prDescriptions.appendDescription` — never a second implementation beside one of them. **The broadcast
comes with the write**: a write here that lands without a cycle tells the cockpit what the matching route
tells it — `pr_assign` and `recovery_decide` a `world:changed`, `description_dismiss` and `description_write` a `dirty` on
`plans` — through `DesktopToolDeps.changed`, which `McpDesktopServer` re-emits as `changed` and the hub
broadcasts. Without it the cockpit goes on showing an ask the operator has just answered until something
else happens to refresh it. A control surface that reached the store directly would be
a second opinion about what a pause or a watch means, free to disagree with the cockpit on the next
change to either. `fleet_control` does not even validate `cap`: which numbers are a legal cap is
`RuntimeControl.apply`'s question, and a check in the handler would be two answers to one.

Two shared definitions hold that rule where a copy would be easy to write.
`submitBrief` (`src/jobs/brief.ts`) is the ticket-or-job transform a brief goes through, shared
by `POST /api/jobs` and `job_create`: written twice, the copy without the watch label would file a
ticket that is created, linked, shown complete in the cockpit and **never dispatched for**.

The watch toggle is the other. The cascade, the two label mirrors and the partial-failure report are
`applyIssueWatch` (`src/issueWatch.ts`), reached by the cockpit's route, the plan back-out's `hold`
and this tool. What each caller keeps is what is about its own
surface: the route keeps its broadcast and reply shape, the back-out keeps the sentence it reports
with, and `goal_control` keeps the note it hands back.

#### A row that cannot be settled here says where it is settled

`escalation_answer` makes the same three refusals `POST /api/escalations/:id/answer` makes, off the
same three reads:

| The row is                       | Refused because                                                                | Settled by                                    |
| -------------------------------- | ------------------------------------------------------------------------------ | --------------------------------------------- |
| a pending **proposal**           | free text cannot be branched on; answering settles the row and strands the act | `proposal_decide`, on the proposal's own id   |
| a **permission** request         | the agent is blocked inside a tool call, not at a prompt                       | this tool's `permission` arm                  |
| an **orphaned** agent's question | the agent that asked it is dead; there is nothing to type into                 | `recovery_decide` on its task, then this tool |

Each refusal names the alternative **on this channel**, and `attention_read` names it per row in
`settledBy` before a session tries. A bare failure would leave the operator finding the row hours
later — and a `settledBy` that said "the cockpit" for a row a tool here settles is the same failure
in the other direction.

`dismiss` is the cockpit's **Dismiss**, an arm for the same reason `permission` is: it clears a row
in this inbox without an answer, through `EscalationInbox.dismiss`, which releases a parked agent.
Like the route, it denies a permission request rather than dismissing it; unlike the route, it
refuses a proposal and names `proposal_decide`, because a dismissal there is a rejection and that is
a verdict to be given by its own name.

`permission` is an **arm of this tool rather than a second tool**, because it is a row in the same
inbox: a session that has read `attention_read` has a list where the difference is a field, and a
second name would be one more thing to get wrong about a row whose kind it already knows.

#### A bench row is not an escalation, and does not answer to one

`attention_read` returns the open human tasks beside the inbox, and `human_task_settle` settles them.
A session that does the obvious thing — the row was in the reply, so it passes its id to the tool that
settles rows — must be told the right verb rather than `No escalation "hum_…"`, which reads as the
harness having lost the row.

It is a second name rather than an arm on `escalation_answer`, and the reason is
[jobs-and-tickets](jobs-and-tickets.md#it-is-not-an-escalation-and-the-difference-is-not-a-nuance): the two rows
share only that a person is looked at. An escalation is a **question** one parked agent is blocked
on, and it dies with the session; a human task is a **unit of work** that outlives its agent, blocks
nothing unless a plan part names it, and settles when somebody has actually done or refused the
thing. One name over both would be the `validation_report` trap again — one verb, two fences, an edit
to either silently reaching one of them.

`human_task_settle` takes `done` or `declined`, and **the settlement is the cockpit's**:
`settleHumanTask` (`src/humanTaskSettle.ts`) is the one definition both surfaces call, so the
close-out's required note, the part concluded on `done` and the part deliberately _not_ concluded on
`declined` cannot differ by which surface answered. A second copy here would be free to release the
dependents of work that was refused, with nothing red.

`close_ticket` is not an arm. It writes to the tracker, which is an act rather than a record of one,
and the fence above is what this channel is. A close-out settles here as `done` for a close taken
elsewhere.

Both directions are named rather than left to be inferred: the human-task rows carry
`settledBy: human_task_settle`, and `escalation_answer` handed a human task's id says so and names
this tool — the "no escalation" answer is what an id nothing holds gets.

#### The two marks on a goal are not the same kind of thing

`goal_control` draws the difference rather than leaving a session to infer it:

- **`watched` is a tag on the tracker item**, written through the provider, and a statement about the
  _goal_ that a human reading the ticket sees. It cascades: watching a Feature tags every descendant,
  because a container is never worked itself.
- **`priority` is the harness's own record**, and deliberately not a label. It is a statement about
  _this deployment's queue_ — what its fleet works next while it is short of slots — and a tag saying
  so would claim something the tracker cannot honour, which every other deployment reading that board
  would inherit. → [dispatch](dispatch.md#marking-a-goal-a-priority)

**A deployment with no `labelPrefix` is told so rather than told "watched".** The gate is off there,
everything is worked, and there is no tag to write; reporting the change would be reporting one that
did not happen and could not have. **A tag the provider refused is an error, not a success** — an
operator told "watched" would leave the ticket believing the fleet will pick it up, and it never
will, with nothing red.

#### The escape hatches a gate has to have

`goal_control`'s two marks steer a goal the harness is willing to work. The **four decisions that
decide whether it will work it at all** are `goal_gate` and the pin below:

| Hold                                                                                                           | What is waiting                               | Answered by                     |
| -------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ------------------------------- |
| An appraisal that came back `unclear` ([issue-pickup](issue-pickup.md))                                        | somebody saying "work it anyway", or agreeing | `goal_gate` — `appraisal`       |
| A profile the appraiser proposed and nobody confirmed                                                          | the model tag on the ticket                   | `goal_control` — `profile`      |
| A shortfall standing against a goal that is actually finished                                                  | somebody saying the assessment is wrong       | `goal_gate` — `overrule`        |
| An environment gate on work that is never going to deploy ([environments](environments.md#the-three-verdicts)) | somebody saying so, with a note               | `goal_gate` — `environmentGate` |

Each of the four routes behind them describes itself, in the code, as "the escape hatch a blocking
gate has to have". A session that can **see** a hold — every one of them names itself in the queue reason
`fleet_status` ships — and cannot answer it reaches for the nearest name that will take the call:
told to answer a profile question, it calls `human_task_settle`, clears the wrapper task, reports the
gate settled, and leaves it standing.

**The profile pin is an arm of `goal_control` and not a fifth name**, because it is the same act as
the watch tag beside it — a label on the ticket saying how the harness should work this goal — and
the reply says whether it released a goal that was held on it. It writes through `applyProfilePin`
(`src/intake/profilePin.ts`), shared with `POST /api/issues/:number/profile`, under the rule
[above](#every-write-goes-through-the-object-the-cockpits-click-goes-through). It is not
`setProfileOverride` — the **queue's** per-origin price, a different record with a different lifetime,
which tags nothing and settles nothing. That price is `queue_control`'s `origin` + `profile`, beside
the pin set it belongs with.

**`goal_placement` is its own name** because it is a different kind of act: `parent` and `areaPath`
are the only decisions on this channel that **write to the tracker's own fields**, and neither holds
any work — an unplaced goal is dispatched exactly as a placed one, and the questions exist because an
item filed under nothing rolls up to nothing. Both go through `settlePlacement`
(`src/intake/placementSettle.ts`) with the routes, which stamps the row **after** the write and never
before. They are also why the `connector` dep widened by three methods; see
[below](#what-it-may-do-and-what-it-may-not).

**`goal_instruct` is input, not a verdict**, which is why it is neither an arm of `goal_gate` nor of
`goal_control`. Writing one **restarts the goal**: the row that reaches the prompt, an operator
`more_work` verdict that retracts a delivery, and a settled plan sent back to a planner are one act
(`writeGoalInstruction`, `src/goalInstructions.ts`), because an instruction nothing is dispatched for
is an operator being ignored in a way that looks exactly like being listened to. `withdraw` is the
same object from the other end and is honest about the asymmetry: taking the words back clears the
verdict they wrote, and does **not** put the delivery back or re-finish the plan.
→ [jobs-and-tickets](jobs-and-tickets.md)

#### Every ask in "Needs you", and what answers it here

The line [above](#what-it-may-do-and-what-it-may-not) is that this channel settles every row in
"Needs you". Held to that, each kind of ask the rail draws either has its answer here or
a stated reason it does not:

| Ask                                                              | Answered here by                                                                                                                                                                                  |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `escalation`, `permission`                                       | `escalation_answer` — `response` / `answers`, `permission`, or `dismiss`                                                                                                                          |
| `plan`, `merge`, `reply`, `shortfall`, `validation_plan`         | `proposal_decide` (read with `proposal_read`); a shortfall that is a plain escalation, `goal_gate` `overrule`                                                                                     |
| `recovery`                                                       | `recovery_decide`                                                                                                                                                                                 |
| `bench`, `close_out`, `validate`, `watch`, `unwatched`, `supply` | `human_task_settle`; the checks a `validate` row asks for, `validation_claim` / `validation_report`; watching what `unwatched` or `supply` names, `goal_control` `watched`                        |
| `watch_reading`                                                  | `watch_reading`, with what the query returned when the session ran it under the operator's own credential                                                                                         |
| `intake`                                                         | `goal_gate` `appraisal`                                                                                                                                                                           |
| `questions`                                                      | `discussion_settle` `answer`, one call per open question (read with `discussion_read`); talked through with `/lubbdubb:discuss <n>` ([discussions](discussions.md#where-else-it-is-reached-from)) |
| `profile`                                                        | `goal_control` `profile`                                                                                                                                                                          |
| `placement`                                                      | `goal_placement`                                                                                                                                                                                  |
| `assign`                                                         | `pr_assign`                                                                                                                                                                                       |
| `description_wrong`, `description_note`                          | `description_dismiss` to leave them; agreeing is the operator rewriting it, saved verbatim with `description_write`                                                                               |
| `describe`                                                       | `description_write`, with the operator's own words, verbatim — never a draft of the session's ([pull-request-descriptions](pull-request-descriptions.md#relayed-through-claude-code))             |

**Cockpit-only, deliberately:**

- **`spot_check`** — what the operator's switches let through ([autonomy](autonomy.md#the-spot-check)).
  Each pass is sent back, or the lot marked checked, by a press on the card; `answerWith` points there.
- **`config`, `config_gap`, `upgrade`, `project_pull`, `burn`, `limit`** — deployment settings and the
  build. A config edit, an upgrade and a project pull change what this harness _is_, and are made
  where the setup page can show what they change. `burn`'s row settles through `human_task_settle`;
  lifting the run to a deeper profile is the cockpit's. A `limit` park is resumable through
  `agent_control` `resume`, but the decision it asks for is the account's allowance.
- **`assigned`, `dispatch`** — not decisions. Somebody put a pull request on the operator where the
  fleet cannot see it, or a dispatch is being refused for a reason the row names; nothing in the
  harness acts on either, and the answer is the work itself.
- **`bot_pr`** — a failing bot pull request on the operator. Its three answers — watch it, close it,
  step off it ([bot-prs](bot-prs.md#one-put-on-you-that-is-in-trouble)) — have no desktop tool.
- **A close-out's `close_ticket`** — see [above](#a-bench-row-is-not-an-escalation-and-does-not-answer-to-one).

**`pr_assign` writes to the tracker, and that is inside the fence**, by the argument `goal_placement`
makes: it is an operator answering a question the harness put to them about their own pull request,
and it can only name somebody from the shortlist the harness offered. It reaches `PrAssignDesk` —
the routes' own, which holds its own sink — rather than widening `connector` by `assignPr`, so the
desk's refusals (not the fleet's pull request, already answered, not on the shortlist) are the
tool's. With no `person` and no `decline` it is a read, because the ask cannot be answered without
the shortlist and a second read tool for one list would be a name to get wrong.

#### The next-ask loop

`/lubbdubb:next` is the operator clearing "Needs you" from their own Claude Code, one ask at a time,
in the order the cockpit's Focus mode walks it. `ask_next` (`src/mcp/desktopAskNext.ts`) is its one
read: the head of `askQueue` ([cockpit](cockpit.md#one-list-for-the-cockpit-and-for-claude-code)) — the
same derivation `/api/state` ships, so "the next ask" here is the ask Focus mode shows — with
`position` (its place in the whole standing queue), `total`, `remaining` (what this session has not
skipped) and `skipped`. For an agent's own question — an escalation or a permission request with no
proposal behind it — the full `question` rides beside the row, because the row's `title` is one line
of it and the answer is typed straight into the agent. A proposal's body is not quoted: it is read
with `proposal_read`.
An empty queue says so in a sentence, and one emptied only by skips says that instead. Handed an
`id`, it returns that standing ask instead of the head — skipped or not — which is how the panel's
press on one ask opens the loop at it (`/lubbdubb:next <id>`); an id not standing is refused, as
`ask_skip` refuses one.

**A discussion goes to a side thread, not this one.** The loop carries every later ask, so a long
talk about one pull request is context none of them need. Where the Claude desktop app offers
`start_session` (`mcp__ccd_session__start_session`), the skill starts a **linked session** for it — a
fresh Claude Code session nested under the main chat in the sidebar, running `/lubbdubb:next <id> only`,
which the operator opens and talks to; a fork there runs as a background task they cannot open.
Otherwise it starts a Claude Code **fork** (`Agent` with `subagent_type: "fork"`): a thread under the
main chat that inherits the conversation, which the operator opens from the panel below the prompt and
talks to. Either way its own calls stay out of the loop — only its last line, what landed, comes back.
The loop `ask_skip`s the ask while the thread holds it, so `ask_next` does not hand it out twice, and
un-skips it if the thread comes back with it left open. Where neither can be started it offers a
**new chat** instead: `/lubbdubb:next <id> only`,
as a `claude://code/new` link or a `claude "…"` command; `only` makes that chat open at the ask,
answer it, and stop rather than walk on. Nothing here is server state — `only` is read by the skill,
and `ask_next` is unchanged. A heavy read (a diff, a long record) goes to a subagent for the same
reason, which hands back the facts the decision turns on.

**It reads the setup reading the cockpit reads.** The config rows come off the last reading
`/api/setup` took, and that holder is `System.setupReading` — the route writes it and both
`/api/state` and `askQueue` read it — so the head `ask_next` hands back is the head the board above
the prompt names and Focus mode shows. Handed none, the two would disagree about what is next on
any deployment with a setup check failing, which is exactly the deployment that most needs telling.
A config row is answered in the cockpit, and comes back as one, with the link.

##### What answers the ask in front

Every reply carries `answerWith`, and it is derived from **one table total over `AskKind`**
(`ANSWER_WITH`, `src/mcp/askAnswers.ts`), the way `CARDS` is (`src/asks/cards/index.ts`, one card kind per `AskKind`): a new kind fails the typecheck
until somebody places it, rather than reaching the loop with no answer and a session guessing at the
nearest tool that takes the call. It is the [table above](#every-ask-in-needs-you-and-what-answers-it-here)
made executable, and has three shapes:

- **`in: "claude-code"`** — `tool`, `args` with the ids already filled from the row's `subject`
  (the escalation, the proposal, the task, the issue, the pull request), `choose` naming the fields the
  operator's answer fills and what each means — offering only the values the tool accepts for that
  record: a `plan_amendment` is drawn as a `plan` ask, and is offered `accept` and `reject` without the
  two ticket verdicts `proposal_decide` refuses on it (the proposal's kind is looked up by id) — then `readFirst` where the decision needs a read
  (`proposal_read` before every proposal, and `plan_read` after it for a new plan — never an amendment,
  whose content is in `proposal_read` while `plan_read` shows the running plan; `pr_assign` with only `pr` for the shortlist, `goal_read`
  before an intake verdict, `validation_read` before a `validate` row, `discussion_read` before a `questions` row), and `instead` where a second
  tool also settles it (`goal_gate` `overrule` for a shortfall asked as a plain question,
  `goal_control` `watched` for `unwatched` and `supply`).
- **`in: "cockpit"`** — the kinds the [table above](#every-ask-in-needs-you-and-what-answers-it-here)
  keeps there, each with its `why`. A row whose `subject` is not the record its kind is answered on gets
  the same, rather than a call built from the wrong id.
- **`in: "nowhere"`** — `assigned` and `dispatch`, which ask for no decision.

**The link is to the ask's own panel**: `<api url>/?ask=<id>`, the address bar's `ask` place
([cockpit](cockpit.md#the-address-bar)), off `cockpitUrl` — `apiUrl(config)` (`src/server/apiUrl.ts`),
the URL the harness serves on, shared with `buildApp`. It carries **no token**: a link pasted into
chat is a link anybody reading the transcript holds, and the cockpit already has its token in the
browser that opened it.

##### The card

Every ask `ask_next` hands back carries `card` (`src/mcp/askCard.ts`): what Focus mode draws for that
ask ([cockpit](cockpit.md#one-ask-at-a-time)), as data, so the skill draws a card that says what Focus mode says — the same words, the goal beside the
ask. It is drawn as plain markdown, never a widget ([needs-you](needs-you.md#in-chat)).

**The card carries no position.** Focus mode's "2 of 7" sits beside its Prev and Next, and means
_you can move_; in Claude Code the loop walks the queue and the operator cannot, so a count drawn
there reads as a pager with its buttons missing. `total` and `position` stay on the reply for the
loop's own use.

- **`kind`** — the label, glyph and tone the rail and Focus mode give it, off `KIND_LABEL`,
  `KIND_SYMBOL` and `KIND_TONE` in `src/asks/kinds.ts`.
- **`queue`** — one entry per standing ask, in the one-at-a-time order, with its kind and `here` on
  this one: Focus mode's pips.
- **`goal`** — null for an ask on no goal, which the card says rather than drawing an empty column.
  Otherwise its `title` and its `plan`: each live part's number, name and place (`PART_GROUP_WORD`),
  with `here` on the part the ask's origin names, and each part's `pr` — its number and url — once it
  has one. Retired parts are left out, as the goal page leaves them out. The goal's ref is the ask's own
  `goalRef`, its `url` the ticket's, and "m of n merged" is counted off the parts.
- **`pr`** — the pull request the ask is about, with its url: the row's own, else its subject's, else
  the `prNumber` an agent's question or proposal was raised with. Null for an ask on no pull request.
- **`cockpit`** — the ask's own page in the cockpit, null where the channel knows no cockpit URL.

**Every ticket and pull request on the card is a link.** An operator handed "Merge #412?" with no
way to #412 has to go and find it before they can decide, which is the dead end the cockpit's `<Ref>`
exists to prevent ([cockpit](cockpit.md#links)). Each url is read off the same `refUrls` the cockpit
links with (`prAddress`, `issueAddress` in `src/asks/lines.ts`), so a reference the cockpit cannot
open has `url: null` here too, and the skill draws it as plain text rather than a guessed address.

**The tables are the cockpit's own, not copies.** A session composing the card from `ask` and
`goal_read` worked out each kind's word and each part's place for itself, and a card that names an
ask differently from the rail beside it is two answers to "what is this". So the kind tables and the
part placement live in `src/` and reach the cockpit through the wire
([cockpit](cockpit.md#the-ask-queue)); `card` is built from the same ones.

**And the goal is the cockpit's own reading of it.** `goal` is `askGoal` (`src/asks/askGoal.ts`),
run over the very `AskInputs` the queue was derived from, which is why `DesktopToolDeps.asks()` hands
back the inputs beside the rows (`askSnapshot`, `src/server/stateSnapshot.ts`). Read off the store
instead, the card would be a second derivation free to disagree with the first — missing, say, a goal
that has left the world for the retained runs.

##### Around the ask

Beside `card`, every ask `ask_next` hands back carries `around` (`src/mcp/askAround.ts`), so a
conversation about one ask knows what it sits in — the feature, and the asks next to it. An ask
talked through on its own is the operator re-explaining the feature, or answering one ask in a way
that undoes another waiting beside it: a gap the harness already holds the answer to.

- **`feature`** — the feature the ask's goal belongs to: its `number`, `title` and `url` (null where
  the world does not hold the ticket). Read off the harness's placement (`feature_goals`,
  [feature-supervisor](feature-supervisor.md#which-feature)); a goal never yet placed falls back to
  its tracker parent where that is a Feature (`parentFeature`). Null for an ask on no goal or a goal
  under no feature.
- **`related`** — every other standing ask on the same goal (`on: 'goal'`) or on another goal under
  the same feature (`on: 'feature'`), each with its `id`, kind label, `title` and `goalRef`, in queue
  order. An ask on no goal has none.

The `next` skill names the feature on the card's goal line, says the related asks in one line, and
reads the feature's record with `feature_read` only where the decision turns on it.

##### The operator decides, and Claude's view is labelled

The skill puts each ask to the operator as a short card — [`card`](#the-card), drawn — and may then give its own view. **It is set
apart and labelled as Claude's own view, never LubbDubb's**, and nothing is sent until the operator
answers — in their own words, or by explicitly picking an option.

Both halves are the failure this loop would otherwise be built to produce. An operator clearing ten
asks in a row is exactly the operator who stops reading and says "ok"; an assistant that treats that
as approval of whatever it suggested has answered ten questions with nobody deciding any of them, and
every record says the operator did. And a recommendation phrased as the harness's — "LubbDubb
recommends accepting" — is a false statement about where it came from: the harness asked a
question and proposed no answer, and an operator deciding on the belief that it did is deciding on
the wrong evidence. So the skill keeps the facts and the opinion in two blocks — the view is a line
of its own under the card, labelled as Claude's, so it is read beside the facts it weighs without being
mistaken for one of them — asks for a reason on
every rejection (it is what the next planner reads), never takes a secret through chat, and confirms a
validation reading with the operator before reporting it.

**The answers are choices, and Claude's pick is tagged as Claude's.** Where Claude Code offers
`AskUserQuestion`, the skill offers what `answerWith.choose` allows as options, and tags its own pick
**"(Claude's pick)"**, never the tool's "(Recommended)" — that convention reads as the harness's,
which is the false premise above. A pick is an explicit answer, so an option may carry the words of a
decline reason and picking it adopts them. An answer that is the operator's own words — a description,
a reply typed into an agent — is never an option, because an option's label would be a draft of it.

##### A skip belongs to the connection

`ask_skip` holds the id on the connection's `DesktopSession` (`skipped`), in memory, beside the
validation claim — and nowhere else. **A skip is not a snooze**: "not now" said to one assistant is not
a decision about the queue, and written anywhere the cockpit reads it would hide an ask from the
operator's other surfaces on the say-so of one conversation. A second terminal walks the queue from
the top; a new session starts with every skipped ask back in its place; the cockpit never knows.
`ask_next`'s `skip` argument passes over more for one call only. `ask_skip` refuses an id that is not
standing, because a skip of an ask that has already been answered elsewhere is the session telling
the operator something stale.

Four things differ from the fleet channel, and each answers a way this credential is unlike an
agent's:

- **Identity has no agent behind it.** Nobody dispatched a desktop session, so there is no task and
  no origin. The equivalent chain is `token → connection → claim`, and it gives the same guarantee:
  which check a report is about is settled before the report rather than by it.
- **The tool set is narrowed by construction, not filtered.** `DESKTOP_TOOL_NAMES` is its own list
  and `src/mcp/desktopTools.ts` is a `Record` over it; this server never reaches `buildTools`. The
  credential is long-lived and sits in a home directory, so the guarantee has to be that there is no
  path to `conclude_work` at all — not that a filter is currently correct. It is also why `plan_amend`
  is a separate factory rather than `plan_submit` reached with a different fence.
- **The credential is a file, and the registration carries no secret.** The token is minted at every
  `listen()` and written to `validation.desktopCredentialPath` at `0600`; `bridge.mjs --desktop`
  reads it at spawn, from the path in `LUBBDUBB_DESKTOP_CREDENTIAL`. So the plugin's `.mcp.json` is
  a fixed command line, installed once, that survives every restart and every reminted token.
- **No `ALLOWED_MCP_TOOLS` equivalent.** The fleet's grants exist because nobody is at the prompt to
  approve a call ([Launch flags](#launch-flags)). Here somebody is, on their own machine.

Installing [the plugin](#the-plugin) is the operator's **only** manual step, and it is one click on
the cockpit's **MCP tab** ([cockpit](cockpit.md#the-mcp-tab)). `GET /api/mcp`
([http-api](http-api.md#get-apimcp)) still answers the argv, the credential path and the tool list off
the running channel, for the tab's other two steps. Nothing prints a `claude mcp add`, at
boot or on the tab: a hand registration beside the plugin's is a second server named `lubbdubb`.

Per-connection state is the reason `SocketChannel` mints a connection id: a claim belongs to one
connection, so closing that terminal releases it and a second terminal sharing the same token cannot
release the first one's check.

### The plugin

Everything the operator's own Claude Code needs from the harness arrives as **one Claude Code plugin,
`lubbdubb`, from a local marketplace**. It carries the skills, the tool channel's registration, and
[the notice board](#the-notice-board); `plugin/` is its source — `.claude-plugin/plugin.json`,
`skills/<name>/SKILL.md`, `hooks/`, `types/`, and `tests/`, which is not shipped.

**Fifteen skills, one per job:** `fleet`, `next`, `ask`, `feature`, `file`, `clarify`, `plan`, `order`,
`run`, `check`, `describe`, `discuss`, `listen`, `pr` ([validation](validation.md#the-skill) owns what
most of them say; `next` is [the next-ask loop](#the-next-ask-loop); `discuss` is
[discussions](discussions.md#where-else-it-is-reached-from); `listen` and `pr` are
[needs-you](needs-you.md#the-claude-button)'s), and `extension`, the guide to writing a project's
extension, owned by [extensions](extensions.md#writing-an-extension). As static files each job is one
document, read on its own and loaded only when it is the job.

- **A plugin skill is reachable only namespaced.** `/lubbdubb:check 284:C` reaches it;
  `/lubbdubb check` and a bare `/check` reach nothing — verified against the CLI. So every deep link
  the cockpit builds (`web/src/cockpit/desktopLink.ts`) and every comment that names a command
  (`/lubbdubb:clarify 12`, [issue-pickup](issue-pickup.md)) carries the `lubbdubb:` prefix, and a new one
  must too: an unqualified command fills the composer with something that does nothing, with nothing
  red.
- **`clarify` carries its own copy of the `file` skill's _What a ticket has to say_.** A skill cannot
  include another's text, and clarify is that bar worked through with the author. Edit one and edit
  the other, or the two hold a ticket to different bars. The same goes for the acceptance-criteria step, which both
  skills carry in the same words.

#### The bundle

`writePluginBundle` (`src/plugin/bundle.ts`), called at **every** boot by `publishPlugin` in
`src/server/main.ts`, writes a local marketplace to
`<dirname(validation.desktopCredentialPath)>/plugin` — `~/.lubbdubb/plugin` on the defaults:
`.claude-plugin/marketplace.json` (marketplace `lubbdubb`, listing `lubbdubb`) and a
`lubbdubb/` folder holding

- the shipped files — `hooks/`, `types/` and every file under `skills/`, so a skill's scripts and
  templates travel with its `SKILL.md` — and a copy of `src/mcp/bridge.mjs` at `mcp/bridge.mjs`;
- a `.mcp.json` declaring server `lubbdubb` as `node ${CLAUDE_PLUGIN_ROOT}/mcp/bridge.mjs --desktop`,
  with `LUBBDUBB_DESKTOP_CREDENTIAL` set to the configured credential path;
- `plugin.json` with its `userConfig` defaults `url` and `tokenFile` filled in with this harness's API
  URL and the absolute path of its token file;
- each `SKILL.md` suffixed with the _Managed by LubbDubb_ marker, and with the _Where LubbDubb's own
  source is_ section when `installRoot()` resolves one.

**It is a copy, not a reference to the repository**, because `claude plugin install` copies the
plugin into `~/.claude/plugins/cache/<marketplace>/<plugin>/<version>/` — verified — so a path into
the checkout is a path the installed plugin never reads. **The version is `1.0.0-<12 hex of a sha256
over every file of the plugin>`**, written into its manifest, because `claude plugin update` sees
a change only through a new version: a hand-bumped number is one forgotten bump from an operator
running last month's skills against this month's tools, and a digest moves exactly when what the
plugin carries moves — not on a restart that changed nothing.
**A boot whose digest matches the version already in the manifest on disk writes nothing**, so
the marketplace Claude Code reads is not churned on every restart; a missing or older manifest
rewrites the plugin folder and the catalogue.

#### Installing it

`PluginDesk` (`src/plugin/desk.ts`; `system.plugin`, built by `buildPluginDesk` in
`src/system/systemFoundation.ts`) drives the `claude` CLI through a `PluginCli` seam:
`ClaudePluginCli` spawns `config.claudeCommand` with `windowsHide`, and `BuildOptions.pluginCli`
injects `FakePluginCli` (`src/plugin/fakePluginCli.ts`), so no test touches the real plugin store.

- **`status()` is four-valued, and `unknown` is never folded into `missing`.** It reads
  `claude plugin list --json` and answers for `lubbdubb@lubbdubb`: `missing` while it has no row,
  `stale` while it is at another version — `installed` naming that version — and `current` when it is
  at the bundle's — reading the **user-scope** row only, because the links open sessions in any folder and a project or
  local install would answer `stale` and then send `update --scope user` at a plugin that is not there —
  or `unknown` — the bundle was not written, or the CLI could not answer — with a `reason`.
  The answer is held for a minute, and dropped on a publish or an install: each read spawns a `claude`,
  and the band and the tab are drawn far more often than anybody installs anything.
  Folded into `missing`, a CLI that is briefly unreachable draws an install band over every page of a
  deployment that is fine. It also answers `legacySkill`: the old file at
  `validation.desktopSkillPath` still exists **and** carries the marker.
- **`install()` places, then tidies, and stops at the first failed placing step.**
  `claude plugin marketplace add <dir> --scope user` (idempotent, once), then
  `plugin install lubbdubb@lubbdubb --scope user --yes --config url=… --config tokenFile=…` — or
  `plugin update` when it already has a user-scope row. **A `plugin list` that cannot answer stops it there** rather than
  guessing `install` over a plugin that may already be in place. Then the old skill is deleted, with its
  folder if that leaves it empty, and the hand registration is removed — `claude mcp remove --scope user
lubbdubb` — **only when `claude mcp get lubbdubb` shows it is the old bridge** (`bridge.mjs
--desktop`). Every step is reported as `{label, ok, detail}`, the payload carries the status read
  afresh afterwards, and any failure goes through `errors.record`.
- **A second press while one is running is handed the first one's answer**, so two tabs cannot run
  two `marketplace add`/`install` pairs into one plugin store.
- **Only what the harness wrote is removed.** `validation.desktopSkillPath` points into the
  operator's own skills directory, and a `SKILL.md` there without the marker is theirs; a user-scope
  server named `lubbdubb` that is not the old bridge is theirs too.
- **The old registration has to go.** Beside the plugin's, two servers named `lubbdubb` both connect
  on one credential, and which one a session is talking through is not something anybody can see.

- **An installed plugin is updated at boot; a missing one is not installed.** `refresh()`, called by
  `publishPlugin` straight after the bundle is written, reads the status afresh and, only on `stale`,
  runs the install's steps as an update. Somebody installing the plugin once is the consent; a plugin
  nobody installed stays a button. `unknown` is never updated over, and
  `current` spawns nothing past the one `plugin list`. It does not block boot, and a failure is
  recorded like a pressed one, leaving the band and the tab offering Update. A Claude Code session
  already open keeps the version it loaded until it restarts.

`GET /api/plugin` and `POST /api/plugin/install` ([http-api](http-api.md#get-apiplugin)) are the
routes; the MCP tab and the band ([cockpit](cockpit.md#the-plugin)) are their callers.

#### The notice board

`plugin/hooks/` is a Claude Code **mod** (function hooks) inside the same plugin. The skills answer
only when asked; the board answers without being asked. It draws in two places:

- **A status line above the prompt**, in a box of its own:
  `● LubbDubb 🤖 2/4 🙋 3 asks · 1 blocking 🔀 1 PR` with Work through, Panel and ✕ pushed to the
  right. It stays short enough to sit on one line: the head ask, the feature count and the PRs ready
  to merge are left to the panel, an icon stands in for each count's noun (the colour already says a
  PR wants attention), and every segment truncates rather than wraps, because a squeezed segment
  that wraps breaks each one over two rows. While the fleet is paused a yellow `⏸` replaces the dot
  and says it on its own. `/board` keeps the full words (`fleet paused · 2/4 agents · 3 asks (1
blocking) · 1 PR needs attention`): `bandParts` carries both spellings. A count with nothing in it
  is left out, except the agents and the asks. Work through is drawn only while there is an ask.
  Panel reads Hide panel while the
  panel is open and closes it; the band knows which from a `$.state` flag set on its own open and
  cleared by its `ui.close` hook, so a panel the operator closes with the pane's own mark flips the
  button back too. `session.start` seeds the flag from `$.ui.panes()`, because a reload keeps a pane
  the engine still holds open.
- **A panel** (`$.ui.open`, docked beside the transcript where the surface docks, inline above the
  prompt where it does not), **closed by default** — opened from the band's Panel and by
  `/panel`, never at session start: unasked, it would take a column of every session whether the
  operator wanted the fleet in view or not. It
  carries five sections: **Needs you** (the asks, the blocking ones marked), **Features** (each
  unfinished feature with a bar — delivered and settled parts green, in-flight yellow — and its
  `delivered/total`, marked when anything blocks it), **Pull requests** (each open PR with one state),
  **Fleet** (the live agents, how long and what they have cost) and **Up next** (the dispatcher's
  queue).

It raises a toast for each ask that is new since its last look, and adds `/board`, which lists the
asks in order and points at `/lubbdubb:next`.

- **It is a reader of the HTTP API, not of this channel.** It polls `GET
/api/state?sections=asks,control,fleet,queue,goals` and `GET /api/features` ([http-api](http-api.md))
  every 30 seconds with the cockpit's bearer token: `LUBBDUBB_TOKEN` if set, else the file its
  `tokenFile` option names, which the bundle defaults to this harness's own. The MCP socket is for a
  model making calls; nothing here is a model, and the board costs no tokens. A deployment with no
  feature board answers `/api/features` with a 404, and the panel simply has no Features section.
- **One session polls; every other session reads what it fetched.** Each open Claude Code session
  loads the plugin, and when every one polled on its own timer the harness served a full `/api/state`
  per session per period — enough, with a handful open, to starve the cycle. The sessions share the
  plugin's `$.store` (one file on the machine): a **lease** (`leader`: owner session id and expiry,
  three poll periods) names the one session that calls the harness, and it publishes each board it
  fetches as `snapshot` with the time it was taken. Every session ticks every 5 seconds against the
  store alone: the leader renews its lease and polls once the snapshot is 30 seconds old; the others
  adopt any snapshot newer than the last they drew. A lapsed lease is claimed on one tick and polled
  on the next, so two sessions racing for it settle on the store's last write before either calls the
  harness; a session that ends drops its lease so another takes over at once. **A poll is never
  started while one is still out** — a slow harness is not asked again until it answers, which is
  exactly when it most needs not to be. `/board`, `/panel` and Pause refresh at once from whichever
  session they were run in, and publish what they fetched like the leader does.
- **It counts what "Needs you" counts, in the order `ask_next` walks it.** The `asks` section is the
  server's one queue ([cockpit](cockpit.md#one-list-for-the-cockpit-and-for-claude-code)); the board
  keeps its standing rows and sorts by `focusRank`, so `/board` lists them in the order
  `/lubbdubb:next` would walk them. Counting escalations, proposals and human tasks itself would be a
  third account of what the operator owes, missing every other kind.
- **A pull request's state is the board's own first cut, not `prAttentionStatus`.** The first of
  conflicts, CI failing, unresolved threads, CI running, ready to merge (approved and not blocked),
  behind base, in review. It does not weigh the operator's assignment or approval the way the
  cockpit's lens does ([pull-requests](pull-requests.md)), so the two can disagree on a PR the operator is
  reviewing; moving the verdict onto the wire is the fix if that matters.
- **A link goes to the tracker, and only a bounded `https:` one is drawn as a link.** A PR's title
  links to the URL `refUrls` carries for it, as the cockpit's `<Ref>` does. The engine refuses the
  whole tree over one malformed `href`, so a URL that is not plain-ASCII `https:` without an `@` is
  drawn as text instead — one bad URL never blanks the panel.
- **Every press drafts a skill; nothing is sent for the operator.** An ask fills the prompt box
  with `/lubbdubb:next <id>`, a feature with `/lubbdubb:feature <n>`, and Work through (Work through asks on the panel) with `/lubbdubb:next`;
  the operator presses Enter. A plain sentence would
  leave whether a skill loads to description matching, and the skill is where the rules for the
  conversation live. A `$.prompt.submit` or `$.command.run` from a press waits until the session is idle
  and says nothing meanwhile, so an operator clicks again and gets two turns; a draft replaces the
  last one and is in front of them at once.
- **It settles no ask.** `/board` points at `/lubbdubb:next` and the cockpit, where every write goes
  through the object the cockpit's click goes through
  ([above](#every-write-goes-through-the-object-the-cockpits-click-goes-through)). Its one write is
  the panel's Pause/Resume, which posts `POST /api/control {paused}` — the route the cockpit's own
  toggle posts.
- **A harness it cannot reach draws nothing.** An unanswered or refused poll clears the board, so a
  stopped harness never leaves a stale count standing: the band goes, the panel says it is not
  answering, and `/board` says the same.
- **The first look toasts nothing.** Toasts are the difference between two looks, so starting a
  session with ten items waiting draws the line, not ten toasts.
- **The band above the prompt is shared, so the board draws _above_ whatever the plugins beneath
  it draw, and boxes only its own row.** The engine draws one `AbovePrompt` band, and plugins share
  it by chaining through `next(e)`; a hook that returns its own tree without calling `next` hides
  every plugin beneath it — another plugin's PR watcher, say — for as long as the board has something
  to say, with nothing red. So when the board draws, it awaits `next(e)` and stacks that result under
  its own boxed row, outside the box: unboxed, two plugins' lines ran together into one block nobody
  could tell apart. The band's ✕ hides the board's row only; `/board` or `/panel` brings it back.
- **The panel heads with the robot logo, and it is the panel's link lamp.** In the terminal it is a
  16×8 `Raster` of half-block cells (`plugin/hooks/logo.ts`), its heartbeat repainted by `$.ui.blit`
  every 100ms from a `$.clock` timer rather than by redrawing the pane; on desktop, VS Code and mobile
  it is the cockpit's SVG in an interactive `Svg`, animated by its own CSS. While the harness is not
  answering the timer blits nothing and the robot is drawn flat-lined, as the cockpit's is
  ([cockpit](cockpit.md#the-ident)). A blit while the pane is closed is refused by the engine and
  ignored; the timer skips the blit outright while the board's flag says the pane is closed. The pixel art is drawn by hand rather than downsampled from the SVG, which at 16 columns
  turned the heartbeat to noise.
- **A pane button needs focus on desktop.** A click on a pane that does not hold the keyboard gives
  it the keyboard; the desktop app drops that first press. The pane's hotkeys (`n` Work through asks, `p`
  Pause) need the same focus. This is the engine's, not the board's.

The mod API is early access and changes between Claude Code releases; `claude plugin validate` and
`claude plugin test` on `plugin/` are its checks, and `npm run check` does not run them.
`claude --plugin-dir <repo>/plugin` loads the source directly for working on it — without the
bundle's filled-in defaults or its copy of the bridge, so the skills load and the tools do not.

## The wire protocol

`src/mcp/protocol.ts`, pure. MCP revision `2024-11-05`. Only the methods a tools-only server must
answer are implemented; anything else returns a proper `method not found` rather than silence, so a
client mismatch shows up as an error instead of a hang.

| Method                                                 | Behaviour                                                                                                       |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `initialize`                                           | Echoes the version, `capabilities: {tools:{}}`, `serverInfo`.                                                   |
| `notifications/initialized`, `notifications/cancelled` | Returns nothing (notifications take no frame).                                                                  |
| `ping`                                                 | `{}` for a request; nothing for a notification.                                                                 |
| `tools/list`                                           | Name, description and input schema for each **advertised** tool ([below](#which-tools-an-agent-is-advertised)). |
| `tools/call`                                           | Runs the named tool.                                                                                            |

`handleRequest` **never throws**: a handler that blows up becomes an `isError` tool result, so an agent
gets a message it can act on instead of a dead channel. That is the whole point of the tool path over
the `plan.json` one.

`resolve(token)` failures are handled asymmetrically on purpose: `initialize` and `tools/list` are still
answered (with an empty tool set) so a bridge that raced ahead of `bind` completes its handshake and can
retry; only an actual `tools/call` needs a real identity, and it gets the reason as a handled error.

## Launch flags

Both verified empirically against `claude` 2.1.220 in headless `-p` mode, not assumed:

- **`--mcp-config` is additive.** Launched in a cwd holding its own `.mcp.json`, the init event reports
  `mcp_servers: [{theirs}, {ours}]`. `--strict-mcp-config` is therefore deliberately **not** passed: it
  would suppress the user's own servers in the user's own checkout.
- **A dispatch may carry extra servers, and they ride the same document.** `Task.mcpServers` — the
  browser a local validation needs ([validation](validation.md#local-validation)) and the one a remote validation run
  drives ([remote-validation](remote-validation.md#the-browser-the-run-drives)), which is one configured block
  reaching two dispatches — is merged
  into the one `--mcp-config` file, and its grant is appended to `--allowedTools` after the fleet's.
  The grant is **server-level** (`mcp__browser`) rather than an enumeration, because that tool set
  belongs to whoever wrote the server: a copy of it here would be stale in the silent direction the
  first time they added a tool, with the server still connected and only the new call refused.
- **`--allowedTools ALLOWED_MCP_TOOLS` is required, not defensive.** An `--mcp-config` server connects
  with no approval step (a project `.mcp.json` server instead sits at `pending`), but its tool _calls_
  are still permission-gated, and `acceptEdits` — the default `agentPermissionMode` — does not cover
  them. Without the flag every call returns `"Claude requested permissions to use mcp__lubbdubb__…, but
you haven't granted it yet."` with no human at the prompt. The flag is **additive, not restrictive**:
  an agent launched with it still uses Bash and Write normally.
- **`--permission-prompt-tool <name>` wires the backstop.** Passed only alongside `--mcp-config`,
  since the tool lives on that server, and never under `bypassPermissions`
  ([runtime](runtime.md#the-tool-channel-at-launch)). Its
  value is `PERMISSION_PROMPT_TOOL` (`mcp__lubbdubb__request_permission`), derived from the same server
  id + tool name as every grant, so it can never drift from what `buildTools` exposes.

This is why `src/mcp/names.ts` exists. Three things must agree — the `mcpServers` key
(`MCP_SERVER_ID = 'lubbdubb'`), the tool names, and the `mcp__<key>__<tool>` grants — and drift between
them yields a _connected_ server whose every call is refused, invisible until an agent needs it.
`test/mcpChannel.test.ts` asserts all three against each other. **Adding a tool to `buildTools` without
adding its name to `MCP_TOOL_NAMES` is the sharp edge of the whole module.**

### Where a tool is named to the agent

Granting a tool is not telling an agent it exists. `tools/list` advertises it, but a model working a
task reaches for what its instructions named, and a tool nothing names loses to `gh`, `az` and a
hand-rolled equivalent — with nothing red anywhere, since the tool is wired, granted and simply never
called.

So every tool is named in one of two places, and which one is a decision, not a default:

- **`MCP_PROTOCOL_ADDENDUM`** for the tools any agent may choose to call at any point in any dispatch:
  `escalate`, `plan_correct`, `world_read`, `open_pr`, `request_human_task`
  and `note_progress`. Nothing else names these.
- **Its point of use** — the dispatch prompt or the instruction block for the work it belongs to — for
  a tool only one kind of agent ever calls: `conclude_work`, `conclude_part`, `assess_issue`,
  `appraise_issue`, `report_investigation`, `plan_submit`, `plan_not_needed`, `retro_submit`,
  `feature_summary`, `link_ticket`,
  the scratch pair, the validation pair. The planner's **two verdicts** sit here together, and that is the
  rule doing its work rather than an exception to it: `plan_submit` is fenced to `issue:<n>:plan` and
  `plan_not_needed` to the same family, so the addendum — read by every agent there is — was naming a
  pair only one rule could ever cast. Both are named at their point of use, by the `issue-plan` and
  `issue-replan` templates, which is where a planner reads them. `plan_correct` stays in the addendum and
  is not the same case: its fence is the whole `issue:<n>` subtree, a part worker mid-flight is a caller,
  and no part prompt names it — the addendum is its only channel. Keeping the rest out
  of the addendum is what keeps it short enough to be read. `request_permission` is named in neither,
  because no agent calls it: Claude Code invokes it through `--permission-prompt-tool`.

There are two classes and no third. A tool registered, granted and named nowhere is not a class: a
withdrawn name is **retired** instead (above), which is a different thing — not a tool classified as
unadvertised, but a name with no tool behind it.

**The classification lives in `src/mcp/names.ts`, beside the names it classifies**, as a
`Record<McpToolName, …>` — so a new tool does not compile until it has been placed.
`test/mcpChannel.test.ts` asserts each side of it: the addendum names every `addendum` tool and no
other, and a retired name is answered but never advertised.

A classification a test owned would be one the grants have to keep a second copy of, free to disagree
with what is actually granted and silent when it does — which is the whole failure this module exists
to make impossible, arriving through the list rather than through the names.

### Which tools an agent is advertised

Naming is one axis; **advertising** is a second, and they are decided separately. Every live tool is
built for every agent and every one is granted — what changes per dispatch is which of them `tools/list`
describes.

It is a context question rather than an authority question. `tools/list` ships every tool's name,
description and full JSON Schema, inlined per tool — MCP has no `$ref` between tools — and that payload
is re-read on **every turn of every agent**. At the whole set it is around 86 kB, some 23k tokens, about
12% of a 200k window, most of it describing tools the dispatch could never legitimately call:
`split_assess` to a planner, `retro_submit` to a CI fixer.

So the set is scoped by **the rule that dispatched the agent**. `Task.rule` is already on the task
(`DispatchRuleId`, written from the action), `McpIdentity` carries the task, and `buildTools`
runs per frame. `src/mcp/names.ts` declares the mapping beside the names
it scopes, for the reason the naming classification lives there:

- `UNIVERSAL_TOOLS` — the core every agent is advertised. Every `addendum` tool is in it by
  construction: the addendum is appended to every launch, so a tool named there and advertised to nobody
  would be a contradiction the agent reads in one window. Plus `request_permission`, because it is the
  `--permission-prompt-tool` value and Claude Code invokes it whatever the rule; plus the scratch pair,
  which is cross-agent memory on any dispatch; plus `validation_amend`, which is open to every agent on
  the goal; plus `discussion_add`, because every agent on a story may have something for the operator
  ([discussions](discussions.md#what-fleet-agents-write)).
- `RULE_TOOLS` — a `Record<DispatchRuleId, …>` of the **extras** each rule adds, so a new rule does not
  compile until it has been placed and a new tool has somewhere to be placed. `manual-job` maps to the
  whole set: its prompt is written by an operator and may name anything.
- `toolsForRule(rule)` — the core plus the extras, and **the whole set for `null`, or for a rule string
  no release ever had**.

**The fail-open default is the load-bearing half.** A task carries no rule when nothing in the pipeline
dispatched it — rows from before the column existed are backfilled from `dispatchReason` and may stay
null. Folding null into "core only" would advertise such an agent none of the extras its prompt names,
and the run would end having answered nothing, with nothing red anywhere.

**Unadvertised is not withdrawn.** A tool outside the dispatch's set is built with `hidden: true`, the
same flag [retired names](#retired-tools) use, and `handleRequest` filters `hidden` out of `tools/list`
while resolving `tools/call` against the **unfiltered** array. An agent that calls one anyway — an
operator override that names it, a model that remembers it from another dispatch — is answered exactly
as before. Visibility is advice; authority stays where it already was, in each tool's own origin fence,
which is what refuses a worker calling `plan_submit` whether or not the tool was advertised to it.
Nothing here goes to `RETIRED_TOOL_NAMES`: that list is for names with no tool behind them, and these are
live tools with a quiet frame.

The **grants stay whole** on purpose. `--allowedTools` carries every `mcp__lubbdubb__*` name on every
launch: it is argv, it costs no context, it is additive rather than restrictive, and narrowing it to the
rule's subset would make the hidden-but-callable guarantee above a lie while reintroducing the drift this
module exists to refuse → [runtime](runtime.md).

Two things must therefore agree, and nothing red says so if they do not: a rule's **prompt template** —
or a note appended to it — and its **`RULE_TOOLS` row**. A template that names a tool the row omits still
works, because the call is answered; but the agent is being asked to reach for something its own tool list
does not show, which is a prompt and a table disagreeing rather than a broken channel.
→ [dispatch](dispatch.md#prompt-templates)

**Nothing reads the classification to judge a tool's silence.** `TOOL_NAMING` is read by the
addendum test and by the rule that every `addendum` tool is in `UNIVERSAL_TOOLS`; what the harness
reads off the calls themselves is refusals ([what is recorded](#what-is-recorded)).

### A field or a tool

**A new capability belongs on an existing tool when it is part of the same submission, and on its own
tool when a different caller would reach for it.** A field keeps the submission **atomic** — no run
files half of it and loses the rest to a second call the agent never got to make — and it leaves the
three-way agreement above untouched: a new tool name is a new entry in `MCP_TOOL_NAMES`, a new module
in the registry and a new `mcp__lubbdubb__*` grant, and the failure when those drift is a connected
server whose call is refused with nothing in the logs.

`misses` is a field on `retro_submit` by that rule: only the retrospective agent records a goal's
misses, and a write-up whose misses were lost to a second call would count the goal as clean. It
carries no prose meant to be kept — two enums and a file per miss, which the repo-lesson grouping
counts ([repo-lessons](repo-lessons.md#retrospective-misses)). A lesson about the repository is not part
of that submission — any agent that learns one can write it, and the one that learns it first is
rarely the one writing the retrospective — so `retro_submit` carries no lesson field, and its
description says where a lesson goes, in the document, because a tool description always arrives
where an operator's template override may not.

## What is recorded

Every `tools/call` that reaches a tool body is written to `mcp_calls`, on **both** channels — the tool,
the channel, the calling agent and its origin, whether it was refused and with what words, how long the
body took, and the arguments. Its one reader is the Insights **unreachable tool** finding
(`unreachableTool`, `src/insights/findings.ts`): a tool, per channel, refused on more than half its
calls in the window ([insights](insights.md#findings)). It exists because the failure it is about
leaves no trace anywhere else.

**The failure.** An operator `--allowedTools` in `claudeArgs` is appended last, so it beats the
harness's and drops every `mcp__lubbdubb__*` grant from the launch. The channel connects; every call is
refused before it arrives; the agent falls back to the sentinels, finishes its work and reports
nothing. Its transcript is indistinguishable from an agent that chose not to use the tools, and nothing
is red. A call that never arrives cannot be recorded, so this table holds no row for such a run, and
no reading in the harness detects it from the table: the finding above counts refusals of calls that
did arrive. What the record does give is the evidence to check by hand — a run with no row at all,
over its **whole life**, either was never granted the channel or chose not to use it.

Four rules the recording keeps:

- **It is written after the answer and never changes it.** Recording is bookkeeping on the call path of
  every tool on both channels: a store that refuses a row is a reading lost, not a tool call lost. Every
  write is wrapped and a failure goes to `errors.record` and no further. `src/mcp/callLog.ts` is the one
  place both channels write from, so the rules are stated once.
- **A refused call is the most valuable row in the table**, including one refused for an unresolvable
  credential — recorded with a null identity rather than skipped for having no agent behind it.
- **The origin is copied onto the row at call time**, not joined at read time: a task retargeted later
  would otherwise silently re-file every call it ever made under a different phase.
- **The two channels are never summed** — and the rule covers every per-tool figure, not just the
  counts. Different credentials, different tool sets, and `validation_report` is two different tools
  with one name, which makes it the test case rather than a footnote: its last-call date is read per
  channel, so an operator's own desktop report never appears on the fleet's row as evidence that the
  fleet is reporting.

Arguments are the one column that is ever cleared — after `mcpArgsRetentionDays`
([configuration](configuration.md)), and the row stays. → [store](store.md#mcp-calls)

## Degradation

The sentinels remain the floor everything degrades to. `MCP_PROTOCOL_ADDENDUM` states a _preference_,
never a replacement, and `@@LUBBDUBB_DONE@@` has **no tool at all**: MCP has no turn-boundary event, so
a `finish()` the model forgets to call is silence, and silence is indistinguishable from thinking. The
`result` event plus the sentinel is what disambiguates _finished_ from _stopped mid-task_.

### The finish reminder on a terminal tool

Having no tool for done has one cost, and it lands on the tools that _are_ the whole of a dispatch:
`assess_issue`, `conclude_work`, `conclude_part` and `plan_not_needed`. Their success responses read as the end of the
job — "Recorded. The harness will schedule nothing further for this issue" — while the sentinel was
stated once, in the system prompt, thousands of tokens earlier. An agent that records its verdict,
narrates it and stops has therefore done everything its prompt asked and still ends its turn with no
sentinel in it, which
[runtime](runtime.md#the-unannounced-stop) can only read as a stop — which costs the fleet a
nudge over a job that finished, and the operator an inbox item once the nudges are spent.

So each of those four appends `DONE_REMINDER` (`src/agents/agentProtocol.ts`, built from
`DONE_SENTINEL` so there is never a second copy of the string) to its success note. It states the
_condition_ — "when you have finished everything your task asked for" — rather than announcing the
end, because the call is not itself the end: an appraiser has a `scratch_append` note to leave after
`appraise_issue`, and wording that read as "you are finished now" would cut that short. For that reason
`appraise_issue` does not carry the reminder; the last thing its prompt asks for is the note, not the
verdict.

The reminder does not make a tool call imply done. That asymmetry is `note_progress`'s, for the same
reason: what the agent says and what the harness observes answer different questions, and neither
substitutes.

Every one of these leaves behaviour byte-for-byte as it was without the channel, and
`test/mcpChannel.test.ts` asserts that floor rather than merely intending it:

- `listen()` returning false (socket unavailable)
- An unwritable launch-config file (that one agent falls back; the rest are unaffected)
- A `claude` that ignores the server

In each case `open()` hands back a null `configPath`, no `--mcp-config` is passed, and the agent runs on
the sentinels alone.

## Testing

Tests drive `mcp.session(agentId)`, which converges on the same `dispatch` an agent's bridge reaches —
**there is no test-only tool path.** `npm run smoke` runs a real `bridge.mjs` child over a real socket,
which is the half unit tests cannot cover.
