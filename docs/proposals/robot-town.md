# Proposal — Robot Town, in place of the pets page

**Status: under discussion.** Nothing here is built. It replaces most of [pets](../spec/pets.md), and
keeps every pet.

## The problem

Pets have stopped being fun, for reasons in the rules rather than in the drawings:

- **Eggs are hoarded.** Common pets arrive quickly, and at 8% and 2% the two rarest tiers hardly
  arrive at all. After the first few, an egg is most likely something you already have.
- **The actions that pay are not the ones that happen.** Merging work and finishing a goal earn
  nothing. One source, `claim`, is no longer collected, so the three pets only it gives can't be had.
- **Pets do nothing.** They hatch, grow and sit there.

## The idea

A town, built by what the fleet ships and lived in by the robots that ship it.

| In the town     | Is                                                            |
| --------------- | ------------------------------------------------------------- |
| An island       | A module                                                      |
| Its keeper      | That module's supervisor, in a captain's hat                  |
| A building      | A feature                                                     |
| A floor         | A goal in that feature                                        |
| A window        | A part of that goal                                           |
| A lit floor     | The goal's release watch came back clean                      |
| A small thing   | A goal with no feature                                        |
| The crew        | The robots on the goal line, with names and clothes           |
| A postcard      | What really happened on one goal                              |
| The Town Square | The Town Hall, Tailor and toy machine, and what has no module |

The town takes the place of the Pets page. Home gets a small strip of it.

## Ground rules

