---
summary: 'A pull request shows the plan it was built from until somebody describes it'
owns:
  - src/pr/prPlanBlock.ts
---

# 36 — A pull request shows its plan until it is described

v1 opened every pull request with the footer alone, and left the body empty until the operator
described it ([v1 07](../v1/07-pull-requests.md#it-is-written-against-an-open-pull-request-never-before-one)).
That left the operator with a diff and no account of what it was meant to do. Reading the change
against what was **asked** is the review. So v2 puts the part's plan above the footer at the open,
and the description replaces it. This changes only what the body holds before a description. The rest
of v1 07 and [27](27-pull-request-descriptions.md) stands.

## Invariants

- **A part's pull request opens with its plan above the footer**: the plan's diagnosis, the part's title, its acceptance and its scope, each only where set. A pickup with no plan opens with the footer alone. → [§](#what-it-shows) · `test/openPrBody.test.ts`
- **The plan is never the description.** It is fenced by `<!-- lubbdubb:plan -->` markers, and `descriptionInBody` drops the fence, so a body read back off the provider never adopts the plan as a person's text. → [§](#it-is-not-a-description) · `test/openPrBody.test.ts`
- **A description replaces it.** The description, a handed-over draft included, is composed onto the recorded footer, which does not carry the plan. → [§](#it-is-not-a-description) · `test/openPrBody.test.ts`
- **The agent's draft stays hidden.** The plan is what was asked, written before the code. The agent's account of what it did is still only shown on a press. → [§](#why-the-plan-and-not-the-draft) · `test/openPrBody.test.ts`

## What it shows

`renderPlanBlock` (`src/pr/prPlanBlock.ts`) writes a note saying nobody has described the change yet,
then up to four short sections: **The problem** (the plan's diagnosis), **This part** (its title),
**Done when** (its acceptance) and **Where** (its scope). `open_pr` puts it above the footer. The
footer it records in `pr_description_bodies` is the footer alone.

## It is not a description

The plan sits inside the `<!-- lubbdubb:plan -->` / `<!-- /lubbdubb:plan -->` fence.
`withoutPlanBlock` removes it before `descriptionInBody` reads what is above the footer. So the
adoption desk ([v1 07](../v1/07-pull-requests.md#a-description-written-on-the-provider-is-adopted))
sees nothing to adopt on a fresh pull request, and the `describe` ask stays raised. An operator who
writes on the provider and leaves the plan in place has only their own words adopted, and the next
push drops the plan.

## Why the plan and not the draft

v1 kept the plan away from the description because writing from the plan is writing second-hand
([v1 07](../v1/07-pull-requests.md#it-is-written-against-an-open-pull-request-never-before-one)).
That still holds for the **writing**. This is about **reading**: the plan is the question, and the
diff is the answer. A reviewer who holds both can tell whether the answer fits. The agent's draft is
a second answer from the party with most reason to be wrong, so it stays behind its press.
