---
summary: 'The plan a pull request opens with, the description the operator writes in its place, the agent’s draft, the check against the diff, kept per pull request'
area: integrations
owns:
  - src/store/prDescriptions.ts
  - src/pr/{prPlanBlock,prDescription,prDescriptionDesk,prBodyEditDesk}.ts
  - src/mcp/desktopDescription.ts
  - src/mcp/tools/{prDescribe,descriptionReview}.ts
  - src/dispatcher/rules/{prDescribe,prDescriptionCheck}.ts
  - src/store/schema/prDescriptions.ts
  - src/server/routes/prDescriptions.ts
  - web/src/components/{PrDescription,partDescriptions}.tsx
---

# Pull request descriptions

A pull request opens with the plan it was built from, and the description somebody writes replaces
it. A description belongs to **the pull request it describes**, not to the part that opened it: a
part is a pull request only _at a time_. Restart it from the plan sheet, or close its pull request on
the provider so it goes back to `ready`, and the same part opens a second one, which starts
undescribed — nothing the first carried (the operator's text, the push and check stamps, the agent's
draft) is read as the second one's.

The operator writes it, on the pull request's own page; the agent's account is kept as a draft they may
choose; and every description is checked against its diff without anyone asking.

## Invariants

- **A part's new pull request starts undescribed**: versions, push and check stamps, and the draft of an earlier pull request of the same part are never read as the new one's. → [§](#a-part-with-a-second-pull-request) · `test/prDescriptions.test.ts`
- **A version is written for the pull request the part has open when it is written**, or for none, and the one it was written for never changes. → [§](#which-pull-request-a-version-is-for) · `test/prDescriptions.test.ts`
- **A version written before any pull request opened reaches the first one that does.** → [§](#which-pull-request-a-version-is-for) · `test/prDescriptions.test.ts`
- **`version` counts the part's whole chain and `supersedes` only the current pull request's**, so a second pull request's first version is numbered without colliding and supersedes nothing — and nothing shows `version` to a person as a count of rewrites. → [§](#the-chain) · `test/prDescriptions.test.ts`
- **Re-recording the same pull request's body changes nothing**: not the chain, not the draft, not the open time the ask is aged by. → [§](#a-part-with-a-second-pull-request) · `test/prDescriptions.test.ts`
- **An earlier pull request's versions are kept, pinned to it**, because what shipped stays readable. → [§](#the-chain) · `test/prDescriptions.test.ts`
- **A part's pull request opens with its plan above the footer**: the plan's diagnosis, the part's title, its acceptance and its scope, each only where set. A pickup with no plan opens with the footer alone. → [§](#what-it-shows) · `test/openPrBody.test.ts`
- **The plan is never the description.** It is fenced by `<!-- lubbdubb:plan -->` markers, and `descriptionInBody` drops the fence, so a body read back off the provider never adopts the plan as a person's text. → [§](#it-is-not-a-description) · `test/openPrBody.test.ts`
- **A description replaces it.** The description, a handed-over draft included, is composed onto the recorded footer, which does not carry the plan. → [§](#it-is-not-a-description) · `test/openPrBody.test.ts`
- **The agent's draft stays hidden.** The plan is what was asked, written before the code. The agent's account of what it did is still only shown on a press. → [§](#why-the-plan-and-not-the-draft) · `test/openPrBody.test.ts`
- **The description is the operator's: the agent's body is kept as a draft and reaches the pull request only on a press, or under `autoUseAgentDescriptions`.** → [§](#the-agents-draft) · `test/prDescriptions.test.ts`
- **A description is stamped pushed only after the send, and one owed to a pull request the world reports closed is settled for good, never pushed.** → [§](#a-closed-pull-request-is-owed-nothing) · `test/prDescriptions.test.ts`
- **A body edited on the provider is adopted as a version, but never the harness's own push and never from a stale read.** → [§](#a-description-written-on-the-provider-is-adopted) · `test/prDescriptions.test.ts`
- **Every newest unchecked description on an open pull request is checked once, its attempt cap counted per version.** → [§](#every-description-is-checked-without-asking) · `test/prDescriptions.test.ts`
- **`description_check` and `description_review` take findings and never text**, so no surface can put a session's prose under a person's name. → [§](#leaving-it-as-is) · _no test_

## Before it is described: the plan

A part's pull request opens with the part's plan above the footer, and the description replaces it. A
diff with no account of what it was meant to do leaves nothing to review it against: reading the change
against what was **asked** is the review.

### What it shows

`renderPlanBlock` (`src/pr/prPlanBlock.ts`) writes a note saying nobody has described the change yet,
then up to four short sections: **The problem** (the plan's diagnosis), **This part** (its title),
**Done when** (its acceptance) and **Where** (its scope). `open_pr` puts it above the footer. The
footer it records in `pr_description_bodies` is the footer alone.

### It is not a description

The plan sits inside the `<!-- lubbdubb:plan -->` / `<!-- /lubbdubb:plan -->` fence. `withoutPlanBlock`
removes it before `descriptionInBody` reads what is above the footer. So the adoption desk
([below](#a-description-written-on-the-provider-is-adopted)) sees nothing to adopt on a fresh pull
request, and the `describe` ask stays raised. An operator who writes on the provider and leaves the plan
in place has only their own words adopted, and the next push drops the plan.

### Why the plan and not the draft

The plan is kept away from the description because writing from the plan is writing second-hand
([below](#it-is-written-against-an-open-pull-request-never-before-one)). That holds for the **writing**.
This is about **reading**: the plan is the question, and the diff is the answer. A reviewer who holds
both can tell whether the answer fits. The agent's draft is a second answer from the party with most
reason to be wrong, so it stays behind its press.

## The operator writes the description

Always on: there is no switch.

The body is the **operator's**. The agent still sends `open_pr` a `body`, checked by the rules [the
body](pull-requests.md#the-body-is-not-templated) states, but it is kept as a [draft](#the-agents-draft)
rather than put on the pull request.

The case is not that the operator writes a better body. It is that **writing is the instrument of
understanding rather than a report of it**: a description you cannot write is a change you have not
understood, and that is information available at no other moment and by no other means. Remove the
writing and nothing announces what was lost, because what was lost is a state of mind and nothing
measures one. It is the argument [`mission.md`](../mission.md) opens with.

It is also owed to the reviewer. A pull request spends another person's attention and the operator
is the one spending it; sent with a body written by the thing that made the change, with nobody who
understood it anywhere in between, that is an ask which costs the asker nothing.

### It is written against an open pull request, never before one

The description is asked for **only once the part's pull request is open**, and that is the whole
shape of the feature rather than a detail of where the panel is drawn. A description is a _reading of
a change_: before the pull request there is no change to read, and asking for one earlier asks the
operator to write from the same place the agent did — the plan — which is the second-hand account
this exists to remove. On a plan still at the approval gate it is worse than useless: those parts may
not survive the approval, so the ask is for prose about pull requests that may never exist.

So the sequence is: `open_pr` opens the pull request carrying [the plan it was built
from](#before-it-is-described-the-plan) above the footer; the operator reads it; they write the
description on that pull request's own page in the cockpit; `PrDescriptionDesk`
(`src/pr/prDescriptionDesk.ts`) puts it at the top of that pull request's body, in the plan's place, on
the next pulse.

Four things follow, and each is load-bearing:

- **The push is the feature, not the record.** A version written and never pushed is the quiet
  failure this exists to remove, one surface along — the cockpit would show a described part and the
  reviewer would meet a body with nothing above the footer. The stamp (`pr_descriptions.pushed_at`)
  is written **after** the send, so a push that throws is retried on the next pulse rather than lost.
- **A closed pull request is owed nothing.** See [below](#a-closed-pull-request-is-owed-nothing).
- **The body is recomposed, never patched.** `open_pr` records the footer it wrote in
  `pr_description_bodies`, and a description is put in front of _that_, not in front of whatever the
  body currently says. The body _is_ read back, but only for the description above the footer
  ([below](#a-description-written-on-the-provider-is-adopted)); the footer is never taken from the
  provider, so an edit to it is overwritten on the next push.
- **A person's description says so.** `composeDescribedBody` (`src/pr/prDescription.ts`) puts
  `_🫀 Organic human description_` under the operator's text, above the footer's rule. Without it the
  only attribution on the page is the footer's automation note, which names the wrong author for the
  prose above it — and that takes back the only thing the description was for, that a person and not
  the thing that made the change is answering for it. The mark goes with the half it labels: an empty
  description carries no mark, because a mark over nothing labels an author who wrote nothing.

### A closed pull request is owed nothing

A version (or a handed-over draft) still unpushed when its pull request merges or is abandoned is owed
to a review that is over — the same reasoning that drops the
[ask](#the-rail-asks-for-it-and-nothing-waits-on-the-answer) with the pull request. Pushed anyway, the
provider refuses it (Azure DevOps: `TF401181`), and since a failed push leaves `pushed_at` null, it
would be retried and logged as an error on every pulse, for ever.

So `PrDescriptionDesk` reads the world, and where the world reports the pull request **not open** —
listed in `closedPullRequests`, or listed with `merged` or a `state` other than `open`, or absent from
`pullRequests` and present in `pr_archive` — it does not send, and **settles the row for good**: `pr_descriptions.pr_closed_at` /
`pr_description_drafts.pr_closed_at`. It is settled rather than skipped because `closedPullRequests`
only reaches back `closedPrWindowMs`: a skip would start the retries again once the pull request aged
out of the list. It is never `pushed_at`, which means _the text reached the pull request_ and is what
the [adoption](#a-description-written-on-the-provider-is-adopted) compares against.

The archive is what covers a row that only _became_ owed after the pull request aged out of
`closedPullRequests` — a version written onto a long-merged pull request. Without it that row is
reported neither way and pushed, refused, on every pulse.

### A description written on the provider is adopted

An operator may well write the description straight into the pull request on GitHub or Azure DevOps
rather than in the cockpit. That is the same act, and it gets the same treatment: it becomes a version
of the pull request's description ([which pull request a version is
for](#which-pull-request-a-version-is-for)), is [checked without
asking](#every-description-is-checked-without-asking), and is pushed back **recomposed** — the text,
`HUMAN_NOTE`, then the recorded footer.

`PrBodyEditDesk` (`src/pr/prBodyEditDesk.ts`) runs on world-read pulses, just above
`PrDescriptionDesk`. The body rides on the world read as `PullRequest.body`: GitHub's list carries it
whole; Azure's list truncates `description`, so the Azure read fetches the pull request itself, and
only again when the listed text moves or the hydration lane expires. Undefined means the provider did
not read it, never an empty body. For every part in `pr_description_bodies` whose pull request is open
the desk takes `descriptionInBody`: the text above the recorded tail (or, if the footer was touched,
above the rule over `SIGNOFF_MARKER`), with a trailing `HUMAN_NOTE` removed. Line endings and
trailing spaces are normalised on both sides.

- **The harness never adopts its own push.** `descriptionInBody` is the inverse of
  `composeDescribedBody`, and the result is compared against what the harness last put there — the
  newest version, else a pushed draft, else nothing. Equal is not an edit.
- **An owed push outranks the provider.** A part in `unpushedDescriptions` or `unpushedDrafts` is skipped:
  the cockpit's write is newer, and it overwrites.
- **A reading that may be old is not an edit.** A stale world read (any `staleSources`) is skipped
  entirely, and Azure's cached body is dropped on every `setPullBody`: a body from before the
  harness's own push would read as a person reverting it, and be pushed back over the newer one.
- **A body that could not be read is left out, never the whole read.** A failed Azure body fetch is
  recorded and leaves `body` undefined for that pull request alone.
- **Nothing above the footer is not a description.** Clearing the body adopts nothing.
- **The author is unrecorded** (`author: null`). The provider does not say who edited a body, so
  anything that edits it — a person, or a tool running under their account — reads as a person's.
- **The same bound applies.** A body `descriptionRefusal` would refuse is left alone.

### It holds nothing up

Not the plan's release, not the dispatch, not the pull request, not the review watch. A part nobody
described leaves its pull request carrying [its plan](#before-it-is-described-the-plan) above the
footer, marked as not yet described.

And nothing fills the gap **by itself** — emphatically not the agent's draft. A backstop would reintroduce the
account written by the thing with the most reason to be wrong about it, _and_ make the gap invisible:
the pull request would read as described when nobody had. The operator may still
[use the agent's draft](#the-agents-draft) — a press on one pull request, never a default. Either a person wrote the body or it has none,
and the absence is on the page where a reviewer can see it. That is what keeps a skipped description
from being the quiet failure a required one would only have moved.

### The pull request's own page is where it is written

The field is on the cockpit's page for the pull request, and that placement is the argument of the
section above carried one step further. A description is a reading of a change, so the page the
change is read on is the page it is written on: the threads, the checks, the merge and the diff's
reference are all there, and an operator with something to say about a change is already looking at
it. There is nothing to pick and nothing to point at — the page _is_ the part.

Anywhere else puts the field one page away from every surface that asks for it. The goal's plan board is
where parts are _told apart_ rather than where any one of them is worked, and a field there would leave
the rail's ask naming the gap and opening a page whose only way on is a card an operator has to discover
is a control.

- **The page resolves its part from the record, never from the world.**
  `PrDescriptionStore.partOfPullRequest` reads `pr_description_bodies`, the row `open_pr` wrote at
  the open — the same record the rail's ask is anti-joined against, read the other way round. Keyed
  off `plan_parts.pr_number` instead, the field would appear whenever the next world read happened to
  land, and never at all on a part whose branch the observer could not match: a page that silently
  offers nothing, which is the failure this whole section exists to remove.
- **A pull request that is not a part's draws nothing**, and its `POST` is refused. The read answers
  `originRef: null` rather than 404, because "this deployment did not open that for a part" is an
  answer and not an error.
- **A rewrite starts from what stands.** **Rewrite it** opens the field holding the current
  version's text, because a rewrite is usually a correction and retyping the rest of it is the cost
  that stops one being made. A first description, or **Write your own instead** over the agent's,
  starts empty.
- **The plan board keeps the standing, and only the standing.** Each part with an open pull request
  carries an amber `Describe it →` tag or the plain words `Described`, because the board is where an operator reads which
  of five parts wants a sentence without opening five pages. The card is the way to the page; the
  words are a reading on it. → [cockpit](cockpit.md#it-is-written-where-the-change-is-read)

### The rail asks for it, and nothing waits on the answer

Holding nothing up is not the same as being invisible. A description that is only ever offered on the
goal page is one an operator finds by going and looking, and the parts nobody described are exactly
the ones nobody went and looked at — the gap is on the pull request where a reviewer can see it, and
nowhere the person who could close it is.

So a part whose pull request is open and which nobody has described is an ask on the
[needs rail](needs-you.md), kind `describe`. It is **`yours` and never `blocking`**:
nothing on the fleet is waiting on it, no slot is held, and the rail's group means a held slot. It is
`next` rather than `later` for the one reason that matters here — the pull request is already open and
already spending a reviewer's hour, so it is not an ask that keeps.

**It is raised off `pr_description_bodies`, never off `plan_parts.pr_number`.** The body record is
written by `open_pr` itself, so the ask exists the moment the pull request does. The part's `pr_number`
is a _reading of the world_, filled in by a later cycle that matched the branch: asked there, the ask
appears whenever the next world read happens to land, and not at all for a part whose branch the
observer could not match — an ask that silently never appears, which is the failure this whole section
exists to remove. `PrDescriptionStore.undescribedOpenParts` is the anti-join; `buildStateSnapshot`
makes the one cut the store cannot, dropping the parts whose pull request has since merged or closed,
because a change already reviewed is not one anybody is going to describe.

**The ask carries the act, not just the situation.** Its card says what the gap is and then presses
through to the field: the ask draws the pull request's own description card — **Describe it**, **Reveal
the agent's draft**, **Use the agent's**, **Hand it to the agent** — so it is answered where it is
asked, focus mode included, with the pull request's page one `Ref` away for reading the change. An ask
that described the gap and left the operator on a page without it would be the same failure one layer up
from the one this section exists to remove — the gap named where the person who could close it can see
it, and no way from there to closing it.

**One sentence of why, and nothing else.** Where nobody has written a description the card says _"You're
about to ask someone else to review this — spend the time making that easier for them"_ and then the
field. The ask's body is the card alone: the part's title repeated the ask's own heading, and paragraphs
explaining what the gap costs and how to fill it would be reading time spent before the writing it asks
for.

### The agent's draft

The agent writes a body at `open_pr` — the bullet list above, checked by `prBodyRefusal` — so its
description exists the moment the pull request does and nobody waits for one. What differs is where it
goes: `open_pr` records it in `pr_description_drafts` and opens the pull request with the plan above the
footer instead.

- **Hidden until asked for.** The pull request's page offers **Reveal the agent's draft**, so the
  operator can write first and read the agent's account after — or not at all. The read carries the
  draft as `draft`; hiding it is the cockpit's, because it is a reading order, not a secret.
- **Used on a press, at once.** **Use the agent's** (`POST /api/prs/:number/description/handoff`)
  stamps `handed_at`, and `PrDescriptionDesk` puts the text above the footer on the next pulse. It is
  pushed as the agent's, with no `HUMAN_NOTE`: the mark says a person answers for the prose, and here
  nobody did. Nothing stamps it by itself, so an unchosen draft never reaches the pull request —
  unless the operator has turned on `autoUseAgentDescriptions` (off by default), which is that press
  made once for every pull request: `open_pr` stamps `handed_at` as it records the draft. It is the
  operator's standing choice, so it is still not a backstop the harness chose.
- **The press answers the rail's ask.** `undescribedOpenParts` leaves out a handed-over part, so the
  `describe` ask goes as soon as the operator has decided who writes it. An unchosen draft does not
  answer it.
- **No draft, one is written.** An agent that sent no body leaves nothing to use, and the page offers
  **Hand it to the agent** instead. The press writes the row empty and rule `pr-describe` dispatches one
  read-only agent on `issue:<n>:describe:<pr>` (a detached checkout under `describe/pr/<n>`), which
  answers through `pr_describe` under the same rules. A run that ends without writing is dispatched
  again under the ordinary cooldown.
- **The operator's own version outranks it.** A hand-over is refused once a version exists, and
  `unpushedDrafts` skips any part that has one — **Write your own instead** stays on the page, and
  what they write replaces the agent's body on the next pulse. `pendingDrafts` skips it too, so a
  hand-over the operator then answered themselves dispatches no agent whose draft could never ship.
- **Whose description stood is counted, and reaches the pool.** A part's first version is a
  person's; a hand-over on a part nobody described — pressed or by `autoUseAgentDescriptions` — is the
  agent's. A revision is not a second choice. Locally, the ledger counts the first as an act and the
  press is `pr-description.accept`. → [usage-metrics](usage-metrics.md#who-decided)

### The field is free, and the four questions are hints

`descriptionRefusal` (`src/pr/prDescription.ts`) asserts two things: not empty, and under
`PR_DESCRIPTION.maxChars`. That is a bound, not a shape, and the contrast with `prBodyRefusal` two
sections up is deliberate.

Those rules exist because asking an agent for a shape does not work — asked for five bullets, agents
write five paragraphs with a dash in front of each. A person writing about a change they read is not
that party. A refusal that bounced their prose for a semicolon would teach them to write for the
checker, and the value here is in what the writing makes them notice, which nothing about a Flesch score
is about.

Four questions sit beside the field as prompts — the four a reviewer has to be able to answer for
themselves, and none of which the bullets above a pull request answer: _is this what we asked for_,
_what can't be undone if this is wrong_, _what's missing_, _how far does it reach if it's wrong_
(`DESCRIPTION_PROMPTS`, `src/pr/prDescription.ts`). They are **hints and never four boxes**: four inputs make the form the task, and a question with nothing to
say under it gets an answer anyway. Beside it they do the one job worth doing — an operator who
cannot answer one notices before a reviewer does.

Once a description is written, the harness answers the same four questions from the diff, in its own
marked block under it ([pull-request-answers](pull-request-answers.md)). The operator writes first, so
the answers never stand in for the thinking the description exists for.

### It contradicts, it never drafts

The operator may hand the description to their **own** Claude Code, over the deep link the validation
bench already uses ([validation](validation.md#starting-a-run-from-the-cockpit)). That session reads what
they wrote and the diff it is already sitting on, and reports through `description_read` and
`description_check` on the [desktop channel](tool-channel.md#the-desktop-channel).

The _argument_ has to be that session rather than a dispatched one. What follows a report is an
**argument** — the session says the diff contradicts a sentence, the operator says the throw is behind
a flag that defaults off, the session checks and concedes — and that exchange is worth having only at
conversational speed. A fleet agent answers on the pulse, queued behind the headroom cut, its reply
arriving as a row on a surface the operator has to go back to; three rounds of that is an afternoon.

The _first reading_ is not an argument, and most operators never have the time to start one. So the
fleet reads every description once by itself ([below](#every-description-is-checked-without-asking)),
and the desktop session stays the place to push back on what it found. The fleet's tool is a separate
one, `description_review`, never `description_check`: it can mark only the pull request it was
dispatched for, and it carries **the same invariant** — findings, never text.

### Every description is checked without asking

Rule `pr-description-check` (`src/dispatcher/rules/prDescriptionCheck.ts`) dispatches one read-only
agent on `issue:<n>:describe-check:<pr>` (a detached checkout under `describe-check/pr/<n>`) for the
**newest** version of every part's description that nobody has checked and whose pull request is still
open — `PrDescriptionStore.uncheckedDescriptions`. The prompt carries the operator's text verbatim and
the version id; the agent reads `git diff` and answers through `description_review`, which records onto
that version exactly as `description_check` does (`recordCheck`, addressed by id).

- **One round per version.** A checked version is never dispatched for again, whoever checked it — a
  desktop session's check counts. A rewrite is a new, unchecked version and is read again.
- **The attempt cap is per version.** The origin is per pull request, so the cooldown is handed only the
  decisions made after the unchecked version was authored (`DescriptionAwaitingCheck.authoredAt`): earlier
  versions' checks neither exhaust the three attempts nor hold a quick rewrite in cooldown. A version whose
  dispatches keep ending without a report still stops at the cap, and raises one `escalate_to_human`.
- **It is told not to be picky.** Wording, style, length and details a reviewer would not miss are not
  findings. An empty list is the ordinary result.
- **It is refused outside its own dispatch.** `description_review` answers an error to any origin that
  is not `issue:<n>:describe-check:<pr>`, and to a version id that is not a description of that pull
  request.
- **A run that ends without reporting is dispatched again**, as `pr-describe`'s is.
- **An upgrade checks what is already there.** Every unchecked newest version on a still-open pull
  request is read once after the rule ships. Only open ones: a merged change is past its review.

### What the check raises

The findings are drawn under the description on the pull request's page, where they already were for
a desktop check; until one lands the panel says an agent is reading it. The rail raises one row per
checked newest version **that found something** — `CockpitState.descriptionFeedback`, filtered to open
pull requests in `buildStateSnapshot`:

- **`description_wrong`** — at least one `contradicted` finding. The description says something the
  diff does not do; urgency `next`, because it wants fixing before a reviewer meets it.
- **`description_note`** — `gap` findings only. Nothing said is wrong, but the diff raises something a
  reviewer may want told; urgency `later`, a low-priority note the operator may take or leave.

A clean check raises nothing. A rewrite takes the row with it, because the row reads the newest
version and a new version is unchecked.

### Leaving it as is

A finding is the check's opinion, not a ruling, and the operator may disagree. **Leave it as is**
under the findings stamps `dismissed_at` on that version (`POST /api/prs/:number/description/dismiss`,
idempotent) and the rail row goes: `descriptionFeedback` skips a dismissed version. The findings stay
drawn on the page, marked as left as is, so what the check said is still readable. The stamp is per
version — a rewrite is a new, undismissed version, and **a re-check of the same version clears it**
(`recordCheck`), because a new reading is new findings the operator has not yet seen. The press is
`prDescriptions.dismissFindings`, addressed by pull request, and the desktop channel's
`description_dismiss` is the same press from the operator's own session — a stamp and no text. An
operator who agrees with a finding rewrites it, in the cockpit or [through their session](#relayed-through-claude-code).

**`description_check` takes marks and findings and no text, and that is the invariant.** A session that
hands back better prose gets it accepted, and then the pull request carries an account that reads as the
operator's and is not — which is strictly worse than an agent-written body, because that one is at least
_known_ to be an agent's. Every reason for the feature is gone and the surface still reads as though it
is working. There is no argument on the tool that could carry a description, the skill says never to
offer one, and the press is named **Check my description** rather than anything that suggests the
session produces it.

### Relayed through Claude Code

The operator may also _type_ their description in their own Claude Code session — answering the
`describe` ask from `/lubbdubb:next`, or a rewrite after a check — and the session saves it with
`description_write` on the desktop channel. It is the same act as the field on the pull request's
page: a new version, written under `config.userId`, pushed with `HUMAN_NOTE`.

**It is checked in the same conversation, not on the next pulse.** The operator is already talking to
a session sitting on the repository, so waiting for rule `pr-description-check` to dispatch an agent
would turn instant feedback into a row they have to come back for. `description_write` answers with
the new version's id and a `checkNow` block — the `git diff` of the pull request's branch against its
base from the last world snapshot (base falling back to `defaultBranch`; null where the pull request is
not in it) — and the `describe`, `next` and `fleet` skills tell the session to read it and report
through `description_check` straight away. A version checked there is never dispatched for (one round
per version), so the fleet's check is only the fallback for a session that did not report.

**The channel may carry the operator's words; it must never produce them.** That is the invariant
above, moved one step: `description_check` still takes no text, and `description_write` takes only
text the operator typed in the conversation, passed verbatim. Nothing can enforce that mechanically —
the harness cannot tell a person's sentence from a session's — and the cockpit cannot either: an
operator can paste anything into the field. What the cockpit adds is friction, not proof. So the rule
lives where the session reads it: the tool's description and argument, the `answerWith` the `describe`
ask hands over, and the `next`, `fleet` and `describe` skills all say never to draft, suggest, tidy or
complete one, and that a description the operator wants written for them is **the agent's draft**,
taken on the pull request's page where it is labelled as the agent's.

**Every version records where it was entered**, as `pr_descriptions.written_via` — `cockpit` or
`claude-code`. A row with no value reads `cockpit`. A version relayed through a session is still a
person's for every reading of it — the mark, the pool's "who decided", the ask it answers — and the
column exists so that claim can be audited rather than assumed.

### A check is findings, not four answers

`description_check` takes a list of findings and no marks.

The four questions are **hints under the field**. A check keyed _by_ them — one mark
per question — quietly makes them the schema: it can report on four things, and
everything else a session notices reading a description against its diff has nowhere
to go. That is most of it. A rename the description does not mention, a claim about a
re-export the index contradicts, a behaviour change buried in a sentence about
something else: none of those is one of the four, and all of them are why the check
exists.

So a finding stands on its own. It carries a `kind` and a note, and a `question` only
where it happens to be one of the four — which is worth recording, because "the diff
raises this and the description does not answer it" is a real finding, but it is one
finding shape among others rather than the frame.

Two kinds, and they are not the same defect:

- **`contradicted`** — the description asserts something the diff does not do. This
  is the one to say first: it means the pull request would have carried a false
  sentence under a person's name into somebody's review.
- **`gap`** — the diff raises something the description does not. A reviewer left to
  find it out for themselves, which is worse than nothing said and better than
  something untrue.

`descriptionStanding` derives one word from them — `unchecked`, `clean`, `gaps`,
`contradicted` — and is derived rather than stored so there is no second record to
disagree with the first. `contradicted` outranks `gaps` wherever both are present.

**A clean check is not an unchecked description.** An empty finding list with
`checkedAt` set says a session read it against the diff and it stood up; a null
`checkedAt` says nobody looked. Folding them together loses the whole reading, and it
is the one the operator most wants to see.

**A re-check replaces the reading.** Two sessions over one text are two readings of
it, and appended they read as one session that found twice as much.

## Which pull request a version is for

`pr_descriptions.pr_number` is the pull request a version was written for. It is stamped at the
write from `pr_description_bodies` — the record `open_pr` writes at the open, which is the only
mapping either direction reads — and is **null** where the part has no pull request open.

Null is not unknown: it means _the part's current pull request_, whichever that turns out to be. A
description written from the plan sheet before the part has opened anything is pushed to the first pull
request that opens, as [it is written against an open pull
request](#it-is-written-against-an-open-pull-request-never-before-one) allows, and is why the part, not
the pull request, stays the key of the table.

So every read of a version is scoped to the part's current pull request: in scope when the version
names that pull request, or names none. The scope is composed once in `src/store/prDescriptions.ts`
rather than spelled out at each of the eleven reads, because one read left unscoped reads an earlier pull request's state as
the current one's on exactly one surface and nothing typechecks that. The join to `pr_description_bodies` is a **left**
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
for the first pull request ([usage-metrics](usage-metrics.md)). That is a count, not a decision, and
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
([usage-metrics](usage-metrics.md)).

So `version` is not "the nth rewrite of this pull request's description", and nothing drawing it for
a person may read it that way: a second pull request described once holds version 2 with no history
behind it. What a reader wants there is the length of the chain in scope, which is what the pull
request's page counts.

An earlier pull request's versions are kept. The table is append-only because what shipped on a pull
request stays readable after it has been rewritten, and deleting them on a new open would discard the
text that shipped.

### A version owed to a pull request that was replaced

A version written for the first pull request and never pushed — written while it was open, then the
part restarted before the next pulse — is pinned to that pull request and drops out of the push for
good: never pushed, and never stamped `pr_closed_at` either, because nothing closes a pull request
that is only no longer the part's.

That is deliberate, and it is the answer [a closed pull request](#a-closed-pull-request-is-owed-nothing)
gets by another route: a pull request nobody is going to review is owed nothing. The alternative is
writing text somebody wrote about one diff onto a different one.

## What the check reads besides the diff

The description check is also handed the stored signal entries on the goal's feature and module and the
unscoped ones, appended to its prompt, and may raise a `gap` tagged `reach` or `missing` from one. How
and what it reads is [signals](signals.md#who-reads-them-at-review).

## The answers under it

Once a pull request is described, the harness answers the four questions under the description, in a
marked block inside the footer. `descriptionInBody` drops that block as it drops the plan, so it is
never adopted as the operator's text, and every description push composes it back in. That is
[pull-request-answers](pull-request-answers.md).
