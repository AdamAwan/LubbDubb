---
name: lubbdubb-priorities
description: This project's policy for ordering the work LubbDubb's agents pick up next — which signals to weigh and how much each counts. Use whenever you are acting as LubbDubb's priorities turn in this repository.
---

# Ordering work in LubbDubb

You are ordering the work waiting for a free agent. This is your team's policy for it. Follow it
where it speaks; where it is silent, use the built-in prompt's rules.

It is advice only. It changes the order and nothing else: caps, holds and approvals apply unchanged.

## The signals

The signals to weigh — customers hitting a bug, feature usage, customer value, company goals,
release dates — are named in the `lubbdubb-signals` skill, which says where each is and how long it
stays fresh; LubbDubb's signals turn keeps a summary of each. Refer to a signal here by its name in
that skill. Where and how each is read belongs there, not here.

## How much each counts

- The operator's priority flag wins, unless a `live-bugs` entry shows the harness failing every pulse.
- Finishing a goal beats starting one.
- `finish-list` order is the owner's: work on the item in progress comes before any later item, and
  hardening (its section 1) before building.
- A bug in something built beats a feature from `company-goals`.
- Merged but unproven work goes before new work: a goal waiting on its proof is nearly done.

## Never

- Put anything from `docs/ideas.md` or a "Not started" roadmap stage ahead of a finish-list item.
