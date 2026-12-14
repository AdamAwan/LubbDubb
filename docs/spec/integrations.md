---
summary: 'The two seams the harness reads and writes the world through, the per-capability integrations and providers behind them (fake, github, azure), signing outbound prose, rate limits, and the Azure DevOps overlay.'
area: integrations
owns:
  - src/integrations/**
  - src/sink/**
  - src/server/refUrls.ts
  - src/server/prAgents.ts
---

# Integrations

The harness reads the world through **one** interface and writes through **one** interface. Behind
them the world is assembled from small per-capability integrations, each with interchangeable
providers selected in config. Swapping a provider is a config change, not a code change.

## Invariants

- **Every provider the registry can build has an entry in `VIEWER_SCOPED`** — a provider without one defaults to unfiltered and silently drops that fleet's output from the pool. → [§](#what-a-snapshot-is-scoped-to) · `test/poolThroughputSection.test.ts`
- **The closed-PR sweep mark moves only forward, only after a read the provider answered, and never shortens the window** — a mark ahead of a failed read puts every close it missed out of reach for good. → [§](#the-closed-pull-request-read) · `test/closedPrs.test.ts`
- **A provider snapshot failure serves the last slice a successful read produced, marked `stale`; with no successful read yet it rejects** rather than presenting an empty world in which every PR looks closed. → [§](#snapshot-failures) · `test/githubIntegration.test.ts`
- **A routed outbound act with no capable integration throws, except `updatePrBranch`, `linkWorkItem`, `requeueCiCheck` and `claimBotPr`, which answer `ok: false`** because each has another way to get done or nothing to do. → [§](#compositeconnector) · `test/integrations.test.ts`
- **Every piece of outbound prose is signed in `CompositeConnector.signed`, and no act is** — signing at the seam covers surfaces added later, and the sign-off is unconditional, not a config key. → [§](#signing-what-the-harness-says) · `test/signOff.test.ts`
- **Bodies are written in Markdown and converted to HTML only at the composite's door, with markup arriving in a body escaped as content** — converting elsewhere posts a wall of punctuation, and passing markup through opens agent prose to injection. → [§](#markdown-or-html) · `test/markdownToHtml.test.ts`
- **A ticket search by key that fails throws; a provider never answers "nothing found" for a search it could not make.** → [§](#finding-a-ticket-by-a-search-key) · `test/githubIntegration.test.ts`
- **The GitHub hydration cache holds a pull request's raw review comments and threads; `answered` and `ours` are derived from `pr_replies_sent` on every snapshot** — the record changes without `updated_at` moving, so a cached verdict would hide a reply the fleet already sent until the entry expired. → [§](#reading-less-before-retrying-harder) · `test/prReplyAttribution.test.ts`
- **On GitHub, only a pull request in this repository can become an issue's `linkedPrNumber`.** A cross-reference from a pull request in another repository or a fork reads as no link at all, and the owner/repo match is case-insensitive — a PR number means nothing outside its own repository, so a fork's #5 would otherwise claim this repository's #5. → [§](#the-github-provider) · `test/githubIntegration.test.ts`
- **Both integrations of a real provider implement `RefResolvable` and answer every ref shape** — the composite routes to the first resolver, and a missing one renders every ref as plain text, silently. → [§](#reference-links) · _no test_
- **An agent is on a pull request by its origin, read through a job, or else by its branch.** A `pr:<n>` origin (any suffix) names the pull request; a `job:<id>` origin is read through to the work it redoes; failing both, a task whose branch is an open pull request's branch is on that pull request. Only live agents count. → [§](#which-pull-request-an-agent-is-on) · `test/prAgents.test.ts`
- **The bridge answers only its own parent, and only when that parent is Azure DevOps.** It replies to a message whose source is the embedding window and whose origin is `https://dev.azure.com` or `https://<org>.visualstudio.com`, and posts back to that origin alone. → [§](#the-bridge) · _no test_
- **The bridge holds no data and no credential of its own.** It is a static page outside the `/api` guard, like the SPA shell; the token arrives in the URL fragment the bookmarklet built, and its one fetch is a same-origin, bearer-carrying `/api` call the guard authorizes as usual. → [§](#the-bridge) · _no test_

## The two seams

```ts
interface Connector {
  getState(): Promise<WorldSnapshot>;
}
```

```ts
interface ActionSink {
  postPrReply(input): Promise<SendResult>;
  canResolvePrThread(): boolean;
  resolvePrThread(input): Promise<SendResult>;
  mergePr(input): Promise<SendResult>;
  setPrLabel(input): Promise<SendResult>;
  setIssueLabel(input): Promise<SendResult>;
  setWorkItemState(input): Promise<SendResult>;
  setWorkItemParent(input): Promise<SendResult>;
  setWorkItemAreaPath(input): Promise<SendResult>;
  upsertIssueComment(input): Promise<SendResult>;
  createIssue(input): Promise<SendResult>;
}
```

Every outbound method **throws** on failure; `SendResult` carries `ok` and an optional provider-side
`ref` (a comment id or URL, a merge SHA) for the audit log.

## What a snapshot is scoped to

`ownWorkOnly` with a `userId` narrows what a provider fetches, but **not every slice, and
not the same way on both providers**. It is not visible at the call site — a sweep that
returns the whole repository looks exactly like one that returns this operator's share —
so `VIEWER_SCOPED` in `src/integrations/registry.ts` states it once, beside the factories
that pass the filter in.

| Provider | Pull requests                                                  | Issues / work items                                         |
| -------- | -------------------------------------------------------------- | ----------------------------------------------------------- |
| `github` | filtered: author **or** assignee is `userId`, or a watched bot | **not filtered** — `listOpenIssues()`, the whole repository |
| `azure`  | filtered: author **or** reviewer is `userId`, or a watched bot | filtered: `assignedTo` is `userId`                          |
| `fake`   | not filtered — the scripted world is whatever a test put in it | not filtered                                                |

**GitHub's issue sweep being unfiltered is the surprising one.** The ownership label
looks like a scope and is not: it is read _per issue_ into `labelsAddedByViewer`, which
is what gates pickup ([issue-pickup](issue-pickup.md)), while the sweep itself fetches every
open issue so the harness can see one before anybody labels it.

The [cross-fleet pool](pool.md#only-a-slice-a-fleet-had-to-itself-may-cross)
reads this to decide which of a fleet's throughput counts are its own to publish, so a
wrong entry is a silent over-count on a shared project — a project with four operators
reporting its merges four times, rendering perfectly. `test/poolThroughputSection.test.ts`
asserts every provider the registry can build has an entry, because a new provider
without one defaults to _unfiltered_: safe, but it drops that fleet's output from the
pool with nothing red.

**One read goes past the filter on purpose.** `BotPrReadable.listBotPullRequests` re-lists open pull
requests without `prAuthor` and keeps only the authors `botPrs.authors` names, for the Bot PRs tab. Its
rows never enter the world snapshot, so nothing the fleet reasons over widens. →
[bot-prs](bot-prs.md#the-read)

**So does the lesson read.** `LessonPrReadable.listLessonPullRequests(since)` lists every open pull
request and every one closed since `since` whose branch is a `lesson/` branch, with no `prAuthor` filter
and no label test — fleets on one repository run under different authors and label prefixes, and this is
how they see each other's lessons. Each row is a number, branch, URL, state and close time; nothing else,
and none of it enters the world snapshot. → [repo-lessons](repo-lessons.md#across-fleets)

**A watched bot pull request is in the slice.** The snapshot's own filter also admits a pull request whose
author matches `botPrs.authors` **and** that carries the watch label, and marks it `botAuthored`. Azure
lists no labels, so it reads them for a bot-authored pull request first and hydrates only the watched
ones. A failed label read is recorded and falls back to the labels last read for that pull request, so a
provider blip never makes a watched bot pull request look closed; one never read successfully stays out
until it is. → [bot-prs](bot-prs.md#working-one-as-the-fleets-own)

## The closed pull request read

Both real providers fetch, beside the open pull requests, the ones that have recently **left** the open
set — `WorldSnapshot.closedPullRequests`. It is the only place a merge is ever seen: the retarget of a
stacked rung ([pull-requests](pull-requests.md)), the branch reap, the landing sweep ([environments](environments.md))
and the closed-PR archive ([store](store.md#the-closed-pull-request-archive)) are all fed from
this one list.

**The window is the ordinary reach; the sweep mark is what makes it a floor rather than a claim.**
`closedPrWindowMs` (6h) asks the provider for everything closed since `now - window`, which quietly
assumes the harness has been running throughout that window. When it has not, every close that happened
during the gap is already out of reach on the first pulse back — and never comes within reach again,
because the window only ever moves forward. Everything fed from the list loses those merges together,
and each loss is silent in its own way: a rung stranded on a merged parent for ever, a branch never
reaped, a landing never attributed, an archive row never written. A three-minute gap is enough.

So `closedReadSince` ([world-model](world-model.md#the-closed-pr-window)) reads from the **older** of the window and
`closed_pr_sweep.swept_to` — how far the closed set has actually been swept
([store](store.md#how-far-the-closed-set-has-been-swept)) — floored at `closedPrCatchUpMs` (7d)
so a month-long outage is not an unbounded query. Three properties carry the behaviour:

- **The mark never shortens the window.** A mark _inside_ the window is ignored, so the ordinary pulse
  asks exactly what it asked before and every consumer still sees each merge for the full window.
- **The mark is written only after a read the provider answered**, and only ever forward
  (`MAX` in the upsert). A mark ahead of a read that failed would skip the closes that read never
  carried, which is the direction that loses data for good; a mark behind costs one wider read.
- **The mark is the read's own clock, not the newest close seen.** That is safe only because every
  read overlaps the last `closedPrWindowMs` anyway, so a close the provider reported late is still
  picked up by the following pulse.

- **A read is the whole answer, or it is no answer.** Both providers page the list to its end — Azure by
  `$skip` in pages of 100, keeping one row per pull request since a list that shifts between pages repeats one — because a read cut at one page still answers, still moves the mark, and puts
  every close past the first page out of reach for good. The same holds for the open list.
- **The author filter is the open list's.** On Azure `prAuthor` is compared with `sameIdentity`, which
  ignores case, on both lists; an exact match on the closed list alone drops every merge whose uniqueName
  Azure cased differently, while the open PRs keep showing.

A deployment where the lookup is disabled (`closedPrWindowMs: 0`) reads nothing and writes no mark.

## Capabilities and providers

| Capability      | Owns                | Providers registered      |
| --------------- | ------------------- | ------------------------- |
| `sourceControl` | Pull requests       | `fake`, `github`, `azure` |
| `issues`        | Issues / work items | `fake`, `github`, `azure` |

`src/integrations/registry.ts` maps capability → provider id → factory. Adding a provider is one line
there. An unknown provider id throws at boot, listing the valid ids for that capability. The fake
providers share one `FakeWorldStore` so their world stays coherent.

## Outbound is many small interfaces, not one fat one

`src/integrations/integration.ts` defines each outbound capability separately, with a type guard:

`PrReplyCapable`, `PrThreadResolveCapable`, `PrMergeCapable`, `PrCloseCapable`, `PrLabelCapable`, `PrCreateCapable`, `PrTitleCapable`,
`PrBodyCapable`, `PrBaseCapable`, `PrAssignCapable`, `PrBaseUpdateCapable`, `BranchDeleteCapable`, `IssueLabelCapable`,
`WorkItemStateCapable`, `WorkItemLinkCapable`, `WorkItemPlacementCapable`, `WorkItemReadCapable`, `AreaPathCapable`,
`IssueCommentCapable`, `IssueCreateCapable`, `IssueCloseCapable`, `IssueImageCapable`, `IssueKeySearchCapable`,
`IssueReopenCapable`, `IssueFieldCapable`, `TrackerSlotCapable`, `CiEvidenceCapable`, `CiCheckRequeueCapable`,
`RefResolvable`, `TicketHistoryCapable`, `IssueCommentReadable`, `BotPrReadable`, `BotPrDetailReadable`,
`BotPrClaimable`, `LessonPrReadable`, `ReleaseNotesReadable`, and the fake-only `Injectable`.

`IssueCommentReadable` is the one read among them: `listIssueComments(number, since)` answers an issue's
comments created strictly after `since`, oldest first, for pulling them into a discussion file. It is
`GitHubApi.listIssueComments` (REST, every page, `since` passed through as the lower bound) and
`AzureDevOpsApi.listWorkItemComments` (every page, deleted comments dropped, `since` applied client-side;
`src/integrations/azure/restWorkItemComments.ts` holds the three work-item comment calls). It reaches callers as
`CompositeConnector.listIssueComments`, beside `canListIssueComments`.
→ [discussions](discussions.md#pulling-tracker-comments-in)

`PrAssignCapable` puts a person on a pull request: `addPullAssignee` on GitHub, `addPullReviewer`
(by identity id, as an optional reviewer) on Azure. It reaches callers as `PrAssignSink`, a
capability beside `ActionSink` in the same way `IssueImageSink` is. Only the cockpit's assign ask
writes one ([pull-requests](pull-requests.md#asking-who-should-look-at-it)), and a provider without it simply
never raises the ask. The same capability finds people to offer past the shortlist, `findAssignees`:
GitHub's `listAssignees` (every login the repository accepts, filtered locally), Azure's
`IdentityPicker/Identities` search (the identity id a reviewer is added by). On the read side, both providers report `PullRequest.assignees`: GitHub's
assignee logins, and Azure's individually named reviewers (teams left out, the same as for
`viewerAssignment`). Both come off the list payload the snapshot already reads.

`PrThreadResolveCapable` marks a review thread resolved, and is separate from `PrReplyCapable`
because the two are different provider operations — GitHub resolves through a GraphQL mutation and
replies through REST, Azure patches the thread's status — and because a provider may gain one without
the other. It is keyed on the **root comment id**, the same id a reply threads under and the same id
`PrComment` carries, so nothing outside a provider handles a second identifier. `ok: false` means the
pull request carries no such thread — a stale reading rather than a fault.

`BranchDeleteCapable` deletes a branch outright — the reap after a pull request merges. Both
providers implement it, and both report **already gone as success**: GitHub's "automatically delete
head branches" setting removes the branch at merge time, so absence is the common case rather than a
failure. GitHub deletes the ref; Azure has no delete verb for one and updates it to the zero object
id, which needs the id it currently points at, so the Azure arm is two calls and the first is also
the already-gone check.

### Finding a ticket by a search key

`IssueKeySearchCapable.findIssuesByKeys(keys)` answers, per key, every ticket carrying a search key —
open and closed, with when it closed. It reaches callers as `IssueKeySink` (`canSearchIssueKeys`,
`findIssuesByKeys`), beside `ActionSink` as `IssueImageSink` is, because only the app errors tracker
lock reads it ([app-errors](app-errors.md#the-tracker-lock)). **A search that fails throws** — a provider
never answers "nothing found" for a search it could not make.

The key reaches a ticket as the optional `searchKey` on `IssueCreateInput`, and each provider puts it
where its own search finds it exactly: Azure DevOps as a **tag** (searched by one WIQL
`[System.Tags] CONTAINS` query per fifty keys, OR'd, over open and closed items alike —
`AzureDevOpsApi.queryWorkItemsByTags`), GitHub as a visible `Error key:` line and a marker comment in
the body (searched as `"key" in:body`, at most six keys and 256 characters a query —
`GitHubApi.searchIssues`), and the fake as the GitHub lines. The body encoding lives in
`src/tickets/searchKey.ts` — `issueBodyWithRefs` assembles the body, the `Related to` cross-reference
and the key lines for GitHub and the fake alike, so the fake cannot drift from what GitHub files, and
`bodyCarriesKey` is the whole-key match both read hits back through. A provider imports nothing from a
feature module: the key is an opaque string to it.

**Reading one work item by number** is `readWorkItem` on the composite connector, called only by the
repo lessons' parent check ([repo-lessons](repo-lessons.md#the-lessons-own-work-item)). Azure DevOps answers it
from `getWorkItems`, with the item's tags as labels; a missing item is null, and a read that fails throws.

### Reopening a ticket

`IssueReopenCapable.reopenIssue(number)` is the inverse of a close, and reaches callers on `ActionSink`
beside `closeIssue`, with `canReopenIssue()` as its probe in the same optional-capability shape:
`IssueReopenCapable` carries an optional `canReopenIssue()` that `isIssueReopenCapable` asks. On GitHub
it is `GitHubApi.reopenIssue`; on Azure it is a `System.State` patch to the first of
`issuePickupStates`, and `canReopenIssue` is false where none is named — a blank state is normalised to
none once, when the integration is built ([configuration](configuration.md)).

### Uploading an image to a ticket

`IssueImageCapable` puts one image where the ticket itself keeps it, so a reader sees it **in** the
comment rather than behind a link back to the harness. It is the sharpest example of why these
interfaces are separate, because it is a capability one provider has and the other does not, and will
not:

- **Azure DevOps has an attachment API** — `POST /_apis/wit/attachments` returns a URL that a work
  item's HTML fields may embed. `AzureDevOpsWorkItemsIntegration` implements it.
- **GitHub has none.** The upload endpoint its web UI uses for `user-attachments` is not in the REST
  API and `gh` cannot reach it. The only ways to get a GitHub-rendered image are committing the bytes
  into the repository, or a release asset — which does not even render on a private repo, because
  Camo fetches it unauthenticated. `GitHubIssuesIntegration` therefore does **not** implement this,
  and that is a statement about GitHub rather than a gap to be filled later.

So `CompositeConnector` exposes it as `IssueImageSink` — `canAttachIssueImage()` beside
`attachIssueImage()` — and every caller is expected to have a **working** answer for false. The one
caller is the remote validation capture posting
([remote-validation](remote-validation.md#posting-the-screen-to-the-ticket)): the image where it can be had, a
comment carrying a link where it cannot. A caller that treated false as a failure would turn a fact
about a provider into an incident.

**Two calls on the Azure arm, and the second is not a tidy.** Azure DevOps prunes attachments no work
item references, so the upload alone yields a URL that renders today and is a broken image in the
comment later — the quietest possible failure, because the comment still reads correctly. The
attachment is linked to the work item as an `AttachedFile` relation in the same operation.

**The bytes are not signed and not converted.** `CompositeConnector.signed` is about a body a person
reads, and an image is neither markdown nor HTML. It is the comment that later embeds the returned
URL that goes through the ordinary body path.

`PrCloseCapable` closes a pull request **without merging it** — the plan part restart's superseded PR
([planning](planning.md#restarting-a-part)), and nothing else: no rule reaches it, because a reviewable
pull request is only ever closed because a person said so. Its own capability rather than a method on
`PrMergeCapable` for `IssueCloseCapable`'s reason — merging and abandoning are different operations
reached through different fields, and a provider may have one without the other. Both providers here
implement it and both are **idempotent**, which is what makes a half-failed restart safe to retry:
GitHub patches the pull request's `state` to `closed`, Azure patches its `status` to `abandoned` (the
same word its closed-window read maps back to `closed`), and neither minds being told what is already
true. Unlike `mergePr`, the Azure arm needs no remembered head commit: Azure asks for one only to
_complete_ a pull request, so an abandon works on one this process never snapshotted.
`ActionSink.canClosePr()` is the probe, asked for `canCloseIssue`'s reason — a surface that
**offers** the operation rather than attempting it — and the cockpit draws no restart control where it
is false.

`TicketHistoryCapable` lists the tracker's items **across states**, which nothing else here does, and
that is precisely why it is its own capability rather than a widening of `snapshot()`. The snapshot is
_the world the harness acts on_, and that is open items by definition — a rule that could see a closed
one would eventually act on it. This reads history for [the ticket mirror](store.md#the-ticket-mirror),
and it is narrowed **exactly as each provider's own open listing is**: `workItemTag` and
`assignedTo` on Azure, nothing on GitHub. The mirror therefore always holds the population the
harness works, never a wider one — and on GitHub, where there is no issue-side assignee filter
([the `github` provider](#the-github-provider)), "the assignment filter" is the whole repository, which
is the honest answer rather than a second, quieter filter invented for this feature.

Both arms take a **changed-since** instant, and that is what makes a sweep incremental instead of a
re-list of the tracker every pulse: GitHub's issues list takes `since` with `state=all`, Azure's WIQL
filters on `System.ChangedDate` (with the `T` separator and sub-second precision stripped, which WIQL
rejects by faulting the whole query, and the request sent with `?timePrecision=true` — a WIQL query
runs at date precision by default and faults on _any_ time supplied under it. The flag is a
query-string parameter; the `Wiql` body is `{query}` alone, so putting it there is dropped in
silence). It is also why the mirror's one-month floor is a floor rather
than a cut — asking by last-changed brings back older items that are still alive.

`IssueCloseCapable` **closes** a tracker item — the plan back-out's "this is not really an issue"
([planning](planning.md#backing-out-of-a-plan)). Its input is the number and a reason in the two
readings every tracker distinguishes (`completed` / `not_planned`); the operator's words are a
separate `upsertIssueComment`, because a close reason is a provider's own two-word vocabulary and
prose does not fit in it. It is its own capability rather than a method on `WorkItemStateCapable` for
`PrBaseUpdateCapable`'s reason: **GitHub** closes an issue and has no workflow state at all, while
**Azure** has a dozen states and no generic close, and which of them means _we are not doing this_
belongs to the project's process template rather than to the harness.

So Azure is capable **only where the deployment has said the words**: `issueCompletedState` and
`issueNotPlannedState` ([configuration](configuration.md#closing-an-item)) name the state each of the two
reasons moves the work item to, and `closeIssue` is that one `System.State` patch. This is the one
capability whose probe is not purely structural — `IssueCloseCapable` carries an optional
`canCloseIssue()`, and `isIssueCloseCapable` asks it, so an integration that _could_ close but has
been told no state reports itself uncapable rather than being found by the composite and failing at
the write. Name neither key and Azure reads exactly as it did when it implemented nothing:
`ActionSink.canCloseIssue()` answers false, and the back-out reports that the item was left open
instead of guessing a state word — the goal is concluded and un-watched either way, so the fleet is
stopped and only the card on the board is left for a human to move. Name one and not the other and a
close for the unnamed reason **throws naming the key that would answer it**; the back-out records the
failure and says the item is still open, rather than closing it into the other reason's word.

`IssueCreateCapable` **creates** a tracker item — the seam the four filing arms had no answer for, so
each of them composed a `gh`/`az` command as a string and spent a desk agent typing it back
([jobs-and-tickets](jobs-and-tickets.md#filing-a-ticket)). Its input is provider-neutral and every provider
answers the parts it has:

| Field       | GitHub                                                    | Azure DevOps                                                                                                                           |
| ----------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `title`     | the issue title                                           | `System.Title`                                                                                                                         |
| `body`      | the issue body                                            | the type's body field — `Microsoft.VSTS.TCM.ReproSteps` for a Bug, else `System.Description` ([below](#where-a-work-items-body-lives)) |
| `labels`    | `labels` on the create                                    | `System.Tags`, semicolon-joined, on the create                                                                                         |
| `assignee`  | `assignees: [login]` on the create                        | `System.AssignedTo` on the create                                                                                                      |
| `type`      | **dropped** — a GitHub issue is not created _as_ anything | the create's URL segment (`$User Story`)                                                                                               |
| `relatedTo` | appended to the body as `Related to #<n>`                 | a second write: a `System.LinkTypes.Related` relation                                                                                  |
| `parent`    | **dropped** — optional; only a lesson's Task sets it      | a second write: `setWorkItemParent`, before any `relatedTo` ([repo-lessons](repo-lessons.md#the-lessons-own-work-item))                |

Two of those rows are the whole point. Labels and the assignee ride on the **create** rather than on
follow-up writes, because an item that exists for a moment untagged is one the pickup gate can miss
and a filing nobody is assigned. And `relatedTo` is one field rather than a caller's second call: on
Azure a bug is only correct with two writes, and a caller that could forget the second is exactly what
this replaced. A relation that fails does **not** cost the item — it exists and the operator asked for
it — so the throw carries the id of what was created. A `parent` that fails costs even less: it is
recorded through `errors.record` and the item's ref is still returned, because the one caller (a
lesson's Task) links and later closes the item by that ref, and a throw would leave an orphan Task
nothing ever closes.

`ref` on the result is `issue:<n>`, the harness's own vocabulary rather than a provider id: that is
what a filing row stores, what `link_ticket` speaks and what the cockpit resolves to a URL, so the one
translation happens in the provider instead of at each call site.

**A report about LubbDubb itself does not come through here at all.** The cockpit's
"Raise an issue" control is about the tool rather than about the work, and `UpstreamIssues`
(`src/tickets/upstream.ts`) is its own seam past the connector for that reason: it always files into
`AdamAwan/LubbDubb`, whatever provider this deployment selected. Routing it through the composite
would mean an Azure deployment creating a GitHub issue through a work-item API, which nothing can do.

Its transport is the **`gh` CLI**, and that is a choice. The harness's `GITHUB_TOKEN` is scoped to the
repo the fleet works on and may not reach this one; `gh` is already on the machine (the agents use it),
is authenticated as the operator, and files as _them_ — the right byline for a bug report about the
tool, and the reason an Azure-only deployment with no GitHub credential anywhere in its config can
still send one. `describeTarget()` is `gh api user`, one authenticated round trip that a missing or
logged-out CLI fails outright; `create()` is `gh issue create --repo`, whose stdout is the new issue's
URL. Neither is spawned through a shell: the arguments carry a title and a body the operator typed, and
a shell between them and the CLI would make that text executable.

Both **throw** rather than reporting a failure, exactly as `createIssue` does. Which of "gh is not
installed", "gh is logged out" and "the CLI did not answer" an operator should be shown is the caller's
decision — made once, in `GET /api/issues/filing-target`
([http-api](http-api.md#get-apiissuesfiling-target)).

`PrBaseUpdateCapable` merges a pull request's **base into it** — the arm of rule `pr-base-update` that
costs no agent ([dispatch](dispatch.md#pr-base-update--two-arms)). GitHub implements it with
`PUT /repos/{owner}/{repo}/pulls/{n}/update-branch`; **Azure DevOps has no equivalent and does not
implement it**, which is exactly the asymmetry a per-capability interface exists for. Note that it is
_not_ `PrBaseCapable`: one changes which branch a pull request merges into, the other merges that
branch in.

`CiCheckRequeueCapable` queues a **fresh run of an expired CI check** — the arm of rule `pr-ci-gate`
that costs no agent ([dispatch](dispatch.md#pr-ci-gate-a-check-that-waits-rather-than-fails),
[execution](execution.md#requeue_ci_check--the-expired-build-without-an-agent)). **Only Azure implements
it**, and only because only Azure has the state: a blocking build policy that sits `queued` forever
with nothing in flight. It is deliberately not a method on `CiEvidenceCapable`, the other per-check
provider call — that one reads a failure, this one writes. `ok: false` covers one case more than
`updatePrBranch`'s does: not just a provider without the operation, but a provider that has it and
declined, which on Azure is a 200 whose record comes back still expired.

`WorkItemLinkCapable` hangs a **pull-request artifact link off a work item** — the relation Azure's
**Check for linked work items** branch policy reads, and the only thing that satisfies it. **GitHub
does not implement it and does not need to**: a `#12` in a pull request's body cross-references the
issue by itself, which is precisely the asymmetry a per-capability interface exists for, and it is
why the composite answers `ok: false` here rather than throwing. It is on the **issues** provider,
not the source-control one, because the write is a work-item PATCH: Azure derives a pull request's
`workItemRefs` from these relations and its create-PR payload's copy is read-only, so there is no way
to open a pull request already linked. The artifact id is `{projectId}/{repositoryId}/{prId}` encoded
into a single vstfs path segment, so both GUIDs are resolved (and cached for the client's life)
rather than the configured names used. A duplicate relation comes back as a 400 and is absorbed;
anything else — a PAT without **Work Items (write)** — surfaces. → [pull-requests](pull-requests.md#linking-the-work-item)

`CiEvidenceCapable` is the one that reads rather than writes, and it is here because it is asked per
act rather than per pulse. It fetches the **failing output** of a red check so a CI-fix dispatch
carries the assertion instead of only the check's name — see
[dispatch](dispatch.md#what-a-ci-fix-dispatch-carries) for what is done with it, and `src/ci/ciEvidence.ts`
for why the excerpt is shaped the way it is. Both providers implement it, and both cover their own
job system and not their third-party status channel:

|        | Structured errors             | Raw fallback                          | Never covered                                                 |
| ------ | ----------------------------- | ------------------------------------- | ------------------------------------------------------------- |
| GitHub | check-run annotations         | the Actions job log, downloaded whole | commit statuses (`target_url` names a system with no log API) |
| Azure  | the build timeline's `issues` | the failing task's log                | status policies (no build, no timeline, no log)               |

Two asymmetries are worth knowing before touching either arm. GitHub's job-log endpoint redirects to
a blob and honours no line range, so a "tail" is a full download that is then discarded; Azure's log
is per **task** rather than per job, which makes the same tail cheap without a range at all. And
Azure's build reads need **Build (read)** on the token — a scope an operator granting code and
work-item access does not think to add, so it 403s while every other read succeeds. Both failures are
recorded and neither is rethrown: the dispatch goes out with today's prompt.

The PR-write capabilities are deliberately separate rather than one `PrWriteCapable`, because a
provider may genuinely have one and not the others: GitHub retargets a stack itself when a rung
merges, so its `setPullBase` serves only the hand-driven case, while Azure needs it on every merge.

A provider implements only what it supports. **New outbound actions add a new capability interface
rather than widening a shared one.** When you extend a provider's `*Api` seam, add to the interface
**and its scripted fake in the same change**.

## `CompositeConnector`

Implements both seams:

- **Reads** — fans `snapshot()` out across integrations (in parallel) and merges the slices,
  stamping `takenAt` from an injectable clock.
- **Outbound** — routes each action to the **first** integration that can handle it, by type guard.
  No handler throws a clear message naming the missing capability — with **four deliberate
  exceptions**.
  `updatePrBranch` answers `{ok: false}` instead: it is the outbound act with a second way to get
  done (the code agent the rule falls back to), so a provider without the endpoint is a configuration
  rather than a fault, and throwing would fill an Azure deployment's Errors panel with a fact about
  its provider. → [execution](execution.md#update_pr_branch--the-base-merge-without-an-agent)
  `linkWorkItem` answers it for the mirror-image reason: on GitHub the link is **already made**, by the
  reference in the body, so there is nothing to do and nothing failed. Its caller writes no
  `pr_work_item_links` row for an `ok: false`, which is what keeps the retry alive if that deployment
  ever moves to Azure. → [pull-requests](pull-requests.md#linking-the-work-item)
  `requeueCiCheck` is the third, for `updatePrBranch`'s reason word for word: rule `pr-ci-gate`
  dispatches a code agent for the gate when the write is unavailable, so a provider without the operation — GitHub, which has no expired-policy state to
  begin with — is a configuration rather than a fault.
  → [execution](execution.md#requeue_ci_check--the-expired-build-without-an-agent)
  `claimBotPr` is the fourth: it is not on `ActionSink`, and a deployment with no provider that can
  claim a bot pull request has nothing to claim. → [bot-prs](bot-prs.md)
- **`resolveRefUrl(ref)`** — the first `RefResolvable`, or `null`.
- **`listTicketHistory(since)`** — the first `TicketHistoryCapable`, or `[]`. The **second** routed
  read that answers rather than throwing, for `readCiFailureEvidence`'s reason: the mirror it fills is
  a lens nothing dispatches from, and a provider with no such listing is an empty tab rather than a
  failed pulse. `tracksTicketHistory` says whether any provider can answer at all, which is what stops
  the sweep stamping a floor for a history it will never read.
- **`listAreaPaths()`** — the first `AreaPathCapable`, or **`null`**. The **third** routed read that
  answers rather than throwing, and null rather than an empty tree because the two are different
  readings and only one is about this project: an empty tree is a project that has never subdivided,
  null is a tracker with no such concept at all. `AreaPathDirectory` (`src/intake/areaPaths.ts`) is
  what calls it, from the pulse and under its own TTL, because both its readers — the `appraise_issue`
  argument schema and the state snapshot — are synchronous.
  → [issue-pickup](issue-pickup.md#where-the-goal-belongs-the-placement-proposals)
- **`canPlaceWorkItem()` / `setWorkItemParent` / `setWorkItemAreaPath`** — where a work item sits on
  the backlog. **One capability for the two writes**, unlike every split above and for the mirror of
  their reason: those exist because GitHub genuinely has one half and not the other, and these two are
  both Azure Boards concepts that arrive together. The predicate is asked for `canSetWorkItemState`'s
  reason — the two writes throw when nothing implements them, so a caller that wants to **offer** the
  operation has no other way to find out, and the cockpit draws no placement question where nothing
  could act on it.
- **`createIssue(input)`** — the first `IssueCreateCapable`, throwing when there is none. It is the
  composite's only filing verb: **"can I file, and where" is answered off the configuration rather
  than off the connector.** `trackerCoordinates(config)` (`src/mcp/findings.ts`) is the cheap cut the
  cockpit draws on as `canFileTickets`, and it is a **deployment shape** — a fake deployment has no
  tracker, and asking a provider would put "no tracker is configured" in the Errors panel every time
  a compose modal opened. A provider that could not be _reached_ is a **fault**, and so is reported
  the other way, as a recorded error off the call that failed.
  The cockpit's own "raise this against LubbDubb" pair is a **different seam entirely**: the two
  routes that file upstream go through `system.upstream` (`UpstreamIssues`,
  `src/tickets/upstream.ts`) — the `gh` CLI against `AdamAwan/LubbDubb` — and never through the
  composite, because what they file is a ticket about the harness rather than work for this
  deployment's fleet. `describeTarget()` is that seam's probe (the repo and the `gh` identity, under
  an 8s deadline the route imposes), and `fleetWorksUpstream(config)` says whether this deployment's
  own fleet would pick such a ticket up. → [http-api](http-api.md#get-apiissuesfiling-target)
- **`findIssuesByKeys(keys)` / `reopenIssue(number)`** — the first `IssueKeySearchCapable` /
  `IssueReopenCapable` issues provider, throwing when there is none; `canSearchIssueKeys()` /
  `canReopenIssue()` ask first. → [above](#finding-a-ticket-by-a-search-key), [reopening](#reopening-a-ticket)
- **`inject(event)`** — routes to the fake that owns the event kind and logs it. An event with no fake
  owner is recorded as `inject_unhandled` rather than throwing: you cannot fake-inject onto a real
  provider. **There is no HTTP route behind this**: it is the test suite's world driver (316 call
  sites) and nothing else.

## Signing what the harness says

Every outbound write rides on the **operator's own credential** — their `GITHUB_TOKEN`, their PAT. So
a plan comment, an appraisal question, a review reply or a filed ticket arrives on the thread wearing
their avatar and their name, indistinguishable from something they typed. That is a misattribution
rather than an untidiness: a reviewer answers a machine's question believing a colleague asked it,
and the thread's permanent record says a person said something they never said.

So the composite **signs every piece of prose on its way out**, in `signed()`:

> 🤖 Automated comment from **LubbDubb** — automating PR busy work so the user can go to the beach.

A filed ticket is not a comment, so `createIssue` signs with its own line (`signOff`'s `ticket` kind):

> 🤖 Filed via **LubbDubb** — automating busy work so the user can go to the beach.

Four decisions hold it up.

**It is appended at the seam, not rendered by the callers.** Six surfaces write prose — the
plan status comment, the appraisal question, the arrival announcement, the PR review reply, the filed
ticket body and the opened PR body — and every one of them reaches a provider through
`postPrReply`, `upsertIssueComment`, `createIssue` or `createPullRequest`. Signing there signs the
surfaces that exist _and_ the ones added later.

**A pull request body signs itself, once.** It is the one surface that already carries a line saying
who opened it — the footer's automation note ([pull-requests](pull-requests.md#the-footer)) — so the footer
writes the marker and takes the sign-off's own trailing clause (`signOffTail`), and `signed()` then
leaves the body alone; signed twice, a reviewer would meet two rules and two robot lines under a
two-line description, the second calling a pull request body a comment. Six call sites each remembering to sign is six that
can quietly become five, on a comment that reads perfectly and is attributed to the wrong author.
Same reasoning as appending to a rendered prompt rather than interpolating into it
([dispatch](dispatch.md#prompt-templates)).

**Only prose is signed.** A label, a merge, a title rewrite, a state transition and a branch delete
are _acts_: they carry no voice for a reader to mistake for a human's, and a footer is not a thing
you can attach to them anyway.

**It names no account.** The avatar beside the comment already says whose credential it went out
under, so naming them restates it — and a line built from `userId` would have a second, quieter
rendering on every deployment that leaves that unset.

**It is unconditional, and not a config key.** A sign-off an operator can switch off is one that is
off exactly where the impersonation matters most.

### Markdown or HTML

`Integration.bodyFormat` says which markup a provider renders, defaulting to `markdown` — what every
provider but one speaks, so only the exception declares anything. The exception is
`issues:azure`: work item descriptions and discussion comments are HTML fields, and Markdown sent
to one arrives as its own punctuation. Azure's **pull request** threads render Markdown, which is why
the flag rides on the integration rather than on the provider family — one provider, two answers.

**Every body is written in Markdown, and converted at the door.** Nothing upstream of the composite
connector knows which provider a comment is bound for: the plan status comment, the appraisal
question, an arrival notice and a filed ticket's description are all one rendering, in Markdown.
`CompositeConnector.signed` is the single seam that knows the answer, so it runs
`markdownToHtml` (`src/sink/markdownToHtml.ts`) over the body for an `html` provider before the
sign-off is appended. Converting anywhere else means every new comment author has to remember to,
and the failure is silent in the only place it matters: the comment posts, and reads as a wall of
asterisks and hyphens on the operator's board.

The converter covers the dialect the harness actually writes — paragraphs, `**bold**`, `_italic_`,
code spans and fences, bullet and ordered lists including one level of nesting, headings, block
quotes, horizontal rules, inline links and **images** — escaping `&`, `<` and `>` in text so a code
span carrying markup cannot inject any.

An image is markdown's image link — an inline link with `!` before it — and is rebuilt from its parsed `src` and `alt`, both attribute-escaped, the
link rule exactly. It is written as markdown rather than as a raw `<img>` tag for the reason every
body is: nothing upstream of the composite connector knows which provider a comment is bound for, so
one sentence reaches a markdown tracker and an HTML one. A **literal** `<img ...>` line stays escaped
and drawn as text, and that asymmetry is deliberate — widening the raw-tag passthrough to carry
attributes would open it for everything shaped like a tag, in bodies that carry agent-written prose.
The alt text is not decoration: it is what a reader on a screen reader, or looking at a broken image,
is left with, so the one caller names the check rather than saying "screenshot". Two shapes pass through verbatim: an HTML comment line, which is
how the `<!-- lubbdubb:* -->` markers survive, and a line opening with one of the tags the
converter itself emits, so a body read back from a provider and re-sent converts to itself. Any
_other_ line opening with `<` is escaped and drawn as text, and a link's href is attribute-escaped:
the bodies carry agent-written prose, so markup arriving in one is content, never markup. A
`<details>` block is _not_ one of those: Azure's sanitiser drops the disclosure element and would
take the whole write-up with it, so the summary becomes a bold line and the body is left open
beneath it.

### Idempotence, and why the ending is hashed

The footer carries a `<!-- lubbdubb:signoff -->` marker — invisible in both flavours, since a
Markdown renderer draws nothing for an HTML comment and Azure's sanitiser drops it. `signOff`
returns a body already carrying one untouched, so a body read back from a provider and re-sent gains
no second footer.

The line's last clause is drawn from a list of endings, because one fixed ending read a hundred times
stops being a joke and becomes furniture — and furniture is what a reader's eye learns to skip,
taking the half of the line that _matters_ along with it. Which ending a body gets is **hashed from
the body**, not drawn at random: the plan status comment and the appraisal question are each one living
comment edited in place, and a random ending would move under every edit, filling the thread's
revision history with diffs whose only content is the joke. Hashing spreads endings across comments
while holding each comment's own ending still — and keeps the function pure, so a test asserts
against it without a seed or a clock injected.

## The `fake` provider

Two integrations over one `FakeWorldStore`, which persists to `connector_state` so an injected world
survives restarts. `FakeGitHubIntegration` owns PRs, `FakeIssuesIntegration` issues.

They are the only `Injectable` providers. `inject(event)` accepts:

| Kind                      | Effect                                                                 |
| ------------------------- | ---------------------------------------------------------------------- |
| `new_pr`                  | Adds an open PR (optionally with `baseBranch`, `labels`).              |
| `ci_failed` / `ci_passed` | Sets `ciStatus`.                                                       |
| `pr_comment`              | Appends an unhandled review comment.                                   |
| `pr_approved`             | Sets `approved`.                                                       |
| `pr_mergeable`            | Sets `mergeable` and optionally `mergeableState`.                      |
| `pr_closed`               | **Moves** the PR from the open list to the closed list, merged or not. |
| `new_issue`               | Adds an open issue.                                                    |
| `issue_state`             | Opens/closes an issue.                                                 |
| `issue_linked_pr`         | Sets `linkedPrNumber`.                                                 |
| `issue_comment`           | Posts a comment on an issue as `author`, the way a person would.       |

`pr_closed` **moves** the row rather than copying it. `mergePr` still marks a PR merged in place so the
deterministic loop settles; a PR present in both lists would have the world diff report one merge
twice.

The outbound acts reflect into that same world, which is what makes a `buildSystem`-seam test a real
loop rather than a recording: a reply marks its comment handled, a merge marks the PR merged, and
`updatePrBranch` sets `mergeableState` to `clean` — the state a real provider reports once the merge
lands, so the concern is gone rather than re-fired every pulse.

The fake sink "sends" by reflecting the effect back into its own world (marking the answered comment
handled) and recording a connector event, so nothing leaves the machine while the seam stays real and
testable. It resolves no ref URLs, so refs render as plain text in the cockpit.

The harness's own issue comments (`upsertIssueComment`) are posted by the fake as `operator` — the
operator's own login, as on a single-operator deployment — and an injected `issue_comment` may carry that
same author. So a test of [pulling comments into a discussion](discussions.md#pulling-tracker-comments-in)
can only pass by skipping the harness's comments by record; a pull that tested the author would drop the
operator's own.

There is no `injectable` flag on the snapshot and no route to gate. A running harness reads its
provider; a panel that told it something had happened would be a way to lie to yourself about what it
is reacting to, and that is true against the `fake` provider too — a real run against a fake provider
is still a real run.

## The `github` provider

All GitHub HTTP is behind the narrow `GitHubApi` seam (`githubApi.ts`). `OctokitGitHubApi` is the only
file that imports octokit. Tests inject a scripted fake `GitHubApi` — **no network**
(`test/githubIntegration.test.ts`).

The field-mapping logic is exported as **pure functions** and tested directly:

| Function                                            | Does                                                                                                           |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `aggregateCiStatus(checkRuns, status)`              | Folds check runs and the combined status into one `CiStatus`.                                                  |
| `computeApproved(reviews)`                          | Folds reviews into a single approval flag.                                                                     |
| `buildReviewThreads(comments, threads, ourReplies)` | Threads review comments; resolution from the GraphQL threads, `answered`/`ours` from the fleet's sent replies. |
| `mapClosedPull(p)`                                  | A closed PR in domain shape.                                                                                   |
| `linkedPrFromTimeline(events)`                      | The last PR in this repository to cross-reference an issue. No open/merged filter — hence sticky.              |
| `viewerAddedLabels(events, viewer, labels)`         | Labels the viewer added, from `labeled`/`unlabeled` timeline events.                                           |
| `githubRefUrl(owner, repo, ref)`                    | Canonical web URL for a ref, or null.                                                                          |

`normalizeMergeState` (GitHub `mergeable_state` → `MergeableState`; `draft` → `blocked`, as Azure reads
`isDraft`) is private to `sourceControl.ts` and tested through the snapshot.

Behaviour worth knowing:

- **`mergeable` is tri-state.** GitHub's `null` means "still computing", so the field is left absent
  rather than asserting not-mergeable.
- **The per-entity fan-out is change-gated**, against a token read off the list payload that is
  fetched anyway (`hydrationCache.ts`). A pulse over a world nothing has moved in costs the two list
  requests and nothing else. A hit is a **current** reading, never a `stale` one — the two mechanisms
  are unrelated ([below](#reading-less-before-retrying-harder)).
- **A transient snapshot failure serves the last good slice.** The failure is recorded to the error
  log and the previous PR list (open and closed) is returned, so PRs do not flap in and out of the
  world on one bad response.
- **Closed PRs carry no CI, review or comment signal** — blanked rather than fetched. The row exists to
  be _seen_, never acted on, and the per-PR fan-out is exactly the cost the feature must not have.
  Pagination stops at the first entry outside the window: GitHub sorts by `updated` descending, and
  `updated_at >= closed_at` always holds, so the break is sound.
- **A cross-reference names a linked pull request only from this repository.** An issue's timeline
  carries a `cross-referenced` event for a pull request in **any** repository that mentions it, and a
  PR number means nothing outside its own repository: counted, a fork's PR #5 makes this repository's
  #5 read as the issue's PR, so pickup skips the issue, `issueForPr` maps the wrong PR to it and the
  rename names it. `listIssueTimeline` therefore sets `sourcePrNumber` only when the source is a pull
  request whose `repository_url` ends in `/repos/<owner>/<repo>`, compared lowercased because GitHub
  does not case it as the config does. A pull request opened _from_ a fork is kept: it lives in this
  repository. Every other event maps to `null`, which `linkedPrFromTimeline` skips.
- **`userId`** narrows the PR list to the ones you opened, client-side, for both open and closed PRs.
- **`updatePullBranch(n)` is the one write with no local git behind it.** GitHub merges the base into
  the pull request on its own machines and answers `202` with a job message rather than a commit, so
  there is nothing to return: the next snapshot is what reports the branch no longer behind. A refusal
  (`422` — the head moved, or the merge is not in fact clean) throws, which is the signal the harness
  falls back to a code agent on. → [execution](execution.md#update_pr_branch--the-base-merge-without-an-agent)
- **A review thread is handled when the reviewer resolved it, or when the fleet answered it** — the
  same two arms as the Azure provider, because both trackers carry a real resolution verdict. Whether
  the fleet answered is a row in `pr_replies_sent`, never the reply's author
  ([pull-requests](pull-requests.md#attribution-is-a-record-never-an-identity)).

  Resolution costs a **GraphQL** read (`listPullReviewThreads`), because `PullRequestReviewThread`
  has no REST equivalent — `pulls/{n}/comments` returns no resolution state at all. Only `isResolved`
  and the root comment's `databaseId` are selected; the comment bodies keep coming from REST, so the
  query stays small and the two reads join on an id both already have. It is the **one call in the
  snapshot allowed to fail on its own** — it is reachable for reasons the REST reads are not (a token
  without GraphQL access, an Enterprise Server answering the schema differently, a proxy that passes
  `/repos` and not `/graphql`), and letting it throw would freeze the whole world on `lastGood` over a
  field that only refines a verdict. A failure is recorded to the error log and degrades to the
  answered arm alone.

  Both arms, and a missing resolution read, fail toward a thread staying **open** — an agent
  dispatched for a comment already dealt with is visible and cheap, where a dropped review is neither.

- **Resolving a thread is the one GraphQL _write_**, for the read's reason: `resolveReviewThread` is a
  mutation taking the thread's node id, which no REST call returns. The node id never crosses the
  seam — `resolveReviewThread(number, rootCommentId)` looks it up through the same paginated read the
  snapshot uses, so a caller holds only the root comment id and a fixture knows one id fewer. A
  thread already resolved returns without mutating.

- Auth is `GITHUB_TOKEN` only; `github.owner`/`github.repo` are required. See [configuration](configuration.md).

**A pull request assigned to you** is `assignees[].login` off the list payload, matched against the
viewer — so `viewerAssignment` is `assignee` or absent, and it costs no request of its own. Requested
reviewers are deliberately **not** read on this provider: a review request is a different obligation,
and under a team review rule it is one the operator's whole org shares. The same match widens the
`prAuthor` filter, since a pull request that never enters the world cannot report anything
([configuration](configuration.md#ownworkonly)).

**Whose pull request it is** is that same `user.login` against the viewer, reported as
`viewerAuthored` — on the closed-PR window too, because the branch reap acts on that list. It is what
keeps the fleet off the assigned pull requests the widened filter just admitted, and a provider that
does not resolve it costs the operator that gate silently
([pull-requests](pull-requests.md#whose-pull-request-is-it)).

**Who opened it** is `user.login` off the same list payload, and **whether the viewer has already
approved** is their own latest review in `listPullReviews` — the read the snapshot already makes for
`computeApproved`, asked of one reviewer rather than all of them. Latest-per-reviewer, on the same
three states that move a stance, so a later `CHANGES_REQUESTED` takes an earlier approval back. Both
are for the assignment row alone ([pull-requests](pull-requests.md#a-pull-request-a-person-put-on-you)), and
neither costs a request.

## The `azure` provider

Azure DevOps Repos + Boards, the same shape: all HTTP behind the narrow `AzureDevOpsApi` seam,
`RestAzureDevOpsApi` — with its transport (`azureTransport.ts`) and auth (`azureAuth.ts`) beside it — the
only code that touches the network _and_ resolves auth, and scripted fakes in tests
(`test/azureDevOpsIntegration.test.ts`).

Pure mapping functions: `aggregatePolicyCiStatus`, `computeApproved` (reviewer votes),
`normalizeMergeState` (`mergeStatus` + `isDraft`), `mergeableFromStatus`, `buildReviewThreads`
(thread → comment folding), `stripRef`, `mergeStrategyFor`, `mapClosedPull`, `parseTags`,
`viewerAddedTags`, `normalizeState`, `buildOpenWorkItemQuery`.

Behaviour worth knowing:

- **A pull request assigned to you is one that names you as a _reviewer_, individually.** Azure has no
  assignee, so the reviewer list is the same fact: an entry matching the viewer's UPN yields
  `reviewer-required` or `reviewer-optional` from `isRequired`, both of which count. An entry with
  `isContainer` is a **group** and never an assignment — Azure lists a team exactly as it lists a
  person, so reading the two alike would put every pull request in the project on the queue of
  everyone in that team. Group identities also arrive as `vstfs:///…` descriptors rather than UPNs, so
  the match fails twice over, and the flag is checked anyway rather than relying on that. The
  comparison is case-insensitive, because a UPN is. The same match widens the `prAuthor` filter
  ([configuration](configuration.md#ownworkonly)).
- **Whose pull request it is.** `createdBy.uniqueName` against the viewer's UPN, case-insensitively,
  reported as `viewerAuthored` — on the closed list as well as the active one, because the branch reap
  acts on that. Compared on the UPN and never on `displayName`, which is a label two people can share.
  This is the gate that keeps the fleet off the pull requests the widened reviewer match just admitted
  ([pull-requests](pull-requests.md#whose-pull-request-is-it)).
- **Who opened it, and whether you have answered.** `createdBy.displayName` (the UPN behind it, and
  nothing where Azure reports neither) becomes `PullRequest.author`; the viewer's own vote of 10 or 5
  in the same reviewer list becomes `viewerApproved`, and every non-group reviewer's vote of 10 or 5
  becomes `approvals` (name only — Azure keeps no time for a vote; [pull-requests](pull-requests.md#what-a-merge-ask-shows)). **Their vote, never `computeApproved`'s fold** —
  a pull request a colleague approved is still waiting on the review this operator was asked for, and
  reading the aggregate would clear their row on somebody else's answer. Both are read for the
  assignment row alone ([pull-requests](pull-requests.md#a-pull-request-a-person-put-on-you)), off the payload
  the filter already reads.
- **CI status comes from branch-policy _evaluations_, not the PR `statuses` endpoint.** That endpoint
  returns every status ever posted across _all_ iterations, so a stale `failed` from a superseded push
  poisons the PR forever — the false-"failing" bug. `aggregatePolicyCiStatus` reads
  `listPolicyEvaluations` (`/_apis/policy/evaluations`, keyed by the
  `vstfs:///CodeReview/CodeReviewId/{projectId}/{prId}` artifact, so the project GUID is resolved once)
  and folds only **enabled, blocking, CI-type** policies: build-validation and status. Reviewer,
  comment and work-item policies are human gates and map to `approved` / `unresolvedComments` instead.
- **A policy's operator-facing name resolves through four places**, in order: `settings.displayName`,
  a status policy's `statusGenre/statusName`, the evaluation's `context.buildDefinitionName`, and the
  policy type's own display name (`policyDisplayName`, exported and unit-tested). The third arm is
  what makes most build policies nameable at all — `settings.displayName` is null unless an operator
  typed one, and a nameless check is skipped outright and cannot be reached by a `ci.checks` glob.
- **`listPolicyCiChecks` is wider than the fold, in both directions the operator needs.** It carries
  `blocking` per check, taken from the policy's Required/Optional setting, and surfaces **Optional**
  (non-blocking) policies too: such a check really does fail and an agent really can fix it, so the
  harness dispatches for it while `aggregatePolicyCiStatus` stays frozen on the required ones. A
  disabled policy is dropped whatever else is true of it.
- **An expired build policy is `pending` with `expired: true`, not a status of its own.** A branch
  that takes commits after its last policy build leaves the evaluation `status: "queued"` with
  `context.isExpired` — no build is in flight and none starts on its own, so the policy never
  resolves until one is queued. Azure reports a build that _is_ running with the same `status`, which
  is why `checkStatusOf` cannot tell them apart and why the flag is read from `context` and carried
  onto the check. It is not folded into `aggregatePolicyCiStatus` and it is not mapped to `failing`:
  a build that has not run is not a broken one, and saying otherwise would claim the pull request
  cannot merge and send an agent the CI-fix prompt to investigate a failure that does not exist. The
  one thing it moves is `classifyWatchedChecks`, which watches an expired check with no `ci.checks`
  rule naming it, so rule `pr-ci-gate` acts on it
  ([pull-requests](pull-requests.md#ci-checks), [dispatch](dispatch.md#pr-ci-gate-a-check-that-waits-rather-than-fails))
  rather than the pull request reading `elsewhere` / "CI is still running" indefinitely.
- **The evaluation's own id is carried too, as the check's `requeueRef`** — the handle a requeue is
  addressed to, and set only beside `expired`, which is the only state a fresh run answers. That is
  what lets the harness clear the gate with one write instead of an agent. The write is
  `PATCH _apis/policy/evaluations/{evaluationId}` and **not** a queue against the build definition:
  a build started from the definition is not attached to this pull request's evaluation, so the policy
  would stay expired while a build ran — a gate that looks cleared for one pulse and is not. The
  answer is read rather than discarded, because a 200 is not a requeue: Azure returns the record
  whether or not it restarted anything, and a record still carrying `isExpired` is one it declined —
  a token without **Build (execute)**, or a definition it cannot queue. `requeueCiCheck` answers
  `ok: false` for that, which is what sends the gate back to the agent it always had rather than
  leaving it waiting on a build nobody started. An evaluation that arrives without an id carries no
  `requeueRef` at all, which reads the same way.
  → [execution](execution.md#requeue_ci_check--the-expired-build-without-an-agent)
- **Resolving a thread is a PATCH on the thread with `status: 'fixed'`**, not a write on a comment:
  Azure's resolution verdict lives on the thread, and `fixed` is one of the four statuses the resolved
  arm of `buildReviewThreads` already reads — so a thread the harness resolves settles on the
  next poll exactly as one a reviewer closed themselves. `commentId` carries the **thread** id here,
  as it does for a reply.
- **Merging is Azure "complete PR"**, which needs the head commit. The provider caches each PR's
  `lastMergeSourceCommit` from the last snapshot, so a `merge_pr` only works on a PR seen in a prior
  cycle.
- **Work-item tags map onto `Issue.labels`**, so the provider-agnostic pickup and priority gates work
  unchanged. `System.Tags` writes are read-modify-write, and every part of that is load-bearing.
  The **read is unconditional** — it is the only GET on the client that opts out of the ETag cache,
  because a validated read hands the write a tag list from before the last write and the harness then
  writes the stale list back. The **modify matches case-insensitively**: Azure tags are matched
  case-insensitively and stored under the casing of whichever tag definition the project already
  holds, so a tag the harness wrote as `lubbdubb-watch` can come back as `LubbDubb-Watch`, and an
  exact-match removal drops nothing while the PATCH still returns 200. The **read folds case too**:
  the provider is handed the harness's own tags (`harnessTags`, the watch label) and rewrites any
  tag matching one case-insensitively into the configured casing, in `snapshot` and
  `listTicketHistory`, so the pickup gate, `isWatched` and the ownership check — all exact matches —
  see `lubbdubb-watch` whatever the project stores; without it `labelsAddedByViewer` is never built
  and, with `userId` set, nothing is picked up. Tags that are not the harness's keep their stored
  casing, and the authorship walk (`viewerAddedTags`) compares tag names case-insensitively, so a
  revision that only re-cases a tag neither adds nor removes it. The **write is a single
  operation on the field**: Azure refuses a JSON-patch that names one field twice — `VS403691: a
field cannot be updated more than once in the same update` — so a two-op `remove`-then-`add`
  never reaches the board, and the watch tag could neither go on nor come off. The op is chosen from what the fresh read found, because Azure's three verbs mean
  different things on `System.Tags`: an `add` is a **merge** of the names given into the ones the
  item holds, so it can only ever add; a `replace` is the field's new value, which is the only verb
  that can drop a name while keeping the rest; and a `remove` clears the field, which is how the
  last tag comes off, since replacing with the empty string is read as a merge of nothing. So
  `tagWriteOp` sends `remove` when nothing is left, `add` when the item carries no tags today (the
  merge and the replacement are the same write there, and `replace` on a field with no value is the
  riskier of the two), and `replace` otherwise. A write is skipped altogether when the fresh read
  already says what was asked for, which is also what keeps a `remove` off an item that carries no
  tags. A fake that models every verb as _replacing_ the field makes the whole suite pass while the
  deployment fails, so `test/azureWorkItemTags.test.ts` models each verb as Azure does and answers
  a patch naming `System.Tags` twice with the 400 Azure answers. And the
  **write is verified**
  against the tags on the item Azure returns: a tag write that Azure accepts without applying throws,
  because the alternative is the quietest failure the harness has — dropping a watch tag reports
  success, the cockpit patches its own copy of the labels, the item leaves the tag-narrowed world
  query, and the tag is still on the work item in Azure with nothing red anywhere.
- **`System.State` is preserved on `Issue.workItemState`** (while `Issue.state` collapses to
  open/closed), which is what drives the two state-based dispatcher knobs. `System.WorkItemType`
  rides alongside on `Issue.issueType` and drives the container gate.
- **The hierarchy is read and hydrated, never written.** `Hierarchy-Reverse`/`-Forward` relations
  give the parent and child _ids_; the ids are then read back as items through the batched
  `getWorkItems`, because the item list is narrowed by tag/assignee so a parent Feature is usually not
  in it — and a bare id is not context an agent can use. Two batched reads per snapshot at most: the
  parents and children first, then the parents' **other** children, which is where siblings come from
  and which nothing in the first round names. A board with no hierarchy costs no request at all.
  `errorPolicy: 'omit'` keeps one unreadable id from faulting a batch, and an id that comes back
  unread is dropped rather than rendered as a number — but an unreadable _parent_ leaves
  `Issue.parent` `undefined`, never `null`, so it cannot be mistaken for an orphan
  ([world-model](world-model.md#relations)). A hydration failure is recorded through `errors` and then
  dropped: the issues still ship without relations, because losing the annotation is cheaper than
  losing the world.
- **Closed PRs** use `queryTimeRangeType=closed` + `minTime` with `status=all`: one request covering
  completions and abandonments, re-filtered client-side because the range is boundary-inclusive and an
  older API version may ignore the parameters.
- **The per-entity fan-out is change-gated**, against tokens read off payloads the pulse pays for
  anyway. On a quiet pulse the work-item side costs its two list requests and nothing else, and each
  active pull request costs two reads instead of three. A hit is a **current** reading and never a
  `stale` one — the two mechanisms are unrelated ([below](#reading-less-on-azure)).
- Auth: `AZURE_DEVOPS_PAT` (Basic) preferred, else the logged-in `az` CLI (Bearer, cached).
  `azCliAccessToken` is the one place `az` is invoked — by `resolveAzureAuth`'s CLI arm, and by
  Setup's credential probe, which must ask exactly what the auth path asks
  ([setup](setup.md#the-credential-check-asks-both-routes)). `isSignInHtml` detects a sign-in-HTML response,
  which is retried; only a request that spends _every_ attempt reaches the Errors panel.

### Where a work item's body lives

**`System.Description` is not where an Azure work item's prose is.** Which field holds it belongs to
the process template and to the item's type: a Bug's is `Microsoft.VSTS.TCM.ReproSteps`, a Product
Backlog Item states its bar in `Microsoft.VSTS.Common.AcceptanceCriteria`, a custom process can add
its own rich-text field and often does. Read `System.Description` alone and a whole work-item type
arrives at the fleet with **an empty body** — and nothing is red: an appraisal reports that the item
has no body at all and parks it, an operator reading the same item in Azure sees a page full of
prose, and the only bug is in what the harness ever fetched.

So `composeWorkItemBody` (`src/integrations/azure/workItemBody.ts`) folds **every** content-bearing
field the batch read returns into one body. Four are named and ordered — description, repro steps,
acceptance criteria, system info — and after them comes any _other_ field whose value carries HTML
markup, under its own reference name humanised (`Custom.RootCauseAnalysis` → "Root cause analysis"),
which is what covers a custom process without the harness having to know its schema. A field holding
a scalar, an identity or a date is not prose and is not folded in; `System.Title`, `System.Tags` and
`System.History` are excluded by name because each is already carried as its own thing.

Sections are separated by an `<h3>` heading, matching the HTML the fields themselves hold
([cockpit](cockpit.md#tracker-authored-prose) renders it) — **except** when the description is the only
section there is, which is the common case and stays exactly the bare description it always was. The
batch read already asks for every field (`workitemsbatch` with no `fields` filter), so none of this
costs a request.

**A write has to choose one field, and it chooses the one the type's form shows.** Reading can fold
everything; `createWorkItem` cannot, and a body written where the form does not surface it is a
ticket that reads as blank to the person opening it in Azure — which is who a filed ticket is for.
`workItemBodyField(type)`, beside `composeWorkItemBody`, is that rule: a **Bug** (matched without
regard to case) takes its body in `Microsoft.VSTS.TCM.ReproSteps` — the Agile, Scrum and CMMI Bug
forms all show Repro Steps and not Description — and every other type, including one the harness has
never heard of, in `System.Description`. The two halves stay symmetrical because the read folds in
both fields whatever the type: a filed Bug reads back as its Repro Steps under a "Repro steps"
heading, never as an empty body. The same rule is what the operator-instruction amend commands name
([issue-pickup](issue-pickup.md)): an agent is told to read every field and to write the amended body back
with `az boards work-item update --fields`, into Repro Steps for a Bug and Description otherwise —
never to read `System.Description` alone.

### Reading less on Azure

The Azure world read costs one list request plus **three per active pull request** (threads, policy
evaluations, labels) and **one per owner-tagged work item** (its revision history), plus at most two
batched hierarchy reads. Nothing about that is free: unlike GitHub there is no conditional-request
relief to fall back on, so at a thirty-second heartbeat every one of those is a real, billed,
rate-limited request. Two mechanisms cut it, and they are deliberately different in kind.

- **Change-gated hydration** (`src/integrations/hydrationCache.ts`). What the last fan-out
  derived is held per entity id beside a **change token** read off the cheap list payload the pulse
  has already paid for. A caller that finds its token unmoved reuses what it holds and issues
  nothing. Entries are bounded, dropped for entities that have left the active/open set, and expire
  on the bound their **lane** gives them — a minute for a pull request something is happening to,
  five for one nothing is ([pulse](pulse.md#hot-and-cold)). The cache states no window of its
  own: a constant there and a lane above it would be two clocks for one decision, and the shorter
  would silently win.

  - **Tag authorship is gated on `(viewer, System.ChangedDate)`**, which covers the answer exactly
    rather than approximately: `labelsAddedByViewer` is a fold over the work item's revisions, only a
    revision can change it, and Azure stamps `System.ChangedDate` on every revision it accepts — the
    harness's own `setWorkItemTag` writes included. So an item whose `changedAt` has not moved cannot
    fold to a different answer, and `listWorkItemUpdates` is pure cost. The care is not incidental:
    `labelsAddedByViewer` gates pickup fleet-wide, and a wrong empty answer stops every dispatch with
    nothing going red ([issue-pickup](issue-pickup.md)). An item Azure reported _without_ a `changedAt` is
    therefore never gated and never cached — it is read afresh every pulse, which costs a request and
    can only be right.
  - **Branch-policy evaluations are gated on two things at once.** The head commit is not a token for
    them on its own: a build completing changes the evaluation and nothing else, which is precisely
    the transition the harness exists to notice. So a reading is reused only while it is **settled** —
    every enabled build/status evaluation has reached a verdict and none is `isExpired` — _and_ the
    token is unmoved. The token is `lastMergeSourceCommit` + `mergeStatus` + `isDraft` (the build and
    status policies), the reviewer votes off the same list payload the author filter reads (the
    reviewer policies), and a fingerprint of the threads fetched a moment earlier (the
    comment-resolution policy, whose whole input is those threads). Reading the threads first costs
    one extra round trip on a miss and none on a hit.
  - **Threads and labels are not gated at all.** Nothing on the cheap payload covers either, and
    gating a read on a token that does not cover it is how a cache starts lying. They are paid for
    every pulse.
  - **What no token covers** is a work-item-linking policy (its input is a relation written on the
    work item, which the source-control capability never reads), a merge-strategy policy, an
    unrecognised policy type, and any policy an administrator adds, retires or reconfigures. Those
    are covered by the age backstop alone, which is why the backstop exists — and why an operator
    raising `coldReadMaxAgeMs` is raising how long an administrator's policy change goes unnoticed on
    a quiet pull request.

- **Conditional requests, opportunistically** (`src/integrations/azure/conditionalRequests.ts`).
  Azure DevOps documents `If-None-Match` on only a narrow slice of its REST surface — the Git
  **items** and blob reads are the known case — and documents nothing of the kind for the endpoints
  this world read actually spends its budget on: `pullrequests`, a pull request's `threads`,
  `policy/evaluations`, `pullRequests/{id}/labels`, `wit/wiql`, `wit/workitems`, or
  `workItems/{id}/updates`. Behaviour also varies by organization and API version, so a hard-coded
  list of "endpoints that support it" would be a claim the code cannot keep, and **a cache that
  silently covers nothing while looking like it covers everything is worse than no cache**. The layer
  therefore makes no claim: a validator is only ever sent for a URL **the server itself ETagged on
  the previous response**. An endpoint that sends no `ETag` is never asked a conditional question and
  costs exactly what it cost before. Expect this to save little on the world read as Azure ships
  today; it is there so the parts that do validate — and any deployment behind a proxy that adds
  validators — are picked up without a code change. A `304` is turned back into an ordinary success
  from the stored body, checked before `res.ok` (which is false for a 304) so the retry loop cannot
  read it as a hard failure.

**A cache hit is not staleness, and never sets `stale`.** That flag means a read _failed_ and the
integration is serving `lastGood` — a world of unknown age, which `CompositeConnector` names on
`staleSources` so a decision taken against it can be discounted ([above](#snapshot-failures)). A hit
is the opposite: a current reading that cost no request, because the payload fetched this pulse said
nothing moved. The two paths are kept visibly apart in the code for that reason; conflating them
would mark a healthy fleet permanently degraded and quietly devalue every decision it takes.

## Reference links

**URL construction lives in the provider, never in `web/`.** The GitHub providers implement
`RefResolvable`, backed by the pure `githubRefUrl`; the Azure providers implement it too, backed by
the pure `azureRefUrl`. `CompositeConnector.resolveRefUrl` routes to the first resolver.

**A real provider that is not `RefResolvable` renders every ref as plain text, silently** — an
unresolvable ref is _meant_ to be omitted (that is the `fake` provider's correct behaviour), so
there is nothing to see but missing links. Both integrations of a provider implement it, and both
answer every ref shape, because the composite routes to the first resolvable integration rather
than to the one whose capability matches the ref.

`azureRefUrl` differs from `githubRefUrl` in two places, both forced by Azure:

- **Work items live under the project (`_workitems/edit/<n>`), PRs and branches under a repository
  inside it (`_git/<repo>`)** — so one function spans two bases. A branch is the repo's version
  selector, `?version=GB<branch>`; a comment ref is `?discussionId=<id>` on the work item, falling
  through to the plain item page for a non-numeric id.
- **A bare or `#`-prefixed number resolves to `null`.** Azure work items and PRs are disjoint id
  spaces and neither page redirects to the other, so unlike GitHub there is no guess that is right
  more often than wrong. Nothing is lost: `buildRefUrls` keys `#42` off the world's own item URLs
  before the resolver is asked.

The server builds a `ref → URL` map (`buildRefUrls`, `src/server/refUrls.ts`) into the `/api/state`
snapshot as `refUrls`, and the cockpit looks refs up there (`linkify` / `refLink` in
`web/src/components/util.tsx`). It never string-builds a `github.com` URL.

`buildRefUrls` keys by `#<number>` for PRs and issues, by branch name for PR and task branches, and by
canonical ref for anything passed in `refs` (findings often name an item that is not in the current
world — a closed duplicate, say). **First writer wins**, so an authoritative item URL is never
overwritten by a resolver fallback. A ref the provider cannot resolve is simply omitted, and the
cockpit renders it as plain text — which is the correct behaviour for the `fake` provider.

### Comment refs

The two comments the harness maintains on a ticket by itself — a plan's status comment and the goal
appraisal's refusal — are stored as a **provider comment id** (`GhCommentRef` carries a number; Azure
addresses an edit by work item + comment). That is the right value for `upsertIssueComment` to
round-trip and the wrong one to put on the wire: an id resolves to nothing on its own, and a bare
number is read as an _issue number_ by `githubRefUrl`'s last-but-one arm — so shipping one would key a
confident link to an unrelated ticket.

`issueCommentRef(originRef, commentId)` (pure, `src/server/refUrls.ts`) pairs the id with the issue it
lives on, producing `issue:12:comment:456` — the same suffixed vocabulary as `issue:12:plan` and
`issue:12:part:<slug>`. It is null-in/null-out, and refuses an origin that is not a plain `issue:<n>`,
so a caller cannot accidentally name the wrong thing. **The store is untouched**: this is a read-only
translation on the way out, and the provider seam still round-trips the id it was given.

`githubRefUrl` resolves that shape to `/issues/<n>#issuecomment-<id>` — the one ref that opens
something more specific than an item's own page. The id must be **numeric**, and the fall-through is
deliberate: GitHub's anchor is minted from a numeric id, so another provider's (or the `fake`
connector's `comment_1`) would build an anchor that scrolls nowhere, and landing on the issue page is
honest because the comment is on it. Azure implements no `RefResolvable` at all, so a comment ref
there resolves to nothing and the cockpit draws no way in — the same degradation every other ref
already has under that provider, and the reason the shape is expressible under both rather than only
GitHub-shaped.

If you add a new ref shape, extend `githubRefUrl` (and its unit test) and, if it is a new structured
field, feed it into `buildRefUrls`.

## Snapshot failures

Providers take an optional `errors` recorder in their `IntegrationContext`. A snapshot failure is
recorded through it — never swallowed — and the provider degrades to its last good slice. "Last
good" means **a read that succeeded**: all four real integrations hold the lists their previous
successful read produced, and serve those rather than nothing. Emptying the world instead would make
every open pull request look closed and every watched issue look gone, which is a far more
destructive reading of "GitHub returned a 502" than simply being a cycle behind.

A provider that has **no** successful read yet has nothing to degrade to, and must not present an
empty world as if it did — that is the one case where an empty slice would be a fabricated world, not
a stale one. On a first-read failure the integration rethrows, `CompositeConnector.getState()`
rejects, and the cycle is recorded as failed rather than deciding against a world that says every PR
vanished. The next pulse tries again.

**A degraded slice sets `stale: true` on the `WorldSlice`**, and `CompositeConnector` folds those
into `WorldSnapshot.staleSources` ([world-model](world-model.md#worldsnapshot)). Without the mark, a cycle deciding against a world several
hours old is indistinguishable from a cycle deciding against a world that simply had not changed —
including in the decision log, which is the record an operator reads when the harness does something
that looks wrong. The error log carries the failure and the decision log carries the caveat,
because a reader of one is not looking at the other.

## Rate limits

Both real providers retry a request the service itself said to retry, through the same diagnostic
sink — a `log` callback wired to the error log in production, silent in tests. What each writes to it
differs, because the two are absorbing different things.

- **Azure DevOps** retries 429 and 5xx, and the sign-in-HTML response an `az`-CLI token produces
  while it propagates, forcing a token refresh between attempts. **A retry that recovers records
  nothing.** The `az`-CLI token is cached on a fixed window rather than a checked expiry, so a blip
  as one generation turns over is ordinary, self-healing and roughly hourly, and Azure's own message
  for it says the credential was rejected and to run `az login` — an outage that did not happen, on a
  schedule, if it were recorded. Only exhaustion is a fault: the entry names the attempts spent and carries the final
  cause, and it is written where the throw is raised, since a caller that degrades to its last good
  reading swallows it ([below](#reading-less-before-retrying-harder)).
- **GitHub** records a notice on every rate-limited attempt, recovered or not, because a limit the
  fleet is absorbing is the early warning that its read has outgrown its heartbeat — a standing
  condition, not a blip. It carries `@octokit/plugin-retry` and `@octokit/plugin-throttling`, which cover 5xx and
  network failures, the primary hourly rate limit, and the **secondary** (abuse) limit. The secondary
  one is what this fleet actually provokes: it is triggered by burst concurrency rather than an
  hourly budget, and the world read fans out per open pull request and per open issue on every pulse,
  which is a burst by construction.

### Reading less, before retrying harder

The GitHub world read costs on the order of one request per open issue plus six per open pull
request, every pulse. A retry cannot make that fit an hourly budget; only not spending the budget
can. Four things do that, and they are read in this order.

- **Every GET is conditional** (`etagCache.ts`, installed on the client in `fromToken`). The client
  re-sends the `ETag` of the reading it already holds, and **a `304 Not Modified` does not count
  against the rate limit at all** — so the timeline of an issue nobody has touched, refetched every
  pulse forever, costs nothing after the first. This is not a cache with a staleness cost and it has
  no TTL: correctness comes from GitHub, so a label the harness itself writes changes the resource,
  changes its ETag, and the very next GET is a 200 carrying the new body. That is what makes it the
  right shape of cache for reads the harness also writes to.

  Octokit raises a `304` as an error, and neither plugin claims it (retry acts on `status >= 400`,
  throttling on 403/429), so the hook is registered after both — outermost — and turns it back into
  an ordinary success. `paginate` cannot tell the difference, because the replay carries the cached
  `link` header too. A non-GET is never cached, and neither is a `string` body: that is the Actions
  job log, a whole file fetched once per dispatched CI fix, and holding megabytes to save a request
  nobody repeats is the wrong trade.

- **The per-entity fan-out is skipped entirely when nothing moved.** ETags make an unchanged
  response free against the _rate limit_; they do not make it free of a round trip, and at a
  thirty-second heartbeat the six-per-PR fan-out is latency the pulse cannot absorb. So each entity's
  hydration is cached by entity number beside a **change token** read off the list
  payload (`hydrationCache.ts`), and a snapshot that finds the token unmoved reuses it and issues no
  request for that entity. A quiet pulse collapses to the two list reads.

  **The token has to cover every field it lets you skip**, and one token does not.

  - `updated_at` gates the reads that answer to something done _to_ the entity — `getPull`,
    `listPullReviews`, `listPullReviewComments`, the review-thread query, and an issue's timeline.
    A review, a comment, a label, a push, a retarget all move it.
  - It does **not** move when a check run completes or a commit status posts, so the two CI reads are
    gated separately: on `head.sha`, **and** on the cached verdict being terminal. Anything short of
    `passing`/`failing` — a build queued, running, or that has not reported — is re-read every pulse,
    because it settles with no token moving at all. A settled verdict on an unmoved commit is the one
    CI reading that cannot change.
  - Some fields no token covers: `mergeable_state` turns `behind`/`dirty` because the _base_ branch
    advanced, and an issue gains a cross-reference because a pull request elsewhere named it —
    neither touches the entity's own `updated_at`. Rather than reuse those forever, **every entry
    expires**, on the bound its [lane](pulse.md#hot-and-cold) gives it: a minute for an
    entity something is happening to, five for one nothing is. The cold default is the idle
    heartbeat, so nothing is staler than an idle fleet's reading, the hot handful are five times
    fresher, and everything the faster pulse adds is a read, not a blind spot. The cache is also
    bounded, and entries for entities that have left the open set are dropped on the next snapshot.
  - The cache holds a pull request's **raw** review comments and threads, never the `reviewThreads`
    built from them. Whether a thread is `answered` and a reply `ours` comes from `pr_replies_sent`
    ([pull-requests](pull-requests.md#attribution-is-a-record-never-an-identity)), which the harness
    writes without GitHub's `updated_at` moving, so that verdict is derived afresh on every snapshot,
    hit or miss. Cached built, a read that landed between GitHub accepting a reply and the row being
    written held "open" until the entry expired, and `pr-review-comment` could answer the same thread
    twice. Deriving costs no request. A reply that lands between one snapshot's comment read and its
    record read can still read open for that snapshot alone; the next one sees it.
  - A degraded reading is never cached: when the review-thread GraphQL read fails, the hydration it
    produced is used for that pulse and thrown away, so the outage is retried on the next one instead
    of being served as a hit until the token moves.

  **A cache hit is not staleness, and never sets `stale`.** That flag means a read _failed_ and the
  provider is serving `lastGood` — a world of unknown age, which `CompositeConnector` names on
  `staleSources` so a decision taken against it can be discounted
  ([above](#snapshot-failures)). A hit is the opposite: a current reading that cost no request,
  because GitHub's own list payload said nothing moved. Conflating the two would mark a healthy fleet
  permanently degraded and quietly devalue every decision it takes.

- **One client per repository, not one per capability.** `sourceControl: github` and `issues: github`
  are two views of one service, so `buildIntegrations` builds the client once and hands it to both
  (`ProviderClients`). Two would be two ETag caches, two `viewerLogin` resolutions — a second
  `GET /user` per boot for an answer fixed for the token's lifetime — and, worst, two copies of the
  throttling plugin's view of the limit, fanning into one hourly budget with no way to tell each
  other it was gone. The clients are scoped to the call rather than memoised on the context, so a
  rebuild after a config change builds against the coordinates the new config states.

- **A primary rate limit is refused, not waited out.** `onRateLimit` returns false once GitHub's
  `retryAfter` exceeds `MAX_PRIMARY_LIMIT_WAIT_S` (60s). The primary limit is not the blip
  `MAX_RETRIES` was sized for: its `retryAfter` is time-until-the-hour-window-resets, so it arrives
  in the hundreds of seconds; the snapshot fans out with `Promise.all`, so _every_ request in flight
  parks for it and the pulse is held; and they then all fire again the instant the window reopens,
  re-exhausting the budget they were waiting on. What the wait buys is already free — the snapshot
  degrades to `lastGood` with `stale: true` and the next pulse tries again. A wait short enough to be
  a window turning over anyway is still absorbed, and the **secondary** limit keeps the full budget,
  because it is burst-triggered, clears in seconds, and backing off _is_ the correct response to it.
  The decision is `waitOutRateLimit(retryAfterS, retryCount)` — pure, so the policy is testable
  without a clock or a socket — and both outcomes are recorded, worded by which they are.

The harness's `GITHUB_TOKEN` is inherited by every agent it spawns, so `gh` in an agent's own shell
draws on the same hourly budget. The fleet's read is whatever its agents leave it, which is the other
reason the snapshot's cost is worth this much attention.

### What the cadence costs

The default pulse is 30s busy / 5 minutes idle, and the honest question about that is what an hour of
it spends. The lane split ([pulse](pulse.md#hot-and-cold)) makes the answer depend on the
_shape_ of the fleet rather than only its size, so here it is per entity, per hour, at the defaults
(120 pulses in a busy hour; hot backstop 60s, cold 300s).

**GitHub** — 3 list requests a pulse (open pulls, open issues, recently-closed pulls), 6 per pull
request hydrated (4 detail + 2 CI), 1 per issue hydrated:

| Line item              | Requests/hour, busy                                |
| ---------------------- | -------------------------------------------------- |
| The list reads         | 3 × 120 = **360**                                  |
| Each hot pull request  | 240 (detail) + 240 (CI, while unsettled) ≈ **480** |
| Each cold pull request | 6 × 12 = **72**                                    |
| Each hot issue         | 1 × 60 = **60**                                    |
| Each cold issue        | 1 × 12 = **12**                                    |

- **Small fleet** — 3 open pull requests (1 hot), 20 open issues (3 hot):
  `360 + 480 + 2×72 + 3×60 + 17×12` ≈ **1,370 requests/hour**.
- **Large fleet** — 25 open pull requests (6 hot), 200 open issues (15 hot), 5 list pages a pulse:
  `600 + 6×480 + 19×72 + 15×60 + 185×12` ≈ **7,970 requests/hour**.

The large figure is above the 5,000/hour primary budget as a _request count_ and nowhere near it as a
_charge_: every GET is conditional, and **a `304` costs nothing against the limit**
([above](#reading-less-before-retrying-harder)). What is billed is the reads whose content actually
changed, which on a fleet with six moving pull requests is a few hundred an hour. What the count does
bound is latency and the **secondary** (burst) limit, which is triggered by concurrency rather than
by an hourly total — and which the throttling plugin already backs off from.

The comparison that matters is against the two alternatives, on that same large fleet:

- **Naive near-real-time** (every entity re-hydrated every pulse): `600 + 25×6×120 + 200×120` ≈
  **42,600/hour**. This is the thing the lane split exists to not do; it is five times the figure
  above and most of it is spent on entities nobody has touched in a fortnight.
- **One flat five-minute backstop for everything** (at a 30s pulse): ≈ **4,800/hour**
  — cheaper than the lanes, and five times staler on exactly the handful of entities the fleet is
  acting on. The lane split is that trade, stated: it spends on the six that are moving to buy back
  the freshness, and takes it off the two hundred that are not.

**Azure DevOps** is the provider this cadence is tightest on, because it has no conditional-request
relief: every request is paid in full ([above](#reading-less-on-azure)). Per pulse it costs 4 list
requests, **2 per active pull request that nothing gates** (threads and labels — no token covers
either), plus a gated policy evaluation per pull request and a gated revision read per owner-tagged
work item:

- **Small fleet** — 3 active pull requests (1 hot), 20 owner-tagged items (3 hot):
  `480 + 3×240 + 84 + 384` ≈ **1,670/hour**, or ~140 per five-minute window.
- **Large fleet** — 25 active pull requests (6 hot), 200 items (15 hot):
  `480 + 25×240 + 588 + 3,120` ≈ **10,200/hour**, or ~850 per five-minute window — and **6,000 of it
  is the ungated threads-and-labels pair**, which the lanes do not touch.

So the honest answer is that **the ungated Azure pair is what bounds a fast heartbeat**, and it scales
with the number of _active_ pull requests and not with the size of the repository: `2 × 3600/H` per
active pull request per hour. At 30s that is 240 each. A deployment with more than roughly twenty
concurrently active pull requests on Azure DevOps should raise `heartbeatIntervalMs` — its own
sliding-window limits are expressed in TSTUs (compute), so request counts are a proxy and the real
signal is the 429-retry notices in the Errors panel.

The structural fix, deliberately **not** taken here, is to put those two reads on the lane too. It
would take the large-fleet figure from ~10,200 to ~3,800. It is left because of `labels`: the watch
tag is what the dispatch gate reads and what `prWatch` **writes**, so an age-reused label list would
have the harness re-tagging its own pull requests every pulse until the lane came due — an outbound
write per pulse, which is a worse failure than the reads it saves. Gating `threads` alone is the
narrower version and is the one to do first.

### Is a per-pulse budget worth building

A budget — N requests a pulse, spent hot lane first, degrading rather than tripping a limit — was
considered and is not built. Four reasons, in order:

- **The lane split already is the prioritisation.** Hot entities are the ones that get re-read; cold
  ones already degrade to their last hydration. A budget would be a second mechanism deciding the
  same question, with a number nobody can set well.
- **A budget's degradation is invisible where the existing one is not.** A snapshot that gives up
  mid-fan-out returns entities read at unpredictable, unstated ages. The degradation the harness
  already has is a failed read serving `lastGood` with `stale: true`, named on `staleSources` and
  prefixed onto the cycle's rationale — an operator can see it, and a decision taken against it can be
  discounted. A budget would quietly produce a world nothing marks.
- **The limit that actually bites is not an hourly total.** GitHub's primary budget is largely
  protected by `304`s and is refused rather than waited out when it does arrive; the secondary limit
  is burst-triggered and already backed off from. A per-pulse cap addresses neither directly.
- **There is nothing to size it against.** The harness does not yet measure its own spend per pulse
  per provider. A budget set from arithmetic in a document would be a number in production that
  nobody could tell was wrong.

The trigger for revisiting is concrete: GitHub records a notice on **every** rate-limited attempt,
recovered or not, precisely because it is the early warning that the read has outgrown its heartbeat.
Those notices standing in the Errors panel are the signal, and the levers to reach for first are
`coldReadMaxAgeMs` and `heartbeatIntervalMs` — both config, both the operator's
([configuration](configuration.md#the-cadence-keys)).

**CI evidence is deliberately not part of that budget.** The failing output of a red check is fetched
when a CI-fix agent is actually dispatched — one or two requests per failing check, once, in the
executor — rather than in the snapshot. Reading it per pulse would put it on exactly the path this
section warns about, and almost every fetch would be discarded: a red check is red for many pulses
and dispatched for once.

## The Azure DevOps overlay

> **Experiment.** `GET /api/prs/agents`, the hidden bridge page `web/public/ado-bridge.html` and the
> bookmarklet below are an experiment in showing LubbDubb's fleet inside the Azure DevOps UI itself,
> rather than in the cockpit beside it. Nothing else in the harness depends on it, and it may be
> withdrawn or reshaped whole once it has been tried — a decision to keep it is the change that
> removes this marker.

An operator on a team that works in Azure DevOps spends the day on its pull request list, not in the
cockpit. The question that list cannot answer is **which of these is the fleet working on right now**.
The overlay answers it in place: a badge on each pull request row that has a live agent on it, naming
how many and, on hover, what each is doing.

### Why a bridge

The obvious shape — the bookmarklet `fetch`es LubbDubb from the Azure DevOps page — is refused by
Azure DevOps' Content Security Policy: its `connect-src` names no loopback address, so the request never
leaves the browser. A browser add-on or a userscript
manager would sidestep it, but neither is something an operator on a locked-down work machine can
install; a bookmark is.

The same policy **does** allow a loopback page in an `<iframe>`, and `postMessage` between windows is
outside CSP altogether. So the data is fetched by a LubbDubb page — same-origin with the API it calls,
so neither CSP nor CORS is involved — and handed to the Azure DevOps page as a message. Nothing about
the server's own authentication changes ([http-api](http-api.md#authentication)): no CORS header is
added, and the Origin check never sees the Azure DevOps origin, because the request is the iframe's.

### Which pull request an agent is on

`GET /api/prs/agents` answers `{ prs: [{ number, agents: [{ id, status, title, waitingReason }] }] }`,
ordered by pull request number. It is `prAgents` in `src/server/prAgents.ts`, a pure function over the
live agents (`starting`, `running`, `waiting`), their tasks, the jobs a requeue points through, and the
open pull requests of the persisted world baseline — never a provider read, for the reason
[`GET /api/state`](http-api.md#get-apistate) is not one.

The match is the cheap one, deliberately: the origin first, because a review reply or a merge-conflict
fix is dispatched at `pr:<n>…` and that is exact; then the task's branch, because a code agent building
an issue is dispatched at `issue:<n>` but pushes to the branch its pull request is open from. A job
origin is read through first (`standsFor`, up to four hops), or a crash recovery's requeue would show
the pull request as unstaffed — the same reason the cockpit reads origins through it
([cockpit](cockpit.md#a-job-origin-stands-in-for-other-work)). It is not the cockpit's goal-level match
(`ownsPr`); the overlay asks only what is on each pull request, not which goal owns it.

It is its own route rather than a section of `/api/state` because the overlay polls it every minute
from every Azure DevOps tab the operator leaves open, and the snapshot is the largest response the
server sends.

### The bridge

`web/public/ado-bridge.html` is copied into `web/dist` by the cockpit build and served by the static
plugin as `/ado-bridge.html`. It reads the token from `#t=` in its own address, listens for a
`{ type: 'lubbdubb:pr-agents' }` message, fetches `/api/prs/agents` with the token as a bearer, and
posts `{ type: 'lubbdubb:pr-agents', ok, data | error }` back to the window that asked.

**The origin check is what keeps it from being a data leak.** Any site could embed the page; one that
does gets nothing, both because it does not hold the token and because the bridge ignores a message
from an origin that is not Azure DevOps. `https://dev.azure.com` is shared by every organization, which
is acceptable here: the pages it serves are Azure DevOps' own, and an extension's code runs on a
separate origin.

The token in the bookmark is the cockpit token in plain text — anyone who can read the operator's
bookmarks can read it. That is the price of not being able to install anything, and the reason the
overlay is an experiment rather than the way LubbDubb ships into Azure DevOps.

### The bookmarklet

Set `L` to the cockpit's address exactly as the browser shows it (`127.0.0.1` and `localhost` are
different origins) and `T` to the cockpit token (`LUBBDUBB_TOKEN`, or the `auth.tokenFile`). Clicked on
a repository's pull request list, it adds the hidden bridge, asks it for the data on load and every
minute after, and badges each row whose pull request has agents. Clicked again, it refreshes at once.

```
javascript:(()=>{if(window.__ld){window.__ld();return}const L='http://127.0.0.1:4300',T='PASTE_TOKEN';const f=document.createElement('iframe');f.style.display='none';f.src=L+'/ado-bridge.html#t='+T;document.body.appendChild(f);let d={};const tag=()=>document.querySelectorAll('a.bolt-table-row[href*="/pullrequest/"]').forEach(a=>{if(a.querySelector('.ld-badge'))return;const n=(/pullrequest\/(\d+)/.exec(a.getAttribute('href'))||[])[1];const ag=d[n];if(!ag)return;const t=a.querySelector('.bolt-table-two-line-cell-item .body-l');if(!t)return;const w=ag.some(x=>x.status==='waiting');const b=document.createElement('span');b.className='ld-badge flex-noshrink margin-left-4';b.textContent=(w?'⏳ ':'🤖 ')+ag.length+' agent'+(ag.length>1?'s':'');b.title=ag.map(x=>x.status+': '+x.title+(x.waitingReason?' — '+x.waitingReason:'')).join('\n');b.style.cssText='padding:1px 8px;border-radius:10px;color:#fff;font-size:11px;align-self:center;background:'+(w?'#b8860b':'#5b2bd6');t.after(b)});addEventListener('message',e=>{if(e.origin!==L||!e.data||e.data.type!=='lubbdubb:pr-agents')return;if(!e.data.ok){console.warn('LubbDubb overlay:',e.data.error);return}d={};e.data.data.prs.forEach(p=>d[p.number]=p.agents);document.querySelectorAll('.ld-badge').forEach(x=>x.remove());tag()});const ask=()=>f.contentWindow.postMessage({type:'lubbdubb:pr-agents'},L);f.onload=ask;setInterval(ask,60000);new MutationObserver(tag).observe(document.body,{childList:true,subtree:true});window.__ld=ask})();
```

The row and title selectors (`a.bolt-table-row`, `.bolt-table-two-line-cell-item .body-l`) are Azure
DevOps' own markup, read off the live page, and nothing promises they stay. When the badges stop
appearing, that is the first place to look. A badge is purple for working agents and amber when any of
them is waiting on a person.
