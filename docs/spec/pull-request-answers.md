---
summary: "One agent answers the four questions under a described pull request's description, per head commit"
area: integrations
owns:
  - src/pr/prAnswers*.ts
  - src/mcp/tools/prAnswers.ts
  - src/dispatcher/rules/prAnswers.ts
  - src/dispatcher/rules/prConcerns/answersFix.ts
  - src/types/prAnswers.ts
---

# Pull request answers

A reviewer must be able to answer four questions about a pull request: is this what we asked for,
what can't be undone if this is wrong, what's missing, and how far does it reach if it's wrong. The
description field names them as hints
([pull-request-descriptions](pull-request-descriptions.md#the-field-is-free-and-the-four-questions-are-hints)),
and [signals](signals.md#who-reads-them-at-review) gives reviewers signal entries as evidence; left
there, every reviewer would work each one out alone.

The harness answers them. Once a pull request the fleet watches has a description, one read-only agent answers
all four from the diff, each naming what it rests on, and the harness writes the answers into the
body under the description, marked as its own. The person still writes the description, and writes
it first. The answers sit under it.

## Invariants

- **Every described pull request the fleet watches is answered**: one the harness opened, and one a person opened and tagged for watching, whether or not it maps to an issue, a goal, a feature or a module. → [§](#which-pull-requests) · `test/prAnswers.test.ts`
- **Answers are written only to a pull request that has a description.** An undescribed one the harness opened keeps its plan block and carries no answers. → [§](#which-pull-requests) · `test/prAnswers.test.ts`
- **The block is never read back as a description.** `descriptionInBody` drops it, so the adoption desk never adopts it as a person's text. → [§](#the-block) · `test/prAnswers.test.ts`
- **One block per pull request, replaced on re-answer, never appended.** A new head commit re-answers once. A closed pull request is owed none. → [§](#once-per-head-commit) · `test/prAnswers.test.ts`
- **A description push keeps the block.** `PrDescriptionDesk` composes the block into every body it writes, so rewriting a description does not drop the answers. → [§](#the-block) · `test/prAnswers.test.ts`
- **An answer rests on something or is `unknown` with why.** `pr_answers` refuses an answer without what it rests on, and refuses outside its own dispatch. `unknown` is drawn as unknown, so silence never reads as "nothing". → [§](#the-tool) · `test/prAnswers.test.ts`
- **The light is drawn from `level`, never from the answer's text**, and the agent never types it. → [§](#the-block) · `test/prAnswers.test.ts`
- **The verdict carries the meaning without the light**: colour is never the only signal. → [§](#the-block) · `test/prAnswers.test.ts`
- **An answer past a configured bound is refused, not cut.** → [§](#the-tool) · `test/prAnswers.test.ts`
- **An `unknown` has no level** and is drawn ⚪ with why. → [§](#the-tool) · `test/prAnswers.test.ts`
- **A row recorded before `level` and `verdict` existed still renders**, without a light, until its next head commit is answered. → [§](#the-block) · `test/prAnswers.test.ts`
- **`lookAt` is a list of repository paths, or nothing**: at most ten, each one file or folder without spaces, cleaned of a leading `./` or `/` and a trailing `/`; anything else refuses the whole call. → [§](#the-tool) · `test/insightsTriageAim.test.ts`
- **A `fix` is accepted only on an answer short of `clear`**, never on `unknown`. → [§](#the-tool) · `test/prAnswers.test.ts`
- **Fixes the answers name on the current head send one code agent to the branch of a pull request the harness opened**, never to one a person opened; answers on an older head send nothing. → [§](#striving-for-green) · `test/prAnswers.test.ts`
- **Every round of fixes on a pull request counts toward one attempt cap**: the origin is `pr:<n>:answers-fix`, not per head, so the loop escalates once and stops. → [§](#striving-for-green) · `test/prAnswers.test.ts`
- **With `prAnswers.enabled` off the body is unchanged**: no dispatch, no block, and a description push writes none. → [§](#configuration) · `test/prAnswers.test.ts`

## Which pull requests

Rule `pr-answers` reads the dispatch world, so a pull request is a candidate only while the fleet
watches it ([pull-requests](pull-requests.md#watching)) and it is not somebody else's
([pull-requests](pull-requests.md#whose-pull-request-is-it)). That covers two kinds:

- **One the harness opened** (it has a body on record in `pr_description_bodies`). It is described
  when its live body carries text above the footer that is not the plan block
  ([pull-request-descriptions](pull-request-descriptions.md#before-it-is-described-the-plan)) — the operator's description or a handed-over draft — or
  when one is recorded and not yet pushed.
- **One a person opened and tagged for watching.** There is no description record, because the
  harness does not own the body. Its body is the description: it is described when it carries
  anything besides the answers block.

`prsOwedAnswers` (`src/pr/prAnswers.ts`) is the one predicate. It also needs the provider to have
read the body and the head commit; where either is missing the pull request waits.

The timing is deliberate. Answering at the open would be sooner, but would let the person skip the
thinking the description exists for ([mission](../mission.md): the person writes the pull request
description). So the answers follow the description, never lead it.

## Once per head commit

The origin is `pr:<n>:answers:<head>`, not an `issue:<n>:…` family, because a pull request a person
opened may map to no issue. Carrying the head commit in the origin makes the ordinary cooldown and
attempt cap count per commit: a push starts a fresh round, and a commit nobody could answer escalates
once and stops. While an answers agent is on a pull request, no second one is dispatched for it, even
if its head moves.

The checkout is detached and read-only (`answers/pr/<n>`).

## What the agent reads

Always the diff. That is enough to answer every question in proportion: a change to a label's text
reaches one screen, is undone by a revert, and says so in a line.

Where the pull request maps to an issue, three more are appended to the prompt, never interpolated,
and none is required:

- the plan the work was built from (`currentPlanSummary`);
- the alignment note — the feature's ruling, declared conflicts, the module's conventions
  ([feature-supervisor](feature-supervisor.md#building-to-the-ruling));
- the stored signal entries ([signals](signals.md#who-reads-them-at-review)).

The project's part is the `lubbdubb-pr-answers` skill (`prAnswers.skill`): what is irreversible in
this product, how to judge reach, where to look. Without it the built-in prompt's rules apply. The
template is in [`docs/project-skills/`](../project-skills/README.md#lubbdubb-pr-answers).

How to fill `level` and `verdict`, and the configured bounds, are appended to the prompt after the
template (`answersFormNote`), so an operator's override of `pr-answers` still hears them. The built-in
default is `stop` for something a revert does not undo or a path every customer uses; when each level
applies in a product is the project's, in its skill.

The prompt tells the agent an answer is as long as the change deserves — "tiny" with its reason is
complete — and that `unknown` is for what the diff and the evidence cannot tell, never for a change
too small to bother with. It names no customer or person, because the block is posted on the
provider.

## The tool

`pr_answers` takes four fields — `askedFor`, `undone`, `missing`, `reach` — each either `level`,
`verdict`, `answer` and `restsOn`, or `unknown` with why. An answer short of `clear` may also carry
`fix`: a small change on the branch that would make it `clear` ([striving for green](#striving-for-green)). `level` is `clear` (take it as read), `look`
(worth a read) or `stop` (read before merge). `verdict` is a few words that stand alone: "Nothing.",
"Yes, one difference.". It refuses:

- a run not dispatched on a `pr:<n>:answers:<head>` origin;
- a field with neither, or both an answer and `unknown`;
- an answer without what it rests on, without a `level`, or without a `verdict`;
- an `unknown` with a `level`, or with a `fix`;
- a `fix` on a `clear` answer;
- a field past its bound: `answer`, `unknown` and `fix` past `prAnswers.maxAnswerChars`, `verdict` past
  `prAnswers.maxVerdictChars`, `restsOn` past `prAnswers.maxRestsOnChars`. The refusal names the
  limit; nothing is cut.

The bounds were a fixed 600 characters a field until answers ran to about 400 words on a real pull
request and reviewers skipped them. Advice in a skill could not bound them; the refusal does.

It also takes `lookAt`, optional: the files or folders, repository-relative, a reviewer should read
closely — where the change is most likely to be wrong. It is where the answers say where to look
([mission](../mission.md#principles): review is triaged), as paths rather than prose, so that
[Insights](insights.md#did-review-triage-point-the-right-way) can check it against where review
found faults. It refuses more than ten (`PR_ANSWERS.maxLookAt`), and an entry that is not a path.

It records the answers in `pr_answers` against the pull request and the head commit the dispatch was
for, replacing any earlier row; `lookAt` in its `look_at` column.

## The block

`renderAnswersBlock` writes the answers inside `<!-- lubbdubb:answers -->` /
`<!-- /lubbdubb:answers -->` markers, headed as the harness's and naming the commit it read, as a
table, one row a question:

|     | Question        | Answer                                                                                            | Rests on                 |
| :-: | :-------------- | :------------------------------------------------------------------------------------------------ | :----------------------- |
| 🟡  | **Asked for?**  | **Yes, one difference.** An empty export is skipped with a warning, not refused as the plan says. | Plan part `export-rules` |
| 🟢  | **Can’t undo?** | **Nothing.** No migration, stored data or third-party message. A revert undoes it.                | The diff, 7 files        |

The light is drawn from `level` — 🟢 `clear`, 🟡 `look`, 🔴 `stop` — and an `unknown` is ⚪
**Unknown.** with why. A reviewer reads down the lights to see which of the four needs reading; the
bold verdict says the same in words, so the table still reads without colour. Questions carry short
labels (`Asked for?`, `Can’t undo?`, `Missing?`, `Reach?`) so the row stays one line. Each cell is one
line with pipes escaped. A row recorded before `level` and `verdict` existed is drawn with no light and
no verdict; it is replaced when the next head commit is answered, not re-answered for its own sake.

Where `lookAt` names paths, a last line 👀 **Read closely:** lists them as code. The block never
carries a `---` rule (the table's separator row uses `:-:` and `:--`), so it cannot be taken for the
footer's.

`withAnswersBlock` puts it:

- on a pull request the harness opened: inside the footer, above the sign-off marker and the
  automation note, so it sits under the description and its human mark;
- on one a person opened: at the end of their body. Only the block is ever replaced; the rest of
  their text is left as it was.

`PrAnswersDesk` writes recorded answers onto the live body on the pulse, and stamps them pushed. It
leaves a pull request with a description or draft still owed to `PrDescriptionDesk`, which composes
the block into the body it pushes. That is what keeps a rewritten description from dropping the
answers. A closed or merged pull request's row is dropped.

`descriptionInBody` removes the block before it reads what is above the footer, so the adoption desk
([pull-request-descriptions](pull-request-descriptions.md#a-description-written-on-the-provider-is-adopted)) never adopts the
harness's answers as a person's description.

## Striving for green

The answers say where a pull request falls short; on one the harness opened, it can often close the
gap itself. So an answer at `look` or `stop` may name a `fix`: the missing test or spec update, a
difference from the plan the plan settles, a feature flag that bounds the reach, a down migration
that makes it undoable. Any of the four questions can carry one: reach and what can't be undone are
often the change's nature, but not always.

The aim is green, not perfect. The answers agent names a fix only where it is cheap next to what it
buys and stays inside what was asked; a difference that is a decision for a person, or a reach that
is the point of the change, gets none, and an answer with no fix is left amber. The fixing agent's
prompt says the same: a fix bigger than it looked is left and reported, not chased.

Rule `pr-answers-fix` is a PR concern, last of them: review, CI and the base come first. It fires
when the answers recorded for a pull request's **current** head name a fix (`answerGaps`,
`src/pr/prAnswers.ts`), and dispatches one code agent on the pull request's branch with the answers
that named them appended (`answerGapsNote`). Its push is a new head, which is answered again; answers
that come back green end it. Answers on an older head send nothing, so a push is always answered
before it is fixed again.

The origin is `pr:<n>:answers-fix`, per pull request rather than per head, so every round counts
toward one attempt cap and the loop escalates once and stops. A pull request a person opened has no
body on record and is never sent a fixing agent: its branch is theirs. Like every PR concern on a
goal, the move goes on the goal's menu and waits for its supervisor's pick
([moves](moves.md#the-menu)).

## Configuration

| Key                         | Default               | Meaning                                                                          |
| --------------------------- | --------------------- | -------------------------------------------------------------------------------- |
| `prAnswers.enabled`         | `true`                | Off: rules `pr-answers` and `pr-answers-fix` are inert and no body gets a block. |
| `prAnswers.skill`           | `lubbdubb-pr-answers` | The project skill the agent follows, where the repository supplies one.          |
| `prAnswers.maxAnswerChars`  | `240`                 | Longest `answer`, `unknown` or `fix` `pr_answers` accepts.                       |
| `prAnswers.maxVerdictChars` | `40`                  | Longest `verdict`.                                                               |
| `prAnswers.maxRestsOnChars` | `120`                 | Longest `restsOn`.                                                               |

## Not yet built

> **Not yet built:** the cockpit's pull request page does not draw the answers, the description
> check does not compare the operator's text against them, and neither the cockpit nor Insights reads
> `level` (for example, how often a `stop` was followed by a review finding). All are open questions.
