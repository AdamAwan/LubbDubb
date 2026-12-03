# Proposal — bosses: ownership at every level

**Status: under discussion.** The first level, the FeatureBoss, is built as the
[feature supervisor](../spec/22-feature-supervisor.md); what follows is what is left. The names are
placeholders.

## The problem

A supervisor per goal ([02](../spec/02-supervisor.md)) gives one piece of work an owner, and a
feature supervisor ([22](../spec/22-feature-supervisor.md)) gives a feature's requirements one.
Nothing yet owns a module's architecture and conventions, so architecture is decided goal by goal and
two features in one module can drift apart.

## Direction

Three levels of owner, mirroring how a team is usually run — leads own modules, seniors own
features, individuals own goals:

| Level       | Owns                                                     | Decides                                                                                              | Built                                                           |
| ----------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| ModuleBoss  | One module: its architecture and conventions             | How things are built in the module, so every feature in it is consistent; conflicts between features | No                                                              |
| FeatureBoss | One feature: its requirements and the reasoning for them | What the feature must do, kept current as information arrives                                        | The feature supervisor ([22](../spec/22-feature-supervisor.md)) |
| GoalBoss    | One goal — today's supervisor                            | How the goal is delivered and proven                                                                 | The supervisor ([02](../spec/02-supervisor.md))                 |

The fleet supervisor ([19](../spec/19-fleet-supervisor.md)) stays as it is, for news no module owns.

### Context flows down, questions flow up

As a feature supervisor's notes are handed to its goals, a ModuleBoss's notes (its decisions on
architecture and conventions) would be handed to every feature supervisor in its module, and a
change would wake them. A feature supervisor that cannot answer a goal's question would ask its
ModuleBoss before passing it to the overseer.

Only what nobody above knows reaches the overseer — and that is a **gap**: it would be recorded with
what was missing, so the source can be connected and the same question is not asked twice
([mission](../mission.md#what-the-overseer-does), [roadmap stage 5](../roadmap.md#5--close-the-gaps)).
Today a question a feature supervisor passes on reaches the overseer as the goal's card, and nothing
records it as a gap.

### What a ModuleBoss does

It never dispatches work and never picks a move, as a feature supervisor does not. It raises
conflicts between features, and between a feature and a company goal, and proposes ideas the
sources point to, each a card on Needs you with its source.

### Who owns what

The feature is answered by the `featureOf` extension slot ([22](../spec/22-feature-supervisor.md#which-feature)).
A module would be answered the same way, with the item's Azure DevOps area path as the default.

An item with no feature or module would be owned by the level above it that exists, and the overseer
told it has no owner. Today a goal with no feature simply asks the overseer, as it did before.

## Options weighed

- **A FeatureBoss only.** Built. Gives features an owner and covers most course-correcting, but
  leaves architecture decided goal by goal.
- **All three levels (recommended).** The ModuleBoss is what keeps features consistent with each
  other, which is the point of having leads.
- **One central brain for everything.** Rejected: it would hold far more than one turn can read, and
  ownership is the thing that keeps each boss's context small enough to be good.

## Open questions

- **Budget.** A per-level wake budget, as `supervisor.featureWakesPerHour` is for features, for the
  ModuleBoss.
- **What wakes a ModuleBoss** besides news from below and inbox items on its area: a schedule, a
  release, a new feature in its module?
- **Overriding a boss.** The overseer should be able to correct any boss's notes directly; a
  correction there is also a gap. Today a feature supervisor's notes are shown read only.
- **Names and personas.** ModuleBoss, FeatureBoss and GoalBoss are placeholders; the levels may get
  personas, little characters, once more than one is built.