These keep what [pets](../spec/pets.md#what-it-is-not) already promises, and add to it.

- **Everything drawn is true.** A postcard, a dark floor or a giant looking at you states something
  the store holds. Decoration that could be mistaken for a fact is left out.
- **Only finished goals pay.** Never clicks, answers, approvals or agent spend. An answer must stay
  free to be "no", or nothing today.
- **Nothing is lost.** No decay, streaks, deadlines, levels, scores or comparison between people.
- **Nothing waits on you.** The town never raises an ask, and no count of it shows in Needs you.
- **Agents never see it.** No prompt, tool or dispatch rule reads it.
- **Nothing about the rates is configuration**, as today.
- **A theme changes how a thing looks, never what it means.**

## Islands and modules

- You see all the islands first, joined by bridges to the Town Square. Click one to go in.
- **A module is never finished**, so neither is its island. The coast moves out as goals finish, and a
  dashed line in the sea shows where it grows next. There is no "complete" state to draw.
- Each island has its own ground and planting, so you can tell them apart without the labels.
- Anything in no module goes on the Town Square. A project with modules off
  (`supervisor.moduleExtension`) has that one island, and it grows the same way.
- A module with no live feature loses its supervisor, but keeps its island. The keeper is away, and
  comes back if the supervisor does.

## Features and buildings

- A feature starts as a dashed outline with a crane, one floor for each goal known so far.
- When a goal finishes, its floor goes in, with a window for each part.
- The floor is **dark until its release watch settles clean**. A watch that regressed or could not be
  read leaves it dark, and its card says which. Silence never reads as success.
- When the feature is closed the crane leaves and it gets **a special roof**: a small joke about what
  it is, such as a teacup on Book clubs or coins on Invoices. LubbDubb suggests one; you can swap it.
- A goal added later adds a floor under the roof. A goal that is reopened keeps its floor, with
  scaffolding on it.

Roofs carry most of the variety: about 40, with walls, windows, widths, colours and lean varied from
the feature's number, so the same feature always looks the same.

## Goals with no feature

These are common, and a building each would fill the map. Each adds something small, and **you pick one
of three**:

1. **Start something new**: a bandstand, a pond, a market stall.
2. **Grow a place you have**: the flower garden goes from four beds to five.
3. **Mark what it was about**: a postbox for a fix to emails.

Small things join into places, and places change as they grow: the fifth flower bed brings a beehive.
That is what keeps 100 of them readable, as about a dozen places.

Leave it a day and LubbDubb picks for you, so it is never one more thing to do.

## The crew

- The town starts with **six robots**. One moves in for every five finished goals, up to 24.
- **Crew is not slots.** Slots decide how many are out at once, usually three or four. The one who has
  rested longest takes the next job, and the rest are in town.
- Each has **one trade**. When everyone in a trade is out, someone else helps.
- You can name them and dress them. Each keeps its own history of goals.

| Trade        | Job on the line (`robotJob`) | Always carries   |
| ------------ | ---------------------------- | ---------------- |
| Planner      | `plan`                       | Pencil           |
| Builder      | `build`, `fix`               | Spanner          |
| Reviewer     | `review`                     | Magnifying glass |
| Tester       | `test`                       | Flask            |
| Investigator | `investigate`                | Torch            |

**The tool shows the job, so the clothes are free.** A builder can wear any builder's outfit and no hat
has to win over another. Goal line hats that mean something today, such as the priority helmet, stay.

## Postcards

Every finished goal sends one. The front is a poster of what really happened, with the robots who were
there in the outfits they had on. The back is a short note from one of them.

| Front             | When                                 |
| ----------------- | ------------------------------------ |
| Full speed ahead  | It was a priority                    |
| Wish you were dry | Its tests failed, and how many times |
| Game, set, merge  | Review sent it back, with the score  |
| All six parts     | It was split, and every part merged  |
| Not one question  | It never asked you anything          |
| Found the bug!    | An investigation found the cause     |

About 15 fronts. Where several fit, the rarest wins. The note is put together from fixed sentences and
stored counts: **no agent writes it**, so it costs nothing and can't make anything up. The Town Hall shows
the latest 14, and the rest are in an album.

## Cogs

One currency, and two ways to use it: **choose** at the Tailor and the theme shop, or **be surprised** by
the toy machine.

| Earn                  |                                         |
| --------------------- | --------------------------------------- |
| A finished goal       | 10 cogs, plus 2 for each part, up to 20 |
| A finished goal, also | One free go on the toy machine          |

| Spend  | Cogs    | What you get                                                       |
| ------ | ------- | ------------------------------------------------------------------ |
| A toy  | 10      | A surprise for the town. Never one you have; it shows what is left |
| Outfit | 20–60   | Exactly the one you pick: three to buy for each trade              |
| Theme  | 250–400 | A new look for any island                                          |

At about 180 goals a year that is roughly 2,700 cogs: four or five themes, plus outfits and toys.
When a set of toys runs out the next one starts, so a go is never wasted. When every set is out, the
free go becomes 10 cogs.

## Themes

Buy one once and use it on as many islands as you like. Each island can have its own.

| Theme         | Cogs | What changes                                                             |
| ------------- | ---- | ------------------------------------------------------------------------ |
| Seaside       | Free | The starting look                                                        |
| Circuit board | 250  | Islands are chips, buildings are stacked robots                          |
| Giants        | 400  | The module's supervisor is a giant robot, wearing the island on its head |
| Moon base     | 300  | Later                                                                    |
| Under the sea | 300  | Later                                                                    |
| Sweet shop    | 350  | Later                                                                    |

A giant's face says how its supervisor is: asleep, awake, or looking at you when it has a question for
you. Start with the first three. Seasonal themes, if we make them, stay in the shop all year.

## Moving day

- **Everyone keeps every pet**, with its name and growth. They wander the Town Square.
- **Eggs hatch**, so nobody loses what they saved up.
- **Past goals count.** Finished goals and features already in the store get their floors, small things
  and crew. Small things are picked for you, rather than asking 100 times.
- Old goals get a postcard only where the store still has the facts for one.
- **A fixed gift of 100 cogs**, the same for everyone. Paying for past goals would buy the whole shop on
  the first day.
- Beats, rarity, blending and new eggs go away. So does most of the authenticity check: pets stop
  dropping, so there is nothing new to forge.

## Where each fact comes from

Almost all of it is stored already.

| Fact                | Source                                                                                                              |
| ------------------- | ------------------------------------------------------------------------------------------------------------------- |
| A goal finished     | The same rule as [celebrations](../spec/needs-you.md#celebrations): worked here, closed in the tracker, judged done |
| Its feature         | `feature_goals`                                                                                                     |
| Its module          | `module_features`, or `module_goals` where it has no feature                                                        |
| A feature finished  | Its tracker item is closed, as its supervisor's retirement already reads                                            |
| Its parts           | The plan's parts, and `goal_landings`                                                                               |
| Release watch clean | `watch_windows.settled_at`, with the last `watch_readings` of every check `clean`                                   |
| A robot's trade     | `robotJob`, moved somewhere the server can read it too                                                              |
| Postcard facts      | Priority, CI failures, review send-backs, escalations and investigations                                            |
| A giant's question  | `module_questions`                                                                                                  |

**New, and stored:** the town's own record. One row for each finished goal, written once and never
rewritten (cogs paid, what it added, its postcard's facts); the crew and who went on which job; what was
bought; and each island's theme. The balance is **added up from those rows, never stored**, so a restart or
a second scan can't pay twice.

The postcard's facts are copied when the goal finishes because their sources are cleaned up later.

## What changes in the specs

- **`robot-town.md`**, a new spec. `pets.md` shrinks to what stays: the pets, their names and drawings.
- **[module-supervisor](../spec/module-supervisor.md#a-goal-with-no-feature)** says a goal placed in a
  module without a feature is placed "for the line alone". The town becomes a second reader, so that
  invariant changes. It still gives the module supervisor nothing.
- **[needs-you](../spec/needs-you.md)**: the robots on the line are the crew, and a celebration says what
  was earned. The trophy shelf would say much the same as the town, so stage 1 decides whether it stays.
- **[cockpit](../spec/cockpit.md)**, **[http-api](../spec/http-api.md)** and
  **[configuration](../spec/configuration.md)**: the page, its routes, and `pets.enabled` and
  `pets.visible`. An old config must still start.

## Stages

Each can ship alone, and each is worth having if the next never comes.

1. **The town.** Islands, features, floors and lights, the crew, the Home strip, and the pets moving in.
   Small things are picked for you. Seaside only.
2. **Postcards, and pick one of three.**
3. **Cogs, the Tailor and the toy machine.** Cogs count from moving day, so goals finished during
   stages 1 and 2 are paid when this lands.
4. **Themes.** Giants and Circuit board first, then one at a time.

Each stage is checked against two pretend projects: a brand new one, and one a year old with 20 features
and 100 other goals. Both become demo data, so the published demo site shows the town.

## Risks

- **Drawing is most of the work**: about 40 roofs, 20 outfits, 15 postcards and 20 toys, and each theme
  redraws the ground and buildings. That is why themes come last, one at a time.
- **A very large project.** An island with 30 features needs older ones to draw smaller or move back.
  Stage 1 has to prove that on the year-old project.
- **A busy page.** The town moves only while it is in view. With reduced motion it is a still picture.
- **The town becomes the point.** Splitting a goal to earn more is the one way to play it. The cap of 20
  makes that worth little, and the plan is still approved by a person.
- **A goal in the wrong place.** When a goal's feature or module changes, its floor moves with it. What
  it paid does not change.

## How this serves the mission

Mostly it is fun, and this does not pretend otherwise. It does two useful things. It shows what was
finished by module and feature, a view nothing gives today. And it draws the difference between **merged
and proven**: the floor is in, but the lights stay off until the release watch is clean.

It strays if it ever asks for attention. The ground rules are there to stop that.

## Open questions

1. **A goal with no release watch.** It has nothing to come back clean. Recommended: its windows are drawn
   with the curtains shut, neither lit nor dark, so it does not claim to be proven.
2. **Pets on the Needs you page.** One sleeps by the Watch heading today. Recommended: it stays.
3. **More than one person on a project.** Each install has its own town, as with pets. Recommended: leave
   it so until somebody asks to share one.
