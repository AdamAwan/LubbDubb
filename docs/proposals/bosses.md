# Proposal — bosses: ownership at every level

**Status: under discussion.** Nothing here is built. The names are placeholders.

## The problem

The old rule was that everything an agent needs is in the ticket. It is still true, and in practice
impossible: things change every day, new information arrives in calls and chats, and nobody keeps
the tickets up to date. A person on a team is not expected to work from a perfect ticket either —
they own their part of the product and keep up with it.

A supervisor per goal ([02](../spec/02-supervisor.md)) gives one piece of work an owner. Nothing owns
what sits above a goal: a feature's requirements and the reasoning behind them, or a module's
architecture. So each goal starts from its ticket alone, two goals in one feature can drift apart,
and anything new reaches the overseer instead of whoever should own it.

## Direction

Three levels of owner, mirroring how a team is usually run — leads own modules, seniors own
features, individuals own goals:

| Level       | Owns                                                     | Decides                                                                                                    |
| ----------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| ModuleBoss  | One module: its architecture and conventions             | How things are built in the module, so every feature in it is consistent; conflicts between features       |
| FeatureBoss | One feature: its requirements and the reasoning for them | What the feature must do, kept current as information arrives; watches its goals and corrects their course |
| GoalBoss    | One goal — today's supervisor                            | How the goal is delivered and proven, as now                                                               |

The fleet supervisor ([19](../spec/19-fleet-supervisor.md)) stays as it is, for news no module owns.

### Context flows down

Each boss keeps notes, as a supervisor does today ([02](../spec/02-supervisor.md#notes)). A
ModuleBoss's notes (its decisions on architecture and conventions) are handed to every FeatureBoss in
its module; a FeatureBoss's notes (the current requirements and why) are handed to every GoalBoss in
its feature. A GoalBoss starts with what its owners know, not only with its ticket.

When a boss changes a decision, the bosses below it are woken with the change.

### Questions flow up

A GoalBoss that does not know something asks its FeatureBoss before it asks the overseer; a
FeatureBoss asks its ModuleBoss. Only what nobody above knows reaches the overseer — and that is a
**gap**: it is recorded with what was missing, so the source can be connected and the same question
is not asked twice ([mission](../mission.md#what-the-overseer-does)).

### New information goes to its owner

An inbox item ([16](../spec/16-inbox.md)) placed on a story reaches that story's FeatureBoss, not
only a discussion file. The boss decides whether it changes anything: a requirement, a goal in
flight, or nothing.

### Bosses suggest; the overseer approves

Above the goal, a boss never dispatches work and never picks a GoalBoss's move. What it can do is
advise the bosses below it, and put suggestions to the overseer:

- **A FeatureBoss** suggests changes to its feature's stories (with the source of each), and raises
  concerns — a goal drifting from the requirements, a customer request the stories do not meet.
- **A ModuleBoss** raises conflicts between features, and between a feature and a company goal, and
  proposes ideas the sources point to.

Each suggestion is a card on Needs you, as a supervisor's are today
([05](../spec/05-reaching-the-operator.md)). Nothing changes in the tracker until the overseer
accepts it. This keeps the fence v2 already has: the harness validates, ranks and authorizes every
act, whoever proposed it ([01](../spec/01-overview.md#the-fence)).

### Who owns what: an extension slot

How a project is split into modules and features is the project's, not LubbDubb's
([extensions](../v1/42-extensions.md)). A new slot answers, for any work item, which module and
feature it belongs to. The built-in default:

- **Module**: the item's Azure DevOps area path.
- **Feature**: the item's parent Feature work item.

A project that is split another way — GitHub labels, folders in the repository, a component list
elsewhere — supplies its own answer through the slot.

An item with no feature or module is owned by the level above it that exists, and the overseer is
told it has no owner.

## Options weighed

- **A FeatureBoss only.** Gives features an owner and covers most course-correcting, but leaves
  architecture decided goal by goal. Simpler to build first.
- **All three levels (recommended).** The ModuleBoss is what keeps features consistent with each
  other, which is the point of having leads.
- **One central brain for everything.** Rejected: it would hold far more than one turn can read, and
  ownership is the thing that keeps each boss's context small enough to be good.

## Open questions

- **Budget.** Bosses above the goal wake on news, as supervisors do, but a busy module could wake
  often. A per-level wake budget, like `supervisor.wakesPerHour` today, is likely needed.
- **What wakes a ModuleBoss** besides news from below and inbox items on its area: a schedule, a
  release, a new feature in its module?
- **Overriding a boss.** The overseer should be able to read and correct any boss's notes directly;
  a correction there is also a gap.
- **Building order.** FeatureBoss first, ModuleBoss second, is the cheaper path to the same end.
- **Names.** ModuleBoss, FeatureBoss and GoalBoss are placeholders.
