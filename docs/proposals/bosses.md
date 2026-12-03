# Proposal — bosses: ownership at every level

**Status: ModuleBoss built, first slice.** The FeatureBoss is built as the
[feature supervisor](../spec/22-feature-supervisor.md), and the ModuleBoss as the
[module supervisor](../spec/24-module-supervisor.md); both query the project's sources themselves.
The signals turn is the watcher that wakes them when a source changes ([20](../spec/20-signals.md#who-it-wakes)).
What is left is in each spec's _Not built yet_. The names are placeholders.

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
| ModuleBoss  | One module: its architecture and conventions             | How things are built in the module, so every feature in it is consistent; conflicts between features | The module supervisor ([24](../spec/24-module-supervisor.md))   |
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

### Sources: each boss queries them itself

**Built for the FeatureBoss and the ModuleBoss**: `sources.mcpConfig`, `sources.tools` and the
privacy rule in their wake messages ([22](../spec/22-feature-supervisor.md#sources),
[24](../spec/24-module-supervisor.md#sources)). The watcher below is built ([20](../spec/20-signals.md#who-it-wakes)).

[Signals](../spec/20-signals.md) keep one summary per signal, at most 2,000 characters, written by one
fleet-wide turn for the ranking and standup turns. That is right for ordering work and wrong for an
owner. A boss that keeps requirements, suggests a change to a story or raises a conflict with a
company goal needs the source itself: the whole objective, the customer's own words, the errors in
its own module. It must also name that source on every card ([mission](../mission.md#what-the-harness-does)).
One summary shared by every feature and module cannot carry that. A busy module's errors crowd out a
quiet one's, and a feature that needs the detail behind an objective gets a line.

So the bosses above a goal query the project's sources themselves, while they are awake.

| Level                     | Queries sources | Why                                                                                                            |
| ------------------------- | --------------- | -------------------------------------------------------------------------------------------------------------- |
| ModuleBoss                | Yes             | Weighs a module against company goals and across its features.                                                 |
| FeatureBoss               | Yes             | Keeps a feature's requirements current from what customers, usage and goals say.                               |
| GoalBoss                  | No              | Works from its brief: its feature's notes and its ticket. What it lacks, it asks up, and the boss looks it up. |
| Ranking and standup turns | No              | Keep reading the signals' summaries: they need a headline per signal, fast and cheap.                          |

Keeping goals off the sources keeps each goal's context small, and keeps what a goal is told passing
through an owner who knows what it needs.

#### How a boss reaches them

- **The project's MCP servers move from `signals.mcpConfig` to `sources.mcpConfig`.** A feature or
  module supervisor's turn gets them beside its own channel, still with `--strict-mcp-config`. The
  signals turn reads the same file. Empty: no boss reaches a source, and everything works as today.
- **Read only, by allowlist.** `sources.tools` lists the MCP tool names a boss may call. Any tool not
  listed is disallowed, so a server that can also write never writes through a boss. A skill cannot
  enforce this; config can.
- **The project says where things are.** The `lubbdubb-signals` skill already names each source and
  the query that reads it. The bosses read the same skill, and the skill says how to narrow a query
  to one module or one feature.
- **A card names what it read**: the source and the record within it, so the overseer can open it.

#### What wakes a boss on a source

**Built** ([20](../spec/20-signals.md#who-it-wakes)). A boss queries only while awake, so the signals
turn is the watcher:

- A signal's answer may split into **entries**, each naming the feature or module it concerns, as
  `moduleOf` and `featureOf` name them. An entry with no scope concerns everyone, e.g. company goals.
- When a refresh changes an entry, its owner is sent a **`source_changed`** event with the signal's
  name and the entry's headline. A module's entry wakes its ModuleBoss. A feature's entry wakes its
  feature supervisor. An unscoped entry wakes every ModuleBoss, which hands down what matters in its
  notes. Where no module exists, it wakes the feature supervisors.
- The headline is only the cue. The boss queries the source for the rest.

`source_changed` joins the ModuleBoss's wakes above and `FEATURE_EVENT_KINDS`
([22](../spec/22-feature-supervisor.md#what-wakes-it)).

#### Privacy

An inbox entry reaches a boss only once the overseer shares it
([16](../spec/16-inbox.md#private-until-shared)), so nothing private reaches a boss's notes and from
there a goal or a worker. A source can hold the same kind of thing: a customer's details, a private
call. So:

- **Listing a tool in `sources.tools` is sharing it.** The overseer decides which sources the bosses
  may read, as they decide which inbox entries are shared.
- **A boss never copies a person's details into its notes or a card**, as the signals prompt already
  says for summaries. What it hands down is its own account of what it read, plus the reference.

#### Cost

A query runs inside the boss's wake, so the wake is slower and costs more. It counts against the
level's wake budget, and the ten-minute turn limit holds. A source that refuses or rate-limits a query
is reported in the turn and not retried by the harness. Rarely-changing sources, such as company
goals, cost little: the boss reads them when it wakes, not on a schedule.

## Options weighed

- **A FeatureBoss only.** Built. Gives features an owner and covers most course-correcting, but
  leaves architecture decided goal by goal.
- **All three levels (chosen).** The ModuleBoss is what keeps features consistent with each other,
  which is the point of having leads. It is the next level to build, as above.
- **One central brain for everything.** Rejected: it would hold far more than one turn can read, and
  ownership is the thing that keeps each boss's context small enough to be good.

## Open questions

- **Sources for the fleet supervisor.** It owns news no module owns. Whether it queries sources too,
  or stays on the signals' summaries.
- **One allowlist or one per level.** A ModuleBoss may need sources a feature does not, such as
  company-wide error rates.
- **One skill or two.** Whether the sources a boss queries and the signals the watcher keeps stay in
  `lubbdubb-signals`, or split into a `lubbdubb-sources` skill.
- **Overriding a boss.** The overseer should be able to correct any boss's notes directly; a
  correction there is also a gap. Today a feature supervisor's notes are shown read only.
- **Names and personas.** ModuleBoss, FeatureBoss and GoalBoss are placeholders; the levels may get
  personas, little characters, once more than one is built.
