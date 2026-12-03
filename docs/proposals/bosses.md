# Proposal — bosses: ownership at every level

**Status: ModuleBoss agreed, not built.** The first level, the FeatureBoss, is built as the
[feature supervisor](../spec/22-feature-supervisor.md); what follows is what is left, and the ModuleBoss
design below is agreed. The names are placeholders.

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

It never dispatches work and never picks a move, as a feature supervisor does not. It keeps the
module's architecture consistent: it tells a goal's or a feature's supervisor where work drifts from
the module's conventions, and raises conflicts between features, and between a feature and a company
goal, each a card on Needs you with its source.

### Who owns what: only the extension

The feature is answered by the `featureOf` extension slot ([22](../spec/22-feature-supervisor.md#which-feature)).
A module is answered **only** by a project's extension, through a new `moduleOf` slot: there is no
built-in default. No extension filling it, no modules, and everything works as it does today.

A module is not a tracker item, so the slot answers its name and the path of its document in the
product's repository, e.g. `{ module: "billing", doc: "docs/architecture/billing.md" }`, or
`{ module: null }`. LubbDubb keys each module's supervisor by an id of its own, kept beside the name.

A goal or feature with no module works as today: a question skips the missing level, and the cockpit
shows it has no module. No card is raised for it.

### Where its decisions live: the repository, and its notes

The module's document in the product's repository is the **source**. Other developers change it
too, so it is read fresh on every wake, never copied once. The ModuleBoss also keeps notes, as every
supervisor does, as its working memory: what it is watching, what it has raised, decisions not yet
settled.

When a decision settles, it suggests an edit to the module's document as a card, with the source;
nothing is written until the overseer accepts. It is handed down as the document plus its notes,
to every feature supervisor in the module and, through them, to each goal.

### What wakes it

| Event                       | Why                                                                                                      |
| --------------------------- | -------------------------------------------------------------------------------------------------------- |
| A feature's question        | One its feature supervisor could not answer; it answers or passes it on.                                 |
| A feature's notes change    | The feature's requirements moved; they may now pull against the module's conventions.                    |
| A pull request in it merges | Merge, not open: much changes between the two. It reads what landed against its conventions.             |
| Work reaches an environment | What is running changed; a convention can be checked against it.                                         |
| A new feature in its module | So the feature starts with the module's conventions.                                                     |
| A shared inbox item on it   | As a feature hears shared entries on its stories ([22](../spec/22-feature-supervisor.md#inbox-entries)). |
| A weekly timer              | A look across its features for conflicts nobody's news raised.                                           |
| Its own cards answered      | As every supervisor.                                                                                     |

Budget: `supervisor.moduleWakesPerHour`, default 4 — below a feature's 6, since merges and the weekly
look add wakes.

## Options weighed

- **A FeatureBoss only.** Built. Gives features an owner and covers most course-correcting, but
  leaves architecture decided goal by goal.
- **All three levels (chosen).** The ModuleBoss is what keeps features consistent with each other,
  which is the point of having leads. It is the next level to build, as above.
- **One central brain for everything.** Rejected: it would hold far more than one turn can read, and
  ownership is the thing that keeps each boss's context small enough to be good.

## Open questions

- **Overriding a boss.** The overseer should be able to correct any boss's notes directly; a
  correction there is also a gap. Today a feature supervisor's notes are shown read only.
- **Names and personas.** ModuleBoss, FeatureBoss and GoalBoss are placeholders; the levels may get
  personas, little characters, once more than one is built.
