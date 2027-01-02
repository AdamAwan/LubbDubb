---
summary: 'Robot Town: islands, buildings and small things made by finished goals, the crew, postcards, cogs and what they buy'
area: cockpit
owns:
  - src/town/**
  - src/types/town.ts
  - src/wire/town.ts
  - src/store/town.ts
  - src/store/schema/town.ts
  - src/server/routes/town.ts
  - src/system/systemTown.ts
  - web/src/town/**
  - web/src/apiTown.ts
  - web/src/cockpit/townPlace.ts
---

# Robot Town

`src/town/`. A small toy town that finished goals build and the robots on the goal line live in. A module is
an island, a feature is a building, a goal is a floor of it, and a goal with no feature adds something
small. **It is off by default** while it is being finished; `town.enabled: true` turns it on. → [Configuration](#configuration)

`TownKeeper.scan()` runs at the end of every cycle (`src/system/systemTown.ts`), in one transaction, and a
failure is recorded and never stops the cycle. The first scan **founds** the town from what the store
already holds. Every later one records what finished since, sends robots out and brings them back.

## Invariants

- **Only a finished goal pays, and it pays once**: one row for each goal, by its ref, never rewritten. A second scan, or a goal reopened and closed again, pays nothing. → [§](#a-finished-goal) · `test/town.test.ts`
- **A goal is finished exactly where the cockpit celebrates it.** → [§](#a-finished-goal) · `test/townRoutes.test.ts`
- **The balance is added up from the rows each time and stored nowhere.** → [§](#what-things-cost) · `test/town.test.ts`
- **A goal from before the founding earns no cogs and no free go.** → [§](#founding) · `test/town.test.ts`
- **A floor is lit only when every watch its goal has ended clean.** Nothing watching it is shut curtains, and everything else is dark with its reason. → [§](#the-light-on-a-floor) · `test/townLights.test.ts`
- **A postcard says only what the goal's stored facts say, and is kept as it was sent.** No agent writes it. → [§](#postcards) · `test/townCards.test.ts`
- **Nothing that decides or speaks to an agent reads the town**: not the dispatcher, a supervisor, a prompt or a tool. → [§](#what-it-is-not) · `test/townRoutes.test.ts`
- **A double click buys once.** Each purchase checks and writes in one synchronous transaction, and an item has one row. → [§](#what-things-cost) · `test/townRoutes.test.ts`
- **Only the toy machine is left to chance**, and where a robot wanders while you watch. Everything else that varies does so by a number of its own, so the same town always looks the same. → [§](#the-toy-machine) · `test/townRoutes.test.ts`
- **No robot walks through another, a building or the sea.** → [§](#the-lively-town) · `test/townLive.test.ts`
- **With `town.enabled` false nothing is scanned, every route refuses and the state carries null.** What is stored is kept. → [§](#configuration) · `test/townRoutes.test.ts`

## What it is not

| Not                | Because                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------- |
| A score            | Nothing is ranked or compared, and there are no levels, streaks or deadlines.               |
| A thing to keep up | Nothing decays. Left alone, it picks for itself and grows.                                  |
| An ask             | It never appears in Needs you. Picks are offered on its own page and go away after a day.   |
| A reward for acts  | Answers, approvals and spend earn nothing. An answer must stay free to be "no".             |
| Seen by agents     | An agent that could see a price would work to it. Nothing that reaches an agent names this. |
| Configurable       | No rate or price is a key. They are constants in `src/town/catalogue.ts`.                   |

## A finished goal

`finishedGoals` (`src/town/finished.ts`) uses the rule of the cockpit's
[celebrations](needs-you.md#celebrations): worked here, out of the live world, closed in the tracker, and
judged done or standing delivered. A goal judged _more work_ is not finished. Two things differ:

- A run somebody dismissed after it was judged still counts, so a town founded late finds goals the cockpit
  no longer keeps. One dismissed as abandoned does not.
- A feature, and an item of a type in `issueContainerTypes`, holds goals and is never one.

When it finished is the tracker item's last change, which can be later than its close.

### The facts

Copied when the goal is recorded (`TownRecords`, `src/town/records.ts`), because their sources are cleaned up
later. A fact that cannot be read stays false or 0, and then nothing claims it.

| Fact        | Read from                                                                             | Where it is weak                                                                     |
| ----------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Parts       | The plan's live parts, at least 1                                                     |                                                                                      |
| Priority    | `goal_priorities`                                                                     | Only while the mark is still there at the finish                                     |
| Red checks  | Commits of its pull requests that had a failing check                                 | Only those LubbDubb saw, and each commit once                                        |
| Sent back   | `send_backs` of a kind only a person makes: `review_changes`, `verdict`, `spot_check` | Never a robot's review or a failed reading, so no card says that nobody sent it back |
| Questions   | Escalations that ask a question or to settle something unclear                        | Approvals, permissions and questions a supervisor answered do not count              |
| Found cause | An investigation with a cause, not of low confidence, that said to plan               |                                                                                      |
| Agent died  | An agent on it ended `crashed` or `failed`                                            | One that was restored and went on does not count                                     |
| Started     | The goal's run                                                                        | Null for a goal from before the founding                                             |

### Founding

The first scan records every goal already finished, with 0 cogs and no free go, and the town gets a gift of
100 cogs, the same for everyone. A goal found later that finished before the founding is treated the same
way. The crew starts at its past size, and the tasks on record are replayed in time order so each robot has
a history. Small things are all [picked by LubbDubb](#picking-one-of-three).

### What is stored

`src/store/town.ts` holds: the founding, each finished goal with its facts and card, each small thing and who picked it, the
robots, one row for each job, what was bought, free goes turned into cogs, each island's theme, and the
roofs somebody chose. **Where a goal stands is not stored**: it is worked out each time.

## Where things stand

`readLayout` (`src/town/layout.ts`) works it out from what the store says now, so a goal whose feature or
module changes takes its floor with it. What it paid does not change.

- **The feature** is the one in `feature_goals`, else the ticket's parent where that is known to be of type
  Feature. A goal no supervisor had, whose parent's type was never read, counts as having none.
- **The module** is the feature's in `module_features`, or the goal's own by name in `module_goals` where it
  has no feature. → [module-supervisor](module-supervisor.md#a-goal-with-no-feature)
- **Anything else is on the Town Square.**

### Islands

The Town Square is always there and is first. Every module the store knows is an island, `module:<name>`,
since a goal with no feature is placed by name alone. With `supervisor.module` or
`supervisor.moduleExtension` off, everything is on the square. An island's coast grows with its finished
goals and it is never complete.

The keeper is the module's supervisor: **away** where there is none or it is retired, **asking** while a
card of its is open with you, **awake** while it runs, else **asleep**. The square has none.

### Features

A building's floors are its finished goals, the oldest at the bottom, then its open goals in the live world
as planned floors. It has a window for each part. A feature is finished when its tracker item is closed. A
reopened goal keeps its floor and says so.

LubbDubb suggests a roof from the words of the title (`ROOF_WORDS`), else from the feature's number. Going by
number on one island, no roof is suggested twice until all 40 are used. You can choose another, and two may
then match; the suggestion is still sent (`suggested`).

### The light on a floor

`TownLights` (`src/town/light.ts`) reads the two kinds of watch a goal can have, and one dark answer wins.

| The goal has                                                                                                                                   | The floor                                                                                                |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| No watch, or one written as empty                                                                                                              | Curtains                                                                                                 |
| Declared checks, every window ended and read clean                                                                                             | Lit                                                                                                      |
| A proof plan with `watch` items, its watch ended and each one's newest evidence passing with something seen, or a verdict of proven signed off | Lit                                                                                                      |
| Anything else                                                                                                                                  | Dark: not released yet, still being watched until a date, came back with a problem, or could not be read |

Silence never reads as success. A planned floor is always dark, and says whether work has started.

## Small things

A goal with no feature adds one small thing to its island. Ten are **places**, which goals share and which
change as they grow, at 1, 3, 5, 8 and 12 goals. Ten are **marks**, which say what a goal was about.

### Picking one of three

Each new one offers three: start something new, grow a place you have, or mark what it was about. The mark
comes from the title's words (`MARKS`), else a notice board or signpost. Where there is nothing to grow, a
second new one takes its place. The offers follow from the goal's number, its title and what stands on its
island, so they are the same each time you look. A pick also takes anything already standing there.

After 24 hours LubbDubb picks: it grows the smallest place until that holds eight, then starts a new one.
So a hundred old goals make about a dozen places.

## The crew

Six robots at the founding, one more for every five finished goals, and 24 at most. The first six cover
every trade, with two builders. Names come from a fixed list and are never shared.

| Trade        | Its jobs (`robotJob`) |
| ------------ | --------------------- |
| Planner      | `plan`                |
| Builder      | `build`, `fix`        |
| Reviewer     | `review`              |
| Tester       | `test`                |
| Investigator | `investigate`         |

`robotJob` (`src/town/robotJob.ts`) is the one copy, which the [goal line](needs-you.md#robots) reads too. A
requeued job counts as the work it redoes.

Each running task on a goal gets one robot: the longest rested of its trade who is free, else the longest
rested of any. Past the size of the crew, a task gets none. A task keeps its robot until it ends, and an
interrupted one that runs again gets the same robot back where that one is free. Work on a whole feature
sends nobody. The town looks once a cycle, so a task that starts and ends between two looks had no robot.

A robot can be renamed (1 to 20 characters, and not another's name) and dressed in any outfit you own for
its trade.

## Postcards

A finished goal that a robot worked on sends one: a front, a short note, and who worked on it in what they
wore. A goal nobody worked on sends none. Of the fronts that are true, the first here is sent
(`src/town/cards.ts`):

| Front              | When                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------- |
| `grand-opening`    | It is the top floor of two or more, and no open goal is known under the feature       |
| `found-bug`        | An investigation found the cause                                                      |
| `match`            | A person sent it back; sent back twice scores 3 – 2                                   |
| `ghost`            | An agent on it died                                                                   |
| `wish-dry`         | Checks went red, with how many times                                                  |
| `twenty-questions` | Five questions or more                                                                |
| `full-speed`       | It was a priority                                                                     |
| `all-parts`        | Three parts or more, all merged                                                       |
| `night-shift`      | A robot set off between midnight and five, by the clock of the machine LubbDubb is on |
| `express`          | Six hours or less from start to finish                                                |
| `long-haul`        | Fourteen days or more                                                                 |
| `hole-in-one`      | One part and no question, and none of the above                                       |
| `no-questions`     | No question                                                                           |
| `small-mighty`     | One part                                                                              |
| `greetings`        | Always                                                                                |

A goal from before the founding sends one only for something that was written down, `found-bug` to
`all-parts`: for an old goal, no record of a question may only mean the record is gone.

The note is put together from fixed sentences (`src/town/cardLines.ts`), chosen by the goal's number, each
true of its facts. The street and the stamp's roof are where the goal stands now; the rest never changes.

### The album

Every card, the newest first. The Town Hall's board shows the latest.

## What things cost

Every number is in `src/town/catalogue.ts`.

| Earned                     |                                                        |
| -------------------------- | ------------------------------------------------------ |
| A finished goal            | 10 cogs and 2 for each part, 20 at most, and a free go |
| The founding               | 100 cogs                                               |
| A free go with no toy left | 10 cogs                                                |

| Spent                    | Cogs       |
| ------------------------ | ---------- |
| A go on the toy machine  | 10         |
| An outfit, for one trade | 20 to 60   |
| A theme, for any island  | 250 to 400 |

The balance is what was earned less what was spent. A refusal says why in one sentence, such as what the
thing costs and what you have.

### The toy machine

A go takes a free go first, then cogs. It gives a toy you do not have from the set you are on, and a set is
finished before the next starts. Once every set is out, a go is refused and each free go turns into 10 cogs.

### Themes

Bought once, and used on as many islands as you like. Buying one puts it on the island it is being shown on.
Seaside is free. A theme changes how an island looks
and never what it says: a giant's face is the same keeper's mood.

## Routes

| Route                                  | Body                                  | Answers         |
| -------------------------------------- | ------------------------------------- | --------------- |
| `GET /api/town`                        |                                       | `TownView`      |
| `POST /api/town/pick`                  | `{ goal, thing }`                     | `{ ok: true }`  |
| `POST /api/town/robots/:id`            | `{ name?, outfit? }`                  | `{ ok: true }`  |
| `POST /api/town/buy`                   | `{ kind: 'outfit' \| 'theme', item }` | `{ ok: true }`  |
| `POST /api/town/toy`                   |                                       | `{ toy, name }` |
| `POST /api/town/islands/:id/theme`     | `{ theme }`                           | `{ ok: true }`  |
| `POST /api/town/features/:number/roof` | `{ roof }`                            | `{ ok: true }`  |

A refusal is `{ error }`: 400 for something that does not exist to buy or wear, 404 for a goal, robot,
island or building the town does not have and for a town that is off or not founded, and 409 where it is
already done, not owned or too dear. A change that worked broadcasts `dirty`.

`/api/state` carries `town: TownGlance | null`: who is out on which task, the crew, the totals, how many
picks wait, and what each of the newest 20 paid goals earned (`paid`), which the
[celebration](needs-you.md#celebrations) reads. It is worked out after a scan or a change and held, so a
snapshot costs no query for each goal.

## The page

`web/src/town/` draws `TownView` and works nothing out that the server has not said. It opens on all the
islands, and on the square where that is the only one. The island and what is open over it are in the
address. It reads again each minute and whenever the glance changes.

An island has the names it has room for written on it; any other is a tooltip. With more than 16 things to
name, only the buildings are. A toy is named while it is pointed at.

### The sheets

Pressing a robot, building, place or shop opens a sheet over the map. A refusal is shown there, in the
server's words.

### Motion

The town moves only while it is in view, in a tab being looked at, and is a still picture with reduced motion.
It is a decoration, so it may not cost much.

There is one still drawing of the whole town, in the page, which never moves. It holds every button, name and
tooltip, and it is what is seen until one of these is ready over it:

| Where                                  | What moves                                                                                       |
| -------------------------------------- | ------------------------------------------------------------------------------------------------ |
| A graphics card can draw it            | [the lively town](#the-lively-town): everything that would                                       |
| None can, or it was lost or overworked | the calm one: every few seconds two robots on the map, three on an island, stroll, wave or blink |
| Reduced motion                         | nothing                                                                                          |

The calm one draws each robot on a small layer of its own, over the drawing, by transform and opacity alone,
and the drawing hides its own copy meanwhile. Only a robot with nothing standing in front of it is chosen.

### The lively town

`web/src/town/live/`. Robots walk about and visit each other's islands, boats sail, clouds cross, cranes swing
their loads, and whatever else stands there turns or waves.

**Every picture is drawn once, and the graphics card only moves it.** Animating the drawing itself has the
browser work it all out again for each frame. So each thing is turned into a picture when it first comes into
view, in every position it takes, at the size it is shown, and kept while there is room. On the way to an
island the pictures from the map do, and sharper ones are made once it has arrived, one at a time. One canvas then puts
them where they go, 30 times a second, in batches. The canvas is a little bigger than what is on the screen and
follows it as the page is scrolled, so a tall map on a phone costs no more than a short one.

**It gives way rather than slow the page.** A processor pretending to be a graphics card is refused. If
frames average more than 14 milliseconds of work, or the card is lost, the calm town takes over until the page
is opened again.

**Robots keep out of each other's way.** `Crowd` decides who goes where, and draws nothing. Only the robots at
home are in it: one out on a goal has left its spot empty. A robot picks a spot on open ground and walks there
round what is in the way. It waits for anyone in front of it, and goes somewhere else if they do not move. It
stops where it can be seen, unless it lives behind something and is on its way out. It crosses to another
island by the bridge, one robot at a time, and never by a giant's arm or a cable car, which nothing could walk
over. When the town is read again, each robot stays where it had walked to, unless something new was built:
then everyone starts from home.

**What is pressed is still the drawing underneath**, so the keyboard and a screen reader find what they always
did. The one exception is a robot that has walked off: the pointer finds it where it is now. The keyboard's
ring follows it too.

### The drawings

Each is a function in `web/src/town/art/` that gives SVG markup as a string. **No text from outside goes
into one**: no title, name or anything else from a tracker. Those are drawn by React, which escapes them.

What moves by itself comes as a part of its own beside the whole: `seaParts` gives the boats, clouds and so on
apart from the water, and `buildingArt` a crane's load apart from its mast. The whole is always made of the same
parts, so the still town and the lively one cannot look different.

## Configuration

| Key            | Default | What it does                                                                          |
| -------------- | ------- | ------------------------------------------------------------------------------------- |
| `town.enabled` | `false` | Off stops the scan, the routes and the page. Everything stored is kept. Read at boot. |

With it off the cockpit is as it was before the town: no button, page or strip, the trophy shelf where the
postcard would stand, and plain robots on the goal line.

Goals that finish while it is off are recorded by the first scan after it is back on, and are paid if the
town was founded before they finished.
