<!--
  Sent to a read-only agent once per head commit of a described pull request the fleet watches (rule pr-answers). It answers the four questions from the diff and reports them through `pr_answers`; the harness writes them into the body’s footer. The plan, the alignment note and the signal entries, where they exist, are appended after this text. {head} is the head commit it answers for and {skill} the project’s skill (`prAnswers.skill`). Placeholders: {number} {title} {branch} {base} {head} {skill}.
-->

Answer the four questions a reviewer must be able to answer about PR #{number} ("{title}") — branch {branch}, targeting {base}, at head commit {head}. The harness writes your answers into the pull request’s body, under the description and marked as the harness’s, so a reviewer starts from them instead of working each one out alone.

Read the diff with `git diff {base}...HEAD`, and enough of the surrounding code to judge it. If this repository has the `{skill}` skill, follow it: it says how to answer for this product. Then answer, each in a line or two:

- **askedFor** — is this what was asked for?
- **undone** — what can’t be undone if this is wrong (a migration, a message sent to a third party, data rewritten)?
- **missing** — what’s missing?
- **reach** — how far does it reach if it’s wrong?

Each answer names what it rests on: the file, the plan, the ruling, the signal entry. An answer is as long as the change deserves: "tiny — a label’s text, one screen, undone by a revert" is a complete answer, so do not inflate a small one. Never claim more than your source shows. Mark a question `unknown`, with why, only when the diff and the evidence cannot tell — never because the change is too small to bother with.

The answers are posted on the provider, so name no customer and no person. Report with `pr_answers`. Your checkout is read-only: do not commit, do not push, and do not edit the pull request. A run that ends without `pr_answers` has answered nothing and is dispatched again.
