---
summary: 'The web cockpit: layers, the address bar, the ask queue, the goal page, tickets, the top bar, settings, links'
area: cockpit
owns:
  - web/src/**
  - src/features/**
  - src/featureSummaries/**
  - src/graph/**
  - src/types/features.ts
  - src/wire/{features,tickets}.ts
  - src/server/routes/{features,prs,stacks,tickets,work}.ts
---

# The cockpit

`web/` is a React 19 + Vite SPA with its own `web/tsconfig.json`, so `npm run typecheck` and
`npm run typecheck:web` are separate passes.

**The web bundle never imports server code**, and that constraint is about _runtime_. The shapes the
routes ship are declared once under `src/wire/`, gathered by the `src/wire.ts` barrel and re-exported
by `web/src/types.ts` under the cockpit's own names; every import along that path is `import type`,
which is erased before anything is bundled. `test/wireContract.test.ts` asserts both halves — that the shared modules declare no runtime,
and that `src/wire.ts` is the only server module the SPA names at all. See
[http-api](http-api.md#the-wire-contract).

**One thing is passed through by value: the ask queue.** `src/wire.ts` re-exports runtime from three
pure leaf modules under `src/asks/` — `buildAskQueue`, which the test fixtures derive their queue
with ([the fixture world](#the-fixture-world)), and `oneLine`, `upgradeHeadline` and `projectName`, which
the cockpit words its own lines with so that a line it composes cannot word the server's row
differently. `test/wireRuntime.test.ts` pins that list and walks each module's imports refusing a node
builtin or a package value — a re-export is not a declaration and would slip past
`test/wireContract.test.ts`, so adding one is a deliberate entry there.

`npm run web:build` bundles it into `web/dist`, which the server serves in production.

## Invariants

- **Nothing under `web/src/console/` imports `api.js`; every mutation is a pre-bound method on `CockpitActions`** so drawing code cannot grow a capability with no refusal rule behind it. → [§](#layers) · `test/console.test.ts`
- **`console.css` never targets a shared component's class; shared components restyle only through tokens** or a change to one silently redraws the other. → [§](#tokens) · `test/console.test.ts`
- **A colour appears only on a line that declares a custom property, never as a literal at a use site** because a literal is a colour no theme can reach, and nothing else in `check` reads CSS. → [§](#tokens) · `test/cockpitTheme.test.ts`
- **A surface opens one of three ways, chosen by what it is for: a page to look at a thing, a drawer to read something beside what you are doing, a modal to do something** — a surface that picks its own way is the cockpit that sometimes opens a side panel, sometimes a page and sometimes a dialog for the same kind of link. → [§](#how-a-surface-opens) · `test/cockpitPlace.test.ts`
- **Every piece of "what am I looking at" state lives on the one `Place` record in the query string, and nothing that answers "what is true" (the theme included) does** so back, reload and a bookmark restore it whole. → [§](#the-address-bar) · _no test_
- **The browser filters the server's ask queue and never reorders it** — the cockpit draws array order within a group, and the one-at-a-time order is the server's `focusRank`, so the cockpit and Claude Code see one order. → [§](#one-list-for-the-cockpit-and-for-claude-code) · `test/console.test.ts`
- **A reference is drawn through `<Ref>` and shortened only by `refLabel`** since a ref shortened by hand is a surface that names a thing instead of pointing at it. → [§](#links) · `test/refLinks.test.ts`
- **A reference never goes inside a button**; the name is the control and its refs sit beside it. → [§](#how-a-reference-is-drawn) · `test/refLinks.test.ts`
- **A dispatch origin is read through `standsFor` before it is drawn or routed on**, or a requeue draws an opaque `job:` id and its goal silently reads as unstaffed. → [§](#a-job-origin-stands-in-for-other-work) · _no test_
- **Agent-authored prose is rendered as markdown that never interprets HTML and never uses `dangerouslySetInnerHTML`** so there is no injection surface. → [§](#agent-authored-prose) · `test/markdown.test.ts`
- **Agent output never re-renders the root; it lives in the `LiveFeed` store and only the component that draws it reads it** — a frame per output chunk re-deriving the whole view makes every click lag behind a busy agent. → [§](#live-agent-output) · `test/cockpitViewModel.test.ts`
- **The view model is derived from the snapshot and the place, memoised on them, never on the clock, the connection or the last pulse; anything that shows seconds or polls faster than the ten-second view clock reads its own `useNow` in the leaf that draws it** — a root clock rebuilds every surface every second, and a poll keyed on `view.now` runs at its pace. → [§](#the-clock) · `test/cockpitViewModel.test.ts`
- **An action's refresh goes through the coalesced path and the action resolves when that refresh has landed; a `/api/state` answer older than one already drawn for the same sections is dropped, and an older whole answer is asked for again rather than drawn over a newer section** — or a click fetches twice, a button re-enables on stale state, and a slow answer paints over a newer one. → [§](#one-refresh-per-click) · `test/cockpitViewModel.test.ts`

## Layers

The cockpit is three layers, split so that how it _looks_ stays separable from how it behaves:

| Layer        | Path               | Job                                                                                                                        |
| ------------ | ------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| Wiring       | `web/src/cockpit/` | fetch, websocket, coalesced refresh, the [place in the address bar](#the-address-bar), the bound `CockpitActions`. No JSX. |
| Derivation   | `web/src/view/`    | the pure `buildStateView` and `withLiveness` → `CockpitView`, and the derivations they fold. No React.                     |
| Presentation | `web/src/console/` | the console — the whole drawn surface, rooted at `ConsoleRoot`.                                                            |

`App.tsx` is only the shell: acquire state, hand the console a finished `CockpitView`. **The console
owns its whole layout.** It is given the view-model and renders whatever tree it likes rather than
filling slots in a shared page.

What keeps that from swallowing the cockpit's rules is the split on **behaviour weight**:

- **Shared** (`web/src/components/`) — anything with an async flow, a refusal rule or hold semantics:
  `EscalationCard`, `RecoveryPanel`, `HumanTaskActions`, `LaunchPanel`,
  `SchedulePanel`, `FleetControl`, `AgentDrawer`, the modals, the buttons and the leaf
  helpers. The escalation 409 rules, the recovery verdicts and the decline-needs-a-note refusal get
  exactly one implementation, and the console **embeds** them rather than redrawing them.
- **Drawn** (`web/src/console/`) — anything that draws over data it was handed: the ask rows, the
  goal page's sections, the tickets table's rows, the top bar's readings.

`test/console.test.ts` pins the embedding from the sharp end: a goal page answering an ask must render
the shared card, not a compact copy of it, because a copy is how one surface ends up offering free
text on a proposal that only takes a verdict.

**The drawers hang off the shell rather than off the console**, because each is _overlaid_ rather
than placed. Which one is open is cockpit state, not console state (the agent drawer's output
subscription is tied to it), and the surfaces that open one are scattered across the page:

| Surface                          | Opened from                                    |
| -------------------------------- | ---------------------------------------------- |
| `AgentDrawer`                    | a fleet row, a goal's part, an ask — `select`  |
| `RetroModal` / `ScratchpadModal` | the goal page — `viewRetro` / `viewScratchpad` |

The console asks for each by a method on the seam, and the shell answers. The two keep their
`…Modal` names; they are drawn as drawers ([How a surface opens](#how-a-surface-opens)). The plan
(`PlanModal`, asked for by `viewPlan`) is a page, drawn by the console (`PlanPage`).

### How a surface opens

Every link or button that opens something opens it one of three ways, and **what decides which is
what the surface is for**, never where it was opened from:

| Way        | For                                                                                                                | Drawn                                                                        | In the address           |
| ---------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- | ------------------------ |
| **Page**   | a thing to look at that has its own identity: a tab, a goal, a pull request, a Feature, a plan, a console panel    | in the console's place, with a crumb back to where it was opened from        | yes                      |
| **Drawer** | something short to read beside what you are doing: an agent, a retrospective, a notepad                            | at the right; the page stays usable and, from 1280px wide, makes room for it | yes                      |
| **Modal**  | something to do: an input and a Submit or Cancel — answering an ask, raising a bug, ending a run, gating a release | centred over a dimmed page that it blocks                                    | when it can be linked to |

- **A page never opens over another page.** A goal or pull request opened from Needs you replaces
  Needs you like it does any other tab; its crumb leads back. The console panels (`faults`, `launch`,
  `build`, `localRun`, `tenants`, `setup`, `record`, `roadmap`, `environments`) are pages too
  (`panelPage`, `web/src/console/ConsoleRootPanels.tsx`): drawn in the console's place under a crumb
  naming what they were opened over, and so is the plan, over its goal. **Moving to another page
  leaves both** (`leavesPanel`, `web/src/cockpit/place.ts`, applied by `go`); opening an ask does
  not, since an ask is a modal.
- **The plan is a page, not a drawer.** It is long — the diagnosis, the proof, the shape, every part
  and the decision — and the goal page beside it repeats much of it, so as a drawer both were
  squeezed into two narrow copies of the same text. It is approved on its own page, whose decision
  bar stays put while the plan scrolls.
- **One drawer at a time.** Opening a drawer shuts the others (`openDrawer`). A drawer has no scrim
  and is not shut by a press on the page: watching an agent while working the page is the reason it
  is a drawer and not a modal. Escape and its own close shut it. From 1280px wide the console below
  the top bar narrows by the drawer's width, and a modal open at the same time centres in what is
  left.
- **An ask is always a modal**, from Needs you (`StepModal`, `web/src/console/stepModal.tsx`, which the PRs tab shares) and from anywhere else (`askModal`, the
  `{ ask }` panel): answering is doing, wherever the ask was found.
- **A modal is never used only to read.** Something to read is a page if it has its own identity
  and a drawer if it is read beside other work.

**Reaching `api.js` is not itself a reason to sit on the shell.** The rule is that no module under
`console/` _imports_ it; a shared component that does is embedded like any other, and several are —
`LaunchPanel`, `SchedulePanel` and `RecordPanel` all ride their own routes from inside the console.

The two screens `App.tsx` still draws itself — "Connecting…" and the locked-out page — stay there
because neither has a view-model to draw.

**Nothing under `console/` imports `api.js`.** Every mutation is enumerated on `CockpitActions`,
pre-bound, so drawing code cannot grow a capability with no refusal rule behind it — it would surface
only as a button nobody wrote a rule for. Asserted structurally in `test/console.test.ts`.

### Tokens

Tokens on `:root` in `web/src/styles.css` are the styling contract **for shared components**, which is
narrower than the usual meaning: `web/src/console/console.css` writes whatever CSS it likes for its own
`.cn` markup, but a shared component must be restyleable without being edited. So shared components
style themselves only through tokens, and **nothing in `console.css` targets a shared component's
class** — the moment it reaches into a shared class the two stop being separable and a change to
one silently redraws the other. `test/console.test.ts` asserts that by name. Beyond colour the set
covers `--r-*` (radius), `--pad-*` ([the frame's density ramp](#the-frame)), `--font-ui|mono|display`,
and `--border-hi`/`--border-lo`, the light/dark pair that makes a bevel expressible.

The console's own colours are `--cn-*` properties on `:root` in `console.css` — a separate prefix so
the two sheets cannot collide while both are loaded. The two families are a real distinction rather
than a namespace: `--accent` is orange and `--cn-accent` is blue, and `--panel` sits two steps lighter
than `--cn-panel`. The prefix boundary is by component family and **not by file** — `styles.css`
carries more `var(--cn-*)` references than `console.css` does, because the Tickets tab and the config
page are console-family surfaces that happen to be styled in the shared sheet.

The token layer is also the theme. Every colour the cockpit draws is a custom property that an
operator can set from [the Theme section](#the-theme), which makes this a rule with teeth:

> **A colour written as a literal at a use site is a colour no theme can reach.** That is a bug, not a
> style preference.

It reads as a tidiness rule and is not one. The failure is silent in the way this repo cares about: the
sheet is correct, the component renders, every test is green, and the panel is simply still dark when
somebody switches to Light. What keeps them out is `test/cockpitTheme.test.ts` — a colour may appear on a line that declares a
custom property, and nowhere else, in either sheet. No line ranges and no allow-list, so it cannot rot
as the sheets grow. Note that neither `format:check` nor `lint` reads CSS at all, so that test is the
only thing in `npm run check` that does.

Three consequences worth stating, because each is a thing a reasonable change would undo:

- **The tokens live in exactly two `:root` blocks**, and the scoped families — `--cn-tone-*` on
  `.cn-t-*`, [`--tone-*` on `.t-*`](#the-tag), `--sp-*` on `.sp`, `--rl-*` on `.rl` — are **pure
  aliases** of them. They have to be. A
  declaration on `.cn-t-red` shadows an inherited value unconditionally, so a tint written there is
  one a theme setting it on the root cannot reach inside a tone. The alias form
  also keeps their names, which matters more than it looks: `--sp-*` and `--rl-*` are never `var()`-ed
  from CSS but composed at runtime in TSX as ``var(`--sp-${phase}`)``, where a rename typechecks,
  passes and silently paints nothing.
- **Most `--cn-*` tints are `color-mix` of the core rather than values.** `--cn-red-bg`, `-fill`,
  `-line` and `-ink` are all mixes of `--cn-red` with a ground, so setting the hue moves all four — in
  a preset, and under a picker drag. That is the leverage; it is also why a preset is sixty-odd lines
  instead of a hundred.
- **The shared family's warm tints stay literals**, and that is deliberate. A mix that reproduces
  `--amber-fill` numerically has to be read as something like "6% accent over the well", and a formula
  nobody can reason about is worse than a value they can see. They are hand-tuned against stated
  contrast targets; a formula does not reproduce hand-tuning.

`console.css` is imported from `main.tsx`, not from a module under `console/`. A `.css` import there
would be invisible to `tsx`, which has no CSS loader and would throw when `test/console.test.ts` pulls
those modules in.

### Motion

**A page where nothing is happening does not redraw.** Something on most pages moves all the time (the logo's
heartbeat, a robot, the light on a track), and each way of moving it wrongly makes the browser work out and paint
the page again up to sixty times a second, at a cost that grows with the page. So:

- **An endless animation changes `transform` and `opacity` only.** The browser moves and fades what it has already
  painted without going back to the page. A shadow, a filter, a background position or a stroke's dash cannot be
  done that way. A heartbeat is therefore drawn in pieces that fade in turn, a pulsing ring is its own element that
  grows and fades, and the light on the goal line is its own element that travels. An animation that plays once
  may change anything.
- **Nothing listens for `animationiteration`.** The browser wakes the page at every loop of every animation
  while anything does, and React listens for every event whether or not a component asks. `ignoreLoopEvents`
  (`web/src/cockpit/loopEvents.ts`) turns that one away before React starts, so `onAnimationIteration` never
  fires here. Use a timer, or the end of an animation that plays once.

`test/cockpitMotion.test.ts` holds both: it reads every style sheet, then opens every page in a real browser and
counts how often each works out its styles while left alone.

### Fields

A field — a text box, a note box, a dropdown — is drawn once, at the **element**, in the `fields`
block of `styles.css`. Not as a class.

Left to the call sites, a field gets as many answers as there are call sites: grounds, radii, type
sizes and paddings that differ between sites two rows apart; an `<input>` or `<select>` that forgot
`font: inherit` (neither inherits the page's font) and draws in the UA's Arial beside the prose; a bare
`<select>` drawn white-on-black by the platform in the middle of a dark instrument; and tick boxes in
the platform's blue.

None of that is a thing a class fixes. A class reaches the controls somebody remembered to put it on,
which is the set somebody already looked at; the ones that read wrong are the ones nobody did. An element selector has no such gap — there is no field it can miss, including the ones
not written yet — which makes this the same argument [scrollbars](#scrollbars) settle the same way:
some of what the cockpit draws is furniture rather than a component, and furniture is drawn once for
everything.

Four decisions inside the block are load-bearing:

- **The type exclusions ride inside `:where()`.** A tick box, a radio, a colour swatch, a file
  picker and a slider are not text boxes and a ground and a padding would wreck them, so they are
  excluded — but `input:not([type='radio'])` counts (0,1,1), which beats every `.pm-note`-shaped rule
  in the sheet and would take the sizing off every field that sets its own. `:where()`
  contributes nothing, so the base weighs (0,0,1) and a single class still wins. A plain `:not()`
  here is the bug, and it is not a subtle one to look at — it is subtle to _write_.
- **`font: inherit`**, for the reason above. It is the one declaration a field cannot be left to
  inherit on its own.
- **The ring is inset** — `outline-offset: -1px` — because fields sit in flex rows at 6px gaps and a
  halo outside one overlaps the control beside it. `:focus-visible`, so a select that has been used
  does not keep a ring while its value is being read.
- **`option` is given a ground.** Chromium hangs the dropdown's list off the control from the
  platform palette unless the options say otherwise, so a dark cockpit otherwise gets a white menu.
  It is one answer for both families rather than one each, and that is the trade: the alternative is
  a `.cn option` — the descendant-element trap below, on markup four shared components render — for a
  menu the platform draws in its own geometry anyway. macOS draws it entirely itself and ignores this,
  which is its right: that one is the platform's menu, not the cockpit's.

What a call site is left to say is what makes its field _that_ field — how wide it is, whether it
grows, a mono face for a cron expression, a smaller size in a dense row. Nothing in either sheet
restates a ground, an edge or a radius.

**The console draws its own fields with `.cn-in`**, the counterpart to `.cn-btn`. The base draws in
the page's family, which is a step lighter and a different edge from a console card, so a control the
console draws itself wears the `--cn-*` face instead. The config page and the panels draw Mantine's inputs, which carry that
face already ([look](look.md#the-component-library)).
It is a class and **not `.cn input`**, and that is the [layering](#tokens) rule rather than a
preference: the console _embeds_ shared components, so a descendant selector on the element reaches
inside the escalation card and the launch composer at (0,1,1) and restyles a component that is
supposed to be restyleable through tokens alone. `test/console.test.ts` guards both shapes: a named
shared class and an element selector under `.cn`.

**`accent-color` is settled by container, not by control.** It is one property the browser owns the
shape of, and the only thing the cockpit gets to say is which hue — but the two families genuinely
differ here, `--accent` being orange and `--cn-accent` blue, so a single answer is wrong on one of
them. So `body` carries the shared hue and `.cn` carries the console's, and each tick box inherits
whichever surface it landed on with no call site naming either. Keyed on `input[type='checkbox']`
instead it would not work at all: a declaration on the element beats an inherited one unconditionally,
so the console's answer could never reach a box inside the console.

### Scrollbars

Left alone, a scrollbar is the one thing on the screen the theme does not reach: the browser draws it
from the platform's own palette, so a dark cockpit gets a light grey bar down its side and every
preset gets the same one. Three tokens fix that — `--scrollbar-track`, `--scrollbar-thumb` and
`--scrollbar-thumb-hover`, on `:root` in `styles.css`.

**They are overlays, not tints of a ground.** Each is `--text` at a low alpha over `transparent`,
because a scroll pane's ground is `--cn-bg` on a console page, `--panel` inside a modal and `--well` in
a transcript: ink over whatever it happens to be over reads on all three, where a mix of any one of
them is a stripe on the other two. It also means the bar inverts with the theme for free — near-white
at 24% on Dark, near-black at 24% on Light — so no preset owes them a value.

**There is one family, and it is the shared one.** A scrollbar is furniture rather than a component,
drawn on both families' grounds, so it is neither's — which is why `console.css` says nothing about it
at all. The alternative, a `--cn-scrollbar-*` declared on `.cn`, is the shadowing trap above in its
worst position: it would sit on the element that contains nearly every scroll pane in the cockpit, so
an operator's override of the scrollbar could reach almost nothing.

**Both grammars are written, and exactly one is ever live.** Firefox styles a scrollbar through
`scrollbar-color` / `scrollbar-width` and has no `::-webkit-scrollbar`; Blink and WebKit do the
opposite, handing a box a fully custom scrollbar as soon as a pseudo-element rule applies to it and
ignoring `scrollbar-color` from then on. So the standard properties sit behind
`@supports not selector(::-webkit-scrollbar)`. Written unguarded the two would not conflict so much
as make it unknowable which one a given browser drew. The gate fails safe in the right direction: an
engine too old to evaluate a `selector()` query leaves the `not` false and keeps the pseudo-elements,
which is the grammar such an engine supports.

The thumb's corner is `var(--r-sm)` — square with the rest of the instrument by default, and it
follows the operator's [Corners](#the-theme) rather than deciding for them.

## Shape

One shell: the [top bar](#the-top-bar-and-the-panels), the recovery banner when a previous run left
work orphaned, and the situation area, which draws one tab, a goal or a pull request. Which tabs the
bar offers is [feed](feed.md#navigation); how a tab is framed
is [look](look.md#the-page).

**The recovery banner sits outside the situation area and above it, at every width.** While a crashed
run stands, the harness runs no cycles at all — so every goal the situation area would draw is stale
for the same one reason, and the banner is the one thing on screen still true. It is a block, not a
card in a track, so it needs no span rule to be full width. `test/console.test.ts` asserts the
placement rather than trusting the stylesheet.

**The situation area draws exactly one thing**, and the precedence is load-bearing: a selected goal
outranks the nav's tab, whichever it is. Selecting a goal is what an ask row does, and it does not
move the nav — so with a tab winning, clicking an ask would land the operator on a triage list, or on
a reading, instead of on the ask.

### Nesting

The ladder is three rungs — **tab, goal, pull request** — and it is a real containment rather than a
render order: a goal is drawn over the tab that _lists_ it, and a pull request over the goal it was
reached from. `Place` holds all three at once precisely so that stepping out of one restores the one
underneath, and the **crumb at the head of the situation area draws every rung**, each above the last
a control (`Crumb`, `ConsoleRoot.tsx`).

**A goal and a pull request hang off the tabs that list work, and off nothing else** — Home, Needs
you, PRs, Tickets and the feature board (`HOME_TABS`, `place.ts`). Everything else the nav offers is a reading or a settings page, and
neither contains a goal.

That has to be _enforced_, because nothing that opens a goal moves the nav. A `<Ref>` opens a goal or
a pull request from wherever it is drawn — so the tab an operator happens to have last clicked is not
evidence of where they came from, and a goal page whose way out names a reading that does not contain
that goal is a trail leading somewhere the operator has never been.

So `homeTab` (`place.ts`) narrows the tab to one that could have led there, and it is applied at
**both** ways in: `selectGoal` and `selectPr` carry it on a click, and `readPlace` applies it to a
link, so a saved or hand-edited `?tab=insights&goal=412` cannot land on the lying shape either. The
fallback is Needs you — the tab every deployment has, and the one most such selections come from.

**Drawing the whole ladder is what makes a wrong foot visible, and narrowing the foot is what makes
drawing it worth doing.**

What is _not_ nesting: **Insights' readings, the Tickets tab's layouts and the config sections are
facets of one page, not pages under it.** Each is on `Place` — they are places, and a link to one has
to work — but the strip that switches them is the navigation, and a crumb over it would offer a parent
that is the page you are already on. A back control that goes nowhere is worse than none.

The **nav** is [feed](feed.md#navigation)'s list. Every button clears _both_ the goal and the pull
request, because a nav click means "go here" and either half left standing would land somewhere else.

**A destination is not the same thing as a nav slot.** Tickets, Orchestrator (`feed`), Config, Pets, Robot Town,
Features, Bot PRs and Handled are reachable without being drawn there, and `TABS` in `place.ts` is therefore wider than the
bar's list. The two are separate lists on purpose: the address bar must round-trip every destination,
or a link somebody saved parses straight back to Home with nothing saying so, while what the nav
costs is the most expensive space in the cockpit.

**A name the parser does not know lands on Home** with the rest of the place still in the URL —
`?tab=obstacles`, `?tab=knowledge`, `?panel=findings` among them. There is no surface that took their
place, and an alias onto one that does not answer the question would be the stranded link one layer
down. The aliases that do exist are `TAB_ALIASES` and `PANEL_ALIASES` in `place.ts`: `backlog` and
`work` read as Tickets, `inflight` and `reviewers` as Needs you, `overview` as Home, `?panel=pets` as
the Pets page, and `signals` and `upnext` as the feed.

**The nav sits in the top bar** (`TopBar.tsx`), not at the head of the situation area. The situation
area scrolls, and a page's primary navigation that scrolls away is navigation you have to scroll back
to find; the bar is the `auto` row of the `.cn` grid and is the only part of the shell always on
screen. It is drawn at the bar's own size rather than the smaller type the readings wear, because the
readings are glanced at and the nav is aimed at, and it is `nowrap` where the readings wrap — tabs
stacked one per line is not a tab strip. When the bar runs out of room the _bar_ wraps, dropping the
readings to a second line and leaving the nav whole.

**The crumb is not in the nav**; it is drawn at the head of the situation area, and only when a goal
is open. Two reasons that are one reason: an issue title has no length limit, so a crumb in the bar
widens the nav by whatever a title happens to be and reflows the readings on the act of opening a
goal — and the bar is the row an operator glances at without looking, so it has to be the same shape
every time. And the crumb names what the _situation area_ is showing, so that is where it belongs. It
reads `‹ <the tab you left> / #<n> <title>`, and the back button is `selectGoal(null)` alone: the tab
was never cleared, so there is nothing to restore, and naming it is what makes the crumb a trail
rather than a label.

The tabs are a **list** (`ConsoleTab`, `web/src/cockpit/actions.ts`) rather than a hand-written pair
of buttons over a boolean, for `ConsolePanel`'s reason: a destination that has to be remembered in two
booleans and four call sites is a destination that arrives half-wired. The bar draws `NAV_TABS`
(`web/src/console/TopBar.tsx`), eight of `ConsoleTab`'s fifteen, Errors among them only where some
environment declares an `errors` block; `test/console.test.ts` renders the nav and asserts its eight
labels, that Errors goes with the config, and that the tabs kept off it are not drawn there. A tab added to the
type and to neither list is not caught: it is reachable from its address alone.

## The description a reviewer reads

One `PrDescription` panel, **on the pull request's own page** — one part is one pull request, and the
pull request's page is where the change is read. It draws nothing until the read answers.

### It is written where the change is read

**The panel is on the pull request's page, not on the plan.** A description is a reading of a change,
and the page an operator is already on when they have something to say about a change is that
change's own page: the threads, the checks and the merge are there, and the field belongs beside
them.

So there is no pick to make and no panel to point anywhere:

- **The panel is keyed by the pull request**, and reads `GET /api/prs/:number/description`. The part
  is resolved server-side from the record `open_pr` wrote, so the cockpit holds no mapping of its
  own — and a pull request this deployment did not open for a part answers with a null part and
  draws nothing rather than offering a field whose write has nowhere to land.
  → [pull-requests](pull-request-descriptions.md#the-pull-requests-own-page-is-where-it-is-written)
- **It offers the agent as the other author.** Undescribed, the panel draws **Reveal the agent's
  draft** and **Use the agent's** beside **Describe it** — or **Hand it to the agent** where the agent
  sent no draft. Used, it shows what the agent wrote (or that one is writing it) — labelled as an agent's, and _not on the pull request yet_ until the push lands — with
  **Write your own instead** still there. → [pull-requests](pull-request-descriptions.md#the-agents-draft)
- **It sits directly under the masthead, above the review.** What a reviewer meets first is what the
  operator is writing, and a field below the threads is one they reach after answering everything
  else.
- **The plan board still says which parts want describing.** Each part with an open pull request
  carries its standing on its own card — **`Describe it →`** as an amber tag, or the plain words
  **`Described`** on the dependency line, since only the one that wants something is a state — because
  the board is where the parts are told apart, and an operator reading a plan should not have to open
  five pages to find the one that wants a sentence. It is a reading, not a button: the card around it
  is the press, and a control inside a control is two presses one pixel apart.
- **A part's card opens its pull request.** Clicking anywhere on a part that has one opens that
  page, and the card's title carries the same press for a keyboard. A control _inside_ the card —
  the pull request's `Ref`, the way into the agent — is its own press and never also opens the page.
- **The `describe` ask carries the same card**, so the description is written from the ask itself —
  wherever the ask is drawn — and its `Ref` opens the page as its own destination
  rather than a pane of the goal ([which pane opens](#which-pane-opens)). The ask keeps the _part's_ origin, which is what it is
  about and what the surfaces that mark the part read; the pull request's number rides beside it as
  the thing the press opens.

**The board's badges are one read**, through `PartDescriptionsProvider` — `GET
/api/goals/:number/descriptions`, above the whole board, because a read per part would be five
requests to say what one says and five answers arriving separately is a board whose badges appear one
at a time. The pull request's page reads its own description by number, because it holds no plan. The
provider is also how the board learns the feature is off: the route is not mounted, the read does not
answer, and no badge is drawn.

**The open pull request is the gate, and it is not cosmetic.** A description is a reading of a
change, so there is nothing to read before the pull request exists: on a plan still at the approval
gate the parts may not survive it, and on a dispatched part there is no diff yet. Drawn earlier, the
panel asks the operator to write from the plan, which is the second-hand account the feature exists
to remove. → [pull-requests](pull-request-descriptions.md#it-is-written-against-an-open-pull-request-never-before-one)

The panel says nothing about the pull request itself: the masthead above it is that pull request, and
a card repeating its title and state under the page that draws them is a second reading of the same
thing.

**The description itself carries no rule down its left.** A quote bar is a second left edge a few
pixels inside the card's own, which reads as the panel being indented rather than as the text being
quoted, and nothing else on the card is inset for it to be quoted _against_.

Two decisions worth keeping:

- **The four questions sit beside the field, never as four inputs.** Four boxes make the form the
  task: an operator fills each because it is there, and a question with nothing to say under it gets
  an answer anyway. Beside it they do the only job worth doing — an operator who cannot answer one
  notices before a reviewer does.
- **The press is _Check my description_, not _Validate with Claude_.** The first names what happens;
  the second names who does it, and the failure mode is a session handing back polished prose the
  operator accepts. A `DesktopLink` carries it, so the check runs in the operator's own Claude Code.
  → [pull-requests](pull-request-descriptions.md#it-contradicts-it-never-drafts)

The check is drawn under the text it was taken of rather than in the header, where it would read as a
verdict on the panel rather than a reading of those words. It is a **list of findings**, not a row
per question: a finding names one of the four only where it happens to be one, and the tag is drawn
after the kind rather than instead of it, because led with it would read as the schema it is not.
`contradicted` is the only kind that takes red. A check that found nothing says so in words — a
clean check and an unchecked description are different things and the panel has to tell them apart.
→ [pull-requests](pull-request-descriptions.md#a-check-is-findings-not-four-answers)

## The address bar

Where the operator is lives in the URL's **query string**, so the browser's back button, a reload, a
bookmark and a second tab all mean what they say. `web/src/cockpit/place.ts` holds the whole of it:
one `Place` record, a `readPlace` that parses one out of a query string and a `placeQuery` that
writes one back.

`?section=theme` is a place; **the theme is not.** The distinction is the one the address bar is for: a
section is somewhere you can be, and a theme is true of every place at once. Putting it in the query
string would give a Light operator two spellings of every page, make every link the cockpit writes
re-theme whoever clicked it, and — since live preview writes tokens on every frame of a drag — push a
history entry sixty times a second.

`Place` is every piece of state that answers _what am I looking at_ — the tab, the selected goal, the
panel in front, the open drawer, the plan page, the retrospective, the notepad, and each page's own
picks — and nothing that answers _what is true_. One record is the load-bearing part: a drawer opened over a goal
page on the tickets tab is **one** place, and stepping back out of it has to restore all three at
once.

| Parameter                                                | Carries                                                                                                                                                                                                                                                                                                         |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tab`                                                    | `needs` / `prs` / `tickets` / `features` / `bots` / `handled` / `inbox` / `errors` / `insights` / `outcomes` / `watch` / `local` / `pets` / `town` / `config` / `feed`; Home is the absent value. The aliases are [above](#nesting). Narrowed by `homeTab` whenever `goal` or `pr` is set → [nesting](#nesting) |
| `settings`                                               | read as `tab=config`, never written                                                                                                                                                                                                                                                                             |
| `goal`                                                   | the open goal page, as `issue:<n>`. It outranks `tab`, which it is drawn over and which the crumb's first rung names                                                                                                                                                                                            |
| `pr`                                                     | the open [pull request page](#the-pull-request-page), by number. It outranks `goal`; a value that is not a positive integer is nowhere                                                                                                                                                                          |
| `popen`                                                  | the pull request open in the PRs tab's step modal, by number → [pull-requests](pull-requests.md#the-pull-request-modal)                                                                                                                                                                                         |
| `find`                                                   | the text in the [search box](search.md#the-box); present and empty is the box open with nothing typed, absent is shut                                                                                                                                                                                           |
| `panel`                                                  | `faults` / `launch` / `build` / `localRun` / `tenants` / `setup` / `record` / `roadmap` / `environments`                                                                                                                                                                                                        |
| `ask`                                                    | the queue row a `{ ask }` panel is showing                                                                                                                                                                                                                                                                      |
| `agent`                                                  | the open drawer's agent                                                                                                                                                                                                                                                                                         |
| `plan` / `retro` / `pad`                                 | the plan sheet, the retrospective, the notepad                                                                                                                                                                                                                                                                  |
| `regroup`                                                | whether the plan sheet is showing [the regroup surface](#regrouping-the-atoms) rather than the plan. Carried only under `plan`                                                                                                                                                                                  |
| `hatch`                                                  | the hatch sheet's egg → [pets](pets.md)                                                                                                                                                                                                                                                                         |
| `pane`                                                   | which of the goal page's panes is open — absent means the lifecycle rule answers, and a move to a different goal drops the pick → [Which pane opens](#which-pane-opens)                                                                                                                                         |
| `open` / `shut`                                          | the goal page's sections the operator opened, and folded                                                                                                                                                                                                                                                        |
| `sheet`                                                  | which environment's validation sheet is open on the goal page → [remote-validation](remote-validation.md)                                                                                                                                                                                                       |
| `section` / `keys`                                       | the config page's tab (`values` is the absent value) and its key group                                                                                                                                                                                                                                          |
| `dkind` / `dstate`                                       | the Discussion tab's filters; every kind and every state are the absent values → [discussions](discussions.md#in-the-cockpit)                                                                                                                                                                                   |
| `collapsed`                                              | the Features folded away on the tickets tab, as `3,12`                                                                                                                                                                                                                                                          |
| `watch` / `tracking` / `state`                           | the Tickets tab's three axes → [three axes](#three-axes-because-they-are-three-questions); `any`, `live` and `any` are the absent values                                                                                                                                                                        |
| `feature` / `group` / `order`                            | one feature (or `none`), `flat` or by feature, and `added` / `changed` / `cost`                                                                                                                                                                                                                                 |
| `layout` / `hide`                                        | the Tickets tab's layout (`card` for the board; `view=card` still reads as it) and the board columns folded away                                                                                                                                                                                                |
| `card` / `sort` / `density` / `closed` / `prs` / `fmode` | the feature board: the open Feature, its order, its density, whether closed Features are drawn, which of the Feature's pull requests are listed, and board or focus                                                                                                                                             |
| `blended`                                                | whether the Pets page draws blended pets                                                                                                                                                                                                                                                                        |
| `band` / `steady` / `esort` / `eshow` / `etext`          | the Errors tab's band, its folded groups, its order, its filter and its text → [app-errors](app-errors.md#in-the-cockpit)                                                                                                                                                                                       |
| `scope`                                                  | Insights' fleet or pool view; `fleet` is the absent value → [insights](insights.md#across-the-pool)                                                                                                                                                                                                             |
| `q`                                                      | Which of Insights' four questions is drilled into: `right_work` / `done_right` / `time` / `capacity`; the landing is the absent value → [insights](insights.md#the-drill-downs)                                                                                                                                 |
| `kind`                                                   | Which kind of work's page Insights has open: `feature` / `bug` / `tech_debt`; outranks `q` → [insights](insights.md#a-kind-of-work)                                                                                                                                                                             |
| `island` / `town`                                        | the island Robot Town is looking at (the map is the absent value), and what is open over it, as `feature:<n>`, `robot:<id>`, `place:<island>:<thing>`, `card:<goal>`, `pick:<goal>`, `cards`, `tailor`, `toys` or `themes` → [robot-town](robot-town.md#the-page)                                               |
| `outcome`                                                | the outcome the Outcomes tab draws; the first is the absent value → [outcomes](outcomes.md#in-the-cockpit)                                                                                                                                                                                                      |
| `wfilter`                                                | which goals the Watch tab draws                                                                                                                                                                                                                                                                                 |
| `nask` / `nfold` / `nopen` / `nshut`                     | Needs you's ask in front, whether it is folded, and the line's goals, features and modules opened and folded → [needs-you](needs-you.md#where-the-page-is)                                                                                                                                                      |
| `fgoal` / `ov` / `oc` / `ot` / `sv` / `ss` / `src`       | the feed, Orchestrator and Sources picks → [feed](feed.md)                                                                                                                                                                                                                                                      |

**The query string rather than the path**, for three reasons that are one reason — nothing else has to
agree with the console about where it is served from. The token arrives in the fragment and is
stripped to `pathname + search` ([tokens](#tokens)), and the harness's SPA fallback answers every non-`/api` path with `index.html`.

**Defaults are omitted**, so Home with nothing open is a bare URL and each place has exactly
one spelling. That is what makes the comparison in `useNavigation` sound: it pushes nothing when the
query is unchanged, and two spellings of one place would be a history entry that goes nowhere —
clicking the tab you are on is not somewhere to go back from.

**A move made in one tick is one history entry.** Several surfaces navigate twice on a single click:
the nav clears the goal and then sets the tab, an ask closes its panel and then opens the goal page.
Two entries there would put a state nobody was ever on between the operator and the back button, so
`useNavigation` applies each patch to a ref immediately — the second `go` of a tick sees the first —
and pushes once, in a microtask, from wherever the place ended up.

**Every value is validated back into its type on the way in**, because this is the one input to the
cockpit an operator can type. An unrecognised tab or panel is not an error worth a screen; it is a
place that does not exist, and the answer to that is Home. The entry the cockpit boots on is
normalised with `replaceState` for the same reason the push is skipped: a URL saying something the
console does not would make the first real move look like a change when it is not.

`test/cockpitPlace.test.ts` pins the codec — the round trip for every destination, the bare URL, the
single spelling, an unknown value reading as Home, and an ask id surviving encoding.

**Reaching the URL is only the first leg.** A `Place` field is carried to the surface that draws it
through the view model — `useCockpit` hands the fields to `buildViewModel`, which defaults each one it
is not given. A field the hook never forwards therefore round-trips through the query string perfectly
and still draws its default: the button updates the address bar, highlights nothing and re-reads no
list. That is a dead control with nothing red. Adding a field to `Place` is both legs, and `test/cockpitPlace.test.ts`
reads the `ticket*` fields off `place.ts` and asserts the hook forwards every one.

## The ask queue

**Every** blocking item in one list: escalations, plan proposals, permission requests, goals the
appraisal refused at intake, stories held on open discussion questions, unanswered goal-profile
proposals, usage-limit parks, bench tasks, close-outs, validate rows, dispatches the executor keeps
refusing, pull requests somebody assigned to the operator and the recovery hold. `buildAskQueue`
(`src/asks/queue.ts`) is the merge, it is pure, and **it runs on the server**: `/api/state` ships its
output as `asks`, and the cockpit draws that list. [Needs you](needs-you.md) is the page that draws
it, and how each kind is named, coloured and framed is its card ([needs-you](needs-you.md#one-card));
what follows is what the queue holds, in what order, and where a row leads.

### One list for the cockpit and for Claude Code

**The queue is derived once, on the server, and every reader takes it from there.** The operator
works the same asks one at a time from their own Claude Code over the desktop channel
([tool-channel](tool-channel.md#the-desktop-channel)), and a queue ordered in two places is two orders that
drift. So the merge, the tier, the group, `holding`, the queue's order and the one-at-a-time order all
live in `src/asks/`, and:

- **The array is in the queue's order** (`railOrder`, [below](#the-order)), and **each row
  carries `focusRank`**, its place in the one-at-a-time order ([one ask at a time](#one-ask-at-a-time)).
  Two orders rather than one because they have different jobs — the queue's order is cut by who is
  stopped, the one-at-a-time order by how much work is held and how far along it is — and both are
  the server's. The cockpit decides neither.
- **`askQueue(system)`** (`src/server/askReads.ts`) is the queue as a one-at-a-time reader walks
  it: standing rows only, in `focusRank` order. It is the same derivation `/api/state` ships, read off
  the same snapshot reads. Its reader is the desktop channel's `ask_next`, which hands Claude Code its
  head ([tool-channel](tool-channel.md#the-next-ask-loop)); the plugin's notice board reads the `asks` section
  and names the same head ([tool-channel](tool-channel.md#the-notice-board)).
- **Every row names the record it is about as `subject`** — an escalation (and its proposal), a human
  task, the recovery hold's tasks, a parked agent, a setup check, a refused dispatch, a pull request, a
  part, a description check, an issue, or the build. It is what answers the ask, and what a reader
  checks to see it was answered: a settled record is simply absent from the next derivation.
- **The browser filters and never reorders.** The one input only a browser has — a setup fix it just
  applied, held to show its undo — is a filter: every setup check is shipped, the ones reading `ok` or
  `unknown` with `standing: false`, and `needsYouOf` (`web/src/view/needsYou.ts`) keeps a non-standing
  row only while this browser holds a fix for it. A filter preserves the server's order; adding the row
  back client-side would have needed the comparator.
- **The setup reading is the last one `/api/setup` took.** Its probes spawn processes, so it cannot be
  taken per snapshot; the route keeps its latest reading on `System.setupReading` and broadcasts
  `dirty` when the checks change. The state route and `askQueue` both read that one holder, so Claude
  Code's queue carries the same config rows the cockpit does — and `ask_next` sends them to the cockpit's
  config tab, where they are answered ([tool-channel](tool-channel.md#the-next-ask-loop)).
- **The clock is the server's.** A snoozed upgrade row comes back on the first snapshot after the
  snooze expires — a pulse at most — rather than on the browser's next tick.
- **The fixtures derive it with the same code.** `buildFixtureState` calls `buildAskQueue` over its
  own state — the queue's modules are runtime the wire passes through ([above](#the-cockpit)), beside the tables that name an ask's kind
  (`src/asks/kinds.ts`), place a goal's parts (`src/plans/partGroup.ts`) and read the goal beside an
  ask (`src/asks/askGoal.ts`), which `ask_next`'s card reads too ([tool-channel](tool-channel.md#the-card)).

**The snapshot carries only the escalations that are still open** — the cockpit's own
`status === 'open'` filter is belt-and-braces over a list that already holds nothing else
([http-api](http-api.md#bulk-text)). Nothing in the cockpit draws a settled escalation, and each carries a
transcript tail, so the all-time list would be half a megabyte a refresh spent on rows filtered
straight back out. A surface that wanted the settled ones would need a route of its own.

**The split between kinds is about what answers them.** `permission` and the proposal kinds are
escalations underneath, named apart because the verdict differs — a permission goes to `/permission`, a
proposal carries accept/reject, a plain question takes free text. Drawing them as one kind is how a
surface ends up offering the wrong control. Every kind is declared once, as a card in
`src/asks/cards/` ([needs-you](needs-you.md#one-card)).

**A proposal is four kinds — `plan`, `reply`, `merge`, `shortfall`** — because a drafted reply held for
sign-off, a merge waiting on a verdict and an assessment's follow-up are different acts, and one word
for all four names only one of them. `PROPOSAL_KIND` (`src/asks/inboxAsks.ts`) is
total over `ProposalKind`, so a fifth act fails the typecheck rather than inheriting whichever word the
last one wore. A shortfall the harness only _asks_ about — the arm where the goal itself is what the
assessor found wrong, so nothing is dispatched and no proposal is written
([jobs-and-tickets](jobs-and-tickets.md)) — is `shortfall` too, read off its `issue:<n>:shortfall` origin: it is the
same news, and a row reading `Escalation` would file the one ask about a delivered goal with the ones
about a stuck agent. `bench` and `close_out` are human tasks, likewise split, since a
close-out is the step after a launch and reads as one ([jobs-and-tickets](jobs-and-tickets.md#the-step-after-the-launch-the-close-out)).
`validate` is split from both for the same reason one layer on: it is the _other_ step after a launch
([jobs-and-tickets](jobs-and-tickets.md#the-other-step-after-the-launch-the-validation)), and a row that read
`Bench` would tell an operator nothing about why it appeared the day the goal was delivered. All three
are answered the same two ways — done, or declined with a reason — which is why they share a body.

`watch` is the fourth human task and the one that does **not** share it. It answers the same two ways
and carries a third control the others have no use for — **Raise a bug…**, which opens the bug modal
already holding the row's own detail: the check, what it expected and what it read. A seed rather than
a payload, so what is filed is still what the operator sends and the fleet is handed the numbers
rather than a paraphrase somebody retyped ([jobs-and-tickets](jobs-and-tickets.md#the-other-filing-kind--a-bug-the-operator-raised)).
It is drawn only where there is a tracker to file into and a goal to relate the bug back to, and a
false draws no button rather than a disabled one. It rides **inside** the settling row, through
`HumanTaskActions`' `extra` slot, rather than beside it: a third answer to the same ask belongs on the same
line as the two it stands with, and a button left outside the `ButtonRow` wraps under it as a second
row of controls that reads as a second ask.

That click is the whole bound on the subsystem: nothing under `src/dispatcher/` may read a watch, so
no reading ever dispatches an agent, and the route from a number to new work is a person deciding the
number means something. The row itself is a `human_tasks` row like every other bench row, which is
also how the queue folds off the reading the desk already took rather than computing a second one.
→ [post-merge](post-merge.md#the-bench-row)

**`profile` is the second kind with no row of its own underneath it** — it is read off
`issue.appraisal.awaitingProfileAnswer`, the goal-profile gate ([issue-pickup](issue-pickup.md#the-second-arm-an-unanswered-profile-proposal)),
because the harness raises no escalation and files no task for it: the proposal _is_ the ask. It is in
the queue for what makes that gate different from every other hold — it expires on nothing but the
answer, so a gate nobody sees is a goal stopped for good. Its verdict is the two the gate has always had — take the proposal, or keep what
is standing — both through one write, so "keep mine" settles the question rather than leaving it
re-readable as an unanswered disagreement. It is derived from `world.issues` and never the retained
runs: a goal the world no longer carries is not one the funnel is refusing to dispatch.

**`placement` is the third kind with no row of its own underneath it**, and the first that holds
nothing at all. It is read off `issue.appraisal.placement` — the goal's missing parent and its missing area
path ([issue-pickup](issue-pickup.md#where-the-goal-belongs-the-placement-proposals)). **The parent
row is the fact and the area-path row is the appraiser's proposal**, which is why the parent row draws
with no first choice under it where nothing was proposed and the area-path row does not exist at all
in that case ([issue-pickup](issue-pickup.md#where-the-goal-belongs-the-placement-proposals)), and `ParentPicker` already leads with its own container
list when it has no suggestion to compare against.
Every other row in the queue stands between the fleet and some work; this one does not. The work is
dispatched, done and merged whatever the answer is, and what is wrong is that the ticket is invisible
to whoever plans the backlog — a fault nobody sees until they go looking for work that is not on the
board. That is `config_gap`'s reading, which is why it borrows that **tone** rather than the profile
gate's blue.

One row per open question rather than one per goal, because the two are answered separately and by
different writes. Its verdict is **three** buttons where the profile gate has two, and the third is
what the shape needs: nothing here blocks, so without an explicit "it wants none" a goal that
legitimately has no parent would sit in the queue for ever — the two blocking gates get their third
answer free, because somebody has to clear them. The alternatives are offered rather than typed:
`world.parentCandidates` — the same `candidateParents` the appraiser's own orphan note is written
from, derived server-side and shipped whole — and the area nodes from `config.areaPaths`, which is the
tracker's own tree read by the harness.

**The container list is shipped, never re-derived in the browser.** `world.issues` filtered by
`config.containerTypes` is one half of `candidateParents` and the half that is almost always empty: an
Azure item list is narrowed by tag and assignee, so an open Feature is usually visible only as some
_other_ item's parent, and `world.issues` carries it nowhere. `ParentPicker` draws no select at all
where its list is empty, so a list re-derived in the browser would leave the deployments that raise the
missing-parent warning with no way to answer it but "Not applicable".

**The proposed parent is drawn as a `<Ref>` beside the button and never inside one** — the rule
([links](#links)), and here also the point: verifying the suggestion has to be as cheap as accepting
it, or three buttons collapse into one rubber stamp. Like the profile gate it is derived from
`world.issues` and never the retained runs, and it is drawn nowhere at all where the sink cannot make
the write — a proposal answered by three buttons that all 400 is the dead end this cockpit's rules
exist to prevent.

**The proposal is named, never numbered.** A bare `#34076` on the button and in the sentence above it
asks an operator to accept a parent they cannot recognise, and a work item number is the one thing
about a Feature nobody remembers. Both surfaces resolve the title through `proposedParentTitle`
(`web/src/view/orphanGoal.ts`), which reads `world.parentCandidates` first and `world.issues` second —
the candidate list is the half that actually carries a Feature on Azure, and the issue list is what has it where the appraiser proposed something outside that list. Where
neither knows the item the wording falls back to `work item #<n>`, because a title the browser does not
have is not one to invent. The select lists its options the same way, title first with the number in
parentheses behind it.

**The parent question's three answers are `ParentPicker`, one component and two placements.** The
goal page states the same gap louder and offers the same write
([a goal with no parent Feature](#a-goal-with-no-parent-feature)), and two copies of three buttons is
two sets of wording, two disabled rules and two chances for one of them to be wired to nothing. The
band on the goal page is not this row drawn twice: the page filters `placement:parent:` out of its own
bands, so a goal carrying the question is asked it once per surface. The area-path half keeps its own
three answers here — a different question, offered from the tracker's tree rather than from the
board.

**`intake` is the fourth kind with no row of its own underneath it**, and the only one of the four that
is a refusal rather than a proposal. It is read off `issue.appraisal.verdict === 'unclear'` — the goal
appraisal's own hold, which stops pickup for the whole goal ([issue-pickup](issue-pickup.md#block-or-inform-and-why-blocking-is-safe)) —
and it is `yours` on the profile gate's terms: a whole goal's dispatch is held and no agent is sitting
in it.

The row's line says which ask it is and which goal it is about; the **appraiser's sentence is quoted whole
in the band**, never reworded and never clamped, because it is the only account of why the goal is held,
and its `missing` list is drawn under it as the same checklist the ticket comment carries.
Its verdict is one button — `Override → workable`, through `setIssueAppraisal` — because the hold's other two exits are not buttons: it expires when the goal's own text
changes, and it is cleared in the tracker. Beside it sits the same `DesktopLink` every other ask that
wants a conversation carries ([links](#links)), on `discussPrompt(issue.number)`: the exit the band
recommends in prose — answering the `missing` questions on the ticket — is work, and an ask that names
that exit without offering the one surface that can do it leaves overriding as the only affordance on
the card. It changes nothing by itself, which is why it is a link rather than a verdict.

An **unwatched** item is never intake, whatever a stale verdict says: nothing appraises a goal nobody opted
in, so a verdict on one is left over from before it was dropped, and the drop outranks it. Derived from
`world.issues` and never the retained runs, for the profile gate's reason.

**`findings` is a bug investigation's findings waiting on the operator** ([bug-investigation](bug-investigation.md)).
`findingsRows` (`src/asks/issueAsks.ts`) raises one per goal whose `investigationHold` is set **and**
whose current investigation has no resolution — keyed on the hold the standing computed, never on a
reason string nor on the pickup status, which a higher-ranked status (`blocked`) would hide — so the
row stands exactly while the findings are what holds the goal. Take
the investigate label off and the hold goes, and the row with it: an ask for an answer that no longer
gates anything would be a chore. It is `blocking` and `now` — planning is waiting on the answer — and
stage `plan` on the goal's track.

The band draws the findings whole — reproduction, root cause with its confidence, where, blast radius —
and names the agent's recommendation. Under them are the three resolutions (**Plan it**, **Close**,
**Ask for info**), the recommended one in the primary tone and marked `· recommended`, and
**Investigate again**, which clears the row so a fresh agent looks. All four go
through `POST /api/issues/:number/investigation`
([http-api](http-api.md#post-apiissuesnumberinvestigation)). The goal header carries an `Investigation ·`
chip for a current record (`investigationChip`, `web/src/view/issueAsks.ts`) — green with the answer
once resolved, amber _waiting on you_ only while the ask itself would stand (`awaitedFindings`:
`investigationHold` set), with the root cause and confidence on its title. Unanswered findings with
the label off wait on nobody, so the header says nothing about them.

**`questions` is a story the dispatcher holds on open discussion questions** ([discussions](discussions.md#where-else-it-is-reached-from)).
`questionRows` (`src/asks/issueAsks.ts`) reads it off `upcoming` — the dispatcher's own held rows with status
`questions`, one ask per story — and never off the discussion files, so it stands exactly while the
hold does, and an expedite or a priority that lifts the hold takes the row with it. It is
`yours` and `next`, on intake's terms, in amber — a gate, nothing broken — and belongs to the goal's
`discussion` pane. The band quotes the hold's reason (the count and the files) and carries the
Discussion tab's `DesktopLink`, `discussionPrompt(n)`: the questions are answered in Claude or in the
file, never by a button here.

**`limit` is the one kind with no row of its own underneath it.** It is built from the _fleet_ —
`state.parkedOnLimit`, keyed on the agent — because a usage-limit park raises no escalation on purpose:
there is no question in it to answer ([runtime](runtime.md#the-limit-park)). Its verdict is
`Resume`, and its second control is the transcript, which is where an operator decides whether carrying
on is worth it. Most of these rows clear themselves: the pulse ends a park once the window `claude`
named has turned over ([runtime](runtime.md#ending-it-on-the-clock)), so `Resume` is for going
early, and for the parks that carry no reset time and would otherwise sit there for good. It draws no reply box anywhere, because the agent's process is usually gone with the
limit and a box that cannot send is worse than no box.

**`dispatch` is the one kind derived from the decision log**, and the only one whose subject is
something the harness _tried_ rather than something anybody raised. A dispatch the executor has
refused on three separate pulses running draws a row naming the origin, the refusal verbatim, and how
long it has been going on ([execution](execution.md#a-refusal-that-keeps-repeating)). Nothing else in the
harness records it: no escalation, no task, no error — the attempt's own task row is settled
`interrupted` on the way out — so a fleet stuck on one reads as a fleet with nothing to do.

Three pulses rather than one, because a slot is held from `ensure` until an agent's process is reaped:
a fleet at its cap trips a refusal that the next pulse clears, and a queue that cried wolf on that
would be noise on a working deployment. The run has to be **unbroken at the head** of that origin's
history, which is what clears the row the instant one dispatch gets through rather than when the old
rows age out of the hundred the snapshot ships. It keys on the `rejected` outcome and never on the
sentence, so both refusals the worktree pool raises arrive here together and so does the next one.

**It has no control, and must not grow one.** What is in the way is outside the harness in both
cases — a checkout of the operator's own standing on the branch, or a cap that has to come down — and
a button that could perform neither is the dead end this cockpit's rules exist to prevent. The band
draws the thrower's own message instead, which already names the branch, the path and what clears it.

**`fleet_stall` is `dispatch` read across the whole fleet**, off `state.fleetStall` rather than the
decision log (`src/asks/stallAsks.ts`): one row, `blocking` and `now`, while the harness has had a
candidate above the cut-line, room under the cap and started nothing for `fleetStallCycles` cycles
running ([pulse](pulse.md#when-the-fleet-stops-dispatching)). It needs no refusal — a
dispatch never attempted stalls the fleet too — and its title quotes the newest refusal when there is
one. It has no control and opens nothing, for `dispatch`'s reason, and it clears itself the cycle a
dispatch is executed.

**`amendment` is a pending plan amendment that no card was raised for**, off `state.uncardedAmendments`
(`src/asks/amendmentAsks.ts`): one row per amendment, on its goal, mapped to the Plan pane in
`GOAL_ASK_TAB`, whose body links to the goal's plan, where it is accepted or rejected
([needs-you](needs-you.md#an-amendment-nobody-was-asked-about)). It clears itself when the card goes up
or the amendment is settled.

**`describe` is the one kind built from an _absence_, and the server decides it.** Every other row is
raised by something — an escalation, a bench task, a reading. This one is the parts whose pull request
is open and which nobody has written a word about, so there is nothing to read it off in the cockpit:
the described set is a per-goal route the goal page calls, and the queue is drawn over every goal at
once. `CockpitState.undescribedParts` carries the list, and `buildAskQueue` draws what it was given rather than subtracting one list
from another it does not hold. It is `next` and always `yours`: the ask holds nothing up — that is the
feature — but the pull request it is about is already open and already spending a reviewer's hour.
→ [pull-requests](pull-request-descriptions.md#the-rail-asks-for-it-and-nothing-waits-on-the-answer)

**`description_wrong` and `description_note` are the automatic check's findings**, one row per
checked newest version that found something, off `CockpitState.descriptionFeedback`. A contradiction
is `next`; gaps alone are `later`. Both open the pull request, where the findings are drawn under the
description. → [pull-requests](pull-request-descriptions.md#what-the-check-raises)

**`assign` asks the operator to put somebody on the fleet's finished pull request.** The server decides
it and sends the shortlist as `OpenPullRequest.assignAsk`
([pull-requests](pull-requests.md#asking-who-should-look-at-it)). The body draws one button per person and a
"Nah" button, all the same size and tone, so declining is not buried. It is `next`, not `later`: it
is asked at the one moment the answer helps, and folded away it would be missed at exactly that moment. It
opens the goal page (the ask panel without one), never the pull request page: the buttons are drawn
where the ask is, and a row that sends the operator somewhere without them is a dead end. On the goal
page's one-line ask the same buttons sit in the line itself, so the answer is one press.

**`assigned` is the one kind that did not come from the harness at all.** Every other row here is
the fleet saying it is stuck; this one is a pull request a colleague put on the operator, which the
fleet does not know exists and will never act on. It is read off `attention.assignedToYou`
([pull-requests](pull-requests.md#a-pull-request-a-person-put-on-you)) — the field the verdict sets **only**
when the assignment is what makes the pull request the operator's court, so a PR assigned to them with
an agent already on its branch, or one whose merge is waiting on their verdict, draws nothing here.
Both would be the same ask twice, which is how a queue teaches an operator to skim it. For the same
reason a **bot's** pull request on them that is failing or conflicted draws no `assigned` row: it is
the [`bot_pr`](bot-prs.md#one-put-on-you-that-is-in-trouble) ask instead, whose panel carries the
three answers — watch it, close it, step off it — that a review request does not have.

Keyed on that field and never on the assignment itself, for the reason `dispatch` keys on an outcome
rather than a sentence: a surface matching the leading reason's wording would file every future
rewording of it as "not assigned". Its **body** draws what is waiting on the pull request rather
than only naming it → [an ask that asks for work draws the work](#an-ask-that-asks-for-work-draws-the-work).

**Its age is how long the pull request has been waiting on _them_** — `reviewWaitingSince`, the
review-wait watermark the pulse folds, which the verdict carries on an assigned court for exactly this
([pull-requests](pull-requests.md#how-long-it-has-been-waiting-on-a-reviewer)). It is deliberately **not** when
the assignment was made: no provider payload says that, and stamping the snapshot's "now" for it would
draw a fresh age on every poll, a row that has been theirs all week reading as one that arrived a
moment ago. A pull request whose clock is not running — red CI, an unhandled comment, a staffed branch,
or one the harness has not yet observed a pulse of — draws no age, and sorts to the top of its group,
which is where an ask whose age is unknown belongs.

**The row says who asked, and what they asked about.** Its line is the verdict's leading reason —
which names the person ([pull-requests](pull-requests.md#a-pull-request-a-person-put-on-you)) — followed by the
pull request's own title: `Priya Raman marked you as a reviewer on “Retry the sweep on a 429”`. The
arm's own reason is deliberately dropped here and nowhere else: `waiting on review` is this very row
said back to the operator, and `not tagged … — the harness is leaving it alone` explains the _fleet's_
silence rather than their obligation. Both still stand on the pull request row, where the question
being answered is what the harness makes of the PR. Which kind of reviewer they are rides on the
metadata line instead (`Required reviewer` / `Optional reviewer`), read off `assignedToYou` — a real
distinction, and a clause every row would carry and no two rows would differ by.

**The row _is_ the way to the pull request, on the provider.** It is the one card whose body leaves the
cockpit: clicking it opens the PR where the colleague wrote it — the diff, the review, the checks, none
of which any page here draws, and all of which are what "please review this" means.

**An `<a>`, not a button** — `PrLink` (`web/src/components/refs.tsx`), which is the one lookup for a
pull request's address on the provider. A destination is what an anchor is for: it opens in a tab of
its own and it middle-clicks like every other way out of this cockpit. The card says so where a token
would, with the same `↗` the references vocabulary gives the door that leaves.

**`Details` opens the rest:** the ask read in context, on the goal's page or in the ask panel — who
asked, which kind of reviewer they made you, and the goal it belongs to. Beside it, in the `cn-refs`
slot at the bar's right edge, is the ordinary `<Ref>` onto the pull request: the same two-door token
every other ask row names a PR with, whose first door is the harness's own page for it. Three
destinations, and one click may not have three, so two of them are controls of their own
([links](#links)).

**All of it is decided in the derivation** — `opens: 'provider'` and `details` — for
`AskDestination`'s own reason: only the derivation can tell a ref that has a page, or an address, from
one that merely looks like it does. A pull request the provider gave no address for falls back to the
ask, because a click that lands nowhere reads as a console that is broken.

**It has no control either, and for `dispatch`'s reason turned around**: there is no verdict to record
and no act to authorise, because the harness has no part in this one. The band says what the pull
request is, why nothing is coming, and offers the `<Ref>` to it — which is the whole of what the row
owes. It stops being drawn the moment somebody takes the assignment off again — or the moment the
operator approves the pull request, which is the same thing said by the provider
([pull-requests](pull-requests.md#when-the-assignment-ends)).

### One ask at a time

**The one-at-a-time order is `focusOrder` — tier first, then `holding`, then the ask's _stage_ — and
it is the server's.** `src/asks/queue.ts` sorts the queue by it and ships each row's place as
`focusRank`; Claude Code's one-at-a-time reader, `ask_next`, walks that order
([one list](#one-list-for-the-cockpit-and-for-claude-code)). A prioritised goal's asks lead it, as they
lead [the queue's order](#the-order).

The stage decides only the ties. `holding` is zero on most asks, and ordered by age alone the oldest
ask on a deployment is almost always the one about work that never started: a page of **intake holds**
in front of every review thread, bench row and merge on work the fleet is out on right now. Each card's
`stage` ([needs-you](needs-you.md#one-card)) is a part's own life run backwards, lowest first: a **merge** is one press from landing; a **reply** or an assigned review is
on a pull request that exists; a **bench row**, a validation or a close-out is checking something
already delivered; an **escalation**, permission or park is an agent out this minute; an **intake**
hold, a profile proposal or a placement question is work that has not begun; and the **deployment's
own** asks — a config gap, an upgrade — come last. Every card declares one, so a new kind is placed
deliberately rather than inheriting the last one's.

**It sorts under `holding`, never over it.** An ask stalling four parts is stopping more work than one
stalling none whatever either is about, and a stage that outranked it would quietly re-decide that.
→ `test/overviewAskOrder.test.ts`

### Urgency and group

**Three urgencies, and the question they answer is _what do I answer first_.** `AskUrgency`
(`src/asks/askRow.ts`) is `now`, `next` or `later`. Each card declares its kind's urgency
([needs-you](needs-you.md#one-card)), so a new kind is placed deliberately rather than inheriting the
last one's. `now` is what the fleet cannot get past — a recovery, an escalation, a permission, a
refused dispatch, a stalled fleet, a config fault, the proposals that gate work (`plan`, `merge`) and
the findings planning waits on. `next` is an obligation of the operator's that gates something.
`later` is an ask holding nothing at all. **`validate` is `later`**: checks are run when the operator
chooses to, and the close-out still counts what is owed, so nothing is lost by it waiting.

**`limit` is `later` and `blocking` at once, which is the point of having both readings.** An agent is
parked and its slot is held, but there is nothing the operator can do about a window that has to turn
over, so it does not belong above a question an agent is sitting in. Urgency is about what is
_answerable_; the group is about what is _stopped_. Folding one into the other loses whichever reading
it was folded into.

**Held parts, and a prioritised goal, promote any ask to `now`, whatever its kind**
(`src/asks/queue.ts`). A watch row with four parts waiting behind it stops more work than most
escalations, and an urgency read off the kind alone would file it under "whenever". `holding` is the
one number the merge already computes for every row, and it is the honest measure of what an ask is
costing. It is applied in one pass over the finished rows — `AskDraft` is the row as its sources write
it — rather than restated at each push site, where `holding` is not always known.

**Two groups, split on who is stopped.** `blocking` means an agent is parked and cannot proceed;
`yours` means the obligation is the operator's and nothing inside the fleet is waiting. A profile gate
is `yours` for that reason and against how much it stops: it holds a whole goal's dispatch, and no
agent is sitting in it. A limit park is `blocking` for the rule's own reason: the agent is stopped, its
worktree and its slot are held, and the harness will not resume it on its own.

**An ask wears its kind's hue**, so a queue of successes and a queue of faults read differently at a
glance. A tone is five custom properties on the
row or the band — `--cn-tone`, `--cn-tone-fill`, `--cn-tone-bg`, `--cn-tone-line`, `--cn-tone-ink` —
set by one `.cn-t-*` class and inherited by everything inside.

**`upgrade` and `project_pull` are the two kinds derived from a _reading_ rather than from anything
raised** — `src/asks/updateAsks.ts`, off `state.build`. No rule in the harness will ever answer
either. Both are always `yours`, since nothing is parked and no slot is held, and they are the only
rows whose controls act on a repository rather than on a piece of work, which is why the body opens
the build panel and the acts sit beneath it. → [self-update](self-update.md#the-asks-are-on-the-rail)

### The order

**The order is the derivation's, and the cockpit never re-sorts.** `railOrder` in `src/asks/queue.ts`
sorts, on the server:

1. **Recovery first** — while it is up no pulse runs at all, so every other row is waiting on it
   whether or not it says so.
2. **A prioritised goal's asks.**
3. **By urgency**, `now` before `next` before `later`.
4. **`blocking` before `yours`.**
5. **Most-holding first.**
6. **Oldest first.**

`test/console.test.ts` feeds deliberately out-of-order rows and asserts array order survives the
grouping — a second sort in a component is the drift that would make the cockpit's order stop being
the server's.

**Every row states what it is holding**, and that count is a sort key. `holding` is **live direct
dependents only** — the parts whose `dependsOn` names this ask's slug and which are not retired. A
transitive count would claim work that a sibling, not this ask, is the blocker for. `partHolding`
(`src/asks/inboxAsks.ts`) is the one implementation, and the sentence is worded once, by
`holdingLabel`, so "1 part" and "3 parts" agree with their noun on every surface. **A row holding
nothing draws no count rather than a zero.**

### A row is one factual line

**The row says which ask it is and which goal it is about, and nothing else.** A plan approval's
prompt is four paragraphs, and a queue of those cannot be read at a glance. `askLine`
(`src/asks/lines.ts`) words each row instead: a summary of the act, then `for #395 · <the goal's
title>`.

- **The act, from the row's own source and never from the prose.** A proposal knows which act it is,
  so `Plan ready`, `Draft reply to <the reviewer> for PR #412`, `Merge waiting on your verdict for
PR #412`, `The delivered work did not reach the goal`. A permission states its tool and command; a
  questionnaire states its count; a plain question is the only one with no act to name, and its own
  first line is the most factual thing there is.
- **The goal is named, not numbered.** `#395` alone is not something an operator recognises, so the
  goal's title rides with it — resolved through `goalIssue`, and simply absent for a goal the world no
  longer carries.
- **The ref is dropped where the summary already spells it out**, so a close-out reads
  `Close issue #364 in the tracker · …` rather than naming `#364` twice.
- **Free text is clamped to one line**, because a goal title or an agent's own question is whatever
  length its author felt like. The whole of it is in the ask's body, one click away.

**A row names the run it is about, never that run's id.** An agent id is minted
(`agent_${nanoid(10)}`, `src/store/agents.ts`) and identifies nothing to a reader. The harness's own
answer to "what is this run" is its **task's title**, so `buildAskQueue` resolves it onto the row as
`agentLabel`, clamped to its first line. The id stays on the row as `agentId`: it is what a control
resumes and what the drawer is keyed on. A row whose agent the snapshot no longer carries draws the
phrase _a run with no task on record_ — the fact stated, rather than an id offered as a name.
`test/askQueue.test.ts` pins the resolution, the clamp and both fallbacks.

### Where a row leads

**Every row that can be answered opens somewhere, and `row.opens` says where** (`AskDestination`). A
row is a link to a goal wherever there is one: `opens: 'goal'` draws that goal's page with the ask
pinned at the top of it. The other values are the cases where that is not possible:

- **`'ask'` — the ask panel**, a modal drawing the same `NeedsBand` the goal page draws,
  through the same shared components. It is the destination for an ask with **no goal page to be
  answered on**: an escalation on a pull request no ticket owns, a bench task with no ticket, or a
  goal-shaped ref the world no longer carries. The panel closes itself — answering settles the row,
  the next snapshot drops it, and a panel whose row is gone draws nothing rather than offering a
  second verdict on a settled ask.
- **`'provider'` — the pull request on the provider**, and the assigned row alone (above).
- **`null` — the recovery hold alone**, which is harness-wide and is answered on the banner above the
  console.

**The destination is decided in `buildAskQueue`, never in a component**, and this is the load-bearing
part: only the derivation can tell a `goalRef` that _has_ a page from one that merely looks like it
does, which it asks through `goalIssue` — the same lookup `buildGoalPage` returns null on, so the two
cannot drift. Routed on `goalRef` alone, every PR-origin escalation would be inert and every ref the
world had dropped a click that lands nowhere; both read as a console that is broken.
`test/console.test.ts` asserts the shapes and that the ask panel closes on the row settling;
`test/askQueue.test.ts` asserts the routing itself.

**A `pr:<n>` origin is resolved to its goal, not read literally.** Most asks the harness raises come
from a pull request, and most pull requests belong to a goal. `goalOfPr`
(`web/src/view/goalRefs.ts`) matches the same three ways `ownsPr` does, read backwards: a part's
`prNumber`, the tracker's `linkedPrNumber`, or the branch convention. The convention itself has **one**
implementation, `branchGoal`, because it is read in both directions and two readings of one string
shape is how `issue/14` comes to match `issue:1`. A PR no ticket owns resolves to null and keeps the
ask panel: the harness works ticketless pull requests as first-class subjects ([dispatch](dispatch.md)).

**`goalRef` is where an ask is read; `originRef` is what it is about.** Both ride on the row, because
a resolved PR ask needs to say both. `subjectLabel` words it once: `#12`, else `PR #142`, else nothing.

**The ask panel states its subject, always as a link** (`ConsoleRootPanels.tsx`). It is the one
surface with no context drawn around it: a goal reads _— read it in context →_, which closes the panel
and opens that page; an orphan reads _No linked goal · raised on #142, a pull request no ticket owns_,
linked out to the provider; and an ask with neither says so in those words. An operator who cannot
tell "no goal" from "the goal did not load" is answering blind.

**A band on the goal page can be opened as that panel** (`Open` in its header). It is the same
`needBody`, so it is one ask reachable two ways rather than two asks.

**A human-task row always has a body.** `needBody` picks a body by the row's kind, and a kind with
no entry of its own that is a human task falls to `taskBody`, whose default draws the task's detail
and its Done / Decline. It never falls to the escalation body, which finds no escalation by the row's
id and draws nothing — an empty panel and a click that reads as dead.

**The fixtures carry no goal-less ask.** Every fixture pull request under work is owned by a ticket,
so every fixture ask leads to a goal page. The goal-less reading is still exercised —
`test/console.test.ts` builds the orphan — because the fixtures are meant to read as a typical run.

### The plan band shows the plan's summary, not the ask's prose

A plan approval's whole prompt — the template's sentence, why the planner split it that way, and a
paragraph on what approving and rejecting do — is a second, longer account of the plan beside
`context.detail`, the planner's diagnosis and approach that the plan sheet leads with.

`EscalationCard` drops that prose for a `plan` proposal and keeps the summary, which is what the
operator is deciding on; the split, the evidence and what it rules out stay behind **Read the full
plan**, and what approving and rejecting do is what the two buttons' own hints say. A drafted reply
drops its prose for the same reason — its body _is_ the draft, which the card draws open under a label
of its own, since it is the thing being approved.

**What is kept is the appended caution.** `caveatNotice` (`src/plans/planCaveats.ts`) writes its
bullets under a `Before you decide:` line, appended to the rendered ask rather than interpolated into
it — the planner's own uncertainty, an unclaimed pull request on the branch, parts already blocked. It
is the one part of the ask that is about _this_ decision and appears nowhere else, so `splitCaution`
keeps it while the rest goes — **unless the same caveats are drawn as tick boxes**, and then the
caution is the checklist restated and the card drops it too. Its closing instructions are bullets
rather than a paragraph, as is `planApprovalNote` above it: on the surfaces that do _not_ draw the tick
boxes, that block is the whole of what the operator is told
([planning](planning.md#what-the-plan-raises-is-acknowledged-not-merely-rendered)).

### An ask that asks for work draws the work

Almost every ask is answered _by_ the ask: a verdict, a pick, a sentence in a box. The `validate`
bench row is not — it asks somebody to go and run a delivered goal's checks and record what they saw
([validation](validation.md#saying-so-on-the-bench)) — and a body of prose that tells the operator to go
and find the work leaves the ask unanswerable where it is read.

So the body draws the goal's **own check rows**, from the same `ValidationSection`
(`web/src/components/ValidationSection.tsx`) the goal page manages them with — the steps, the
resources, and the four readings — with every check still owed **already open**. One component, so a
check cannot read one way in the ask and another on the goal page, and recording a result here is the
same write it is there. It is `needBody`, so the ask panel gets it too: this is one ask drawn several
ways, not several asks.

**Except on the goal page, where the rows are already a pane away.** The rule is about _reaching_ the
work from where the ask is read, and on Needs you and in the panel that means drawing it. On the goal
page it means the opposite: a second live copy of the whole sheet is the ask drawing the page it is
standing on. The goal page answers this twice over — the ask is a row there, so no body is drawn
until the row is opened in place, and `NeedsBand` still takes `checksBelow` for a body drawn on that surface, which says how many
checks it is about and offers the way to them: selecting the Checks pane through `GOAL_TAB_OF` and
scrolling to `GOAL_ANCHOR.validation`. The rows themselves stay in one place on that surface, and it is
the place that already owns them. `test/askBodies.test.ts` pins both halves: the body draws no sheet
with `checksBelow`, and draws one without it.

**Above the rows go the runners, not the desk's prose.** The ask draws the goal page's own
`TenantBanner` and `RunStrip` (`web/src/console/goalRunners.tsx`) — the tenant that would make a
reading untrustworthy, then one line per place a run can happen: _your machine_, and each environment
with a page, with the **OK, run it** that page is waiting on. The strip says what the desk's detail
says — that a page is waiting for an OK — as a control. It is the same component the
Validate pane draws, so a run is still started by one implementation; on the goal page itself the ask
draws neither, for the same reason it draws no rows. The desk's detail is still what the row says
everywhere nothing is drawn, and where the snapshot cannot build the goal's page the prose is the
whole body: a row filed against a goal this cockpit cannot see is still a row somebody has
to settle.

**A settled check is drawn closed.** Open is what "this one is yours" looks like here, so opening the
passed and waived ones with them would say nothing, and the rows still owed would be the ones nobody
could find. `test/askBodies.test.ts` pins both halves off the row's own disclosure.

**The `close_out` row draws a summary, not the rows.** Its question is _is this goal finished?_, and
the four things that answer it are a list, not a sheet: **the goal** (its `Ref` and title), **where it
is** — every environment's reach verdict, with how long ago the goal arrived there off
`environmentArrivals` (the arrival record, never the reach row's `at`, which is the latest probe) —
**the checks**, one line each with its state, and **the pull requests** that merged for it. The check rows
are the validate ask's controls, on a question that is not about recording readings. A check is
`CheckLine`, the sheet's own line, which opens the goal's checks; a pull request is `closedPrRow`,
the cockpit's one pull-request row. **On the goal page's Close pane it draws only its answers**: the
pane draws the reach and the record directly below, and the summary above them would be the pane
twice. Where the snapshot cannot build the goal's page, the desk's prose is the body.

The same reading applies to two more asks, and the rule it follows in each is: **draw the thing the
answer is about, keep the desk's prose, and never re-derive what the server already decided.**

**`supply` — the items it is asking to be put in play.** The runway ask says _how much_ work is
missing ("4 open issues nobody has watched") and lists _which_, each with the same `setIssueWatched`
control the tickets board uses, pointing at the tickets tab past the first few rather than becoming a
second board.

**The list is `issue.pickup.status`, never a label read in the cockpit.** The runway reading counts an
issue as unwatched off that status, from the same pickup context the snapshot stamps it with, so a
list built the same way names exactly what the count counted. Built from `config.watchLabel` and
`issue.labels` instead, it would ignore `ownWorkOnly` — which resolves the label against
`labelsAddedByViewer` — and the precedence a paused, delivered or appraising goal takes over
`unwatched`, and the ask would name issues the sentence above it never counted.
→ [issue-pickup](issue-pickup.md), [supply](supply.md)

**`watch_reading` — a box for what the query returned.** A post-deploy watch check on a source only a
person can run is asked in the queue: the desk's detail is the query itself, period filled in and fenced
in its language with the link to run it, and under it `WatchReadingAsk` (`web/src/console/taskAsks.tsx`)
draws a box for the rows — or a measure's one number — a second for a signal's presence rows, and
**Record the reading**. The boxes are the Signals card's own field grammar (`cn-sig-form`, `cn-sig-field`,
`cn-in cn-sig-area`), not a stylesheet of their own. It reads which box to draw off `CockpitState.watchAsks`, the server's own list,
and posts to the route the desktop `watch_reading` tool's object shares, so a paste and an answer from
Claude are one write. Done and Decline stay, for somebody who will not run it.
→ [post-merge](post-merge.md#a-source-only-the-operator-can-run)

**`assigned` — what is waiting on the pull request.** Somebody put a pull request on the operator
where the fleet cannot see it, so the ask is an index of what that costs: the threads still open or
reopened, read through `buildPrPage`, the pull request page's own reading, so the two cannot disagree
about which thread is still waiting. Its attention reasons are drawn **one per line**: they are
separate facts — who put it there, and what the harness is not doing about it — and joined with a
separator they read as one sentence nobody wrote.

## The goal page

**An ask row opens the goal it is about, with the ask pinned at the top of that goal's page.** An
escalation shown without the goal it is about is a sentence with no subject. Answering "Redis or Postgres?" wants
the ticket, the plan, the part's siblings and what is waiting on it — so the ask is drawn _with_ them
rather than in an inbox beside them.

`buildGoalPage(state, ref, needs)` (`web/src/view/goalPage.ts`) assembles the whole page from the
snapshot. It returns **null** for a ref the world does not carry: a page of empty sections is
indistinguishable from a goal that exists and has nothing on it, and only one of those is worth
drawing. A **retained run** is found too (`retainedRuns`), so a goal whose ticket the tracker has
stopped returning still has a page to be dismissed from.

**A retained run is marked stale, never removed.** The page header and the row both carry `StaleChip`: the tracker
stopped returning this item, and — where the ticket mirror has a row — what the tracker now calls it
(`tracker: Resolved · seen 3h ago`). The chip's title says exactly what the marking covers: the title,
description, labels and state are the harness's copy from the last pulse the item was live, and the
run, plan, pull requests, agents, spend and notes are the harness's own record and current. Without it, an Azure item moved to `Resolved`, or one whose watch tag was removed, would vanish from
every list in the cockpit the moment it left the open set, with its pull requests still open and its
money still on the table. The header's state chip on such a goal is the harness's
copy, which is why the stale chip sits beside it. The marking rides only on `retainedRuns`
([world-model](world-model.md#issue)); a live issue never carries it, and the dispatcher's union of the same
stubs is untouched.

**A null page is drawn as a null page, not as the tab underneath.** Falling through to the tab body
would leave the address bar saying `goal=issue:412` while the screen goes on showing the list, so the
click would read as a control that does nothing. So a selected
goal the snapshot does not carry gets a short panel naming it, saying why there is nothing to draw, and
offering the **tracker** — which is where the answer actually is — plus the crumb back to the tab.

On the Tickets tab this is the common case rather than the corner. The tab lists the **mirror**, which
keeps every item ever swept; the page is built from the **snapshot**, which holds only what the last
scan returned. Every frozen row is therefore in exactly this position, and under `tracking=any` that is
most of them.

`needs` is **passed in** rather than rebuilt, so Needs you and the page are one reading — answering on
either settles the row and the next snapshot clears both, with nothing kept in step by hand.

Order on the page, top to bottom:

1. **The goal header**, in two rows with fixed roles — what the goal _is_ and what anybody has decided
   about it on one line, then what you can do to it ([The header](#the-header)).
2. **The ask rows** — every open ask on this goal, one tile each, laid out as a grid
   ([the ask rows are tiles](#the-ask-rows-are-tiles)). A row is all one press and opens the
   ask panel, which is where the whole of an ask already lives. Each takes its kind's tone and its group's weight, as
   on Needs you, so a row and the ask it opens read the same. **A goal with no ask draws no row at all** — a strip that is sometimes furniture stops being
   read as a demand.
3. **The tabbed panel** — the five panes, the one the goal's own state opens, and the tabs that select
   them ([The panes](#the-panes)). The Ask pane leads with the parent band, where the goal hangs off
   no Feature ([A goal with no parent Feature](#a-goal-with-no-parent-feature)).

**An ask is drawn where the operator will look, and the whole of it one press away.** Both halves are
load-bearing. A band behind a tab is an ask nobody answers, so
the rows are above the tabs; but a band drawn _in full_ there is three hundred pixels of ask between
the tabs and the pane they name, on exactly the goals carrying more than one — and a navigation whose
content starts that far below it stops reading as that content's control. So the goal page says there
is an ask, which kind, and — through the dot on a tab — which stage it is about; `NeedsBand`'s `line`
draws that row, and pressing it opens the same `needBody` the ask panel draws. One implementation
of the ask, two ways to reach it, rather than two asks.
→ [An ask that asks for work draws the work](#an-ask-that-asks-for-work-draws-the-work)

### The panes

Read top to bottom, a goal's cards are a scroll, not a page: the ticket sits a screen and a half above
the environments, and which card is worth reading changes completely between a goal nobody has
planned and one held at a gate.

So the cards are grouped behind **tabs**, declared once in `GOAL_TABS` (`web/src/view/goalPage.ts`)
with `GOAL_TAB_OF` mapping each foldable section to the pane that holds it:

| Pane           | id           | What is behind it                                                                                                                                                                         | Carried by                                      |
| -------------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| **Ask**        | `ask`        | the ask as it stood at pickup, what you have asked for since, the sequence this goal waits behind                                                                                         | —                                               |
| **Discussion** | `discussion` | the story's discussion file read back, with its feature's standing decisions and open questions — drawn only where `discussionsDir` is set → [discussions](discussions.md#in-the-cockpit) | —                                               |
| **Plan**       | `plan`       | the plan's waves, each part wearing the standing of the pull request that carries it                                                                                                      | —                                               |
| **Validate**   | `validate`   | the check set, the local check plan, and the sheet an environment's own run answers rows of it from                                                                                       | whichever declares `arrival.opens: 'validate'`  |
| **Close**      | `close`      | the environments and the gate, the part/environment matrix, and the record — spend, the tail, this goal's subtree of the work graph                                                       | whichever declares `arrival.opens: 'close_out'` |
| **Watch**      | `watch`      | the declared signals, and what the window this goal's arrival opened has read back                                                                                                        | whichever declares a `watch` block              |
| **Supervisor** | `supervisor` | the goal's supervisor, where supervisors decide → [feed](feed.md#in-the-cockpit)                                                                                                          | —                                               |

**Ask and Plan are the work, and Validate, Close and Watch are obligations rather than places.** Three
consequences:

- **No tab is named for the merge.** `Plan` already reads `4/4 parts merged`, and a check is executed
  against the delivered goal, typically somewhere real.
- **The checks and an environment's sheet are one list.** A `check` row on an
  environment's sheet carries a Merged check's `sourceId`, and the run's outcome is written back onto
  that check as `resultBy: 'spec'` ([remote-validation](remote-validation.md)). One list, seen twice — the record,
  and a remote control for part of it. So all three of `validation`, `localValidation` and
  `remoteValidation` sit behind **one** pane.
- **Nothing is called Done.** A post-deploy watch opens on an arrival in production, which for most
  deployments happens _after_ the work is closed ([post-merge](post-merge.md)), so a last tab called
  Done would have a live tab after it.

**Discussion and Supervisor are places beside the work, not stages.** It is never the pane the landing rule opens,
qualified by no environment, and drawn only where it applies — `goalPanes` leaves Discussion out where
`discussionsDir` is unset, as it leaves out `watch`, because a tab that could only ever say "off" is a stage the goal
cannot reach.

**An obligation tab names the environment that carries it, and the naming is derived from config.**
An environment already declares what arriving there _means_, per environment and opt-in:
`arrival.opens: EnvironmentGate[]` and a `watch` block ([environments](environments.md#what-an-arrival-means)).
`goalObligations(environments)` reads that declaration and nothing else, off the
`CockpitConfig.environments` the server ships — the **declaration**, never a goal's reading of it,
because the row is the deployment's shape and must not change between two goals on it. A deployment
that runs its checks on a test environment and watches telemetry in production already says exactly
that in its config, and the row then reads as the operator's own sentence: _ask, plan, wait for a
deployment to test, validate on test, close, wait for a deployment to prod, watch_.

**There are no per-environment tabs.** Environments are not grouped by stage — `EnvironmentConfig` is a flat ordered list and the order is the promotion order
and all the structure there is. Most deployments configure no environments at all, and validation is
always on, which would leave them nowhere to see their checks. And some rows are never on a sheet at
all: `sheetRows` skips a declined check deliberately, superseded, waived and deferred rows are not
pressed, and nothing before the first arrival is — the set is authored the moment the assessor says
`delivered`, with no environment in sight.

#### How the row degrades

This is the half that makes it generic rather than one deployment's layout hard-coded, and
`test/goalObligationTabs.test.ts` pins each row of it at the `buildSystem` seam:

| Configuration                             | What the row does                                                                            |
| ----------------------------------------- | -------------------------------------------------------------------------------------------- |
| No environment opens `validate`           | `validate` stands unqualified — the checks are a person's, by hand or on a local run         |
| No environment declares `watch`           | No `watch` tab, and the signals fold onto `close`                                            |
| No environments at all                    | `validate` and `close` stand unqualified; no `watch`                                         |
| Two environments open the same gate       | That tab carries a picker scoped to **just those** environments                              |
| An environment carries more than one gate | It is named on each tab it carries — the tabs are obligations, and one place can owe several |

Ordering falls out of the environment list, which is already the promotion order, so a deployment that
watches before it closes gets its own order without the cockpit having an opinion.

**`validate` and `close` are always drawn, and `watch` is the one pane a deployment can lack.** Every
deployment owes its checks and its close-out whether or not an environment's arrival is what opens
them, so leaving either out would be the row losing a stage the goal still has. A watch window, by
contrast, cannot open at all where no environment declares one, and a tab for a stage the goal can
never reach is worse than no tab. `goalPanes(page)` answers which panes this deployment draws;
`goalPaneOf(page, section)` is `GOAL_TAB_OF` folded onto one of them, because **no card may vanish
because a deployment declared no watch** — the signals are still the goal's, and folded into `close`
they land where an operator finishing a goal is already reading. `GOAL_ASK_TAB` folds the same way, so
an ask never loses its dot.

**One `?sheet=`, read by every obligation pane through `obligationEnvironment(page, tab, picked)`.**
The operator's pick when that tab's obligation is one the picked environment carries, then the
furthest environment this goal has reached, then the first declared — and **null** where no
environment carries the obligation at all. A pane must never be scoped to an environment that does not
owe it: a pick made on Close would otherwise scope Validate to an environment with no sheet, which is
a right answer to the wrong question.

**The record is not a stage.** Spend, the tail, the transcripts, the reference material, and the
settled check rows a sheet never sees — declined, superseded, waived — are an archive, not a step.
They fold into `close`, which is when an operator starts reading them, rather than taking a tab of
their own.

**A tab's id is its label, lower case.** The pane the label says is the pane `?pane=` names and the
pane `GOAL_TAB_OF` maps a section to. An id that disagrees with the word on the control is a rename nobody
can grep for. The environment the tab is qualified by is drawn beside the label and is **not** part of
the id: it is configuration, and an id that moved when somebody renamed an environment would break
every bookmark on the deployment. A `?pane=` naming a pane this deployment does not draw hands the
landing back to the lifecycle rule rather than selecting an empty panel.

**A part and the pull request that carries it are one thing**, which is why Plan is one pane and not
two: the plan's parts each name a pull request, the pull request's court chip is what says whether that
part is moving, and reading either without the other means scrolling between them.

**`GOAL_TAB_OF` is the page's map, not the console's.** A press that names a card and the tab that card
is drawn behind cannot disagree — a jump that landed on a card behind a pane nobody had opened would be
a button that appears to do nothing, which is the dead end this spec keeps naming. `GOAL_ANCHOR` is
keyed on the **card**, never on the pane, for the mirror-image reason: `close` draws the environments,
the tail and the record, and an anchor keyed on the pane could only name one of them.

#### The tabs and the pane

`TabbedPanel` (`web/src/console/TabbedPanel.tsx`) draws both. The tabs are one row on the page's own
ground, closed by a hairline, and the chosen one is underlined in the accent with its name in the
page's ink. The chosen stage's cards stand on the page under it, each with its own border. There is no
panel around them, because a card inside a panel is a box inside a box, and the underline already says
which row the cards answer to. A tab's name, its qualifier and its reading are all in the page's type;
the reading takes the colour of its state.

**A stage is where you go, so the stage is the button.** There is no separate track strip stating the
tabs' numbers a second time; `buildGoalNav` is the one function.

**A tab carries a reading, and a reading is never blank.** A tab is a stage as well as a way in, so it
says where the goal is on that stage — `1/5 parts merged`, `no checks`, `reached staging`,
`delivered, ticket open`, `clean so far`. `buildGoalNav(page)` is what answers, and four rules make it
safe to read at the top of a page:

- **Every reading is one a card below already draws.** It folds `parts`, `issue.validation`,
  `environments`, the open pull requests and the tail's own fields; it computes no verdict of its own.
  A tab that measured something itself would be a second opinion that can disagree with the pane it
  selects.
- **What wants a person outranks how far the work got.** A pull request in the operator's court reads
  `1 in your court` on Plan before the parts do, and a held gate reads `gate held` on Close before
  the delivery or the count does. `test/goalTabs.test.ts` pins each.
- **A tab with nothing to measure draws no meter**, and `done` is `number | null` for that reason.
  Null is a third reading and not a synonym for zero: a goal with no check plan has no checks
  outstanding, and an empty bar under "no checks" would report every one of them still to run. The
  same distinction `ValidationVerdict` makes one layer down, and the same one the three reach verdicts
  make for an environment ([environments](environments.md#the-three-verdicts)) — which is why Close answers
  `unknown` in its own words before it would ever say "not shipped".
- **A meter is drawn only against a denominator that cannot grow**, and this is the rule the others
  are read through. `GoalEnvironmentReach.total` is `landings + unattributed merges + the code parts
still owed`, so it grows every time a plan decomposes further — a bar against it runs **backwards**
  while the work goes forwards. Worse, it is a fraction of the wrong question: a goal is checked as a
  whole or not at all, so between its first part landing and its last it is not part-way checked, it
  is **not checkable**, and a bar at 57% says the first. Close therefore reads what is still owed
  (`3 landings owed`, blue — work under way, not a stage with nothing yet) with `done: null` until an environment holds every landing, and only then draws
  a meter — over the **environments**, which are configuration and fixed. Plan and Validate may draw
  one, because an approved plan's parts and a settled check plan are both closed sets. Ask's meter is
  over **readiness checks** (`askStage`,
  `web/src/view/goalStages.ts`): the appraisal found the ask `workable`, and — only where the tracker
  places work items (`canPlaceWorkItem`) — the item has a feature (a parent) and an area path. A
  placement the operator declined (`Not applicable`, or settled with no parent) counts as met, and so
  does a parent the item's type never needs. The path check reads the server's `appraisal.areaPathUnset` — still on
  the project root and not declined — not the absence of a path _question_, which is raised only when the
  appraisal proposed one. On GitHub that is one check; on a placing tracker three.
  Before the appraisal lands every check reads unmet: the placement facts ride on it, and the
  appraisal runs before anything is dispatched. The denominator is the deployment's, so it cannot grow. The reading names the first unmet check —
  `not appraised`, `unclear`, `no feature`, `no path` — and otherwise `ready` or the instruction count.
- **Every tab the deployment draws is drawn on every goal of it**, Close included, which reads
  `not reached` where no environment is configured. The row keeps its shape between goals: a control
  that gains and loses a column cannot be aimed at from memory. Which panes exist is a question about
  the **deployment** and never about the goal, which is why `goalPanes` reads config and nothing else.

**Watch carries the post-deploy watch's window folded to a word** — `clean`, `clean so far`,
`not read`, `regressed` — rather than computing a second verdict, which is the first rule applied to
the newest card. This is the one place a watch is reduced to a word, and the reduction is
one-directional: `regressed` first, then anything not `clean` reads _not read_, and only a window
whose every check came back clean says so. A tab with space for one reading must never fold an unread
environment into an all-clear. A goal with no window open yet reads what is true of the signals
instead — `no signals`, `not opened`, or `2 awaiting you` where the assessor's set is still proposed
and the operator owes the accept (`awaitingAccept`: the record authored and not accepted). A set sent
back keeps its rows `live = 0` as the account of what was refused, but nothing in it is the operator's
to answer, so it counts none.
→ [post-merge](post-merge.md#the-watch-in-the-cockpit)

**One dot, where an ask is waiting in that pane.** `GOAL_ASK_TAB` maps every `NeedKind` to the pane it
belongs to, total over the type so a new kind is placed deliberately, and an ask about the goal as a
whole — a config gap, a recovery, the fleet parked on a rate limit — maps to null and puts a dot
nowhere. One fact that is no `NeedKind` puts a dot too: an unanswered parent ask, on the Ask tab
([A goal with no parent Feature](#a-goal-with-no-parent-feature)). The dot says there is an ask on the control the operator would
press anyway.

**And the same map is what a press on the ask carries with it**, through `openGoalForAsk`
(`web/src/console/jump.ts`) rather than `selectGoal` — on the ask panel's "read it in context" and
wherever an ask row opens its goal. `selectGoal` names no pane, so the landing
falls to the lifecycle rule below, which reads the goal's _state_ and not the press: a goal whose
checks have begun opens on Validate however the ask was about its plan, and an operator who pressed
"nobody has said what this pull request does" arrives at the checks with nothing to say why. An ask
with no pane still leaves the landing to the rule, which is the right answer for one that is not about
any stage. `test/goalTabs.test.ts` pins both arms.

Each tab takes its hue from a `cn-t-*` tone alias, so it invents no colour and owes no new token —
green settled, blue moving, amber held or failed, grey not reached.

**The folds are inside the panes.** A tab is which reading you are looking at; a fold is how much
of one card you want ([Folding what is not relevant yet](#folding-what-is-not-relevant-yet)). The two
answer different questions, so a card that opens itself when its stage arrives goes on doing that in
whatever pane it sits behind.

### Which pane opens

`goalTabOpening(page)` answers which pane a goal opens on when nobody has picked one, and the sentence
that says why — read top to bottom, first answer wins, and **the order is the rule**:

| The goal…                                                     | opens on |
| ------------------------------------------------------------- | -------- |
| is finished, closed or abandoned                              | Close    |
| is held at an environment gate                                | Close    |
| has a pull request in the operator's court                    | Plan     |
| has a flagged check plan or local run                         | Validate |
| has **every** landing in an environment, and checks under way | Validate |
| has **every** landing in an environment                       | Close    |
| has begun its checks                                          | Validate |
| has a plan, a pull request or an agent                        | Plan     |
| has none of those                                             | Ask      |

**"Finished" is the ticket closed, the run dismissed, or a `done` conclusion that owes no checks.** A
`done` the harness reached itself — every plan part merged, or an agent's verdict — still has checks
owed while any live check is `unrun`, `failed`, `deferred` or `captured`. Such a goal is not finished,
and it falls through to the arms below it, which land it on Validate. An operator's own `done` is
final whatever the checks say.

**A press that knows its pane beats every arm of this table.** The rule answers for an arrival at a
goal, not for an arrival at a question: `openGoalForAsk` and `openGoalPane` both put the pane on
`Place`, and a pick on `Place` is never re-answered here.

**A `describe` ask does not open the goal at all.** Its destination is `pr`, the cockpit's own page
for the pull request, because that is where the description is written
([It is written where the change is read](#it-is-written-where-the-change-is-read)) — an ask that
opened the plan pane would land the operator a page away from the only field that answers it. The row
keeps the _part's_ origin, which is what the ask is about and what the surfaces that mark the part
read; `prNumber` rides beside it as the thing the press opens, set only with that destination. Its
card in the band carries the same press as **Describe it**. A `pr` destination is the one case where
the dot on the goal's navigation and the press disagree, and deliberately: the dot says the ask is
about the plan, which it is.

**The environment arm reads `reached`, never `partial`.** A goal with one part in staging and three
unwritten has nothing behind Close but an account of what is owed, and landing an operator there
would answer a question they did not ask while a pull request sits in their court.

**An arrival opens two obligations at once, and which of them is live is which one has something in
it.** A sheet is assembled _by_ the arrival, so where there is one the checks are the question and the
close-out is waiting on their answer — hence the pair of arrival arms, the narrower first. A held gate
lands on Close rather than on the gate's own tab because the hold is the operator's to release and
the release control stands beside the environments.

Every arm names a state some other surface on this page already draws, so the landing and the tab's
own reading never tell two stories. The sentence is not decoration: it rides in the selected tab's title, so
"why am I here" is answerable without reading this document.

**It decides the landing only, and the landing is latched to the visit.** `goalTabOpening` is a reading
of live state, so a page that consults it on every render has no landing at all: a pull request
arriving in the operator's court, a gate closing or an environment landing each re-answer it and move
the pane mid-read. So `useGoalLanding` in `web/src/console/GoalPage.tsx` holds the rule's answer —
the tab _and_ its sentence — for as long as the page stays on that goal, keyed on the goal so the next
one lands again. A reload lands again too, which is right: that is a fresh arrival.

The operator's pick still beats the latch, and once made it is the only thing read — `?pane=` is that
pick; absent, the latched answer stands ([The address bar](#the-address-bar)).

**The pick belongs to the goal it was made on, and does not follow the operator to the next one.**
`goalMove` in `web/src/cockpit/place.ts` is the one patch every move to a goal page goes through, and
it drops `pane`, `open` and `shut` whenever the goal changes — a fold is about sections of _that_
goal, and a pane carried across outranks the lifecycle rule on a goal nobody has been to. That is the
quiet version of the failure this rule exists to prevent: an ask row that sends the operator to a goal
to answer something lands them on whichever pane they last read, which may draw nothing about why they
were sent, with nothing red. Staying on the goal changes nothing, because there the pick is theirs.

### Folding what is not relevant yet

A goal page draws the whole pipeline whether or not the goal has reached any of it. That rule is what
keeps a quiet surface distinguishable from a broken one, and it stands: **no card vanishes**. Drawn
_open_, though, it is three screens of "no checks", "nothing declared", "not shipped" between the
plan and the work on every goal that has only just started.

So a card with nothing in it yet is drawn **folded**, and its heading carries the reading it would have
given — `Validation · no checks`, `Environments · 0/3 reached`, `The tail · ticket open`. Folded is the
third answer between drawn and gone, and the one that is true of a stage the goal has not reached.

`goalSectionsOpen(page)` (`web/src/view/goalPage.ts`) is where each section starts, and the order the
defaults unlock is the order the questions are asked in:

| Section        | Open from                                                                             |
| -------------- | ------------------------------------------------------------------------------------- |
| `validation`   | the work reaching an environment **and** there being a check, or one anybody ruled on |
| `signals`      | the same arrival **and** a declared check, or one awaiting the operator               |
| `environments` | any environment reading that is not `absent`                                          |
| `tail`         | a delivery, a shortfall, a write-up, or a shut ticket                                 |
| `record`       | never — it has no relevant moment, and folded away it fetches nothing                 |

**The arrival is what makes a card relevant; it is not what puts anything in it.** A goal that
shipped without ever declaring a check reads `Validation · no checks` in its heading, and opening it to
say so at length is the emptiness the fold exists to spare — so both of those rows want an arrival _and_
something to draw. The second arm of each is what opens the card wherever the work is: a check somebody
has already ruled on, or one waiting on the operator, is a card with something in it.

`partial` counts as arrived and **`unknown` does not**: half the work being out there is what the
validation card is most needed for, and a probe that could not say is not a reading that the work
arrived ([environments](environments.md#the-three-verdicts)).

**Both arms of the validation row count live checks only.** A superseded row is one the plan has moved
past, and it is drawn nowhere on the card — so a goal whose only started check was superseded has an
empty card, and the default reads the list as every other reader does, the server's
`validationVerdict` among them ([validation](validation.md)), so it never opens a card to say nothing.

The **ticket is the mirror image** of the rest. It is what every other card on the page is measured
against, so it sits above the plan; open, it is a screen of prose over a running goal, so it folds
itself the moment there is any work to read instead.

**Two `Place` lists, `?open=` and `?shut=`.** A disclosure held in a `useState` compiles, renders and
works right up until the back button steps over it or a reload drops it, and both are silent
([The address bar](#the-address-bar)). Two lists rather than one, because the default is not
"shut": it moves as the goal does, so a single list could only say _not the default_ — and a card the
operator folded away mid-flight would spring open the moment the goal shipped, with a card they opened
early slamming shut for the same reason. The operator's word outranks the reading in both directions,
and the empty pair is still the page as it stands.

**A jump opens what it lands on.** An ask that points at the checks it is about scrolls to a card, and
a card the goal's progress had folded away — or one behind a pane nobody had selected — would make the
press read as a control that does nothing. A jump therefore selects the pane, unfolds the section and scrolls, and it scrolls **two** frames later rather
than one, because the first frame is what paints the pane the tab just selected and an anchor inside a
pane that has not rendered yet resolves to nothing.

**The environment gate's hold is drawn folded or not.** Nothing is filed while a gate holds, so a
delivered goal with an empty bench is indistinguishable from a finished one; a fold is not a reason to
stop saying so.

**The record's disclosure is its own, not the page's.** Its heading carries the node count and only
it knows that, so a heading drawn outside it would either carry no count or carry a stale one. Folded
away it issues no request at all: fetched on open, never polled.

### The header

The header's layout — the goal's number, title, type, state and problems, then one row of main
actions with the rest behind **More** — is [look](look.md#the-goal-page). What its controls do is
[below](#the-headers-controls). A `null` spend draws no reading anywhere on the page, because nothing
was ever measured and `$0.00` would report a goal that cost nothing
([observability](observability.md#per-goal-spend)).

### The control kit

**One button, one link, one dropdown, one group of grouped buttons, and the captioned group they sit
in** — `web/src/components/controls.tsx`, dressed by the `.cn-ctl*` block in `console.css`. A surface
that draws controls reaches for these rather than writing class strings, because each of the faults a
class string invites is invisible to every check the repo runs:

- **A `<button>` and an `<a>` start from different type.** The two draw at two sizes in one row unless
  one rule sets the font for both, which the kit's does.
- **An "on" tint borrowed from another class brings that class's geometry with it.** The engaged tone
  is `cn-tglon`, a name no card wants.
- **A `<select>` sizes itself.** From the same padding it draws shorter than its neighbours, with the
  platform's own caret. `ControlSelect` turns that off and draws the glyph and the caret itself; the
  picker inside keeps owning its options.

| component                            | what it is                                                                  |
| ------------------------------------ | --------------------------------------------------------------------------- |
| `ControlBar`                         | the row; groups wrap as units, never through one, except on a phone         |
| `ControlGroup`                       | a captioned group, and the rule before it                                   |
| `ControlButton`                      | one control that acts, with an optional count pill                          |
| `ControlSegments` / `ControlSegment` | grouped buttons: mutually exclusive states sharing an edge                  |
| `ControlSelect`                      | the chrome a `<select>` wears to sit in a bar                               |
| `CONTROL_CLASS`                      | the seam for `TicketLink` and `PrLink` — components that take a `className` |

**Tone is a prop, never a class string**: `on` for an engaged toggle, `primary` for the one control a
surface expects to be pressed, `danger` for one that destroys something. A caller cannot invent a
fourth. **One height, one edge, one size** — 28px, the same border, radius, padding and 12px
lettering, whatever element the control is built from. `ControlSelect` dresses the `<select>` inside it,
so a select needs no class of its own to match. And **an icon never appears without its
label** (`Icon`, `web/src/components/icons.tsx`): the glyph finds a control faster for somebody who
already knows the row; it is not the name of it.

**The kit is the cockpit's, not one surface's.** `CONTROL_CLASS` is `cn-tgl`, and that literal appears
in exactly one place; every surface that draws a control reaches it from there — the goal header, the
pull-request masthead and its thread controls, the retrospective and scratchpad openers, the human-task
actions. A change to how a control looks is one edit.

**`ProfilePicker` dresses itself through `ControlSelect`**, rather than each caller wrapping it. It is
drawn in the goal header, the plan sheet's parts and the agent drawer — three callers, which is the
shape that drifts on "how tall is a `<select>` next to a button". What the component keeps is the
_options_; what the kit answers is the glyph, the caret and the height. `--cn-r-sm` is 4px for the same
reason it is a token at all: one decision, taken by the console's chips, inputs and controls alike.

### The fold

**One fold, drawn by one component** — `web/src/components/collapsible.tsx`, dressed by the `.fold-*`
block in `styles.css`. Anything in the cockpit that hides part of itself behind a press reaches for it;
a `<details>` in JSX is a lint error pointing here. Without it, an operator cannot tell which headings
open something, whether they are open, or what they would fold — and nothing the repo runs can see
that.

- **`FoldToggle` is the press**, wherever it sits: a chevron in a small box, pointing right shut and
  down open, the label, and a quiet `show` / `hide` after it. The word is always there, because the
  chevron alone answers _which way_ but not _is this a control_. It is bare, so a card heading can
  carry its count, its links and its actions beside it — every goal-page card heading
  (`web/src/console/goalFold.tsx`), the config page's groups, the tickets tab's feature chevron (the one
  place `hint={false}`: it sits in a column of its own beside the feature's name).
- **`Collapsible` is a fold that owns its body**, in one of two looks. **`panel`** is a bordered box
  with a header strip, for a group that owns the rows under it — the validate pane's bands. **`inline`**
  is a quiet reveal inside running content, its body hung off a rule. A header may carry an `aside`: a
  count, a hint, the last line of a run's output.
- **Held by the caller or by itself.** Pass `open` and `onToggle` and the caller owns the state — the
  goal page's sections, which live on `Place` ([Folding what is not relevant yet](#folding-what-is-not-relevant-yet));
  pass neither and it keeps its own. `onToggle` fires only for a press, never for the caller changing
  `open`, so a run opening its own output is not read as the operator asking it to stay open
  ([local-runs](local-runs.md#the-cockpit)).
- **The body stays mounted while shut**, `hidden` rather than unrendered. A fold holding a live
  transcript keeps its stream, and a static render still sees what is behind a shut fold.
- **Every press names its usage event** — `<subject>.expand` opening, `<subject>.close` shutting — so
  a subject a fold is for must carry both verbs ([usage-metrics](usage-metrics.md)). `logClose={false}` is for
  the folds where only an opening is a reading: a plan caveat, a run's files.

**An open card hangs its body from the chevron.** A card whose heading is a `FoldToggle` draws, while
open, a line down from the chevron's centre with everything under the heading indented off it, and
drops the rule under the heading so the two join — so a band inside a card reads as its contents
rather than its sibling. It is one `:has()` rule on `.cn-card`, so every foldable card takes it; a
card with no fold draws none.

**Not every press that shows more is a fold.** These stay what they are, on purpose:

| control                                  | why it is not a fold                                                                                 |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| the top bar's menu                       | a popup over the page, not part of it — `aria-haspopup`, and Escape and blur close it                |
| an ask row on the goal page (`FoldLine`) | the whole row is the press and its verb is the label ([A row opens in place](#a-row-opens-in-place)) |
| a ticket's `?`                           | a one-glyph reveal of the reasons beside the row, not a section                                      |
| a transcript's tool block                | built imperatively by `TranscriptPane` as the stream arrives — a `<details>` the DOM writes, not JSX |

The four tints are tokens — `--fold-fill`, `--fold-head`, `--fold-hover` and `--fold-rail`, each the
foreground mixed over nothing, so they read on any ground and every theme carries them without owing a
value ([Tokens](#tokens)).

### The modal

**One overlay** — `Modal` in `web/src/components/Modal.tsx`. Every sheet that covers the cockpit is
drawn through it: the drawers (the agent, the retrospective, the notepad), the goal's
composers, the questionnaire, the issue and bug filers, an ask opened away from Needs you, the
prompt-template viewer and the hatching ceremony.

**Three ways out for a layer that covers the page**: the backdrop, the close control, and Escape. A
drawer covers nothing, so it has two: its close and Escape. A thing that covers the console must not
have exactly one exit, and a sheet that only one small button dismisses renders
correctly with every check green. The overlay makes the rule general rather than a claim each file
makes separately.

**The face is a prop, never a class string.** The `--cn-*` console family and the shared family are a
real distinction rather than a namespace ([Tokens](#tokens)), so `face` names which pair of classes
the overlay wears and neither sheet has to learn the other's names. There are five, and a caller
cannot mint a sixth:

| face     | backdrop               | surface         | drawn for                                         |
| -------- | ---------------------- | --------------- | ------------------------------------------------- |
| `modal`  | `.plan-modal-backdrop` | `.plan-modal`   | the composers and the filers                      |
| `drawer` | `.drawer-backdrop`     | `.drawer`       | the agent, the retrospective and the notepad      |
| `panel`  | `.cn-backdrop`         | `.cn-panel`     | an ask opened away from Needs you — a `<section>` |
| `hatch`  | `.cn-backdrop`         | `.cn-hatch`     | the hatching ceremony                             |
| `prompt` | `.prompt-backdrop`     | `.prompt-modal` | the prompt-template viewer                        |

The drawer's backdrop takes no presses ([How a surface opens](#how-a-surface-opens)): the page
behind a drawer stays usable, so the drawer's exits are its close and Escape.

**The head and the foot are props, and both are optional.** `title` draws the `pm-head` — `lead`
before it for what the modal is _about_ (the goal's number, a `Ref`), `chips` after it for what state
it is in, then the one close control, spelled the same way everywhere it appears. `foot` draws the
`pm-foot` as the last child of the surface, so a decision bar never scrolls away from the thing being
decided. A face with a head of its own — the agent drawer's, the ask's (`AskShell`,
`ConsoleRootPanels.tsx`), the viewer's `<header>` — passes it as a child instead, because those are
genuinely different heads rather than one drifting.

**A foot is one row**, its buttons at the right after any note. The plan page's foot is the exception: it
stacks, because it carries a field and the plan's warnings above its buttons.

**Escape closes the layer on top, never the one behind it.** The dismissable layers are a stack and
only its last entry answers the key. A nested modal — the template viewer inside the config page, a
questionnaire inside an ask panel — is always the one opened last, so registration order _is_ depth.

`test/modal.test.ts` pins all of it, including from the sharp end: **no `.tsx` outside `Modal.tsx`
may write a backdrop class.** A modal written by hand is a modal Escape does not close, and nothing
else in `npm run check` would see it.

### The button

**One control that does something when pressed, drawn one way everywhere** — `Button` in
`web/src/components/button.tsx`, which is [Mantine's button in the cockpit's colours](look.md#the-component-library).
`AsyncButton`, `SubmitButton` and `ConfirmButton` own the _lifecycle_ — the spinner, the settled
flash, the two-step arm — and take the look through the same props. A primary button is the same act
wherever it is pressed, so there is one family of buttons, not one per sheet.

**The sizes are variables.** `.btn` sets `--button-height`, `--button-padding-x` and `--button-fz` (36px, and
28px when small), so a surface with a tighter bar, such as the top bar, changes those and not the button.
`buttonClass` still writes `btn`, for a surface's own geometry to name.

**Tone is a prop, never a class string**, the same rule the [tag](#the-tag) and the control kit keep:

| Prop               | What it says                                                    |
| ------------------ | --------------------------------------------------------------- |
| `tone="primary"`   | the one control a surface expects to be pressed                 |
| `tone="danger"`    | one that destroys something                                     |
| `tone="secondary"` | the plain one — the default, and it carries no class of its own |

`secondary` is spelled even though it resolves to nothing, because a caller who means "the quiet one
beside the primary" should be able to say so rather than say nothing.

**Weight is `ghost`, not a third tone.** The quiet button and the ordinary one are the same box in the
same colour and the ground is what ranks them — so a _destructive_ button can also be a quiet one,
`tone="danger" ghost`. `size="small"` is the second weight, and it is the one the codebase reaches for
most.

**Every button names a usage event, and a raw `<button>` is a lint error.** `BareButton` is the one
element in the cockpit that draws `<button>`, and it wears no look; `Button`, the async family and the
control kit all render through it and all require `usage`. Why, and what the prop may hold, is
[usage-metrics](usage-metrics.md#every-button-names-its-event).

**A control that is not a `<button>` is held to the same rule.** An anchor wearing the look —
`DesktopLink`, `ExtLink` with a `look` or `control` — draws through `BareLink` / `LinkButton`, and a
press inside an `<svg>` through `SvgButton`; each requires a `usage`. `buttonClass` is called by the
button components alone, and `role="button"` or an `onClick` on a plain element is a lint error.
[usage-metrics](usage-metrics.md#a-control-that-is-not-a-button) has the rules and what stays out: a plain
navigation link, which the place already counts.

**An anchor wearing the look measures like a button.** `a.btn` is an inline flex row with a 6px gap,
so an icon before the label has room, and it takes the line height a `<button>` takes beside it: inside
the console that is inherited (`:where(.cn button) { font: inherit }`, so `.cn a.btn` inherits too), and
outside it is `normal`, as the UA gives a button there. A `DesktopLink` is small by default;
`fullSize` draws it at the size of a full press, for a bar where it is one of the row's answers rather
than an aside.

**`className` carries shape, never tone.** A surface with geometry of its own — a header row that is a
toggle, a drop target, a close cross — passes that class beside the props, which is the bargain
[the review mark](#the-fleet-reviews-mark) makes with `t-green`.

**A station that composes on its caller's tone does it with a tone.** `HumanTaskActions` marks the verb
its row expects with `expected(look)` and the refusal with `refusing(look)`, in `button.tsx`, which
return a look with `tone` set — `primary` for the verb the row wants, `danger` for the refusal. A class
for it would read as geometry, and a class with no rule behind it would leave `Done` and `Decline`
pixel-identical, with nothing saying which one the row is asking for.

**A row of buttons is a thing too** — `ButtonRow`, dressed by `.btn-row`, so the gap between two
controls is decided once rather than by whichever panel they are in.

**A station that has a button row renders the group itself**, and its caller does not wrap it. A group
whose only child is another element styles nothing, and renders as _almost_ right.
`test/cockpitButton.test.ts` pins it: the buttons are the group's own children, with nothing in
between.

`bar` is the group **at the foot of something it settles**: an ask, a form. It takes a rule above it and
the room to go with it, so the controls read as the end of that thing rather than as the last paragraph
of it. It is a property of the group and not of the surface, which is why it is a prop rather than a
selector: the row that answers an ask wants it on Needs you, in the ask panel and on the goal page,
and a rule scoped to one of them is how the others drift. The kinds that end in a form of their own —
an escalation's answer box, already a bordered card — pass no `bar` and keep their shape.

**`buttonClass` is the seam for the controls that are not buttons.** The three async components resolve
their class through it and add their own ring; `DesktopLink` reaches it for itself, because a deep link
is a destination, and wears the button's look through the same call. It is what `CONTROL_CLASS` is for
the control kit.

**The state a button is in is drawn once.** `:disabled` and `[aria-busy]` sit on the base, and the
settled-flash ring — `is-done` / `is-error` — is unscoped, because the ring is the _async components'_
statement rather than the button's; scoped under `.btn`, a console button would settle with no feedback
at all, and a click that went through would look like one the route refused.

**This is not the tag's bargain.** `Tag` keeps `.t-*` and `.cn-t-*` as two alias families, because a
tag is a _tint_ that has to sit inside its surface's palette. A button is not a tint: it is an act, and
an act reads the same everywhere or the vocabulary is not one.

`test/cockpitButton.test.ts` pins the vocabulary, the doubled base, and — from the sharp end — that
**no `.tsx` outside `button.tsx` writes `btn`, `cn-btn` or `armed` as a class**. A hand-written `btn` is
single-class, so inside the console it draws as bare text. Neither is red in `npm run check` any other
way.

### The tag

**The** small tinted box — `Tag` in `web/src/components/tag.tsx`, dressed by the `.tag` and `.t-*`
blocks in `styles.css`. There is one, on every surface. A family per surface drifts in ways no call
site can see: one state declared twice in two colours, a ground from one red and an ink from another,
three ambers meaning the same thing at three weights, a tone class no sheet declares.

**One shape.** A soft pill at 11px/600 in sentence case, in the cockpit's own font: Mantine's badge, tinted
from `--tone`. There is no size prop: the shape is not a decision a call site gets to make. `quiet` keeps the
outline and drops the ground, for a tag read beside a sentence. Two axes on one row — a ticket's type and its
state — are told apart by column and hue, not by a second shape.

**Tone is a prop, never a class string**, the same rule the [control kit](#the-control-kit) keeps:

| Tone       | What it says                                                                                                  |
| ---------- | ------------------------------------------------------------------------------------------------------------- |
| `red`      | a fault, or a claim that did not hold                                                                         |
| `amber`    | a gate — a call somebody has to make                                                                          |
| `green`    | something landed, or held                                                                                     |
| `blue`     | something to read                                                                                             |
| `violet`   | a person, a desk run, a container                                                                             |
| `accent`   | the one thing on this surface worth going to first                                                            |
| `captured` | a screen waiting to be looked at → [remote-validation](remote-validation.md#handing-a-screen-back-to-look-at) |
| `grey`     | a label rather than a verdict — and the default, omitted                                                      |

**One palette, and it is the console's.** The tones name `--cn-*` and nothing else, everywhere. The
two hue families still exist for everything that is not a tag — a lamp, a band header, a row's edge, a
stripe — but a red tag is one red wherever it is drawn, and `accent` is the console's blue rather than
the page's orange. A tag that changed hue when it moved from the config page to the console would be
the drift the component exists to end, one layer further down.

**Weight is `fill`, not a second hue.** The plain and the filled tag are the same box in the same
hue: the plain one is softly tinted, the filled one has a stronger ground and brighter lettering, and
that is what ranks them, the bargain an ask row makes
([urgency and group](#urgency-and-group)). **`dashed` is the box that is not the plain case** — a
tracker's copy gone stale, a ticket whose tracking is frozen. **`lower` is an id that gets typed
back**: monospace, in the case it was given, because it has to be copied exactly. A word is never `lower`.

The tint is one alias block per tone — `.t-red`, `.t-amber` and the rest — each setting `--tone`,
`--tone-line` and `--tone-fill` from `:root` and from nowhere else, for exactly the reason
[`.cn-t-*` is an alias](#tokens): a declaration on a tone class shadows an inherited value
unconditionally, so a tint written there is a tint no theme can reach _inside_ a tone.

**An ask row's tone is inherited, not passed.** `.cn-t-*` aliases `--tone*` beside its own
`--cn-tone*`, so a tag inside a toned ask row takes the row's hue without the call site repeating the
row's decision. That is the only way a tag takes a tone nobody handed it.

**A tracker state takes the operator's colour.** `StateTag` is a `Tag` whose `--tone` is the colour
`stateColours` gives that word, or grey where it gives none.

**What is not a tag.** `.rv-badge` is a count bubble — a number in a circle on the corner of a mark,
not a verdict about a row — and `.tickets-fchip` is a filter _control_.

`test/cockpitTheme.test.ts` holds the aliases pure: a `.t-*` or `.cn-t-*` block may declare tone
properties and their values must every one be a bare `var(--token)`. It is the only test in
`npm run check` that reads CSS at all.

### The frame

**One card** — `Panel` in `web/src/components/panel.tsx`, dressed by the `.pl` block in
`styles.css`. A card, a panel and a tile are one idea; written out per surface, their padding and
radius drift with nothing choosing between them.

**One variation, and it is who owns the inset.**

| Density  | Inset   | Drawn for                                                  |
| -------- | ------- | ---------------------------------------------------------- |
| `flush`  | none    | a frame whose own children pad — a card with a header band |
| `padded` | `--pad` | every other frame                                          |

That distinction is structural: a card with a full-bleed header band cannot carry an inset of its
own without double-insetting the band, so the frame has to be told which of the two it is. The inset
itself is one token, `--pad`, on `:root` and in [the registry](#the-theme) under Corners and density;
a step used once is not a ramp, and a second inset is a token somebody adds on purpose.

**One ground, and it is the console's.** Every frame is drawn under `.cn`, so the frame draws
`--cn-panel`, `--cn-line` and `--cn-r`. The surfaces that draw on the shared family's ground — a drawer —
the agent's, the notepad's — mount outside the console, and that is what [`Modal`](#the-modal)'s `face` is for, not
the frame's. Tier fills on a species card are mixed over the same ground for the same reason: a band
tinted over a ground its card does not have is a seam.

**There is no `as` prop.** A `<section>` is a landmark only when it has an accessible name, which the
frame cannot pass, since it takes no ARIA props.

**There is one `Panel`.** A console panel is a page ([How a surface opens](#how-a-surface-opens)) drawn
in `Page`, and the ask it opens is the modal's: a backdrop and three ways out are `Modal`'s, not a
second card.

**`className` is a modifier, never a second face.** What makes a frame _that_ frame stays at the call
site — `.cfg-pending` bordering staged edits,
`.tickets-card` clipping its rows — and every one of those weighs (0,1,0) just as the base does, so
`.pl` sits high in the sheet and source order is what lets a card override its own frame.

**There is no `Tile`.** A tile differs from a card in its inset and in nothing else, which is what
the density prop is for.

### The head row

`HeadRow` (`web/src/components/panel.tsx`) is the one flex row of boxes — `display: flex;
align-items: center; gap: 8px; flex-wrap: wrap` — and **alignment is the only axis**: `baseline`
where the row is words of two sizes rather than a row of boxes. A different _gap_ is a different row
and keeps its own rule (`.pm-part-head`, `.cn-prchips` at 6px).

`test/cockpitTheme.test.ts` pins both from the sharp end, as shapes rather than name lists: a block
whose whole content _is_ that declaration set is a hand-written head row, and a `.pl*` block whose
radius or padding is anything but a `var()` naming a `:root` token is a frame no theme can reshape.

**What keeps its own frame.** `.tb-card` carries a status bar in an asymmetric left inset;
`.lrun-tile` is a reading in a grid at a tighter inset than the frame offers; `.qn-box` is not a frame
at all.

### The eyebrow

**One small caption** — `Label` in `web/src/components/label.tsx`, dressed by the `.lb` / `.cn-lb`
block in `styles.css` and the two `--label-*` tokens on `:root`. It is [the tag](#the-tag)'s argument
one property further down: not the tint this time, but the size and the tracking — the two things a
reader notices last. A caption over a block, a table's column head, a tile's word above its figure: one
thing, which left to the call sites becomes dozens of font-size/letter-spacing pairs nobody meant to
differ, visible only to somebody holding two surfaces up together.

**It is 11px, 600 and in sentence case**, in the cockpit's own font, at no added tracking. The ramp owns size, weight and case, never colour: `--muted`/`--grey`
against `--cn-fg-faint`/`--cn-fg-dim` is [the two families](#tokens), so there are two faces, `.lb` and
`.cn-lb`. `face` is a prop, never a class string, the same rule [the modal](#the-modal) keeps.

**Both faces are declared in `styles.css`, and `console.css` says nothing about them.** They are one
decision with two answers, and splitting them across two files is how they drift apart — the same
argument [scrollbars](#scrollbars) settle the same way. The `--label-*` tokens are core and not `--cn-*`
for the same reason: a ramp is furniture, and furniture is drawn once for everything.

**A label that is markup comes through `Label`; a label that is structure wears the class.** A `<th>`
in a stats table, a `<dt>` in a detail list, an `<h4>` over a briefing — those are elements a surface
already renders, and the class is what reaches them. The surface-named classes that draw a caption
(`.pm-section-label`, `.tickets-thead` and the rest) join the ramp's rule rather than
being renamed; each keeps its own layout, family and colour.

`test/cockpitTheme.test.ts` holds two shapes over both sheets, with no allow-list: nothing is set in capitals,
and every font size is one of [the five](look.md#the-component-library). The `--label-*` tokens carry
`kind: 'metric'`, so an operator can still move them.

### Something wrong on the goal

Under the identity row the header draws a **problem strip** (`GoalProblems`,
`web/src/console/goalProblems.tsx`) when anything on an environment is not working as this goal said
it would: its `watch` asks — declared checks that read regressed
([post-merge](post-merge.md#the-bench-row)), each with **Raise bug or settle**, which opens the ask
— and the moved app errors put on it, each with its presses
([app-errors](app-errors.md#on-the-goal)). It is red, full width and names how many and where — _2 problems
on liveUk since this arrived · 1 handled_ — with **Open in Needs you**, because a small chip between
the title and the controls is what nobody saw. A strip of guesses only is amber and dashed; once every
row is handled it shrinks to one grey line; with nothing, it draws nothing. The same items stand in Needs you's **Something's wrong** family
([needs-you](needs-you.md#somethings-wrong)).

### The header's controls

The main row is **Give instructions**, **Open in Claude Code ↗**, **Open ticket ↗** and **More**; More
opens the run state (Working / Done / Abandon…), watch, prioritise, the profile pin and **File a new
bug** ([look](look.md#the-goal-page)). The local run's press is not here: it is on the runner panel
that draws what a press produced ([The validate pane](#the-validate-pane)), because an operator
deciding whether to run reads the last run first. → [validation](validation.md#the-cockpit)

**Every control carries an icon, and no icon appears without its label** (`Icon`,
`web/src/components/icons.tsx`). They are recognition aids for an operator who already knows the row —
the glyph finds the control faster than the word does, once. Stripping the label to leave the glyph
turns a legible row into a quiz, which is the trade this header cannot make: it is the surface an
operator reaches when they are least sure what is going on.

**The run's three states are one control** (`web/src/console/goalHeader.tsx`). Done and Abandon read
alike, and what separates them — one writes a verdict and stops scheduling, the other kills the goal's
live agents, cancels its queued jobs and settles its standing instructions — has to be visible. As
segments of a **Run state** they are obviously alternatives, and which one the goal is in is readable
without pressing anything:

- **Working** is pressed while no conclusion stands. Pressing it on a finished goal withdraws `done`,
  and the goal is open again.
- **Done** writes the `done` conclusion. Agents already running are left alone; nothing further is
  scheduled.
- **Abandon…** is drawn while the harness holds a run, and once one has been abandoned the segment
  stays, **inert, reading `Abandoned`** — a control that vanished on being used would leave the state
  control saying the run is still working.

Ending wears `cn-danger`'s red at rest rather than only on hover, and opens `EndRunModal` rather than
posting: being a segment of the state it ends does not soften what it does.

**Open ticket is always drawn, and resolves through three keys in order of how much
each can be trusted**: the item's own `url`, which is the provider's; then
`issue:<n>`, which `stateSnapshot` keys for every world issue _and_ every retained
run and which nothing else ever writes; then `#<n>` last, because `buildRefUrls`
walks the pull requests before the issues and the first writer wins — so on a
tracker carrying both issue 412 and PR 412, `#412` is the _pull request's_ address.

Resolving through `#<n>` alone would open the wrong thing on a number collision, and
would make the control vanish on a **retained run** — `#<n>` is built from
`world.issues`, and a run the harness kept after its ticket left the world is by
definition not in that list.

When nothing resolves the control is still drawn, **inert rather than absent**: a
`<span>` with `aria-disabled`, dimmed, saying in its title that the tracker gave the
item no address and the harness could not derive one. A control that comes and goes
is a row whose shape depends on what a provider happened to resolve, which is the
opposite of what the groups are for; and "the ticket is not reachable from here" is a
fact worth stating, where a missing button says nothing and reads as the cockpit
having forgotten. It stops being an `<a>` because a link that leads nowhere is the
dead end [refs](#links) exists to prevent.

- **Open in Claude Code** is the row's one control that writes nothing, and it is named for where it
  goes — the default label of every deep link that opens the thing it is beside
  ([below](#opening-the-operators-own-claude-code)). An `<a>` carrying
  `claude://code/new?q=/lubbdubb:ask <n> &folder=<config.desktopFolder>`, built by the same
  `desktopDeepLink` the plan sheet's and the validation card's hand-offs
  use ([validation](validation.md#starting-a-run-from-the-cockpit)), so it opens the operator's own Claude
  Code on the goal's checkout with the command already in the composer and the harness's whole record
  of the goal one `goal_read` away ([tool-channel](tool-channel.md#answering-a-question-about-a-goal)). A question
  about a goal — what was actually done, which pull request, why four goes, is it on hallway yet — is
  then answered in one place rather than by joining this page and the repository by hand.
  - **The question is not in the link.** The other three deep links start a job with one meaning, so
    the whole command is prefilled; this one starts a conversation whose subject the operator has not
    said yet, and `q` fills the composer without sending. What lands is `/lubbdubb:ask 284` with the
    cursor after it — the half they should not have to type — because there is no reading of a click
    that says which question it was.
  - **The command is in the title as well as the `href`**, the deep link's standing rule: the link
    fires only on the machine the browser is on, and a client that is not installed answers nothing
    at all, so an operator reading the cockpit from another desk is left with the line to type rather
    than a control that did nothing.
- **The watch toggle writes one tag.** `setIssueWatched` adds the watch label or takes it off, and
  the title says which — un-watching writes nothing in its place, so the goal lands back in the
  tickets tab's Unwatched filter rather than in a bucket of its own.
- **Prioritise / Priority** puts this goal at the front of the queue — everything under it, its plan,
  its parts and its pull requests included — and clicking it again hands the queue back to its natural
  order ([dispatch](dispatch.md#marking-a-goal-a-priority)). It sits beside the watch toggle because it
  is the next thing an operator says after "work this", and its title is worded as a **queue**
  statement rather than an importance one: it changes what the fleet reaches for while it is short of
  slots, and it changes nothing about whether the goal is allowed to move. A goal held by a cooldown,
  a part cap or an unapproved plan is still held, flagged. The flagged state and its age are read off
  `Issue.priority`, so the button cannot claim a priority the dispatcher is not honouring.
- **Give instructions** opens `InstructionModal` and writes what the operator wants done next, in
  words. It does not sit beside the conclusion, because what it writes is not the opposite of `done`: it is an instruction, plus everything that puts the goal back
  in front of the harness once no PR is open — the `more_work` verdict, which retracts a standing
  delivery, and a plan that had rolled up `complete` sent back to a planner for the operator to approve
  again
  ([issue-pickup](issue-pickup.md#concluding-an-issue),
  [http-api](http-api.md#post-apiissuesnumberinstruction)). The modal says both, because a control that
  quietly unwinds a delivery is one an operator has to be able to predict. It is offered on any open ticket, **including
  one that already carries instructions** — a second thing the operator wants is a second instruction. It carries the standing count, so the header says how much is waiting without opening
  anything.
- **What you've asked for** draws those instructions above the ticket, with a `Withdraw` beside each.
  Above, because an instruction is the newer statement of the same goal and reading it after the body it
  amends is reading them in the wrong order; drawn at all, because a surface that writes free text to an
  agent and shows the operator nothing back is one they cannot correct. It is the page's one card that
  is absent when empty — the empty-state rule ("a surface that vanishes when quiet is
  indistinguishable from one that broke") is about surfaces answering a standing question, and "has
  anyone written on this goal" is answered by the header's control, which is always drawn.
- **File a new bug** is gated on `config.canFileTickets` and opens the shared `RaiseBugModal`. It files
  into the tracker rather than writing a verdict about the item, and it leaves the goal's own verdict
  where it found it — which is why it is not beside `Give instructions`: one is a second ticket.
- **Abandon** is keyed on the run **existing and not yet ended**, never on anything else the page
  is showing. It is how a retained run is ended, so it
  has to be reachable for exactly as long as the harness still holds one
  ([http-api](http-api.md#post-apiissuesnumberdismiss-run)). It is the header's one **destructive**
  control: it wears `cn-danger` (red at rest, not only on hover — the warning has to be there before
  the pointer is), it reads `Abandon…` on every goal — the word the modal it opens uses, because a
  control and the confirmation it raises disagreeing about what is about to happen is the one thing a
  confirmation exists to prevent — and it opens `EndRunModal` rather than posting, because ending a run kills the goal's live agents, cancels its queued jobs and settles its standing instructions, none of
  which can be undone. A one-click toggle that abandons work in flight is the friction rule pointed
  the wrong way — the rule is against friction nobody's decision asked for, and this is a decision.
  The modal **states the counts** rather than summarising them: "2 running agents killed mid-turn" is
  a sentence an operator can check, and "stops work in flight" is one they cannot. The live count is
  read over the `issue:<n>` subtree alone, which is the exact scope `clearGoalWork` sweeps — a `pr:`
  dispatch is not in it. The page counts a pull request's agents as the goal's
  ([below](#who-is-on-the-goal)), so the modal **says so**: a line naming the agents on the goal's
  pull requests that keep running, and where to stop them. Silently killing fewer agents than the
  operator believes are on the goal is the failure the stated counts exist to prevent, and quietly
  widening the sweep to match would end runs the route was never asked to end. The flagged-plan note is one more requirement _inside_
  the modal — [below](#saying-the-sentence-a-refusal-asks-for).

### The asks, and what draws them

On the goal page an ask is drawn **in full in the pane it is about**, and as **one row** above the
navigation everywhere else ([an ask is the loudest thing on its page](#an-ask-is-the-loudest-thing-on-its-page));
the whole of it is also the ask panel's ([The panes](#the-panes)). What follows is about that whole —
`needBody`, drawn by the pane, by the ask panel and by Needs you, one implementation every way.

#### An ask is the loudest thing on its page

A page whose only waiting thing is a 13px tinted strip at the top, over a pane whose own primary
button is filled and three times its size, has the weight exactly backwards: the pane's primary is
never the control anybody is waiting on, and the row is. So the goal page draws its asks two ways,
and `splitGoalAsks` decides which:

- **The ask the open pane is about is drawn in full, as the pane's first card** — the same
  `NeedsBand` body Needs you and the ask panel draw, with its own verbs on it. The pane it belongs to
  is read from the same `GOAL_ASK_TAB` that puts the dot on the tab, so the card and the dot cannot
  disagree. `checksBelow` holds where the pane below owns the rows
  ([an ask that asks for work draws the work](#an-ask-that-asks-for-work-draws-the-work)).
- **Every other ask stays a row**, and the row carries its own weight: a ground and a line in the kind's hue,
  the ask at reading size, and the verb of the press that answers it — `KIND_VERB`, total over
  `NeedKind`. **The verb is not decoration and not an afterthought for the kinds with no pane.**
  `config`, `profile`, `intake`, `placement`, `limit` and the rest are about the goal as a whole or
  the fleet carrying it, so they have no pane to be drawn in and can only ever be a row; a row that
  said _open_ on a page whose panes carry verbs would be the one ask on the page wearing no verb.
  Pressed, a row whose answer does not fit on it opens the whole ask **underneath itself**
  ([a row opens in place](#a-row-opens-in-place)); the ask panel is one press further, on the card's
  own **Open**.

**The row stays where it is when the pane draws it**, dimmed, with **Below ↓** for its verb — a press
that scrolls to the card (`BelowLine` in `NeedsBand`). Taking the row out of the list when its pane
opens would move everything under it up by a row, so every tab press would shift the panel being
pressed. `splitGoalAsks` returns every row in `lines` and names the ones drawn below in `below`, with
the anchor each scrolls to: `PANE_ASKS_ANCHOR` for the pane's own card, `GOAL_ANCHOR.plan` for the
plan card's ask.

**Two rows are never in the pane's set.** The parent ask is drawn by the band that leads the Ask pane. And the
plan's own ask belongs to the plan card
([the verdict, where the plan was read](#the-verdict-where-the-plan-was-read)) — so `planVerdictAsk`
is what the split takes out, and only on the pane that card is drawn in: on every other pane it stays
a row, because there the card is not in front of the operator.

**The pane's card does not replace the dot or the Needs you row.** The tab carries its dot, and Needs
you carries the row; the card only makes the ask answerable where the operator already is.

Each ask embeds the **shared** component that owns its refusal rules — `EscalationCard` for a
question, a permission or a proposal, `HumanTaskActions` for a bench task or a close-out. The
goal-profile gate is the one ask whose controls live in `NeedsBand` itself — its verdict is two
buttons on one write and there is no shared card underneath it — and it is drawn there rather than on
the goal page for the same reason the others are: the page and the ask panel then hold one copy of
the write between them. Embedded, never redrawn: a second wiring is a second way to answer a proposal with free text on one surface only.
`buttonClass` is the one seam the console passes, so the shared buttons wear the console's face without
the console reaching into their class.

#### An ask that settles itself offers a conversation, not a dismissal

The `close_out` and `validate` rows settle themselves (a verdict riding the close-out row does not — [below](#a-verdict-is-signed-off-or-sent-back)): a close-out when the tracker shows the ticket
closed, a validate row when nothing is left owed to a person and no page is waiting for an OK
([environments](environments.md#the-bench-asks-for-one-thing-at-a-time), [validation](validation.md#saying-so-on-the-bench)).
**Done** and **Decline** on them would be two ways to make the ask go away with the work in whatever
state it is in. The only reason not to close a delivered goal, or not to finish its checks, is that
the work is not done or a check is not good enough — and that is a conversation, not a button.

So both draw `TalkAnswers` (`web/src/console/taskAsks.tsx`): the one act there is — **Close on GitHub** / **Close on ADO**
on a close-out, where the sink can close the item — and a `DesktopLink` that opens the operator's own
Claude Code on `/lubbdubb:ask <n>` with the question already in the box: _Not ready? Talk it through_
on a close-out, _Stuck? Talk it through_ on a validate row. `HumanTaskActions` takes `onDone` and
`onDecline` as nullable for this; every other bench row passes both. A check the operator will
not run is skipped on its own row, which records why; the agent the conversation reaches can
settle the row through `human_task_settle`.

#### A verdict is signed off or sent back

A supervisor's proposed verdict (`verdict_propose`, an `outcome` task) rides the close-out row — the
`close_out` ask kind, label and stage, since it is the step before the close-out and is read on the same
Close pane — but it is **not** one of the rows that settle themselves: nothing settles a verdict but
the operator, by a press here or by the verdict switch they let go for its kind, in which case the row
never reaches the band ([post-merge](post-merge.md#the-verdict), [autonomy](autonomy.md)). So `taskBody` (`web/src/console/taskAsks.tsx`) draws `VerdictAnswers`
(`web/src/console/taskAnswers.tsx`) for it instead of `TalkAnswers`: **Sign off** settles it `done`,
**Send back** settles it `declined` with a note it requires, which reaches the supervisor as the
verdict's answer (`src/supervisor/answers.ts`), and _Talk it through_ sits beside them. The presses
are `HumanTaskActions` under its `words`.

The daily `spot_check` task draws `SpotCheckAsk` (`web/src/console/spotCheckAsk.tsx`): each sign-off
that went through without a click, with **Send back** (a note it requires) and **Ask me again**, and one
**Done** for the lot ([needs-you](needs-you.md#the-spot-check-card)).

#### An ask with a proposal is answered on its row

The profile ask and the area-path ask arrive with the appraisal's **proposed answer** already on
them, and opening the ask panel only to press "Use it" is a detour the operator would take on every
goal. So on the goal page's row form (`NeedsBand` with `line`), `quickAnswer`
(`web/src/view/quickAnswer.ts`) reads the proposal off the issue and the row draws:

- **the text as the opener** — pressing it opens the ask panel with the whole of the ask;
- **`✓ <proposed>`**, which makes the same write the panel's "Use …" makes (`setIssueProfile`,
  `setIssueAreaPath`);
- **Change…**, a list of the other profiles or area paths that writes the one picked — drawn only
  when there is another to pick.

The assign ask is answered on its row too, with no proposal: every shortlisted name, **Someone
else…** and **Nah**, the same buttons as its body (`AssignButtons`). **Someone else…** opens a search
box (`GET /api/prs/assignees`) whose hits are drawn as more name buttons, so the shortlist is a hint
and never the limit; with no shortlist it reads **Pick someone…**. Both go through one row shell, `AnswerLine`.

The parent ask is not among them: it is never a row on the goal page (the band leading the Ask
pane draws it). The answers the panel alone offers ("Leave it unpinned", "Not applicable") stay in the panel:
the row covers the common answer, never every answer.

A placement row carries the field it is about as `placementField`, set where `placementRows` mints
it, and every reader — the goal page's split, the ask body, `quickAnswer` — reads that rather than
parsing the row's id. The area-path row also carries its own `verb`, **Pick a board**, over the
placement kind's "Pick a parent": the kind spans both fields, and the verb names what the press is
for.

An escalation carrying a **block** — an agent concluded its goal `blocked` — is an ordinary
`escalation` row titled `On hold: <reason>`, and carries the `verb` **Release**: answering it and
dismissing it both release the goal, and the press names the outcome rather than the mechanism
([issue-pickup](issue-pickup.md#blocked-parks-the-goal-for-you)).

#### A row opens in place

A row whose answer does not fit on it — anything `quickAnswer` and the assign row do not cover — is a
disclosure (`FoldLine` in `NeedsBand`), so an ask on the goal page is not two trips (open the panel,
answer, come back): its verb wears `▾`, and pressing the row draws the same full `NeedsBand` card
directly under it, with `checksBelow` for a `validate` ask as the pane would. Pressed again it folds.
Answering it removes the row, because the row and the card read the same `needBody`. The card's own
**Open** takes the ask to the panel. The open state is the row's own and not on `Place`: it is a
disclosure that keeps its own state, not where the operator is. It is deliberately not a
[`FoldToggle`](#the-fold): the whole row is the press, and its verb is the label.

#### The ask rows are tiles

A row drawn the full width of the page would put its answer — `✓ <proposed>`, **Change…**, the verb —
at the far edge from the text that asks the question; on a wide monitor that is well over a thousand
pixels between reading an ask and answering it. So `.cn-asklines` is a grid of tiles, each at least
340px and as many to a line as fit, and inside a tile the row wraps: symbol, kind and age on the
first line, the ask's one-line summary wrapped over as many lines as it needs rather than cut at
the tile's edge, and the answer or verb under it. The answer is always within a tile's width of the
question, at any screen width; on a narrow one the grid is one column.

A row opened in place ([a row opens in place](#a-row-opens-in-place)) **spans the whole line**
(`cn-needs-fold-open`): the full card under it is the pane-width `NeedsBand`, and squeezed into a
tile it would be the one ask drawn narrower than everywhere else.

#### The same ask twice is one ask

Three pull requests from one goal, each ready and each unassigned, are one question, not three rows
and three full cards. `groupAsks`
(`web/src/view/askGroups.ts`) folds assign asks on **one goal with the same shortlist** into one
item, drawn where the first of them stood; `AssignGroup` (`web/src/console/assignAsks.tsx`) draws it
as one band: a line per pull request, each ticked, and the shortlist and **Nah** once. A name makes
the same `assignPr` write per ticked pull request that its own row's button makes, so the group adds
no route and no refusal of its own; unticking one leaves it for its own answer. A different
shortlist or a different goal is a different question and stays its own row, and a group of one is
the ordinary row. Both the rows above the navigation and the pane's cards go through it.
`test/goalAskLines.test.ts` pins the fold.

#### A check set ask is named by its checks

The `validation_plan` ask's prompt opens on a count and the ticket's title ("1 check(s) written
against the delivered code for issue #…"), so the one line a row shows of it would say nothing about
the check. Its row title is the checks instead: `OK check: <title>`, or `OK 3 checks: <first> (+2 more)`
(`checkSetLine` in `src/asks/inboxAsks.ts`, read off the proposal's own action, as `checkSetOf` reads it for the card).

The card is ordered for the same reason. `CheckSetAsk` draws **the checks first** and the
planner's note beside them — two columns where the card is wide, stacked where it is not — with
"What the plan asked for" folded. The harness's prose under the headline, which is what accepting
and rejecting do and the same on every set, is folded too (`CardProse`). Nothing is dropped: every
line is one press away, and the thing the verdict is about is what the operator reads first.

#### Saying the sentence a refusal asks for

A route that refuses for a reason the operator can act on needs two things on the glass. **The
reason** — every route refuses with `{error}` and `apiTransport.ts` rethrows it as the `Error`'s
message; `useAsyncAction` keeps it until the next run, hangs it off the button's own `title` (which
costs no layout, so every `AsyncButton` in the cockpit carries it) and hands it to `onRefused` for the
stations with room to draw it — `HumanTaskActions` draws it as a `.launch-error` line, the same one
the composer uses, because a refusal is one thing wherever it lands.

**And somewhere to answer it.** The two controls a flagged validation plan refuses
([validation](validation.md#where-it-lands)) need a note, so each offers a box to type one in. The
bench verdict's Done reads `Done…` on a `close_out` whose goal is flagged and opens the note box
Decline already has — as does **Close on GitHub…**, since the flag is about the goal rather than
about which verb settles the row, and one box serves all three. `EndRunModal` mirrors the same condition **inside itself** rather than in whether
it opens: on a flagged goal the box is required and the confirm stays disabled until it is filled; on
every other goal it is offered and optional, since an operator with a reason should not need a flagged
plan to record it. The condition is mirrored, the counts are not: they are `issue.validation`, folded
once on the server, and the row's own detail already lists what is outstanding. A refusal of the end
lands in the modal that sent it, which is where the text that was refused still is; the header draws
no `.launch-error` of its own for it.

**A `close_out` row carries a third verb: Close on GitHub / Close on ADO.** The obligation the row
states is a close in the tracker, so the button that takes it sits beside the two that record it and
leads them. It names the tracker — `config.trackerName`, from `integrations.issues`, falling back to
"the tracker" for any other provider — because the press writes to a system outside the cockpit, and
a generic "Mark as closed" reads as a local bookkeeping tick rather than a change on the board.
`HumanTaskActions` draws Done as the secondary where it is on offer, because Done is what an operator
presses having already closed the item somewhere else. It posts
`POST /api/human-tasks/:id/close-ticket` ([http-api](http-api.md)), which closes the item and settles the
row together.

It is drawn only where all three hold: the row is an open `close_out`, its origin is an `issue:<n>`,
and `config.canCloseIssue` is true — the connector's own answer, asked once on the server rather than
inferred in the browser from the provider's name, exactly as `canSetWorkItemState` is for the board's
drag. Where it is false there is no button and no disabled ghost of one: the row's own detail
states the other way out, and a control that cannot work teaches nothing that sentence does not.
→ [jobs-and-tickets](jobs-and-tickets.md#the-step-after-the-launch-the-close-out)

**A band whose source has left the snapshot draws nothing at all.** A header over an empty box would
claim something is waiting while offering no way to answer it.

#### A goal with no parent Feature

A goal that hangs off nothing gets an amber warning of its own, first in the **Ask** pane — its place
on the board is a question about the ticket, not about any later stage — wherever the tracker could
be handed a parent; the feature board's flag is not part of this. The parent ask is no row above the
navigation, so while it is unanswered on an open goal the **Ask tab carries the dot** — on a goal that
landed on Plan or later, the dot is the only thing on the page that says the band is there. It is not
one of the bands above and wears no tone class: the tone families are the _needs-you_ palette, and a
goal is an orphan whether or not Needs you holds a row about it.

The reading is `orphanGoal` (`web/src/view/orphanGoal.ts`) — `orphanOf` over the goal page's
`placesWorkItems` for the Ask tab's dot, the same predicate — and it is three facts read fresh on every
draw:

- **`config.canPlaceWorkItem`** — the connector's own answer to whether one item can be hung off
  another, asked once on the server exactly as `canCloseIssue` and `canSetWorkItemState` are. Where it
  is false the warning would be a dead end rather than a warning, and it is drawn nowhere. It is not
  `config.featureBoard`: whether to show the tier above the stories is a question about a **tab**, and
  this band is about a fact — the goal merges, closes, and rolls up to nothing whether or not anybody
  asked for the tab ([the two gates](#the-two-gates)).
- **`issue.parent === null`** — the tracker saying this item hangs off nothing. `undefined` is a
  provider that tracks no hierarchy at all, and folding the two together is the silent direction: an
  amber band on every goal of every GitHub deployment.
- **Nothing stored.** An operator who sets the parent by hand in Azure ends the warning on the next
  world read — no timer, no world event to have missed. Same derivation `placementAsks` takes, pointed
  at the item rather than at the question ([issue-pickup](issue-pickup.md), `src/intake/placement.ts`).

**Why it is louder than the Needs you row.** The warning is the **fact** and never the question:
a goal that hangs off nothing merges, closes and disappears from the backlog whether or not anybody
proposed a container for it, so the proposal — where there is one — is what the band _offers_ rather
than what makes it appear. The `placement` row takes the same reading
([issue-pickup](issue-pickup.md#the-parent-question-is-the-fact-the-area-path-question-is-the-proposal)),
which leaves this band two things of its own: the goal picked up before the appraiser ran at all —
`placement` rides inside `issue.appraisal`, so there is no row for a goal with no appraisal row — and
the weight, which is the next paragraph.

**Two weights, one fact.** Unanswered, it draws in full with the three answers under it. Answered —
"this goal wants none" — it goes grey and one line tall, keeping the way back. The item is still an
orphan and the board still cannot roll it up, so the reading does not go away; it has stopped being an
ask, and an amber band standing over a decision somebody made is how a warning gets ignored.
`IssueAppraisal.parentSettledAt` is what separates the two, shipped on the wire beside `placement`
because it is the one half of the pair the browser could not derive: `placement` says a question is
_open_, and an orphan with none open is either a goal nobody proposed anything for or one whose
answer was "it wants none".

**The three answers are `ParentPicker`, shared with the placement ask's body.** One write to one
tracker field, put in two places, offering the one `world.parentCandidates` list the server derives.
The goal page therefore draws the `placement:parent:` row _only_ through this warning and filters it
out of its own bands — one question, once, per page. Needs you keeps its row, and the ask panel
answers it for an operator working down the queue rather than down a page. The area-path half of
`placement` is untouched: a different question, with a different answer.

### Validation on the goal

#### One noun per thing

"Check" meant four unrelated things on one page, which is most of why the vocabulary read as confused:
the goal's own checks, CI on a pull request, a post-deploy watch's readings, and the rows of a remote
sheet. Two nouns carry the subsystem, and the other two things get their own words:

| Reads                                         | The word     |
| --------------------------------------------- | ------------ |
| one thing asserted about the product          | a check      |
| the set of them a goal runs against one place | a check plan |
| what a pull request's own pipeline says       | CI           |
| what a windowed post-deploy watch saw         | a reading    |

So the local run and the remote sheet stop being separate nouns: they are **runners**, told apart by
where they run — `Runs on your machine`, `Runs on staging` — and a sheet's rows are checks, because
that is what they are. `Signals` counts readings, not checks.

Neither is headed as a plan of checks: three cards headed as plans of checks read as three sets of
tests, the first of which asks for answers by hand and the second of which answers none of them at
all. What a runner panel holds is _runs_. → [The validate pane](#the-validate-pane)

**Where other words survive, they are the store's.** `GOAL_SECTIONS` still names its folds
`validation`, `localValidation` and `remoteValidation`, and `goal_arrivals.sheeted_at` is still
`sheeted_at`: those are fold ids and a column, read by nobody outside the code, and renaming a column
is a migration with none of this change's benefit ([store](store.md#migrations)). What a person
reads is the table above. The pane ids are **not** in that group — they are `validate`, `close` and
`watch`, because a tab's id is the word on the control ([The panes](#the-panes)). All three of those
folds sit behind **Validate**: a sheet row carries a check's `sourceId` and writes its outcome back
onto that check, so the set, the local run and the sheet are one list seen at three distances.

#### A sheet of checks is a queue

The needs band's validation ask body (`GoalChecks`, `web/src/console/taskAsks.tsx`) draws the
goal's checks as a **queue, not a table** — the goal page bands them instead
([the validate pane](#the-validate-pane)), and the plan sheet draws [the digest](#the-validation-digest).
Nine checks drawn open together is nine checks' worth of prose and controls competing for a decision
that is always about one of them. So
exactly one check is drawn in full — the one the operator pinned, else the first still owed, else the
first — and every other live check is a one-line `vq-line`, the owed ones before the settled ones. A
check is owed until it has passed or been waived. A line's aside says the loudest of three facts:
_changed_ by an amendment, _back with you_ from the fleet, or _with the fleet_. The operator can ask
for every check drawn open at once; the lines then go. `checkQueue` in
`web/src/view/validationChecks.ts` holds the rule, and `test/askBodies.test.ts` asserts one full row.

#### The validate pane

**One list of checks, and a panel per runner.** The pane draws `Checks` first, full width, and below
it one panel for each runner the deployment has — the machine in front of the operator, then each
environment the goal has a sheet for. **The remote panel is never absent**: where the environment the
pane is showing holds no sheet, or no environment declares a `validate` block, it is drawn with the
reason in place of its rows ([remote-validation](remote-validation.md#when-there-is-no-sheet)). A panel that
vanished read as there being no remote run at all, and left the hand-over looking like the way to have
the fleet run a browser check. A check appears once, in `Checks`, **with what each run made of it drawn under it**
([A check carries its runs](#a-check-carries-its-runs)); a runner panel draws the run itself — its
gate, and the rows that are not any check's. A runner panel never re-lists the checks, which is what
three cards of the same shape would do to a reader.

**The list bands on where an answer is coming from**, and on nothing else: _Running now_, _Ready for
a run_, _Yours to check_, and _Done_. Each band is a [fold](#the-fold) of its own, open by
default and ruled off inside the `Checks` card rather than boxed again: a coloured dot and the name in sentence case, then its count, its runner, and one line saying
what the band asks of the reader — _tick the ones the next run should take_, _no runner can answer these
— open one and record what you saw_. Sentence case and a dot set the names apart from the card
heading over them and from every control on the page, so they read as groups rather than presses.
No band is called _no run yet_: that is false the moment a run comes back blocked, and would put the
check under a heading saying nothing had run, over a line saying what the run did. `checkStandings` (`web/src/view/validatePane.ts`)
is the one place that decides, and it reads the sheet's own folds — a row's `blockedReason` and
`idleReason` — rather than working out for itself which rows a press would touch, the same refusal
those columns exist for ([remote-validation](remote-validation.md#a-row-no-press-can-read)). _Yours to check_
is therefore the **residue**: nobody offered a run. It is not the cockpit's reading of whether the
fleet could carry the check's first step — that is `fleetCanStart`, three-valued and the server's
([validation](validation.md#who-carries-a-step)) — and a second opinion on it drawn beside the sheet's own
is exactly what this pane had too much of. `checkBands`, beside it in `web/src/view/validatePane.ts`,
lays the live checks out in those bands in reading order and names the one runner a band's header
carries.

**A banded row says as little as the band leaves unsaid.** The runner rides the _band's header_ — once,
and only where every check under it names the same one — because five rows reading "staging can take
it" is the same fact five times. The state is drawn only where it is **not** what the band implies:
nothing on an `unrun` check under _Ready for a run_, nothing on a `passed` one under _Done_, and the
odd ones — failed, later, dropped, needs a look — in the state's own hue. What is left is quiet text
rather than a chip: a chip is a box, a border and a shout, and twelve rows carrying two each is the
noise the banding was for. All of it is on the row at full weight the moment it is opened.

**A run carries a set of checks, so a press is per runner and never per check.** The machine has one
dev environment and a remote run holds the lock on `(environment, tenant)`
([remote-validation](remote-validation.md#uniqueness-is-environment-tenant-enforced-in-sql)), so two runs cannot
proceed at once: a press takes every check that runner can answer and a second press queues behind the
first. A per-check run button would be offering a run that cannot be had.

**Every press is on the run strip, above the list.** One line per runner — the machine, each
environment with a sheet, then each environment that declares a `validate` block and holds no sheet
for this goal (or one line saying no environment declares one) — carrying that runner's press, or,
where there is none, the reason in its place: no branch to run, nothing configured, a run already
going, the work not arrived yet. Where the pulse will never set a remote run up and a person can, the
line carries **Set up a run** beside its reason ([remote-validation](remote-validation.md#setting-one-up-by-hand)). It is above the checks because that
is the order the question arrives in — _is there a run that would answer some of this, before I start
answering by hand_ — which is precisely the order the pane had backwards.

**An environment's line is its page's OK** (`SheetOkRow`, `web/src/console/sheetOk.tsx`): where the
page stands — _needs you_, _queued_, _running_, _done_, _not validating here_ — drawn from the server's
`RemoteSheetView.ok` (the same `okStanding` the `validate` row holds on), never re-decided, with the one answer
it asks for beside it: **OK, run it**, **Withdraw OK** while it waits, **Run again** once it ran, and
**Not validating here** with a required reason. A run that was abandoned brings the page back to
_needs you_ with the run's own reason, and an OK the page outgrew says so. Beside an OK still to give
the line says what it buys — `runs 3 checks and 2 state queries · approves 1 query`, off
`RemoteSheetView.okable`, which the server counts with the same `okable` rule the standing uses — so the
operator answers for a page they can see the size of. Typing a not-here reason hides the OK: two
opposite answers are never offered at once. There is no separate press: the OK is the press
([remote-validation](remote-validation.md#the-ok)).

The strip is **the only place a run starts**. The panels below read what a run did, so the goal
header carries no local press and the sheet's gate draws no start button of its own (`press={false}`): a press offered in two places is two controls for one act. What stays
on the panels is everything about a run rather than the starting of one — calling a live run off,
reseeding the tenant, ruling on a row.

#### Which checks a press will carry

**The box on a check row is the sheet's own `selected`.** It is drawn where the environment the pane
is showing holds a readable row for that check, and it writes back through `selectRemoteRow` — the
sheet's own route. There is no cockpit-side selection anywhere: two surfaces that both decided what a
press carries would be free to disagree, and the one an operator is reading would be the one that is
not the store.

A check with no row on the shown environment gets **no box at all**, not an unticked one — a box that
wrote nothing is the second opinion this pane exists to remove — and the gutter it would sit in is
held open so the titles stay a column. Where the pane is showing no environment the box is the row of
the one sheet that holds it, and where two do there is none: a box would then mean an environment
without saying which. Each panel's own rows carry their selection too. A row a
run is already carrying draws its box **disabled** — what that run carries is settled.

**The strip counts rows, and says so.** A press re-reads every selected row
on the sheet — the `state` queries and `measure` rows beside the check rows, and the checks already
answered — so the gate's number is always larger than the ticks below it, and calling it _checks_
would make the strip read as a miscount of the bands under it. The press carries `pressableRows`, the
gate's own count ([remote-validation](remote-validation.md#a-row-no-press-can-read)), and the runner
panel's heading says it in the same unit — _5 rows a press would read_, with _· 2 waiting on an
approval_ where any are — so the number is named as rows, never as checks.

**An unhealthy tenant is a banner, first on the pane.** A tenant accumulates the residue of every run
that used it, so past the window the environment declares, a red row may be that residue rather than
the code ([remote-validation](remote-validation.md#tenants)) — which is why the answer is reseed first, press after.
`tenantAlerts` (`web/src/view/validatePane.ts`) names each sheet whose tenant would make a reading on it
untrustworthy — blocked, then **half-seeded** (a reseed launched since the last one that finished:
[remote-validation](remote-validation.md#a-reseed-that-did-not-finish)), then a preparation that finished and
failed, then stale — narrowed to the environment the pane shows. A preparation still running is not an
alert (the gate follows it). An unknown outcome is not a failure, but after a reseed launched the tenant
is half-seeded: a command that may have wiped half of it is exactly what the banner exists for. The banner sits above the run strip and carries the reseed
control; while it is up, the environment panel's gate draws neither that control nor the preparation
line, so the one control is in one place — read first, above the checks it would undermine, rather
than at the foot of the page.

The environment panel draws its **gate** — the tenant, the commit the last run pinned, the cancel and
the reseed — and, under one summary line, **only the rows that are not a check's own** (`panelRows`):
the `state`, `signal` and `measure` rows, plus a check row still waiting on an approval, since the
approval is taken there. A check row's reading is drawn on its check, and a line under the rows says
so. Approving a query and leaving a row out are per-row decisions and are still taken on the panel,
or — for a check — through its box.

#### A check carries its runs

**Under each check, one line per environment whose run touched it**: the environment, the outcome in
the sheet row's own vocabulary, the sentence the run left, and links to its screen and its agent.
`checkStandings` carries these as `runs` — the check's `check`-kind rows that hold a reading or a
`blockedReason`; an unread row is not a run, and the band already says whether one could take it.
The sentence is `rowSaid`, the same one the panel draws for its own rows, so the two surfaces cannot
describe one row two ways.

A check list saying _not run_ at the top over an environment panel saying _blocked_ about the same
check at the foot would connect the two by nothing but a matching title. Reading a check and what the
runs made of it takes one look.

**The local run still answers no check**, and the panel says so beside its press rather than on any
check ([validation](validation.md)). It is an exploratory run against work in flight, and an operator
who pressed it expecting the set above to be answered has to learn that where they pressed.

`ValidationSection` (`web/src/components/`) — how anyone checks the _goal_ was met, and what anybody
concluded from running each check. **The plan defines the checks; the goal manages them**, and those
are two jobs. The plan sheet writes them and amends them and still renders them
([the digest](#the-validation-digest)); running one is work against the _delivered_ goal, done days
after the plan was approved and usually by somebody with no reason to open it. A control reachable
only from inside the document that proposed it is a control nobody finds.

The card is **full width, above the two columns and above the plan**. Not in either stack: a check
draws its `do` and `expect` side by side and carries a row of five verbs, and both are cramped in a
column. Above the plan because that is the order the page already reads in — what is being asked of
you, then the work — and running a check is the one thing on the page that is _owed_. **The card draws even when the goal has no checks**, the rule every card on this
page follows: a surface that vanishes when quiet is indistinguishable from one that broke, and
"nobody wrote a check plan" is the reading most worth having.

The section is **embedded, never redrawn** — the bands' rule, for the bands' reason. It owns the five
verbs and their refusals, and the console passes `buttonClass="cn-btn"` so they wear the console's
face without the console reaching into their class.

The checks reach the page off the **goal ref**, by equality and not by `belongsToGoal`. A verdict is
keyed on the goal rather than the plan that proposed it ([validation](validation.md)), so routing them
through `plan` would lose every check on a goal whose plan was abandoned — the case where an operator
most needs to know what was never run — and matching descendants would pull a part's ref in as though
it were one of the goal's. `test/goalPage.test.ts` pins both sides.

Each row draws its **letter** in the gutter where a part's sequence number sits: it is the same kind
of handle, and it is the one that stays put across an amendment. **A row is collapsed to its head** —
letter, title, state, and who is on it — because six checks at full height is most of a screen and
the card sits above the plan. Opening one reveals the `do` and `expect` side by side, the resources it
names with a present/missing fact resolved server-side, and the controls: Passed / Failed / Defer /
Waive, each opening a one-line note the server also requires, the hand-over, **Run it in Claude
Code**, and one way back to `unrun` from any settled state.

**Every row carries a rail on its left, coloured by state, and the hues are weighted rather than
merely coded.** The chip already says the state in a word; the rail says it in a scan, which is the
reading a card of nine checks actually gets. What is still owed draws at full hue — amber for `unrun`,
red for `failed` — and what is done draws at a fraction of one, a `color-mix` of green at 45% for
`passed` and the flat `--grey` for `waived`. A list of checks is a list of work left, so a done row at
full strength is the card overstating how much of it there is. A withdrawn row's rail is transparent:
it is not a state anybody is owed an action on.

**A row still owed is washed in its own hue** — amber at 15% for `unrun`, red at 15% for `failed`, and
amber at 7% for `deferred`, which is half of one: still owed, but waiting on something named rather
than on somebody finding the time — so the outstanding checks are one shape a glance resolves before it
resolves a word. A pass is washed too, in green at 6% — a settled row with no ground at
all only says "not amber", which is a thing a reader works out rather than sees. The **ratio** is the
whole of it: green loud enough to be its own state, quiet enough that a card of nine shows what is left
before it shows what is done. A waiver takes no wash, because it is the one settled row whose reason is
a decision rather than a reading, and the grey rail is what says so.
The rail and the muted head are readings of a _row_; the wash is a reading of the _card_. It is the
outstanding rows that lift rather than the settled ones sinking: this
component is drawn on two stations, and the console's card ground is already the darkest value in that
palette, so there is nothing below it to sink onto. A translucent wash owns no ground and works on
both. It stays a wash on purpose — the amendment and hand-back bands are the two things on a closed
row that must remain the loudest, so this has to read as tinted paper behind them, never as a surface
competing with them.

**A settled head is drawn a step back.** A passed or waived check is a reading somebody already took,
and at the weight of one still to run it reads as work — a card of nine says "nine things to do" at a
glance when it means two. So the title drops to `--muted` at a lighter weight, the letter and the
identifying chips fade, and hover puts the ink back so the row still reads as a control. Three limits
make it a de-emphasis and not a hiding: it is scoped to the **head**, so the amendment band, the
hand-back band and the result note keep their full weight — those are the things a reader must not
scroll past, and dimming them would undo the reason a closed row draws them at all; it lifts the
moment a row is **opened**, because an operator who opened one is reading it; and it is deliberately
lighter than the `.gone` treatment on a withdrawn check, since _withdrawn_ and _done_ are not the same
news.

The check's hand-off is the odd one out and is the reason it exists: it writes nothing. A desktop
session is started from the operator's own Claude Code, not from here, so the control is an `<a>`
carrying a `claude://code/new` deep link that opens that client on the goal's checkout with
`/lubbdubb:check <issue>:<letter>` prefilled — the same builder the plan sheet's hand-off uses — and the
cockpit's part in that run ends there. Without it the third runner is the only one with no trace on
the surface managing the other two. → [validation](validation.md#starting-a-run-from-the-cockpit)

**Two things stay on a closed row.** The bands — an amendment, and a hand-back — because they are
what a reader must not be able to scroll past without seeing, and a collapsed row that hid them would
do exactly that. Folding away the steps costs a click; folding away "the check you already ran was
rewritten" costs the reading. And the **result note**, because it is the answer to the question the
row asks, and a state chip without the sentence behind it is the half nobody can act on.

**Every control writes an operator's reading and derives nothing** — no state is inferred from a
merged part or a green build, which is the acceptance checklist's rule one layer up. _Mark all passed_
is a person's own reading on each check, confirmed before it writes
([validation](validation.md#marking-them-all-passed)). Checks an amendment withdrew are drawn folded, as the record of what the plan stopped
asking for: filtering them would leave a reader unable to tell a dropped check from one nobody wrote.

**One amber line at the top, not two.** What is not settled, what closing the goal will ask for, and
the amendment count with its letters, in one sentence — amber and not red, because it blocks nothing.
The plan sheet drew these as two stacked bands; on a card this size two warnings only invite a reader
to rank them. The amendments are counted there as well as banded per row because a plan of nine checks
with one rewritten is exactly where a per-row band gets scrolled past.

A check an amendment changed carries a **band** in that amber, above its body: what the amendment
said, and — when it reworded a check somebody had already run — that their reading was withdrawn,
with the previous wording folded behind _What it used to say_. The band clears when the operator
records a reading against the new wording and by nothing else: a dismiss button would clear it for
somebody who had merely seen it.

A check the fleet **handed back** draws a band of the same weight and the same amber, carrying the
agent's reason. Same weight because it is the same kind of news — nothing is going to happen to this
check unless a person does it — and the reason is quoted rather than summarised because it is usually
the one sentence saying what a person can do that an agent could not.
→ [validation](validation.md#the-hand-over)

Three chips and two markers say **who**, and each is there because its absence would be read as
something else. **with the fleet** on a handed-over check, ahead of the planner's nomination about it
— one is what will happen, the other is an argument. **running at ‹label›** while a desktop session
holds the check, with the timestamp on the hover rather than the chip. Only a **live** claim gets
here — the snapshot projects every check through `withLiveClaim` — so this chip never outlives what `validate-check` reads. And beside a reading,
**recorded by an agent** or **recorded from a desktop session**. A reading a person took draws
nothing at all, because that is already what a validation checklist means — the markers are the
exceptions, which is exactly what a reader deciding how much a tick is worth needs.
→ [validation](validation.md#the-desktop-channel)

### A sheet row draws its own capture

A `screenshot` step hands a screen back, and a `captured` row asks for exactly one thing: somebody's
eyes. Both surfaces that can hold one draw it the same way — an inline thumbnail on the row, clicking
through to full size — and each draws it off **its own** URL:

- The goal's check row draws `ValidationCheckView.captureUrl`, keyed on the check.
- The remote validation sheet's row draws `RemoteReadingView.captureUrl`, keyed on the **run and the
  row**.

They are two keys rather than one because a run writes onto the check row only where the reading there
is `unrun` or was one it took itself — a reading somebody took is theirs — and the run that declines
keeps its own reading, and the screen it took, on the sheet. Drawing the sheet row off the check's URL
made exactly those captures invisible: the check rendered somebody else's reading, the route answered
404 and the row rendered prose, with the file sitting on the harness's disk. A capture nobody can reach
is a row asking for a judgement about an image that might as well be gone.

**The URL is minted on the server, never assembled in the cockpit.** The row carries the capture's
_name_; where a goal's validation directory is, and what capability signs a request for it, are the
server's to know. A cockpit that built the path itself would be a second opinion about both.
→ [remote-validation](remote-validation.md#where-a-sheet-kept-capture-is-looked-at)

### The plan

Four groups — **Merged**, **Now**, **Held**, **Not started** — folded by `PartGroup` off `status`
alone. Four rather than eight statuses because the page is read as a sequence, and `ready` versus
`pending` is a distinction the queue's own reason states better than a column heading can. `retired`
folds to no group at all.

A part is a tile with no border, on a raised ground: blue while it is in **Now**, red while it is
**Held**. A merged, waiting or retired part's title is dimmed text, never a faded card, so it still
reads.

**Retired parts are carried on `retiredParts` and drawn in a column beside the four**, struck through
and dashed. They are held off `parts` rather than made a fifth group because every count on the page and
the PRs tab's segment track are reads of `parts`, and what a plan _proposed_ is not what the goal is
made of. Drawn all the same, because what an amendment dropped is half of what the plan's record is
for: a goal whose part list shrank between two readings would otherwise simply have lost rows, with
nothing saying so. The empty line says which case it is: no plan drawn at all, or a plan every part of
which was retired, with those parts below it.

A part's row names its pull request as a way there rather than as text (`PR #412`), the one ref a wave
carries; the goal it is under is the page it is already on.

**A part carrying an open pull request draws that request's checks mark and court chip, embedded from
the pull-request card rather than re-derived.** The column a part stands in says where it is in
_dispatch order_ and nothing at all about whether it is moving: "Now" covers a part with red CI, a
part sitting on a reviewer and a part an agent is mid-way through, and telling the three apart would
mean scrolling to the pull-request card and matching PR numbers by eye — on the one surface whose whole
job is to be read at a glance. The two components are `CiMark` and `CourtChip`, the same two the card
draws, for the reason the track strip is folded rather than written: a second
reading of `ciVerdict` or `attention` beside the first is a second chance to classify a check the CI
policy already classified, or to disagree about whose court a PR is in, from a component sitting
nowhere near the one it duplicates.

**A dead pull request's word is drawn only where it disagrees with the column.** The checks are not
drawn for one at all — on a closed PR they are history, which is why the card's own closed rows carry
a word and no chip — and `merged` under the **Merged** heading is the heading a second time. What
survives that cut is the pair that says something the board cannot: a merged pull request on a part
grouped anywhere else, and a pull request closed without merging.

**A part's agent is found through its pull request as well as through its own ref.** A part is
dispatched at `issue:<n>:part:<slug>`, and everything that happens to it after it opens a pull
request — the CI fix, the review round, the retarget — is dispatched at `pr:<n>`. Read off the part's
own origin alone the row would draw no agent at all on exactly the parts that are moving, which is the
same blindness `agentOnGoal` is resolved through `goalOfOrigin` to avoid one tier up. Both origins
are read, and the **live** one wins where there are two: what is happening now outranks the record of
what happened, and the snapshot's newest-first order settles it when neither is live.

**The agent on a part is a door, not an id.** An id such as `agent_ab4sc` names nothing — agent ids
are minted and an agent has no name — while the one thing an operator wants from it, that run's
transcript, its cost and its controls, is on the drawer. It is drawn as `Open the agent ↗`, on `select(agentId)`, the same seam every other way into the
drawer uses ([The agent drawer](#the-agent-drawer)). A control rather than a name because the row
already says which part this is, and repeating the task's title beside it would name the same work
twice. It sits **beside** the pull-request reference inside the dependency line and never around it:
one click cannot have two destinations, which is why the row is not itself a button.

**The card's header carries the way into the plan sheet** — `Open the full plan ↗`, `viewPlan` on the
plan this goal's parts came from, drawn only when there is a plan to open. The waves are the shape of
the work and nothing else: the diagnosis, the approach, the map, each part's `touches`, `rationale`
and acceptance checklist, and the record of the decision that was made on it are all the sheet's
([The plan sheet](#the-plan-sheet)). The sheet is the same one the
approval band opens, which is the point: what was approved and what is being worked are one document,
read at any time and not only while the question is open.

**A held part quotes the reconciler's `blockedReason` verbatim.** It is the one status nothing else in
the world explains — a blocked part has no branch, no PR and no agent to read — so a paraphrase here
would be the only account there is, and wrong ([planning](planning.md#the-ref-collision-guard)).

#### What a part is waiting on

**Every part that is not moving says why, on its card.** A part with no live agent, no open pull
request and nothing starting this cycle was a title and a dependency line, and finding what held it
meant asking somebody to go and look. `partStall` (`web/src/view/partStall.ts`) answers it on
`GoalPartView.stall`, from readings the server already ships, first match wins:

1. **Blocked** — the reconciler's `blockedReason`, verbatim (above). Red; every other stall is amber.
2. **The dispatch queue** — an `upcoming.items` row for the part's origin or its pull request's
   (read through `standsFor`, indexed once per page), in words per status (`waiting` for a slot, `cooldown`, `capped`,
   `unapproved`, `superseded`, `sequenced`, `questions`, `briefing`), with the rule's own reason beneath. A row
   `dispatching` is moving and says nothing.
3. **The supervisor's menu** — an `upcoming.offered` move for it: offered, not picked yet, since when,
   and its hold where it has one.
4. An open pull request says nothing more: its court chip already says whose turn it is.
5. The plan awaiting approval; then dependencies with no pull request yet (`Waits on …`); then a part
   `dispatched` with no agent and no pull request. These are the cockpit's own inference, not a
   reading: the plan-part rule decides why a ready part gets no candidate and does not say so yet.
6. Otherwise **`Nothing has offered this part this cycle`** — said, never left blank. A part nothing
   accounts for is the gap worth seeing, and a blank card reads as fine.

#### Pushing a part through

**Every part that is not merged and has no live agent carries `Push this through`.** One press posts
`POST /api/upnext/push` for the part's key (`partPushKeys`): `issue:<n>:part:<slug>` while the part's own
dispatch is what is queued (before its pull request, or a re-dispatch held on a cap), otherwise
`pr:<n>`, so the push covers whichever of that pull request's concerns comes up next. The work starts over every cap ([dispatch](dispatch.md#pushing-one-item-through)). Pressed
again (`Pushed · undo`) it drops the push.

**A pushed part's line says what is still in the way** (`pushedStall`), instead of the stall above:
`Pushed: starting now` while its row is `dispatching`; `Pushed, still held: …` with the rule's reason
for a hold a push does not lift (the plan's approval, a superseding move); `Pushed, but: …` with the
stall reading otherwise; and `Pushed, but nothing proposes work on this yet` where no rule queued
anything for it, which is said rather than left blank. The pushes are read from `upcoming.pushed`.

The segment track the PRs tab draws for a stack's goal (`Track`, in its stack block) is folded by `buildGoalTrack` off **the page's own groups**, not off
`status` a second time, so a row and the page it opens cannot disagree about whether a part is held or
merely not started.

### The verdict, where the plan was read

While the plan is `awaiting_approval`, **the Plan pane draws the plan's own approval ask in full**,
directly above the plan card: the summary the ask carries, the caveats it holds, the way into the full sheet, and
**Approve** and **Refuse** beside them, so the operator who has just read the plan gives the verdict
where they finished reading rather than scrolling back to the top of the page.

**It is the ask itself, not a second spelling of it.** It is the same `NeedsBand` body Needs you
and the ask panel draw, so the caveat acknowledgements, a `validation_plan`'s rows and every refusal
the routes can give are the ask's own. A verdict control written again on the plan card is a second
implementation of the one decision on this page that cannot be taken twice.

It is the ask for **this plan** — read off the escalation's `planId` and the plan's status, never off
the row's kind, which a change to a running plan is raised under too (`planVerdictAsk`).

**The plan owns that ask.** It is not also drawn among this pane's own asks — a row saying go
and find an ask, above the card already asking it, is the same ask twice
([an ask is the loudest thing on its page](#an-ask-is-the-loudest-thing-on-its-page)). The pane's own
dot and the Needs you row stay, because what needs the operator has not moved.

### The pull requests and the tail

<a id="a-part-and-its-pull-request"></a>
<a id="the-pull-request-row"></a>

**There is one pull-request row, and every surface that draws a pull request as a row draws it.**
`prRow` (`web/src/console/prRow.tsx`) builds it, with `closedPrRow` beside it for one nothing will
happen on again. Each part of a goal's plan is built from it, and the PRs tab's one-line rows draw the
same marks from the same components: two readings of one pull request side by side is how the same PR comes to wear two sets of marks
nobody chose, which is the rule `CiMark` is one component for, one layer down. `waitedFor` lives in
`components/util.tsx`, because the row reaching back into `GoalPage.tsx` for it would be a cycle. It is
the one reading of how long anything has waited — a pull request on its reviewer, an ask on the
operator ([needs-you](needs-you.md#the-rail)): `42s`, `7m` and `3h` under a day, whole days past it.

**One argument varies.** `{ goal: false }` drops the reference to the goal a pull request is
delivering: the rack says which goal, and on that goal's own page the reference points at the page the
reader is already standing on.

**A part wears that row, and there is no second list.** A part and the pull request that carries it
are one thing ([the panes](#the-panes)), and drawn as two lists the page would ask the operator to
read the same verdicts twice against two different titles — the part's, and the pull request's — and
to join them by number. So the row is drawn on the part itself (`PartPrRow`), and the dependency line
does not repeat the number beside it: two references to one pull request on one card is the card
disagreeing with itself.

**A pull request no part names is a part with nothing known about it**, in a column of its own at the
end of the board — _Not in the plan_, one `cn-loose` card each, carrying the row and the sentence that
says why it is standing alone. A goal delivered **whole** has no parts at all, a pull request can be
filed before the plan exists, and the provider links some itself, so `ownsPr`'s answer is wider than
the plan's and the difference is work the board would otherwise not draw. `loosePullRequests` is the
one place that difference is computed. A card below the board would be the same reading under a
second heading, and a goal's pull request with no way to it is the dead end [Links](#links) exists to
stop. Which pull requests are the goal's does not change; the split is only
about where each one is drawn.

**The row gives way where the part card is the frame.** The row's widths are measured for a card the
width of the page, and a wave's column is a third of that: at 281px the mark and reference columns
would collapse to 10px each while the row still measured 354px, leaving the reference hanging off the
card's right edge. So `.cn-part .cn-partpr` and
`.cn-desc-pr` take in the three rails this row never needs at full width — the subject gives way
altogether, the chip slot carries one word rather than two chips, the reference slot one reference
rather than a pair — and they make the stacked cut's container query at **460px**
rather than 900px. The subject can give way here because the part's own title, or the
description panel's heading, is the line directly above it: a clipped copy of the pull request's says
nothing the reader has not just read, which is exactly what is not true on the rack.

**Which pull requests are this goal's is three questions, not one** (`ownsPr` in `goalRefs.ts`): a part
row naming the number, the branch convention (`issue/<n>`, and `issue/<n>/<slug>` for a part whose row
has not caught up), or `linkedPrNumber` for a PR the provider linked itself. The part rows alone are not
enough: a goal delivered **whole** has no parts at all, so the card would draw nothing for exactly the
goals that are finished. The branch shape is restated in the cockpit rather than
imported — it is a string shape rather than a verdict, and the wire boundary
([http-api](http-api.md#the-state-snapshot)) admits only `src/wire.ts` — and `test/goalPage.test.ts` pins
the pair, including the prefix trap (`issue/1` versus `issue/19`).

Open and closed are both drawn, closed dimmed with `merged` / `closed` on the chip — `closedPrRow`,
which keeps what is still a record (the fleet's reading, and the word for how it ended) and drops what
is about what happens next (the checks, the court, the watch gate). A merged PR leaves the open list,
and a goal whose work has landed would otherwise have nothing to draw ([world-model](world-model.md)).

**The closed rows are kept for ever, and they are stale on purpose.** `world.closedPullRequests` is a
window `closedPrWindowMs` wide, and drawn off it alone a goal's pull requests would disappear from its
page a few hours after they merged — the page of a goal delivered last month would say nothing had
ever named it, which is the one question that page is opened to answer. So the closed list here is the union of
that window and `archivedPullRequests`, the same rows kept in `pr_archive`
([store](store.md#the-closed-pull-request-archive)), deduplicated by number with the **window's**
copy winning: the two disagree only while a pull request is recent, and the window is then the fresher
reading of the two. Nothing re-fetches an archived row and no rule reads one — what is drawn is the
last thing the world said about a pull request nothing will happen on again, which no row at all
would hide. The same pair answers [the pull request page](#the-pull-request-page),
so a closed row still opens the page it links to rather than the gone screen.

**The pull request's name is the way onto [its own page](#the-pull-request-page)**, with the
provider reference beside it — never inside it, since one click cannot have two destinations and the
provider is a different place from the cockpit's page for the same pull request.

Whether anybody is waiting on an answer is the [comments mark](#the-checks-mark)'s, drawn only where
there is one — a mark reading `0` on every settled pull request is furniture — and never at all where
the provider reports no threads, since a mark there would be a claim about a review the harness cannot
see ([pull-requests](pull-requests.md#review-threads)).

**The row carries no _n on us_ chip and no split chip.** The comments mark answers the first, and the
split verdict — _n concepts_ off rule `pr-split`
([pull-requests](pull-requests.md#how-wide-a-pull-request-is)) — is read on
[the pull request's own page](#the-pull-request-page) and nowhere else. Putting it back is a slot on
`prRow`, which puts it on the rack too — a decision about every surface, and that is the right shape
for it.

Whose court a PR is in is `attention.status`, and which check is red is `ciVerdict`; both are quoted,
never re-read. The chip prints the server's own word with `attention.reasons` in its title, and the
checks are [their own mark](#the-checks-mark) — with **no check name written anywhere in this
repository**: every one comes off the verdict. Where the provider reported no per-check detail at all
the aggregate speaks under a generic name rather than drawing nothing, because missing detail is not a
clean bill of health.

`CiMark` is `web/src/components/CiMark.tsx` and every surface draws that one component, since two
readings of one verdict side by side is how the same PR comes to wear two tones nobody chose.
`CourtChip` stays in `goalChips.tsx` for [the pull request page](#the-pull-request-page), which has a
header to put a verdict word in; on a row the same verdict is the `?` marker's, off `attention.reasons`. `waitedFor` is `components/util.tsx`' — the row states the same
age as a fact, and the chip and the row must not disagree about it.

**And the row itself carries it.** `PanelRowModel.live` puts a green edge down the row and a slow
sweep across it — the whole line, rather than one more mark in one more slot. That is the honest shape
for what it says: every other reading on a row is a fact _about the thing_ and sits in the slot for
that fact, while this one says the row's subject is under somebody's hands as you read it, and is
about to make the rest of the row out of date. A card where one row is moving is readable across a
room; a 6px mark in the fifth column is not. The two are one signal with two jobs — the sweep is what
is _happening_, the marker is where to _go_ — and the motion is what a `prefers-reduced-motion` reader
gives up, never the edge or the marker.

The chip itself is **`web/src/components/AgentOnIt.tsx`, shared** by the rack, the plan's parts, the
local run report and the feature board, because it is one fact: two wordings, two weights and two
hovers for one sentence is how a reader learns to treat one of them as furniture.

**It is a glyph and no words** — a pulsing green disc carrying the shared set's `play`, and the icon
set's **one stated exception** to "an icon never appears without its label" (`Icon`,
`web/src/components/icons.tsx`). It earns the exception on two counts. It is not a control an operator
has to _find_: it appears in a fixed slot on rows they are already reading, and its job is to be
countable down a column rather than read. And it _repeats_ — `agent on it` written out eight times down
a rack is eight copies of one sentence, which is how the one row where it is news stops standing out.
Nothing is lost: the sentence, and the agent's own last answer to "what are you doing" where the row has
one, is the `title` and the `aria-label`.

**It rides the lamp slot, at the head of the row.** In a reading or chips slot its distance along the
row would move with whatever its neighbours happen to have to say, so the one mark that means
_something is happening to this right now_ would be the one an eye cannot find twice in the same
place. `PanelRow`'s lamp column is what that grammar is for: held open on every row of the card once
any row fills it, so the mark is either there or visibly not. The column is **absent altogether** while no agent is out, so
a quiet rack pays no gutter for it, and its width is the card's (`.cn-lamp-mark .cn-rows`, 30px) rather
than the token's — every other rack's lamp really is an 8px dot, and the extra room is what keeps the
chip off the watch eye beside it.

A part draws it while its agent is live and keeps the plain way in once that agent has finished, which is why `GoalPartView`
carries `agentLive` beside `agentId`: a finished agent is still the way to what happened there, and
only a live one is a claim that something is happening now. Folded into one field, a merged part would
pulse. → `test/goalPage.test.ts`

**A live agent on the branch replaces the checks, on the PRs tab's rows.** Not beside it —
it supersedes it: the checks are a reading of a commit the agent is in the middle of replacing, so a
green dot next to a working agent is the least true thing the row can say. The marker is a way into
that agent's transcript, and it is drawn from `agentOnBranch` — the two-hop join from an agent's
`taskId` to its task's branch, derived once in the view model because a card doing it itself is a card
that will do it slightly differently. **Live agents only**: a finished agent's branch is history, and a
marker that outlived it would be a pull request that looks staffed forever, which is the one row
nobody re-checks. The moment the agent ends, the checks come back.

**A failing check reads red**, never `--cn-inert` — the grey the token block calls _deliberately not
a verdict_. At 6px that grey is the empty track, so the most actionable reading on the row would be
drawn as the least. Whose move it is is the row marker's answer, which frees the checks to answer only
_is this broken_. → [the checks mark](#the-checks-mark)

**The court chip carries how long a review has been waiting.** A PR carrying
`attention.reviewWaitingSince` reads `elsewhere · 3d`, with the instant it started waiting in the
title, from the first pulse it is observed waiting, with no threshold under it: one person's queue is
short enough to read, and a threshold would only hide how long the short queue has been sitting.

It is an age on a row you were already looking at, and **deliberately nothing more**. It raises no
"Needs you" row, files no human task, and does not move the PR into your court: on a team the reviewer
is somebody else, and a queue of other people's obligations is exactly what makes an inbox stop being
read. The age changes display and nothing else — the harness has no more idea than the operator
does how to make a colleague review faster. What decides the age is
[pull-requests](pull-requests.md#how-long-it-has-been-waiting-on-a-reviewer); the cockpit only draws it.

**The tail** is what is left after the parts: the goal check (the delivery's or the shortfall's own
summary), the write-up, closing the ticket, and the notepad. Each states its own author's verdict or
that nothing has run — "not reached yet" is a fact about the goal worth seeing, not an empty section.
The write-up and the notepad carry a way in, each keyed on the document **existing** and on nothing the
page is doing.

### Who is on the goal

**The goal page draws no agent card and no agent count.** Most goals have nobody on them most of
the time, and a card saying _No agent is on this goal_ is a heading, a sentence and a card's worth of
ground saying nothing. The page reads its agents (`page.agents`, `web/src/view/goalPage.ts`) for the
end-run modal's counts and for the runner panels, and names each agent where it is working.

**A pull request is for a goal, so an agent on one is on the goal.** A dispatch names the goal's own
subtree (`issue:390`, `issue:390:part:writes`, `issue:390:retro`) or it names a pull request
(`pr:412`) — and a reading of only the first would say _no agent is on this goal_ while somebody is
fixing its build, restarting its review round or retargeting its branch. That is most of the time a
goal has anybody on it. `page.agents` marks each with `onPr`. Which pull requests
are the goal's is `goalOfPr`'s three-way match, the same one the parts and the pull-request card are
drawn with, so a second reading cannot put an agent on a goal the page says the PR does not belong to.

**Each agent keeps its own way in on the part it is working.** The part card carries `AgentOnIt` for a live agent and
_Open the agent ↗_ for a finished one ([the plan](#the-plan)), which is the row an operator is reading
when they want the transcript. The Fleet card and the escalation card are the other two ways in
([the agent drawer](#the-agent-drawer)).

**What ending the run kills is _not_ every agent the page reads** — that is the `issue:<n>` subtree
alone, and the modal states the difference ([the header's controls](#the-headers-controls)).

### Environments

Under the pull requests, one row per configured environment: what it holds of this goal, the count on
every row that is not whole (`0/3` and `2/3` are the difference between work that has not started
moving and work that is halfway there), and the verdict as a chip. `partial` takes the _attention_
tone rather than a success one, because half a feature in production is the state most likely to want
somebody. The card is absent entirely when nothing is configured — a row of question marks on every
deployment that never set one up would be a feature announcing itself as broken.

A row that **opens** something says so, on the row that would do the opening: an operator reading a
held goal asks "waiting for what" exactly once, and the answer is configuration they may not remember
writing.

**A held goal says it is held**, in `gateHold`'s own sentence, with the release control beside it.
This is the one place it is said: nothing is filed while a gate holds, so without the line a delivered
goal with an empty bench is indistinguishable from a finished one. It is deliberately **not** a
"Needs you" row — with a gate on the first environment every delivered goal is held for as long as a
deploy takes, and Needs you carrying all of them would bury the asks somebody can answer. The release
takes a required note through a modal, on `InstructionModal`'s reason: it is prose the operator has to
compose, and every other control on this page is a verdict.
→ [environments](environments.md#what-an-arrival-means)

**The post-deploy watch is drawn inside the environment's own row**, indented on the well behind a
tinted left edge — the layer above reach, saying what the running system has done since the work
arrived ([post-merge](post-merge.md#the-watch-in-the-cockpit)). Inside the row and not beside it, because a
watch belongs to an arrival: drawn as a sibling, the two surfaces would be free to disagree about
which environment a reading came from. The block says how long the window has left, or when it
settled — and, where somebody extended it, that it was extended, since otherwise the line states a
window length no configuration would produce. The **extend** control sits at the end of that line
rather than among the readings, because what it acts on is the window: a control level with the checks
would read as an answer to one of them, and what it actually does is re-open the window and let the
readings under it carry on ([post-merge](post-merge.md#closing)). Then it draws **every check** — because a goal whose one signal passed and whose other
regressed is a fix that worked and a thing that is still broken, and one word for the pair would hide
the half the ticket was about.

A measure draws as **expected, before, now** — `Expected no worse than its baseline · before 8,400 ms
· now 310 ms`. The before is what makes the row worth looking at: a p95 of 310ms means nothing alone
and everything beside the number it replaced, and it is available precisely because the baseline was
taken at declaration rather than inferred later. A measure whose baseline was never taken says _before:
never taken_ rather than printing a number with nothing beside it, which is the same reading its
verdict takes — `unknown`, because a comparison against nothing is not one that passed.

Three readings, and the third is the one that matters: `clean`, `regressed`, and `unknown` for a watch
that could not **read** the environment at all. `unknown` says why in words, on the row, and never in
the vocabulary of a clean one — it takes the same tone as an unknown reach verdict, for the same
reason. A check nothing has read yet says so as well, in the plan sheet's own words: not yet put to an
environment is not a clean reading. Nothing renders where nothing is watched — not an empty block, not
a row of question marks — because null is a third fact and not a synonym for clean.

### What the goal page deliberately does not draw

**This goal's slice of the decision log.** `buildGoalPage` computes `decisions` — the rows whose
`subjectRef` names the goal — and nothing renders it. The snapshot ships the last hundred audit rows
fleet-wide and a cycle spends one of them every pulse on its own rationale, so filtered to one goal the
list is a handful of dispatches at best and empty for any goal not touched in the last few hours. The
**deferred, not half-built**: it becomes its own route. A per-goal activity list is a route away, and the derivation is already here to draw it
from.

## The pull request page

One rung further in than the goal page: **a selected pull request outranks a selected goal, which
outranks the nav**. It is reached from a goal's pull-request row, from the PRs tab — a row's reference, or the title
of a row with nothing waiting on the operator; a row that has something opens in the tab's step modal
instead ([pull-requests](pull-requests.md#the-pull-request-modal)) — and from any `<Ref>` that names the pull request at all
([links](#links)), and the crumb at its head draws the
whole ladder — the tab, then the goal it was reached from, then the pull request. On one no ticket
owns, which the harness works and which therefore reaches this page too, the middle rung is simply
absent: the trail is as deep as the place is, never padded to a fixed shape. Leaving it with the
page's own control (`selectPr(null)`) lands on the goal underneath, which the place never cleared;
and because a `<Ref>` reaches this page from anywhere at all, the tab it hangs off is narrowed to one
that lists pull requests on the way in → [nesting](#nesting).

**The goal rung _selects_ the goal, rather than clearing the pull request over it.** The two are the
same move only when the place already holds the goal, and it does not always: the PRs tab —
and every `<Ref to="pr:…">` drawn away from a goal page — opens this page with
`pr` and nothing under it. The rung is still drawn there, because the page derives what owns the
pull request from the snapshot rather than from the place (`goalRef`, `web/src/view/prPage.ts`), so
`selectPr(null)` would fall through the rung the operator had just clicked and land on the tab: a
crumb that named the goal and went somewhere else. `web/src/console/PrPage.tsx` draws it; `web/src/view/prPage.ts`
derives what it draws.

**The pull request is resolved out of three lists**: the open world, the closed window, and the
archive behind it — `closedPrs` in `goalRefs.ts`, the same pair the goal page's closed rows are drawn
from. That is what keeps a closed row a link rather than a dead end: a page that could only find a
pull request the window still held would answer the gone screen for every row the goal page keeps.
An archived reading carries no verdicts, exactly as the window's does not, and the page draws what is
absent as absent.

**It has no route of its own.** Every reading on it is one the harness has already made and already
ships on the snapshot — the threads and their state, the checks, `attention`, `health`, `ciVerdict`,
the tasks dispatched onto the branch. A second read would be a second answer to a question
`/api/state` has answered, and the three verdicts in particular are quoted rather than re-derived,
for the reason the goal page quotes them.

What it draws:

- **The masthead** — number, title, branch → base, head, author; then the state chips: open/merged/
  closed, the [checks mark](#the-checks-mark), approval, `mergeableState`, how many threads are on the
  fleet, and whose
  court it is. The goal's reference closes that line, and only the goal's: a ref onto
  this pull request opens this very page, so the provider's own is a control at the right of the title —
  `Open pull request ↗`, the shape the goal page's `Open ticket ↗` already has.
- **The review threads**, which is what the page is for — see below.
- **The checks**, in the CI policy's own three categories: what the harness will fix, what it will
  put to a person, what it has been told to leave alone. No check name is written in this repository;
  every one comes off `ciVerdict`. Where the provider reported no detail, the card says whether it was
  withheld by policy or never reported — neither is a clean bill of health.
- **What is holding it up**, from `health.reasons`, and nothing at all when nothing is. A card
  reading "healthy" on every green pull request would be furniture.
- **Work on this branch** — every dispatch onto it, newest first, each a way into the run. Joined by
  **branch**, which is the only join that is true of a pull request: a goal's other pull requests are
  worked on their own branches.

### The threads, and the one control

Every thread is a row of one card, parted from the next by a hairline, with no box of its own and none
around a message: a line of state, path and control, then the root comment, then the replies indented
under it along one thin rule. A reply the harness wrote is marked **Fleet**. That mark matters more than it looks — on a single-operator deployment the
fleet posts under the operator's own credential, so the name alone cannot say "the fleet has already
answered this", which is the fact a reader needs before doing anything about it. The indent is what
makes a thread of three read as one thread rather than three.

The state is a tag at the head of the row, whose title says what the state _means_, and it is said
once: the tags line up down the card, so one glance down them says what is still owed. The card's
heading counts the threads and how many stand in each state.
Threads are ordered by what is owed — reopened, open, answered, resolved — and within a state the
provider's own order stands, which is the order the review was written in. A resolved thread is drawn
back rather than hidden: it is the record of what was asked.

**Absent and empty are different answers and are said differently.** A provider that reports no
threads gets a sentence saying so; a pull request nobody has commented on gets a different one.
Folding the two would claim nobody reviewed a change the harness simply cannot see the review of.

The one thing the page _does_ is [reopen a thread](pull-requests.md#reopening-a-thread) — put it
back in front of the fleet, so the harness reads it as unanswered and comes back to it. It is offered
on `answered` and `resolved` threads and on nothing else: an open thread is already work, so a control
claiming to reopen it would be a button that changes nothing. On a reopened thread the same control
takes the ask back, which is the only way out of a mark set by mistake. Both are absent on a pull
request that has left the open set, since nothing acts on one.

There is deliberately **no reply and no resolve here**. A reply the harness sends is signed by the
harness and written by an agent that read the diff; a box on this page would be the operator posting
through the fleet's identity with none of that behind it. Answering a reviewer is the fleet's job, and
this page's job is to say when it has not done it well enough.

## The record panel

The durable record: `RecordPanel`, opened from the **Record** reading on the top bar. It is **the one
surface that outlives the world snapshot** — every other panel draws the snapshot and so forgets a pull
request the moment it ages out of `closedPrWindowMs`, while this one still knows that #40 merged and
which issue it delivered.

It is a panel and not a tab because what a record tab would hold has somewhere better to be: a goal's
own subtree is on [its goal page](#the-record-on-the-goal-it-belongs-to), where the reader already
is, and the unrecorded-work call-out is on [the tickets tab](#unrecorded-work), where the rest of
triage happens. A tab would be a disclosure triangle over an index of pages that are one click away
anyway.

**A panel is the right shape for an archive.** A record is
consulted — you go to it with a question, read one thing and leave — where the nav is the surfaces work
happens _on_. And the bar is reachable from everywhere: a selected goal outranks every tab, so a
record tab could not be read beside the goal that sent you looking for it, while a panel draws over
whatever is in front. What it costs is the glance: nothing on the bar says the graph has anything new in
it, and nothing should — the reading carries **no count**, because every number the strip states is a
thing waiting on a person and the record is never waiting on anyone. It sits at the tail of the strip
with Config, the two ways-in that are not gauges.

It is **fetched on open and never polled** — `/api/work` for the roots, `/api/work/:ref` for a subtree —
because `/api/state` comes round every couple of seconds and the graph only ever grows. Being a panel is
what makes "on open" honest, since nothing fetches until the operator opens it.

**Goal roots are collapsed behind a disclosure**, because each is drawn in full on its own goal page
([below](#the-record-on-the-goal-it-belongs-to)). Collapsed and not dropped: `Ref` is the only thing that
knows whether a ref _has_ a page — a ticket the snapshot has forgotten does not — so hiding those rows
would make their record unreachable rather than relocated. They stay, drawn as references, and the
component picks the destination. What is left at full weight is what has nowhere else to be: operator
jobs, and the work items filed for them.

**It is two cards.** The first is the fold, headed by how many goals it holds; the second is _Work with
no goal_, a row each with its title, its id and its state as a tag at the right edge. A row folds open to
its subtree underneath.

It is a **lens**: nothing here, and nothing in the dispatcher, decides anything from what it draws.
→ [http-api](http-api.md#get-apiwork)

### The record, on the goal it belongs to

A goal's own subtree of the graph, drawn as a card on its page (`WorkRecord`), in the
at the foot of the page and [folded away](#folding-what-is-not-relevant-yet). The roots of the work graph _are_
`issue:<n>` nodes, so a goal page sits on top of its own record — the card is `GET /api/work/:ref`
and nothing else.

**It holds what the snapshot forgets.** Every other card there reads the snapshot, and
`closedPullRequests` remembers a merge for `closedPrWindowMs` and then drops it — so a goal that
shipped three pull requests a month ago would, off the snapshot alone, draw nothing of them on a
page about work that demonstrably happened. It also carries what nothing else on the page keeps: the `inferred`
chip on a merge the harness never watched, concerns raised and cleared, and the requeues, sitting
under the part they redid.

Four things it does deliberately:

- **Its disclosure is its own**, not the footer's — the heading carries the node count, and only this
  card knows it. Folded away it fetches nothing at all, which is what keeps "on open, never polled"
  true, since the card does not open with the page.
- **The root is dropped.** The route returns the root with its subtree, and the root here is the page
  you are standing on. `depth`'s missing-parent arm then lands its children flush left on their own.
- **A row draws a ref only for `issue:<n>` or `pr:<n>` exactly.** `refLabel` shortens a whole family
  to its number, so `issue:395:plan` and `issue:395:part:api` both read `#395` — the number of their
  _ancestor_, drawn four times over on a listing of that ancestor's subtree, each one a link back to
  the page the reader is on. A dead end wearing the shape of a destination is the thing
  [refs](#links) exists to prevent, so a sub-origin draws none: its identity is its title and its
  indent, and both are already right.
- **The row is one component** (`workTree.tsx`), shared with the record panel. Two copies would drift where it
  is least visible — `inferred` is a chip that says the harness never watched the merge it is
  claiming, and a surface that quietly stopped drawing it reports a stronger fact than it holds.

Both surfaces wrap it in `RefLinksExtended` with the **route's** `refUrls`, never the shell's: the
shell's map is assembled from the world, and the graph's whole job is remembering what left it.

## The tickets tab

Every item the tracker's assignment filter has returned since the harness first swept — worked or
not, live or frozen — and **the one surface triage happens on**. Where [the record](#the-record-panel) is what the harness _did_, this is what it was
**asked** to do, and what you are asking it to do next. It has two views — a table and a
board of state columns — and the table is the default: the tracker id, the ticket, the readings, the cost and the date, each row taking the list's tracks by
subgrid so the columns line up however long one title runs.

**The tab is one filter card over the work.** The head says how many are live and kept. The card's rows
share a label column: Watch, Tracking, Group and View on the first, then State, then Feature, with what is
loaded and spent at the right. In a row the reference leads, as on the PRs tab, the type and the
dispatcher's first reason are one dim line under the title, and only the state and an outcome are tags.

**The Watch column is a reading with one press beside it.** It says _Watched_ or _Unwatched_. An unwatched
row offers **Watch**; a watched one offers **Unwatch** when the row is pointed at or the button has the
focus, and always on a touch screen. Where nothing can be written the press is absent and the word's title
says why.

**Two facts about state writes ride on the snapshot**, because neither is the cockpit's to infer.
`canSetWorkItemState` is asked of the connector — `setWorkItemState` _throws_ where no integration
implements it, so a surface that wants to **offer** the operation rather than attempt it has no other
way to find out, and inferring it from the provider name would be a second opinion about a capability.
`stateRules` carries the state words the three work-item rules act on, with `pickup` as the
**effective** set: `effectivePickupStates` folds `issueInProgressState` in, so a reader built from the
raw key would report that the state work is _in_ is one the harness will not work. It is null where
`issuePickupStates` is unset, because all three rules are switched out entirely then — the same fact
the dispatcher acts on, rather than an object of nulls inviting a reader to imply otherwise.

**Why one surface and not two.** A list of open items grouped by watch bucket beside a list of the
same items plus the closed ones, filtered by the same bucket, is two surfaces that can be told
different things about one item — the drift `src/watchLabels.ts` exists to prevent, one level up. So
the watch buckets are the **Watch** filter's values; an intake hold is a **lamp** on the held row with
its ask in Needs you, whose `intake` band carries the `Override → workable` button; features are
`group=feature` headings folded on `Place`'s `collapsed` field; the name opens the goal page
(`selectGoal`, refs beside it); the list pages by keyset cursor and infinite scroll; and the
unwatched count is the Tickets badge (`untriagedCount`).

`?tab=backlog` **resolves to this tab** rather than falling through to Home, which is what an
unknown tab does: every bookmark and shared link to it would otherwise land somewhere else with
nothing saying so. One alias entry in `place.ts`; a stranded link is a bug report. `?tab=work` resolves
here too, and that one is the weaker claim of the two — tickets holds
[unrecorded work](#unrecorded-work), while the record itself is a panel a tab alias cannot open.

It is **fetched on open and per page rather than polled** (`/api/tickets`), for the record panel's
reason: the list is all-time and only grows, and `/api/state` comes round every couple of seconds.
→ [http-api](http-api.md#get-apitickets)

### The mirror is the list; the world is the overlay

Rows come from the **local mirror**, so the tab opens instantly and a provider that is briefly down is
the same picture as one that is up. Everything that is a _live reading_ — the pickup reasons, the
appraisal, the current labels — is read off the **state snapshot the cockpit already has**, and that split
is the whole of the design: those are the server's own sentences, and a second derivation of them here
would be a second opinion about a decision made elsewhere.

**Frozen is not deleted.** An item that has left the tracker's open set is marked `frozen` by the
sweep: it keeps every field it was last seen with and stops being enriched from the world. That is why
the head counts **live** and **kept** as two numbers — a work surface's population and the size of the
history under it are different facts, and one shown as the other would report a history that shrinks
every time something closes. → [store](store.md#the-ticket-mirror)

### Three axes, because they are three questions

**Watch is the harness's reading** — the `${labelPrefix}-watch` tag, resolved through `isWatched`
(`src/watchLabels.ts`), the same question the dispatcher's gate asks. It is **two-valued**: an item
carrying the tag is `watched` and every other item is `unwatched`, including one still carrying the
retired `-ignore` tag.

**Tracking is what the harness is doing about it** — live or frozen. **State is the tracker's own
word**, and it is a _second tier_ rather than a value on the first: a provider with native states
closes an item several ways, and `Closed` and `Removed` are both frozen and are not the same fact.

The state list is **discovered from the mirror with counts, never hardcoded**. A fixed Azure ladder is
wrong on the first customised process template, and silently: the missing state's items simply stop
being reachable by any filter. Where the provider has no native states — GitHub, the fake — the tier
is **not drawn at all**, because a control offering states the tracker cannot produce is one that
always returns nothing. A `▲` marks the states the harness picks up from, read from config rather
than inferred: _why is Ready worked and New not_ is the most-asked question about an Azure deployment,
answered where the states are.

**The mark is the _effective_ pickup set, not `issuePickupStates` itself.**
`effectivePickupStates` (`src/dispatcher/issuePickup.ts`) folds `issueInProgressState` in, and
[configuration](configuration.md#item-selection-labels-priority-states) tells the operator not to list that
state — an item the harness left there stays pickup-eligible either way. So a mark built from the raw
key is missing on exactly the state work is _in_, and the chip then answers the question it exists to
answer with the wrong half. The route therefore passes the dispatcher's own function through to the
facets: a lens quoting a decision made elsewhere, which is the direction that is allowed.

Facets are counted over the **whole mirror**, not the filtered set. A facet counted after its own
filter shows `1` beside whichever value is selected and nothing beside the rest — a control that
erases its own alternatives the moment it is used.

**A closing state is on the tier, and picking it widens the tracking axis.** The two axes are
near-disjoint on a tracker with native states: every `Closed` row has by definition left the open set,
so under the tab's default `live` narrowing a pick of it would return an empty list while the chip
that was just clicked counted sixty-eight. Each facet therefore carries `live` beside `count`, and
`statePick` (`web/src/cockpit/place.ts`) widens `tracking` to `any` on exactly the picks that number
says are unreachable — never on any other, so a state with live rows narrows as it always did and
nothing here ever makes the list smaller than the chip's own count implies. The chip's tooltip says it
before the click, because a filter that moves a control the reader did not touch has to say so.

**And the widening says so after the click too, with the way back beside it.** The tooltip warns the
reader who reads tooltips; the axis then moves, and nothing put it back — the State tier's own `Any`
returns every state under the _widened_ axis, so a reader who lands on the tab, picks `Closed` and then
asks for every state again would be left on the whole history with no sentence anywhere saying which
control moved — the filter set the tab _starts_ on would be the one it cannot offer. So a band between the two controls names the state the axis is widened for — `widenedFor`
(`web/src/cockpit/place.ts`), which is `statePick`'s own predicate read back off the two `Place` fields
that state it, never a third field remembering it happened.

**The offer is the coarse pair, not the axis.** Narrowing to `live` while `Closed` is still picked is the
empty list the widening exists to avoid, so the button restores `LIVE_WORK` — both axes at once, which is
the view being asked for. `LIVE_WORK` is read off `NOWHERE` rather than written out, so it cannot drift
from the default it is offering back. And it **announces and offers; it never moves an axis nobody
touched** — an operator who chose `any` by hand and then picked a closing state reads the same band and
keeps their axis, because undoing it for them would be the silent move the band exists to apologise for,
in the other direction.

That the closed rows are _in_ the mirror with their own word on them at all is the store's business.
→ [store](store.md#the-ticket-mirror)

The harness's own outcome for a goal — `delivered`, `fell short`, `concluded`, `abandoned` — rides on
the row as a tag and is deliberately **not a filter**: it answers a different question from any axis.
It is folded to one word on the server (`src/tickets/outcomes.ts`) from `resolveIssueConclusion` plus
the delivery and run rows, because a precedence rule re-implemented in a component is a second opinion
about it.

**A goal being worked has no outcome word.** `resolveIssueConclusion` resolves a plan in flight —
`planning`, `awaiting_approval` or `active` — to `more_work` with `by: 'plan'`, which is a derivation
about where the fleet is and not a judgement anyone cast. `fell short` is reserved for a `more_work`
somebody actually said: an assessor's shortfall, the operator's toggle, or the working agent's own
`conclude_work`. Reading the verdict without its author would put the chip on every goal with a live
plan, which on a running fleet is most of the ones in progress — "fell short" about work that has not
finished yet. Where the goal has got to is the row's state and the dispatcher's own
pickup reasons; this chip is for how the harness _left_ it.

### The board, and what a card says

The second view: one column per tracker state, drawn from `issueBoardStates`
([configuration](configuration.md#board-columns)) and falling back to the state facets' own order where that is
empty. `boardColumns` (`web/src/ticketBoard.ts`) owns the three cases — a configured order taken
exactly as written, a listed state with nothing in it still drawing its column, and a state the mirror
carries that the list omits reported under the board rather than dropped. The last is the one that
matters: those items are on no board at all, and unreported that is indistinguishable from a quiet
tracker.

The toggle is **disabled**, not hidden, where the tracker reports no native states — there are no
columns to draw, and a control that vanishes on some deployments is one nobody can ask about.

**A column is a `/api/tickets` request pinned to its own state**, with its own cursor and its own
`IntersectionObserver` rooted on its own scroll box. There is no board route and no new payload: the
list route already filters `state` as an exact match on `work_item_state`, which is a column's
definition. Bucketing one shared page client-side would make a column's contents depend on how far somebody scrolled a list that is not on screen. The board scrolls sideways
and each column scrolls inside itself, so a column running off the right edge hides nothing in the
others and one running long pushes nothing off the bottom. A column's header count is its own
response's `total` once the first page lands, and the whole-mirror facet before that, so both numbers
in "12 of 218" are about one set. Its foot distinguishes three emptinesses, because they are three
facts: nothing has ever been in this state, nothing under it is still in the open set (with the widen),
and nothing here matches these filters.

**The board takes the whole situation area; nothing else on the tab does.** The `1400px` cap is about
reading _across_ — a row's id and its date are two ends of one fact, and let out to the width of a
monitor the eye loses the line between them. That is true of the head, the filters and the table
alike. A board column is read _down_ and is its own list, so the cap buys it nothing and costs it
columns: on a wide monitor it would draw a sideways scroll with a page of empty margin beside it. The
board scrolls sideways, because a tracker with twenty states outruns any monitor, but the scroll
begins where the screen ends. The board runs past the filters (`ticketsFilters.tsx`), which reads as the board using the room
rather than as an edge that failed to line up.

**The cap is `.tickets > *` with `.tickets > .tb` as the one exception, and the difference from a cap
on the tab is the whole point.** On the tab it would bound whichever body was up _and_ the chrome above
it, so lifting it for the board would move the head, the filters and the view toggle _itself_ — the
control changing width under the pointer that pressed it, which reads as the page lurching rather than
as a view opening. Per child, every block keeps its width in both views and only the board differs. The
toggle does shift on the click, by the width of `Group` giving way to `Order` — that is the filters
differing in card view, three paragraphs down.

**A card's reason lane is always drawn, and it is the board's whole advantage over the table.** A
column of cards answers _why is nothing on this_ without a click on any of them. `cardReason` decides
which of five readings supplies it — an intake hold, then the outcome word, then the dispatcher's own
first sentence, then frozen, then unwatched — and it is pure for `cascadeNote`'s reason: the invariant
is about which reading wins, which no render can show. An **unwatched** item is never held, whatever a
stale verdict says, exactly as in the list. A blank lane would read as a card that failed to draw,
which is why the absence of any reading is itself a sentence.

**The watch dot is the control.** The list's word and press do not fit a card and the lane has
the space they would take, so the dot both reports the tag and writes it, carrying `cascadeNote`'s phrase
in its title — a click that writes eight tags says eight. It is refused in the three cases the list
refuses it, each with its reason in the title. It is a button and the drag handle is the card body, so
a drag beginning on the dot moves nothing.

**In card view the filters differ in three ways.** `Group` hides, because a flat board has no headings to
indent under, and the ordering takes its place — the list sorts from its column headers, which is where
a reader of a table looks, and a board has none. The State tier becomes **column visibility**: the same
chips and counts, `aria-pressed` meaning "drawn", the hidden ones in `Place.ticketColumns`. And
`state` stops meaning anything once every state is a column, so switching to cards **clears it and says
so** — the `widenedFor` band pointed the other way, with the way back restoring both the view and the
narrowing. A control silently ignored is worse than one that moved and told you.

### Dragging a card between columns

A drop writes the tracker's state through `POST /api/issues/:number/state`
([http-api](http-api.md#post-apiissuesnumberstate)) — the only place the cockpit writes one.

**Every column is a drop target, and every header says what dropping there costs.** Refusing the
columns the rules own would forbid the genuinely useful
move of parking something in review by hand, and a dead drop target is the hardest thing on a board to
explain. So the operator decides, and the board tells them first — the whole board at once, the moment
a card is lifted, rather than one column at a time as the pointer finds it.

`dropWarning` composes the sentence from independent clauses rather than picking a case, because a
column can be outside the pickup gate _and_ the one a rule writes _and_ hold nothing live, and any
enumeration would report whichever of the three the reader did not need. Three of its wordings are
counter-intuitive and each is checked against the rule rather than against the config key:

- **The in-progress state reads as a pickup state.** `effectivePickupStates` folds it in, so a warning
  built from the raw `issuePickupStates` would say the fleet stops on exactly the column work is _in_.
- **The review state names the condition on its ask and never promises a move.**
  `work-item-back-to-pickup` fires only on an explicit `more_work` verdict — never on a missing PR —
  and it asks the operator to move the item back rather than moving it: the harness never moves a
  work item backwards.
- **A column with nothing live claims nothing about closing.** Whether a state maps to closed is the
  tracker's workflow, which the harness has no reading of, so the clause states only what the State
  tier already states.

With no `issuePickupStates` at all there is no state gate and all three rules are switched out, so the
board says the drop changes the tracker and nothing else. Warning about a mechanism that is not running
would be worse than silence.

**The card moves on release and says it is still writing**, because the write is a round trip — a
provider call, both patches, a broadcast and a pulse before the route answers — and a card that sits
still that long reads as a drop that missed.

**A landed write re-reads every column, and the placement is released once they have.** Both halves are
load-bearing, and getting either wrong is a board that lies about where work is:

- Without the re-read the placement is the _only_ thing holding a card in its new column, and a
  placement is one slot. A second drop replaces it, the first card falls back to its column's
  never-refreshed page — where it started — and one drag appears to move two cards. The mirror is
  already patched by the route, so re-reading is what makes the move real rather than drawn.
- Without the release the placement outlives its usefulness and starts overriding the filters: it
  would draw a card in a column the operator had just filtered it out of. So it is retired on a condition rather
  than a delay — when every drawn column has completed a read — because any timeout long enough to
  cover a provider write plus a pulse is long enough to see.

**A drag is disarmed when it ends, however it ends.** A drag released outside every column fires
`dragend` and no `drop`, so without handling it the board stays armed: the headers go on speaking, and
the next stray drop writes the state of a card nobody is holding — an unintended write, not a cosmetic
one.

A refusal puts the card back **and quotes the provider on it**. A snap-back with no sentence attached
reads as the board being broken rather than as the tracker refusing a transition, which is why the drop
handles its own rejection instead of routing the click through `AsyncButton` — that component folds a
refusal into a tooltip, which is right for a button and wrong for a card that has just moved.

**Where the provider cannot write states at all, nothing is draggable and the board says so once**,
above the columns, off the `canSetWorkItemState` flag the snapshot ships. Letting each drop fail
separately would teach the same thing five times and explain it none.

### The type is tinted by family, never by name

A work-item type is a plain fact, so a ticket's row and card say it in dim words. The goal page's header
draws it as a tag tinted by **family** — bug, story, debt, container, task — by `issueTypeTone`
(`web/src/issueGroups.ts`).

The families are the stock vocabulary [`src/issueRelations.ts`](../../src/issueRelations.ts) states
its own defaults in, and **a type outside them draws untinted** rather than being sorted into the
nearest one. That fall-through is the invariant: the vocabulary belongs to the tracker, a process
template can name its types anything, and a colour that guessed would be a claim about an item's kind
made by the surface that is only supposed to be reporting it. It is a tone and never a verdict — the
container hue tracks the default names, not the operator's `issueContainerTypes`, so a customised
container name is uncoloured here while the dispatcher's gate still knows exactly what it is.

### The state is coloured by the operator, never by the harness

A row's state tag (`StateTag`) is the tracker's own word (`workItemState`) where there is one, and it draws in
whatever colour the operator gave that word — `issueStateColours`
([configuration](configuration.md#item-selection-labels-priority-states)), shipped on `CockpitConfig` and read
through `stateColour` (`web/src/stateColour.ts`). The goal page's header chip reads the same map, and a
**board column** is headed by the same tag, so a state is one colour wherever it is drawn. The colour is
given to the tag as `--tone`, so its ground and its lettering follow the theme.

This is the opposite arrangement from the type above, and for the same reason. A type has
_families_ the harness genuinely knows, so it can tint one and fall through on the rest. A state has
none: `New`, `Doing`, `Worthyable`, `Closed` is one board's vocabulary, the next board renames all four,
and the cockpit has no reading of which of them matter — only the operator does. So there is no built-in
scheme to fall through from, and the fall-through is _grey_: an uncoloured state draws exactly as it did
before the setting existed. Which is the failure the setting answers — a dozen state words rendered as
one grey is a column you read by squinting.

The lookup folds punctuation and case, so a map written against `In Review` keeps working when the
tracker reports `in-review`. A malformed colour resolves to no colour rather than reaching the `style`
attribute: the config route refuses one on the way in, but the map also arrives from a hand-edited
file. **Frozen keeps its dashed border** whatever colour its state carries — closed in the tracker is a
fact about the item, not a shade of the state it stopped in.

### Intake is raised in Needs you, and marked in the list

An `unclear` appraisal is the one intake reading that **stops dispatch** ([issue-pickup](issue-pickup.md)), and it
is raised where every other ask waiting on a person is raised: [the ask queue](#the-ask-queue),
as an `intake` row. What is left here is the reading — a **lamp** on the held row, so a page of tickets
still says which of them nothing is moving on.

Among a page of rows a hold reads as a detail rather than as the thing stopping the work, and this
tab is where an operator grooms the backlog while Needs you is where they find out what is waiting on
them: raised only here, a held goal would be invisible to anybody who did not open this tab.

An **unwatched** item is never intake, whatever a stale verdict says: "leave this alone" is the
operator's own instruction and outranks a reading about a goal nobody is going to work. The `intake`
row's derivation asks the same question of the same tag, so the lamp here and the row there cannot disagree.

### Unrecorded work

What the harness did that nothing in the tracker accounts for, with `File a work item` and `Ignore`
beside each row — since nobody outside can ever mark done what nothing records. `UnrecordedWork`, drawn
as a call-out above the list.

**It is here because it is triage.** Filing or ignoring is a verdict cast on a row, which is what this
whole tab is for. It is the tab's only call-out.

It reads `/api/work` on mount, **fetched on open and never polled** — the same route and the same
reasoning as [the record panel](#the-record-panel), and the rows change on a pulse at most. Both
surfaces reading one route is also what keeps them from disagreeing about what is outstanding.

It draws **nothing at all** when there is nothing outstanding. That is the opposite of the
rule Home's cards obey, and deliberately: those are gauges an operator glances at the same spot
for, where a card that vanishes when quiet is indistinguishable from one that broke — this is a call-out
above somebody else's list, and a permanent "nothing to record" heading over the tickets table is a row
of chrome saying so on every visit. Ignored rows stay behind a disclosure at the tail, since an ignore
that could only be set would make an accidental click permanent.

That list is only worth a reader's attention while it is **short and true**: a job requeued after a
crash, or queued for a claim, names the tracker item it stands in for and is adopted by it through
the fold's [third adoption arm](http-api.md#get-apiwork), so it never appears here as a row reading
`Requeued: Plan issue #35699` with a filing button beside it. A list of things that are owed is read
exactly as long as everything on it is owed. → [http-api](http-api.md#get-apiwork)

### One control, and no more

The tab changes the world through **the watch switch, and nothing else**: the intake override is on
its ask in Needs you, and a row is otherwise a reading, the lamp included.

- It writes through a call that already existed — `POST /api/issues/:number/watch` — so the merged
  surface introduces no new way to change the world.
- The switch is **two-valued**, in both directions: Watch adds the tag, Unwatch takes it off, and
  there is no third state to draw or to land in.
- **A container cascades, and the heading says so before the click** — `cascadeNote` states the
  number it will reach, because a click that writes eight tags must say eight. A container is still
  never dispatched at; the rows under it are the work.
- It is **inert on a frozen row** (nothing in the tracker left to tag), on a row the world no longer
  holds, and on a deployment with the gate off (`labelPrefix: ''`) — each with a title saying which.
  A button that writes nothing is worse than one that says why.
- **It draws the world's reading of the tag, never the row's.** `watchReading`
  (`web/src/issueGroups.ts`) answers from `Issue.labels` wherever the world holds the item, and falls
  back to `TicketRow.watch` only for the rows it no longer does — which are exactly the rows the
  previous point refuses a click on, so the fallback decides how a dead row reads and never what a
  click does.

  The two disagree, and which is believed is load-bearing. The world is the live one: the route folds
  a confirmed write onto the baseline and the click refetches `/api/state`, so it moves under the
  reader's hand. `TicketRow.watch` comes off the mirror, and this tab **does not refetch its page on a
  click** — it fetches per filter change, not per action ([http-api](http-api.md#get-apitickets)). Reading
  the row first would leave Unwatch lit and Watch disabled on an item nobody was watching, however
  many times it was clicked. The server's half is that the route patches the
  mirror too ([store](store.md#folding-a-watch-click-onto-the-mirror)), so a reload agrees with
  the click; this half is what makes the click land without one.

### Features are headings, not rows

Under `group=feature` — the default — rows are arranged under the feature they hang off by
`featureBlocks` (`web/src/issueGroups.ts`), and the heading carries the feature's own controls.
**A container is a heading and never a row**: nothing is ever dispatched at one, so listing it among
the items being triaged asks an operator to remember which is which on every read.

The arrangement reads the **mirror's own parent columns**, not the world's relations, and that is what
lets a frozen row keep its heading: its feature is the one it was last seen under, where a
world-shaped grouping would drop every closed item into one nameless pile. The three values of
`parent` stay apart all the way to the screen — a feature, a resolved `null` (an orphan, which gets a
heading saying so), and an **unresolved** absence, which draws flush with no heading at all. Filing
the third under "no feature" would accuse a GitHub issue of missing something its tracker never had.

`group=flat` draws one list with the feature as a **column** instead, which is also what a tracker
with no hierarchy gets. The column is absent under grouping rather than repeated: the heading already
says which feature a row is under, and a third copy is the noise that made the old flat world panel
unreadable.

**Every feature is open until the operator folds one.** The tab's job is to show what is waiting, and a
surface that hides it behind a click reports an empty board. A fold is `Place.collapsed`
(`?collapsed=3,12`) rather than a `useState`: stepping back into the tab has to restore the same folds,
and a shared link has to show what the sender was looking at. Collapsed rather than expanded is what is
carried, so the default is the empty list and a bare URL; the list is deduplicated and sorted, so one
set of folds has one spelling and cannot push a history entry that goes nowhere.

### "Why is nothing on this?"

A row that is watched and has no agent and no PR carries a marker that opens the dispatcher's own
account of what it would do next cycle — `isIssuePickupEligible`'s `reasons[]` and the funnel's route,
**quoted verbatim**. The lens derives nothing: a surface that reasoned about pickup would be a second
dispatcher, and the two would drift the first time a gate changed.

It **expands** rather than living only in a `title`, because a tooltip nobody can select text out of is
where a stack trace goes to die. A frozen row has no reasons at all — eligibility is a reading of the
live world.

### Ordering, and the two things the mirror does not know

The default ordering is the **tracker id descending**, which is arrival order: an id is
auto-incremental, so there is no date to parse and no timezone to get wrong. The others are **cost**
and **last change**, and all of them live on the **column headers alone** — two controls for one job is
two places to leave disagreeing, so the filter row carries the axes and a _loaded of total_ reading
instead. An infinite list with no total says nothing about whether a reader is near the end.

Neither the watch bucket nor the cost is a column on the mirror, and that is deliberate: the bucket is
a function of the operator's label prefix, and cost is `buildSpendGoals`' answer, which moves every
pulse. Either as a stored column would be a stale copy of a verdict that changes, drifting invisibly.
So the mirror hands back its rows and one pure function (`src/tickets/ticketList.ts`) does the
filtering, ordering and paging. A ticket the fleet never ran on draws an em dash rather than `$0.00` —
never worked and worked for free are different facts.

### The feature colour

Each feature draws in a hue from a **fixed twelve-slot ladder**, assigned least-used-first the first
time it is seen and then persisted (`feature_colors`, [store](store.md)). Persisted because the
whole value is that the same feature is the same colour tomorrow; a _ladder_ rather than a random hue
per feature because a random one has two failure modes nothing catches — one that disappears against
the panel, and two features that land close enough to read as one. Past twelve the ladder repeats,
which is honest: a legend with forty colours is not a legend anyone reads.

The wire carries the **slot, not a colour**: the palette belongs to the stylesheet, and a hex on the
wire is one no theme could reach. The number and the name ride on every chip and heading too, so the
column works for a colour-blind reader and in a screenshot pasted into a ticket. The legend doubles as
the feature filter and is a `Place` field.

### The floor, and the foot of the list

The list is scrolled rather than paged, forty rows at a time, observed by an `IntersectionObserver`
rooted on `.cn-sit` — the element that actually scrolls, since against the viewport it would never
intersect and the list would simply stop. The cursor is a **keyset** rather than an offset, so a sweep
landing mid-scroll cannot make a row appear twice or not at all.

The **foot is a real state, not an absence**: a list that just stops reads as one that failed to load.
Reaching it names the floor — _"start of history — 14 Jul 2026, a month before the first scan"_ —
because the floor is a cap and this codebase ships no silent ones. While the first sweep is still
filling, the foot says so, since an empty list mid-backfill and an empty tracker are the same picture
and different facts. → [store](store.md#the-ticket-mirror)

### What it is still not

No un-dismiss, no re-open, no verdict toggle. The two controls above are the whole of what this
surface writes, and everything else on a row is a reading. The scroll offset is deliberately **not** on
`Place` either, unlike every filter: a URL that restored an offset into a list that has since grown
lands somewhere else entirely, so Back returns to the filter and the list re-reads its first page.

## The top bar and the panels

The bar's tabs are [feed](feed.md#navigation)'s list, and how the bar fits one line is
[look](look.md#the-top-bar).

The strip carries, left to right, the ident (with [the listen mark](#the-listen-mark) under its wordmark), the
nav, the fleet gauge, the [search box](search.md#the-box)'s button, the [Usage](#the-usage-chip) gauge, a **little
town** that opens [Robot Town](robot-town.md#the-page) where there is a town and never carries a count, a **paw** that
opens the [Pets page](pets.md#the-pets-page) where pets are on (off by default), and a **menu** holding the ways-in that are not
gauges (`menuEntries`, `web/src/console/topBarReadings.ts`): **Orchestrator**, **Faults**,
[**Build**](#the-build-gauge), [**Env**](#the-environments-gauge), **Tenant**
([remote-validation](remote-validation.md#where-an-operator-sees-it)) and **Config**. Each is one
subject stated once. None reaches `api.js`: every one is a method on `CockpitActions`, and the fleet cap
is the shared `FleetControl`, which is already on that seam.

**The strip holds the pages work happens on and the one number that moves on its own; everything else
is in the menu.** The bar once also carried the tracker's two ways off it (`Issue!`, `Question?`), an
**Env** chip, the listen pill, and **Local** and **tenant** gauges beside Usage — so many things at the
top that none of them read as the one to look at. Usage stays because it is glanced at on every pulse.
Local is a tab ([local-queue](local-queue.md#in-the-cockpit)), and the tab is also the way to what is
running locally. Folded into the menu, each reading keeps its count and its sentence; what the fold could
have cost — noticing a fault or a waiting upgrade without opening anything — is bought back by the
**dot on the button**, which appears whenever a row inside has a tint. The Launch, Record and Roadmap
panels are in neither: each opens from its address (`?panel=launch`, `?panel=record`, `?panel=roadmap`).

**The fleet gauge holds the pulse countdown, beside the pause control** (`.cn-cap`, `.cn-countdown`).
The two are one subject: Pause is the control that stops the next dispatch decision from happening, and
the countdown is the clock running down to it — so as two chips separated along the bar they would only
mean anything together, and a reader asking _is anything about to happen_ would read both to learn either.
Inside one reading they are one gauge, left to right: what the fleet is allowed to do, and when it next
gets to.

**Beside it, and not under it.** Stacking the countdown below the pause button reads worse whatever the
pixels say: the strip is a single row of chips at one height, and a two-row gauge in
it is a gauge that has grown a row. Inline it costs the bar nothing and stays on the baseline the
readings share. It is selected as `.cn-cap .cn-countdown`, and states its own font: at the bar's inherited 13px/1.45
the line is taller than the row it sits in, which grows the whole bar with nothing red to say so.

**The countdown carries no label.** A word such as "Scan" names the mechanism rather than the question —
`14s`, `paused` and `held` each say what they are, in the one spot on the bar where the only thing that
could be counting down is the next scan, and the word would cost a third of the chip. The sentence is
the `title`, which is where the two states that are _not_ a
countdown explain themselves. Its `line-height` is stated with its size rather than left to the shorthand
because the reset has a button inherit its font, which would otherwise hand it the bar's 1.45.

### The ident

**The ident opens the bar on the left** — the robot logo and the `LubbDubb` wordmark, then a `.cn-sep`
before the nav.

The logo is `Logo` (`web/src/components/Logo.tsx`), drawn inline rather than loaded as an image so that
every colour is a token: the head and antenna stalk are `--cn-fg`, the eyes `--cn-panel`, and the bolts,
antenna tip and heartbeat `--cn-red`. It therefore follows every preset — a dark head on Light, a light
one on Dark — with no colour of its own. The wordmark is `Lubb` in the ink and `Dubb` in `--cn-red`, at
16px and weight 800.

### The listen mark

**Whether a Claude chat is listening is a line under the wordmark** (`ListenMark`,
`web/src/console/listenControls.tsx`): a dot and two words, green _Claude listening_, blue _Claude
working_, grey _Claude off_ — the dot beating while a chat is there. What it is working on is not said:
the heading on Needs you says that. _Claude off_ is a button opening the box that starts the listen loop
([needs-you](needs-you.md#the-listen-mark)). The logo glows with it — steady green while a chat
listens, blue and breathing while it works, no glow while none does (steady under reduced motion) — so
the state reads from across the room as well as up close. A bare dot on the logo's corner was tried
first and was too easy to miss.

**The logo is the link lamp.** While the socket is up the heartbeat runs along the mouth and the antenna
blinks; when it drops, the mouth is a flat line and nothing moves. The name's `title` says which state
it is in. Under
`prefers-reduced-motion` the live logo is drawn still, with the heartbeat intact, so the two states stay
apart by shape rather than motion.

**The bar's own motion is opacity and transform only** (the glow, the heartbeat, the dot's ring), as everywhere
([Motion](#motion)), and it matters most here: the bar is on every page.

The browser tab icon is `web/public/favicon.svg` — the same robot, static, with its own
`prefers-color-scheme` rule because a favicon is outside the page and no token reaches it. The source
artwork for elsewhere (the README) is in `docs/brand/`.

### The bar's menu

One button (`BarMenu`, `TopBar.tsx`; `.cn-menu-wrap`, `.cn-menu`, `.cn-menu-row`) and the ways-in
behind it, in reading order: Orchestrator, Faults, Build, Env, Tenant, Config — Env only where an
environment declares a health check, Tenant only where one declares a tenant command. Every row is a
glyph, a word and — where it has one — a value, drawn at the right-hand edge so rows of different word
lengths still read as one column of numbers.

**Env is only in here.** The row is both questions at once: its tint says _is something broken_, and
lights the menu's dot, and opening it says _what did every environment say_. → [the Environments gauge](#the-environments-gauge)

**Every row names itself in words, and that is the difference between here and a rack.** A glyph in a
fixed slot on a row somebody is already reading can go wordless — the agent mark is the icon
set's one exception — but a row in a list an operator
has just opened cannot, because nothing around it says what it is. The glyphs come from the shared set
(`Icon`, `web/src/components/icons.tsx`) rather than being drawn inline here: the console has one icon
set, and a second one for six rows would be a second colour system for six glyphs.

**A row's tint is on its value and its glyph, never on the row.** Faults above zero is red, a Build at
`behind` or `ready` is amber, Env wears the tone `environmentsReading` gives it. A filled red or amber
box among six list rows reads as a banner rather than as a reading, which is the opposite of what a
tone is for.

**A row can also be _pending_, which is a fact and not a quantity** (`MenuEntry.pending`) — an unsaved
theme edit on Config, and so far only that. It draws a dot beside the word rather than a value, and it
lights the menu's own button along with the tones: a mark visible only once the menu is open would be
invisible exactly when it matters. → [the theme](#the-theme)

**A zero mutes a row; it never removes one.** The strip's own rule, carried into the fold — a row that
vanished on the days it had nothing to say would be one an operator had to hunt for.

**It closes on Escape and on focus leaving the group** — the pair a keyboard and a pointer each need.
Not a document-level listener: that is a third thing to unsubscribe on a component the shell mounts and
unmounts with the connection.

**`menuEntries` is exported for `test/console.test.ts`**, as `usageReading` and `environmentsReading`
are, and for a reason the fold shares with neither: the rows are behind a button, so a rendered bar says
nothing about whether the list that fills them is right. So assertions about Faults, Env and
Tenant read the fold, not the bar's markup.

**Orchestrator and Config are in here rather than in the nav, and it is one rule keeping both out**: the
nav is the surfaces work happens **on**. The orchestrator's page is the record of what it decided, read
when something needs explaining rather than worked from, and configuration is the thing you set up
once.

**What is on the bar is what a glance can settle** — counts of things waiting on a person, and the
state of this build. Spend and what the fleet landed are readings an operator goes to, on
[Insights](insights.md).

Two rules hold them:

- **A reading that opens something carries a chevron; a reading that acts does not.** The countdown
  presses to run a pulse rather than opening a panel, so it carries no chevron — a reading that opens
  something and a reading that does something are different promises, and the chevron is the only thing
  that says which. It stays pressable while paused or held: that is precisely when an operator wants to
  confirm nothing moves.
- **A zero count mutes a reading; it never removes it.** The gauge staying put is what lets an operator
  glance at the same spot every time rather than hunting for a control that reflows when its number
  happens to hit zero.

**Which panel is in front is one value**, `ConsolePanel`, not a boolean each: a boolean per panel
admits far more states than there are, and two panels in front at once is not something this layout can
draw. The **ask** panel rides in that same value as `{ ask: <row id> }` rather than beside it, for that
reason exactly: a second field would let an ask and the fault log both be in front, which is the state
the type exists to rule out. A panel is **a page**, not an overlay (`panelPage`,
`web/src/console/ConsoleRootPanels.tsx`): drawn in the console's place under a crumb back to where it
was opened, which is its way out. `test/console.test.ts` pins that it draws no backdrop and names
itself.

### The Usage chip

What the Claude account has left, and the only surface on the bar that draws the account usage the
wire carries ([observability](observability.md#usage-accounting)). It leads the readings because it is the one gauge here
that can stop everything: an allowance that runs out parks the whole fleet
([runtime](runtime.md#the-account-usage-windows)), and learning that from a parked agent's row is
learning it afterwards. Beside the fleet cap it reads as the second half of one sentence — what the
fleet is allowed to run, and what the account has left to run it on.

**Both windows are on the chip, because either one parks the fleet.** `62%⁵ʰ / 30%⁷ᵈ`. A chip
carrying the five-hour alone reads fine on the morning a weekly allowance runs out, which is the failure
a gauge exists to prevent — and the two are not a proxy for each other: a fleet with a whole five-hour
window and no weekly left has plenty of room today and none by Thursday.

**It carries no label of its own.** A percentage on this bar is the account, and nothing else here is
one, so `Usage` would be width spent restating what the figures already say. The name is the head of
the `title`.

**Each window keeps a two-character tag, as a superscript.** Position alone is not enough: the pair is always five-hour then weekly, but an operator glancing at _one_ number cannot tell
which of the two they landed on, and "which window is that" is the whole question the chip answers. The
tag is the smallest thing that settles it — 8.5px, faint, and set on the ascender the `%` leaves empty,
so it costs the strip no width and does not move the figures off the baseline the readings share
(`.cn-usage-win em`). Between the two is a faint `/` (`.cn-usage-sep`), which separates and does not
measure.

**Usage is the strip's one gauge of the operator's own situation**, in a pill (`.cn-pill`). It once
shared that pill with **Local** and a **tenant** half; both left the strip ([the top bar](#the-top-bar-and-the-panels)).

**Five-hour left, weekly right, always — the weight says which one bites.** Ordering the pair by which
is worse is the one thing this chip must not do: the bar is the row an
operator glances at without reading, and a gauge whose big number changes slot as the account moves is
one they have to read. So the position is fixed and the emphasis moves instead. The window nearer its
limit is lettered at `--cn-fg` and is the one the tone reads; the other sits at `--cn-fg-dim`. Without
that mark the chip is two numbers and a shrug — comparing them is precisely the work it exists to have
already done. Figures are `tabular-nums` in fixed slots, so the chip is the same width at 9% as at 93%
and the readings beside it never shuffle when an agent reports.

**A window nothing reported draws an em dash, not `0%`.** Each is independently nullable on the wire,
and a zero would claim a fresh allowance nobody measured. An unreported window can never be the one
nearer its limit either, whatever the other reads.

**Where neither was reported, the five-hour cost stands in.** `usage.rateLimits` is null on API-key
auth, on an older CLI and on a fleet that has not taken a turn; `usage.windows` is self-computed and
always there. There is no pair to draw then, so the chip shows money rather than going blank — a hole in
the bar on the deployments least able to spare one. It is never both: two subjects in one chip.

**A stale reading is drawn stale, in the weight and not as a figure.** The limits are turn-bound —
they arrive only when an agent takes a turn, and an operator's own Claude Code spends from the same
allowance — so an idle fleet's figures age while the real windows keep moving underneath them. Past ten
minutes both percentages go faint (`.cn-usage-old`) rather than hiding numbers that are still the best
answer anyone has. The age is not printed beside them: `11m ago` next to `62% / 30%` is three numbers on a chip that has two measurements, and the one an
operator does not want is the one that changes every minute. The age is the `title`'s. No probe could
ask the account directly, so rendering the staleness is the whole of handling it.

**Two tints and a mute, tinting only what wants acting on.** Amber from three quarters spent, red from
nine tenths, the mute below a quarter — all read off the binding window, so a weekly at 91% is red while
the five-hour is empty. The resting state is the plain reading its neighbours wear. Both tints go
through the token layer (`--cn-amber-*`, `--cn-red-*`), so a theme switch takes them with it.

**The slots are `i`/`em`/`b` and not `span`, which is load-bearing.** `.cn-read span` is a _descendant_
rule, so a wrapping `<span>` is lettered as a chip label — uppercase, faint, 11px — and that face is a
reading's own name, which is not what a window tag is.

**It is the one reading here whose way-in is a whole page**: it opens [Insights](insights.md), for
what spent it ([observability](observability.md#usage-accounting)).

The title is the same either way, with one clause added. The click is an **addition** to the reading:
an operator who glances at the figures and moves on loses nothing, and a gauge that can park the whole
fleet can be asked what spent it.

### The Build gauge

The one reading in [the bar's menu](#the-bars-menu) that is about the process rather than the work:
where the harness's own build stands against its upstream ([self-update](self-update.md)). It follows the mute
rule above rather
than being an exception to it — `current`, muted, in a fixed place, is the state it is in almost all
of the time, and that is the point. A notification that appears only when there is news is one an
operator has to notice; a gauge in a fixed spot is one they can glance at.

It goes amber only at `behind` and `ready`, the two states where something is waiting on a decision.
It is deliberately **not** drawn as the crash-recovery banner. That treatment is a stop sign, and it
is loud because the harness is running no cycles at all while it is up; an available update stops
nothing, so borrowing it would say something untrue — and after the second time, be scrolled past.

### The Environments gauge

The only reading on the bar about the world the work ships into rather than about the fleet or this
build: whether any environment's health check says something out there is broken
([environments](environments.md#is-the-environment-well)). It is the menu's **Env** row.

**The row is quiet while every environment is well, and tinted while one is not**, which lights the
menu's dot. `unknown` counts as not-well and tints: it is not a claim that anything is right, and folding
it into the healthy silence is the one way this reading could hide an outage.

**The value is a count and a word, never a bare number**: `1 red`, `2 not well`, `1 no answer`,
`4 well`. `Env 1` would leave an operator hunting for which of three quite different things it meant,
which is the only thing they wanted to know. The count is of the environments sharing
the _worst_ word rather than of every environment that is not well, so `2 red` and `1 orange` never add
up into one figure describing neither.

The fold is `environmentsReading` in `topBarReadings.ts`, exported for `test/console.test.ts` exactly as
`usageReading` is, because it is the whole of the row's judgement. Its ranking is the card's tones read
as an ordering: an **untiered `unhealthy` ranks with a red**, since an unstated severity is not a reason
to rank an outage below one that stated it, and `unknown` sits below both — it is not a claim that
anything is wrong — and above `healthy`, since it is not a claim that anything is right. Red and an
untiered unhealthy take `.cn-env-ill`; an orange and an `unknown` take `.cn-env-watch`, told apart by
the word beside them rather than by a third colour claiming an answer the check did not give.

**Absent, not zeroed, where no environment declares a check**: a reading of `0 well` on a deployment that configured none announces a feature as broken. There
is then no row, and `test/console.test.ts` asserts the row on the fold in its three arms: no check
declared, every check well, and an outage.

**It opens the Environments panel** (`EnvironmentsPanel`, `web/src/console/EnvironmentsPanel.tsx`) —
one row per environment, the word it is in, how long it has been that word, when it was last read, and
the check's own sentences behind the row's marker, drawn verbatim. One panel for the two ways in,
because two surfaces drawing one check's sentences are two places for them to disagree.

**A grouped environment's row is named `prod · liveEu`, and the panel rolls nothing up.** Health is
the one reading a [group](environments.md#groups) does not fold: its members can be well and
unwell at the same moment, so there is no AND to take, and a band drawn as one row would have to pick
one of their words. The band is said on the row so an operator can see which place an outage is in.

The panels open from the bar, and the ask panel opens from an ask row ([the ask queue](#the-ask-queue)):

- **Faults** — the recorded failures, forty rows, the surface you went looking for rather than a crop
  for a column. It offers a **two-step clear**, drawn **above** the rows and **at zero rows as well**:
  nothing in the harness reads the fault log back, so a clear costs nothing anything decides on, but it
  costs the only copy and for every cockpit rather than this one. One misclick between "leave" and
  "delete the only copy" is too few, and the only route to it must not depend on there being rows.
  Amber, never red — the log blocks nothing. Beside it, while there are rows, **Report to LubbDubb…**
  opens `FaultReportModal`: each group of the log, scrubbed, with **Open as a GitHub issue** (LubbDubb's
  own new-issue form, prefilled, so the operator reads it once more before it is filed) and **Copy to
  send to the owner**. What may leave the machine is decided on the server, never here
  ([observability](observability.md#reporting-a-fault-to-lubbdubb)).
- **Launch** — opened from its address (`?panel=launch`) — the shared `LaunchPanel` and
  `SchedulePanel` together, since a recurrence is the same
  act with a `when` attached: a firing writes the identical job the composer writes, into the identical
  queue drawn below both. There is no event injector: a real run against a fake provider is still a real
  run, and a panel that lies to the harness there is a way to lie to yourself about what it is
  reacting to.

- **Build** — what is waiting for the running build and how to take it, `BuildPanel`. It puts the two
  facts that decide which control to press next to each other: what changed upstream, and what the
  fleet is doing right now. **Draining is drawn first** and interrupting second — applying with agents
  live is not lossy, since they are restored on the way back up, but it is still a thing done to work
  in flight, so it sits behind the recommended path and says what it will do. A deployment started
  without a supervisor gets the commands instead of the buttons, and a line saying what to run to get
  the button; the commit list says when it has been capped, since a truncated history with no note
  reads as the whole of it. It is a card for where the build stands and a card for the commits waiting,
  and **Pull** is the filled button only where the build cannot be taken from here.

- **Record** — the durable work graph, `RecordPanel`. It is the one surface here that carries no count and no
  verdict: an archive, consulted when a question sends you to it. → [the record panel](#the-record-panel)

**Every one of these is cards of rows.** A panel's page is a stack of `Card`s, each under a `CardHead`,
and what is in a card is a row: the thing's name, its facts in small grey under it, and its actions at the
right edge. On a phone the actions drop under the words rather than squeezing them. A refusal or a result
is one tinted line, `Notice` (`web/src/components/notice.tsx`), drawn the same here and on the config page.

### Launching work

`LaunchPanel` stamps an operator job: prompt, optional title, code or desk, optional branch, and the
queue including cancel. It also takes **images** — a screenshot of the panel to change, the
broken screen — by **paste** into the prompt, by **drop** anywhere on the composer, and by an **Attach
image** button over a hidden file input. Each attachment shows as a thumbnail with the operator's
filename and a × that removes it before launch.

- **The thumbnail is the same base64 the request carries**, scaled by CSS. Nothing here resizes,
  re-encodes or generates a thumbnail: the stored bytes are the operator's bytes.
- **The composer states no bounds.** How many, how big and which formats are the server's rules
  (`src/jobs/attachments.ts`), and a second copy here is how the two come to disagree — so the panel
  refuses only what is not an image at all (a category, not a number) and otherwise reports the
  server's refusal verbatim, keeping the prompt and its attachments for a retry.
- **The browser's mime is not sent.** It drives the local preview only; the server decides the type
  from the bytes, so a field it ignores would read as one it honours.

`AttachmentStrip` draws what was attached to a queued brief (`job:<id>`). The URL comes from
`attachmentUrls`, never string-built, because it carries a short-lived capability that the cockpit's
bearer token structurally cannot substitute for — an `<img>` load sends no `Authorization` header
([http-api](http-api.md#get-attachmentsid)). Clicking opens the image at its own size in a new tab,
`rel="noreferrer"` so the capability does not ride out in a referrer.

`SchedulePanel` puts a brief on a clock: a cron expression, a prompt, code/desk, and every
recurrence with its next run, its last run, and pause / run now / delete.

- **The expression is typed, and four common ones are buttons.** Reading `0 9 * * 1-5` and writing it
  are different asks, and only one of them is the operator's actual intention.
- **A refused expression is shown in the server's own words.** The cron parser names the field and
  what that field accepts, and a second wording in the browser would be a worse one written further
  from the syntax. The form is kept for a retry — a rejected expression is usually one character away
  from a good one.
- **A paused recurrence is dimmed, not hidden or moved.** It is a standing intention the operator
  wrote, and this panel is the only surface anywhere that says it exists.
- **Two times, in two registers.** `relTime` clamps a future instant to "0s ago", so the next run is
  rendered by the panel's own `untilTime` ("in 3h") beside the last run's "ran 2d ago".
  → [jobs-and-tickets](jobs-and-tickets.md#schedules)

### Nothing at all when the link drops

Every reading in the console is one the harness confirms, and a stale one is drawn in exactly the
chrome of a live one — so a chip in the corner would ask an operator to remember to check it before
believing anything else. A dropped socket therefore **empties the console**: the bar is the ident plus
a single `Link · offline` reading, and the nav, the situation area, the recovery banner and the panels
are not rendered at all — one `Off the air` card in their place, saying that the harness is unaffected
and that the console returns by itself. `test/console.test.ts` asserts that no gauge and no situation
area survive the drop.

**The ident survives it.** `Ident` is one component drawn by both arms of `TopBar` — the logo
flat-lining, and the listen line gone, are the only differences. Both arms are asserted, since the
offline one is the return a change to the bar forgets.

## The Bot PRs tab

Tab `bots`, `web/src/components/BotPrsPage.tsx`, drawn only while `CockpitConfig.botPrs` is true. It
is not in the nav; `?tab=bots` reaches it. A dependency bot's pull requests grouped by the size of the jump, with
who has taken each on and **Add me** to take one. Its links go out to the provider rather than through
`<Ref>`, because a bot pull request is in no world snapshot. Owned by [bot-prs](bot-prs.md#the-tab).

## The Errors tab

Tab `errors`, `web/src/components/AppErrorsPage.tsx`, drawn only while `CockpitConfig.appErrors` is
true. It is not in the nav; `?tab=errors` reaches it. One tab per environment band, the deploy window and last read — with
**Open query** and a folded **Found by this query** where the script printed them — over
a table of the error groups that moved, with `steady` and `gone` folded away behind a toggle that is a
`Place` field. Each row draws the goal it is probably the work of and what the tracker holds for its
key, with the tracker presses (File bug, Investigate, Reopen, Retry search) beside the ticket. Under the
link, kept apart from it, is what the triage agent said — _Agent: probably_ a goal, pre-existing or
unclear, with its confidence and reason, whether it read the stack and whether it ran the detail
query — and the **Triage** press. Its goal
and ticket references go through `<Ref>`, never inside a button. The tab, every goal's
[problem strip](#something-wrong-on-the-goal) and Needs you read one shared poll (`useAppErrors`,
over `usePolled` in `web/src/hooks.ts`), so a goal page does not add a request per mount. Owned by
[app-errors](app-errors.md#in-the-cockpit).

## The feature board

`web/src/components/FeatureBoard.tsx`, off `/api/features`, derived by `src/features/featureBoard.ts`.
**Drawn wherever the tracker has a hierarchy, flag or no flag** — see [the two gates](#the-two-gates) below.

A fleet worked at the story level answers _is #583 done_ and never _how is the Environments work
going_, and the second question is the one anybody outside the fleet actually asks. The board is that
question: one card per container the mirror's items hang off, with the work beneath it folded.

It is a **lens**, on the terms the work graph, `buildStacks` and `prAttentionStatus` are held to
([dispatch](dispatch.md)): nothing under `src/dispatcher/` reads it, it decides nothing, and every
reading on it is a quotation — the outcome word is `ticketOutcomes`', the money is `buildSpendGoals`',
the watch bucket is [`src/watchLabels.ts`](../../src/watchLabels.ts)', which items are containers is
`isContainerType`'s, and the environment fold is `rollUpReach`'s. It is fetched on open and never
polled, for the tickets tab's reason: it reads the whole mirror, and the snapshot comes round every
couple of seconds.

**The board merges the route's own `refUrls` over the shell's** (`RefLinksExtended`), the Tickets
tab's arrangement and for the sharpest version of their reason: the shell's map is assembled
from the world, and this board's whole subject is the tracker's hierarchy — Features, settled stories
and orphans the fleet never watched are exactly the rows the snapshot does not carry. Unmerged, the
route resolves an address for every row ([http-api](http-api.md#get-apifeatures)) and the card draws its
number as **plain text** anyway: the surface that most needs a way onto the tracker is the one with
none. `test/refLinks.test.ts` pins the merge.

### The two gates

There are two gates, and they hold **different things**: the tab, and the agent that writes on it.

**The tab needs only a provider that can place a work item** — `featureBoardOn(connector)` in
`src/features/featureBoard.ts`. That is not a permission check and not a guess at the provider's name:
`canPlaceWorkItem` is asked of the connector exactly as `canCloseIssue` and `canSetWorkItemState` are,
and it is the right predicate rather than a near one — placing a work item _is_ setting its parent, so
a provider that can do it is exactly a provider with the container hierarchy this board rolls up.
GitHub answers false by design ([integrations](integrations.md)). Without it the board would be a page where
every item is its own orphan and the whole board is one grey card, so on a flat tracker the tab is
**absent**, not empty.

It does not need the operator's `featureBoard` flag. Everything on the board except the summary is a
quotation of what the deployment already records — the mirror's hierarchy (the sweep reads parents
whether or not anybody asked for the tab), `ticketOutcomes`, the verdicts, the spend, the landings,
the reach, the open asks. None of it costs an agent, and a flag would leave a Feature's worth of it
unread on every Azure deployment that never set a flag it had no reason to know about.

**The flag gates the summariser, and only that** — `featureSummariesOn(config, connector)`, the flag
_and_ the tab's own predicate. Rule `feature-summary` ([dispatch](dispatch.md)) spends one desk agent
per Feature whose work has moved, and a deployment with the flag off summarises nothing and does not
read the mirror to find out whether anything moved. The config key is named `featureBoard`: renaming
it would silently turn the summariser off on every deployment that has set it.

Each predicate is one function read by every caller that must agree with it. `featureBoardOn` is read
by the route's own refusal and the `config.featureBoard` on `/api/state` that the cockpit draws the
tab and the feature page off — two copies would drift into the cockpit's worst shape, a tab whose every fetch 404s.
`featureSummariesOn` is read by the `config.featureSummaries` on `/api/state` the board draws its
banner off, the dossier a summariser is handed, and the digest its submission is stamped with. The
route's refusal is a **404 and not a 403**: the gate is not about permission, and a 403 would send
whoever reported it looking for a token problem.

### The summaries banner

With `featureSummaries` false, the board draws **one banner under its head**
(`web/src/components/FeatureSummariesAd.tsx`): what turning the flag on adds, and how. It is an
advert and it says so — the gains are the account's own fields (how far along; usable now, needs a
person, left to do), the one-line view that only [works with a headline](#the-board-at-length), and
the rewrite-on-movement stamp — and it names the **cost** in the same breath: one desk agent per
Feature when its work moves, and one per Feature straight away, since none has an account yet. An
operator switching on a fleet of agents from a banner should not learn that from the bill.

**Turn on** writes the key rather than sending the operator to the settings page: it saves
`featureBoard: true` through `POST /api/config` ([http-api](http-api.md)), the same write the
Configuration page makes, so the file is still the one record of the setting and a refusal (the key
pinned by the environment, a file changed underneath) comes back in the banner in that route's own
words. `featureBoard` has a live arm ([configuration](configuration.md#liveness)), so
the save applies at once: the cockpit refreshes, the banner goes, and the summariser starts on the next
pulse. A deployment whose save came back pending anyway is told the harness applies it on restart,
rather than shown a success it has not had.

**Not now** hides it for that browser (`localStorage`, read in a `try`); it is a preference, not a
place, so it is not on the query string.

**With summaries off, a card draws no "Not yet summarised" line.** That line is a promise that an
account is coming, and on a deployment without the summariser it is false — the brief and the focus
header simply start at the counts. The banner is the one place that says why the prose is missing.

### Board or focus

The tab has **two modes**, a [place](#the-address-bar) on `?fmode=`, with `board` the absent value.
`focus` is `web/src/components/FeatureFocus.tsx`.

The board answers _how is the Environments work going_, which is the question nobody outside the fleet
can otherwise ask, and it answers it well. What it does not answer is _what do I do about it_:
`featureHolds` already splits every hold into three courts — **yours**, the fleet's, the world's — and
`holds.you` reaches the card as a count in the corner, one more reading on a surface made of them, with
no way from the number to the thing it counts.

**Focus keeps the context and puts the act in front of it.** One Feature at a time: the summariser's own
account and its counts above, because that is what makes an ask legible; then its asks **one at a time**
with the control that answers them; then its goals as lanes saying whose move each is. Every other
Feature stays one press away with its own count on it, since the argument for focusing on one is lost
if choosing which costs a trip back.

**Nothing here is recomputed** — it is the board's own readings in the order somebody sitting down to
work would want them. The account is the summariser's, drawn by the **same component the board
draws** (`FeatureAccount`) rather than a second rendering of it, so the mode meant for one Feature at
a time is never the worse of the two at saying where that Feature is. The standings are `ticketOutcomes`', the courts
are `featureHolds`', and the controls are `needBody`, so they carry the refusal rules Needs you's carry
rather than being a compact copy of them.

**The scoping is what this has over [Needs you's one-at-a-time shape](#one-ask-at-a-time).** There,
"1 of 15" spans unrelated work; here "1 of 2 on this Feature" is two asks about one body of work, so the
account just read still applies to the next one. What it gives up is the ask belonging to no Feature —
an upgrade, a config gap — which has no lane and stays in Needs you.

### Six standings, because they are six different facts

The bar over each card is segmented, and the four segments that are not `delivered` are the ones a
reader acts on differently. The precedence is strict and every step of it is load-bearing:

| Standing    | Is                                            | Beaten by                 |
| ----------- | --------------------------------------------- | ------------------------- |
| `unwatched` | no watch tag — **nothing has ever read it**   | nothing; it wins outright |
| `inFlight`  | a run the harness minted and has not finished | `unwatched`               |
| `delivered` | `ticketOutcomes`' word                        | `unwatched`, `inFlight`   |
| `fellShort` | worked, and the goal still not reached        | `unwatched`, `inFlight`   |
| `settled`   | `concluded` or `abandoned`                    | `unwatched`, `inFlight`   |
| `queued`    | watched, and none of the above                | everything                |

**`unwatched` first, and it is the reading the whole board most has to get right.** An item carrying
no watch tag has not been appraised, not been read and not been spent on — it is _unseen_, not late.
Drawn as `queued` it would report a fleet working through a backlog it cannot see, and the card would
say the opposite of the truth while looking entirely reasonable. It is drawn **hatched** rather than as
a sixth colour, exactly as the tickets tab hatches "no feature": it is the absence of the fleet having
looked, and a solid block reads as a fifth kind of progress.

**`inFlight` above the outcome words**, because a re-picked goal carries the verdict of its _last_
attempt while an agent works its next one. The board is a reading of now — and the verdict is not
erased by it, only outranked: the row carries both.

**`settled` is its own segment** rather than folded either way. Into `delivered` it overstates the
Feature; into `queued` it understates it for ever.

**The words live in the bar's own `aria-label` and nowhere else.** `barLabel` writes
`2 in flight, 1 fell short, 1 queued, 1 not watched — 5 in all`, which is what a screen reader is
given and what a pointer resting on the bar says; there is no second line of the same six numbers
spelled out underneath: the [account](#the-feature-summary) has that room, a bar is a comparison
across cards, a sentence is an answer, and printing both would make the card longer without making it
say more. The bar is 6px rather than 9 for the same reason — a band that is
the whole width of the column reads as a heading when it is drawn at the weight of one.

### Three buckets for a parent link, not two

The mirror's `parent` is three-valued and stays three-valued all the way to the screen: a Feature, a
resolved `null`, and an **unresolved** absence. The orphan card counts the second and the third is a
line of its own under the board. Folding them would tell a reader the tracker says an item has no
parent when the truth is that nobody could read the link — the same distinction the tickets tab draws
by leaving unresolved rows [flush with no heading](#features-are-headings-not-rows).

**The board draws Features and nothing else.** A story with no parent Feature is not a card of its
own: a board of Features with stories standing up between them answers a question nobody opens the
page to ask. A story that hangs off nothing is reached where every story is, on the
tickets tab under "no feature" and on its own goal page; `?card=` naming one says it is not on the
board. The payload still carries the orphan bucket, because its **money** is a reading this page must
not lose.

**The orphan bucket's money is the most uncomfortable reading on the page, and it moves to the
header.** Work answering to no container is invisible at portfolio level by construction, and a board
that quietly dropped it would report a fleet whose every hour rolls up somewhere. So the page says,
once, beside its count of Features: _this much was spent under no Feature_ — which is also the
sentence that says every roll-up below it understates its own.

### Two questions, one card

The page answers two questions, in this order, and the card is shaped by them. **How is the work
coming along** — the update a lead gives the product owner, quotable with no cockpit around it. And
**where do the next twenty minutes go** — which Feature to open first, and what in it is theirs. The
operator is the product owner _for_ the harness, so anything in prose here is read by them and quoted
onward to people with no cockpit in front of them.

So every card on the board **is a brief** and nothing more. The brief is five
lines: the name, with who is on it and what is in the way counted beside it; the standing, quoted
whole and stamped; **the account's other three fields** — usable now, needs a person, left to do; the
bar, the reach, the spend and the movement. Every card is the kit's `Card` under its `CardHead`, whether or not it wants a
person: what does is said by the count in the heading, not by the frame. The last line is a strip of
four fixed columns under a rule, so the bars, environments, spends and movements line up down the board.
**The name is the control** that opens the Feature's page
([below](#the-feature-page)), and the reference sits beside it in its own group — a reference never
goes inside a button ([links](#links)).

### The feature page

A card opened is **a page of its own**, not a card unfolded in the list: `?card=<n>` on the features
tab in board mode ([the address bar](#the-address-bar)), so the back button steps out of it and a link
somebody sends opens on it. It draws a crumb back to the board, the same brief, and under it the
detail below. The list stays a list of briefs — one card standing open among them made the board
twice as long to scan and put the detail of one Feature in the way of every other. **Opening the
Features tab always lands on the list**: `openTab('features')` drops `card`, so the tab is never a
way back into whichever Feature was read last — the back button is.

**A container's goal page is its feature page.** A container is never dispatched at
([issue-pickup](issue-pickup.md#watching-a-container-cascades)), so the goal page of a Feature has no plan,
no checks and no pull requests — every pane empty — yet every reference to it (the _Unseen stories_
row, a `Ref`) leads there. So where the feature board is drawn and the goal's issue is a container
type (`isContainerType`), `ConsoleRoot` draws `FeaturePage` instead: the same page, reached by
`?goal=`, with its crumb back to the tab it came from. On a tracker with no hierarchy there is no page to draw,
and the goal page stands.

**The page carries one deep link: _Open in Claude Code_ with `/lubbdubb:feature <n> `** (`featurePrompt`,
`web/src/cockpit/desktopLink.ts`), drawn at the foot of the page. Like the goal's `ask`, it fills the composer and waits, because it starts a
conversation rather than a job ([tool-channel](tool-channel.md#talking-about-a-feature)).

**The page reads top to bottom as the answer to _how is it going_** (`FeatureOverview`,
`web/src/components/featurePage.tsx`). Nobody opens it to browse: they open it because somebody asked,
or because something is waiting on them. So the order is the order of those questions, and every
section that has nothing to say says so in one quiet line rather than drawing an empty heading:

1. **The headline.** The summariser's `headline`, at 16px. Above it is the page's own
   heading: the page is a `Page` ([look](look.md#the-page)), one centred reading-width column like every
   tab, titled with the Feature's name, with its [colour](#the-feature-colour), reference and state beside it and its two standing
   marks as the page's actions. Without a headline it says
   how many stories are delivered. Under it, the attention line, the standing and the
   [account's three fields](#the-feature-summary).
2. **The route.** A vertical line with one stop per wave, in the order they are worked, ending at
   _Done_. The stories of a wave are worked side by side, so they are listed beside their wave's stop
   rather than strung along the line one after another — a line of stories drew parallel work as a
   queue and ran off the side of the page. Each story is _done_, _being worked_, _stuck_ or _not
   started_, read from its plan's parts where it has any and from its standing where it has none
   (`featureRoute`, `web/src/view/featurePage.ts`); a wave is done when all its stories are, stuck
   when any is, being worked once any has started, and says how many of its stories are done
   (`featureWaves`). The line below a done wave is green. The story where the first change users see
   lands wears a _Users see it here_ tag; every ask on you about a story is a numbered amber mark on its
   row, and each row's state is a word in one column at its right.
   Under the line, the reach and the spend. Before the progress read arrives the stories are the
   board's children in one group, so the route is never blank while it loads.
3. **Needs you.** The operator's holds, numbered as the route marks them, one row each: the mark, its
   references, what is asked over whose story it is, and its button. Only the first button is filled. A
   proposed order is one of them, because the answer is what moves it, and its _Accept_ is filled only
   when nothing is listed above it.
4. **What users see first**, beside **slow, nothing for you to do** — the fleet's facts and the fleet's
   and the world's holds, the first three and a count of the rest.
5. **Is what shipped working?** The Feature's standing reads off `/api/watch`, each with its reason,
   its twelve newest readings as ticks and its newest summary, and the stories under it that are on
   their watch window or have been judged (`featureWatch`).
6. **Why we're building it**, beside **signals about it.** The research nodes that link the Feature or
   one of its stories, each walked up its first parent to the outcome it serves, with the outcome's
   metric; of a chain that links twice the topmost stands for both (`featureWhy`, off `/api/outcomes`,
   and only where `outcomesPage` is on). The signals are only the entries a signal wrote _for this
   Feature_, never its fleet-wide headline (`featureSignals`, off `/api/signals`).
7. **The detail, folded.** Stories and pull requests (open), its answered order and what landed, the
   order of work part by part, and the Feature's **Discussion** — its own file, with the standing
   decisions and open questions of the stories under it, and, where `discussionsDir` is unset, a short
   note saying to set it, with a second deep link, `/lubbdubb:discuss <n> ` (`discussionPrompt`).
   → [discussions](discussions.md#in-the-cockpit)

**The page composes reads the cockpit already has**: the board's rollup and holds, the progress read,
the watch, the signals and the outcomes. It has no route of its own, so nothing it shows can disagree
with the tab that owns the same facts.

The board's folded card is unchanged by this: it is still the brief, and the page is where one opens.

### Where the Feature has got to

The page's route, its _users see_ card and its _part by part_ fold all come from one read
(`useFeatureProgress`, `web/src/components/featureProgress.tsx`)
([http-api](http-api.md#get-apifeaturesnumberprogress)). It answers what an operator otherwise asked a
Claude session for with five tool calls: what order the work goes in, and why it is not moving.

**The order of work** lists the Feature's direct children that are not themselves containers — the
same set the board counts — in wave order — the waves of the
[order](story-sequencing.md#waves-are-derived-never-stored) when one is proposed or accepted, every
story in the first wave when there is none — each with the stories it waits on, its plan's parts in
`seq` order, and its reach in each environment in `goal_read`'s `reached` / `partial` / `absent` /
`unknown` terms. Each part wears its state: `merged`, `concluded`, `working` (dispatched or in review),
`ready`, `pending`, `blocked` or `retired`, its pull request, and the parts of its own plan it comes
after.

**The fleet's facts** — running against the cap, or paused, and the account's five-hour and seven-day
usage, or that none has been reported — head the page's _slow, nothing for you to do_ card. **What the
queue is holding**, in the _part by part_ fold, is the queue's holds on the Feature's stories, grouped
by cause: _waiting on you_ (`questions`, `unapproved`, and
`sequenced` while the Feature's order is proposed and unanswered — the operator's answer is what moves it),
_waiting on the fleet_ (`capped`, `cooldown`, `waiting`, `superseded`, `briefing`), _waiting on another goal_
(`sequenced`), and _ready but not dispatched_. A `ready` part with no row in the last cycle's queue is
named with the cause the plan-part rule passed it over for, where the read can see one: a part for a
person to do, or a story that is closed or unwatched (both _waiting on you_), or a plan that is not
active. A part with a live agent is not listed: the rule skips it, and its status may not have moved
yet. Where none applies **it says so rather than going quiet**: _no reason is recorded for it_,
or, before the first cycle, that there is no queue yet. A part held at its cooldown's cap is still in
that last group: the rule records no row for it. The operator's own cards and the pull request holds are not repeated
here; they are the page's _needs you_ and _slow_ cards.

**Where there is no account, the section says why** (`noAccount`): summaries are off, no story is
mirrored under the Feature, or nothing has been written yet.

**The first change users see** is its own card: the first part in the order — wave, then story,
then `seq` — whose planner marked it [`visible`](planning.md#what-a-user-sees), skipping retired
ones, with what users see, the flag it ships behind, and how many **unfinished** parts stand in front
of it: the parts of its own plan it depends on, transitively, and every part of the stories its story
waits on, transitively. A merged, concluded or retired part is not counted. Where no part is marked
the page says so: it does not guess one from the paths a part touches, because a guess drawn as
fact is the verdict this page refuses. Each marked part also wears _users see it_ in the order.

### The board at length

A brief runs about a third of a viewport, which is right for a board of five and
unreadable for one of thirty: three screens of scrolling to find a name, and no way to
see two Features at once. So the board has a second shape — **rows**, one line each —
and a control naming both, beside the sort.

**A row is the name over the headline, and almost nothing else.** The rows share one card. Each
keeps the hue, the bar, your own court's count and the two marks; it drops the lede, the three fields, the
reach, the spend, the movement, the stamp and the fleet's and the world's counts. Every
one of those is detail about a Feature the reader has not chosen yet, and the line they
were taking is the headline's.

**The row only works because the summariser writes a headline**
([above](#how-far-along)). A list of names and progress bars says which Features exist
and nothing whatever about any of them, which is an index and not a board; a list of
names and half-sentences answers _how is it going_ for thirty Features at once.

**A row opens the same page a brief does** ([the feature page](#the-feature-page)) — the
density is a shape of the list, and the page is not part of the list.

**The default is by size, and the operator outranks it.** `?density=` takes `brief` or
`rows`, and its absent value is `auto`: briefs at **`BRIEFS_AT_MOST`** cards or fewer
and rows past it. Automatic because the right answer here is a property of the
board rather than a preference — an operator should not have to discover a setting to be
shown a page they can read — and overridable in **both** directions because the
threshold is a guess about a reader and the reader is right there.

### Closed Features

**A closed Feature is off the board by default.** Its work is over, and a board that
keeps drawing it buries the Features still moving. `FeatureRollup.state` carries the
Feature's own tracker state (null when the Feature itself is not mirrored, which never
hides it), and `shownFeatures` (`web/src/components/FeatureBoard.tsx`) drops `closed`
ones before the board or focus draws anything.

**Hidden is never silent.** When any are hidden, the head carries a **Show N closed**
button, and pressed it reads **Hide N closed**. The choice is `?closed=1` on `Place`
(`featureClosed`), so it survives reload and the back button. An opened card
(`?card=`) is drawn whether or not its Feature is closed — a link to it never dead-ends.

### In the way, grouped by who clears it

Three lists, in the order somebody with twenty minutes reads them: **you**, **fleet**, **world**.
`featureHolds` (`web/src/view/featureHolds.ts`) is the fold, and it is a **lens in the browser**: it
maps verdicts other modules already reached onto three buckets and writes no sentence of its own.
Every row is its owner's wording — the Needs you row's own title, the pull request's own leading reason
(`PrAttention.reasons[0]`), the pickup gate's, the environment gate's. The mapping is a total table
over unions that already name a party:

| Bucket    | Reads                                                                                                                                                                                            |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **you**   | every needs-you row whose goal is one of the card's (or whose `pr:` origin belongs to one), and a pull request whose court is `you` that no such row already covers                              |
| **fleet** | a goal whose pickup status is `cooldown`, `blocked` (the sequence hold), `planning`, `appraisal` or `investigation`; an agent parked on the usage limit; a pull request whose court is `harness` |
| **world** | a pull request whose court is `elsewhere` or `stalled`; a goal whose environment gate is holding (`gateHold`)                                                                                    |

`unwatched` is in none of them. An item nothing has read is neither queued nor held, and the brief's
attention line already says so in the words that fit. `settled`, `done` and `unwatched` pull requests
are skipped for the same reason: nobody's court.

The three **counts** on the brief are the lengths of these lists, drawn only when non-zero — a row that
always shows three counts is one the eye learns to skip, and `world 0` on every card says nothing about
any of them. Your court is amber, and red where an agent is stopped against it (an escalation or a
permission — Needs you's own split).

**Only yours is a tag.** Fleet and world are drawn as plain dim text beside it, because they are
counts of work nobody is being asked to do anything about, and three tags of equal weight would teach
the eye to skip all three — including the one that is asking. The distinction is the same one the
[reference vocabulary](#how-a-reference-is-drawn) keeps: a tag is spent on the thing you can act on.

**One control per row, and it is Needs you's.** A row that is a needs-you row opens the same ask panel
Needs you opens; anything else opens the page its reference names. No merge or answer button is drawn
here that is not already Needs you's — a second set of verdict controls is two paths to keep in step,
and a card-level "do this first" button is an opinion about which hold matters most.

### The two standing marks

Beside the name, a card carries the two marks an operator sets on a Feature without leaving the
board: **Prioritise** and **Pause**. They are one component (`web/src/components/featureAccount.tsx`),
drawn on the board and in [focus mode](#board-or-focus) alike, since focus is the mode for acting on
one Feature and had neither. They are the two halves of one act — told that a Feature is now
the priority, an operator flags it and rests what can wait — and they sit together for that reason.

The flag is `POST /api/issues/:number/priority`, the same one the goal page's button sends
([dispatch](dispatch.md#marking-a-goal-a-priority)), and it reaches the card as
`FeatureRollup.priority` off `goal_priorities`. Drawing it here is what makes it usable at all on a
tracker with a hierarchy: **a Feature usually has no goal page** — the snapshot carries the goals the
fleet is working, not their containers — so the control existed and the one surface that lists
Features could not reach it. An operator who wanted a Feature worked first had to open its stories and
flag them one at a time, which is the trip this board exists to save.

**A flagged Feature floats and a paused one sinks**, both above whatever sort is chosen. A pause is
the more deliberate of the two and wins where a Feature carries both. The board taking the flag and
leaving the card where it was would make this the one surface disagreeing with the queue it just
rearranged.

**On, the flag is amber; off, it is an ordinary ghost button.** Amber is what wants you and what you
have told the fleet to want, which is the same axis; and a mark that is not set says nothing, since a
board of five Features would otherwise draw five controls claiming a state.

What it does **not** do is pause anything else. Flagging one Feature and resting three others are two
statements with different lifetimes — the flag stands until it is cleared, a pause until it is
resumed — and a single control that did both would leave an operator guessing which half a later
press undoes.

### Who is on it

One `AgentOnIt` per live agent under the card's goals, on the brief beside the name: the pulsing green
chip for one that is working, and the same chip **amber and still, with a pause glyph**, for one
that is holding — parked on a question or on the account's limit. One mark with two states rather than
a second mark: an operator counting agents down the page has to tell the two apart without reading,
and a second glyph would be a second legend. Each opens the transcript. Nobody draws nothing.

The join is the goal page's ([who is on the goal](#who-is-on-the-goal)): an agent's task origin read through `standsFor`, and a
`pr:<n>` origin attributed to the goal that owns the pull request, so an agent fixing a story's CI is
on the story.

### Movement

`3 landed in the last 7 days · last 3h ago`, or `Never landed`. The lens ships **stamps**
(`FeatureRollup.landings`, newest first, bounded by `FEATURE_LANDINGS`) and the cockpit counts them
inside a window it names on the label. Nothing says whether three is many: how much movement is enough
is a policy nobody has stated, and a rate shipped from the server would be the board's own opinion.

### The order its stories go in

On the feature page, when the Feature has one: a **proposal to answer** in _needs you_ while nobody
has, and one line in the folded _its order, and what landed_ once somebody has. It groups the children list already on the card rather than
adding a second one, and the copy on the Goal page is folded shut. Both surfaces, and why the order
is amended by talking to Claude Code rather than by dragging, are
[story-sequencing](story-sequencing.md#the-cockpit). Absent on every deployment with `issueSequencing` off,
which is the default.

### The feature summary

On the brief, under the name, a card draws **the one piece of prose on this board**: where the Feature actually is, written by an agent, in its own voice. All five fields are on the brief, because this is the answer the page exists to give and a card folded shut must still give it.

The board answers every question about a Feature except the one it is opened with. A bar, six counts,
three lists of holds and a row per child are each true, and a reader assembles _where is this_
out of them themselves — which two readers do differently. The summary is that sentence, said once,
by somebody who read the whole Feature.

It is five fields, not a document: **how far along**, **where this is** (required), **usable now**,
**needs a person**, **left to do**. They are four questions, and a reader must not have to find each of them inside a
paragraph. A field the agent left out is drawn as nothing at all, never an empty heading: nothing
usable yet, nothing blocked and nothing left are ordinary states, and the lede is where an agent says
so.

#### How far along

The first line of the card, and the reason the rest of it is read. Somebody is asked _how is the X
work going_ and answers in half a sentence — _most of the way there, nothing on live yet_ — and then,
if pressed, gives the detail. The four fields under it are the detail; with no answer over them a
reader would assemble the half-sentence themselves out of a paragraph and three lists, and two readers
would assemble different ones.

**It is a description and not a forecast, and that line is the whole of why it is allowed here.** The
[verdict this surface refuses](#what-it-deliberately-does-not-draw) is the harness asserting a status
nobody stated — _on track_, _at risk_, a percentage, a date. Every one of those is a claim about next
week, made by a machine that has read only this week. _Most of the way there_ is a claim about what
the agent just read, in the agent's own words, quoted and attributable exactly as the other four are.
The prompt refuses the forecast in as many words and names `headline` as the field most likely to
tempt one, because the two are a sentence apart.

**90 characters, refused above it rather than clipped** — `standing`'s rule, for a sharper version of
`standing`'s reason: half a headline is not a shorter headline, it is a different claim.

**It is optional, and a Feature with no honest answer leaves it out.** Not required, deliberately: the
tool is the one surface an operator's [overridden prompt](dispatch.md#prompt-templates) reaches
without knowing what changed, and a required field would refuse every submission from every
deployment whose template does not name it — the fleet's accounts stopping dead on exactly the deployments
that customised most, with nothing red. So an override that never learned about it keeps writing four
fields, and its cards read as they did.

**A row from before the field is `null`, and that wants no backfill.** Null means _not written yet_,
which is what the card draws nothing for, and it is not a state anybody needs restored: rule
`feature-summary` rewrites a Feature's account the moment anything under it moves
([below](#it-is-rewritten-when-the-feature-moves-and-the-trigger-is-a-comparison)), so a deployment
fills its own headlines in as its work moves. A backfill would be writing a sentence the harness made
up into the one field on the board that is supposed to be somebody's own words.

#### The layout is the structure, so the prose does not have to be

The headline is the brief's first line, at body size in the card's strongest ink; the lede and its
stamp follow it at detail size and dimmer, so the three do not read as one block of equal type. The
three fields that are each a **question the reader is holding** —
what can I use, what do you need from me, what is left — are drawn beside each other under it,
bulleted, one line per thing. The row is `repeat(auto-fit, minmax(220px, 1fr))` and not three tracks:
any block can be absent, and a missing one must not leave a dead column beside the others.

**`remaining` is a peer and not a footnote**, though it is the field most often "nothing":
`remaining` is half of the sentence the whole board is for — _we have done the back end, the UI is
still to tidy_ is `usable` and `remaining` together — and demoted below a rule it would be the field
an eye scanning the board never reaches. Its heading is deliberately flat: **left to do**, asserting nothing about whether what is left
is a lot, which is the verdict [this surface refuses](#what-it-deliberately-does-not-draw).

**Blocking is drawn as _needs a person_**, which is the same field renamed at the glass. A reader
scanning the board is not looking for a status, they are looking for the row with their name on it,
and "blocking" says a thing is stuck without saying who can unstick it.

**A section is bulleted where it was written as bullets, and prose where it was not**
(`summarySection`, `web/src/view/summarySection.ts`). One leading `-`, `*`, `•` or dash is stripped
and each line becomes an item; a section with no marker on any line is drawn as the paragraph it is.
The board composes nothing — it splits on the lines the agent wrote, and a summary with no markers
draws as prose.

**The caps are the surface's, enforced at the tool.** `headline` is 90 characters and `standing` 360,
both refused above it; each section is 600 and clipped at a **line boundary**, so what reaches the
card is whole bullets or nothing; longer caps would make the one piece of prose on the board the
thing a reader skips. → [dispatch](dispatch.md#feature-summary--where-a-feature-is)

**It is a quotation like everything else on this card.** The board composes no sentence: what it
draws is the five fields as they were submitted, stamped and attributable. That is not the same thing
as [the verdict this surface refuses](#what-it-deliberately-does-not-draw) — a status word is the
harness asserting a policy nobody stated, where this is one agent's account of what it read, and the
prompt refuses it dates, percentages and _on track_ for exactly that reason.

#### It is rewritten when the Feature moves, and the trigger is a comparison

Rule `feature-summary` ([dispatch](dispatch.md)) dispatches one desk agent per Feature whose standing
has changed since anybody last wrote about it. The obvious trigger — an event, fired when something
happens — is the one thing it must not be: an event is lost to any restart that straddles it, and
"since **you** last looked" is a per-reader state the harness has no honest source for.

So the summary stores a **digest of where every child stood when it was written**
(`featureStandingKey`, `src/featureSummaries/featureSummary.ts`), and the rule fires exactly when that digest
no longer matches the standing now. An unmoved Feature costs one string comparison a pulse and no
agent, for ever.

What goes into the digest is **standings, never text**: the tracker's state and its native state, the
delivery and shortfall verdicts, a run in flight, a landing. Not `changedAt` — a title fixed or a
comment added moves that, and re-writing a Feature's account because somebody corrected a typo is an
agent spent on nothing. An item _moving_ is what a summary is about, and an item newly linked under
the Feature is a movement too.

The key is stamped **at submission**, not at dispatch. A key taken when the agent was launched would
record where the Feature stood before the run, so anything that moved during it would match for ever
after and that Feature would never be summarised again — silently, and indistinguishably from a
Feature at rest.

#### The stamp says three facts, and never what moved

Beside `written 1h ago` the brief draws one of three facts. Nothing, when the summary was written
against the standing the Feature has now. **`moved since this was written`**, when the digest the rule
compares (`FeatureRollup.standingKey`, `featureRecords`' answer, quoted) no longer matches the one the
summary was stamped with — the same comparison rule `feature-summary` makes, so the marker appears
exactly when a rewrite is coming. **`being rewritten`**, when a task at `issue:<n>:summary` is queued
or running.

A fourth replaces the second when the rule has stopped: **`refiled unchanged n times — not rewritten
again until something it is shown moves`**, when `FeatureRollup.summaryHeld` is set — the account was
refiled word for word up to the cap and the standing now is one it was already refiled at
([dispatch](dispatch.md#feature-summary--where-a-feature-is)). Drawing "moved" there would promise a
rewrite that is not coming; it is the operator's one sight of a summariser loop.

A digest says _whether_, never what or how much. `2 things have changed since` and `since this was
written, #376 hit a conflict` are both sentences the harness would be composing about a Feature, which
is the verdict this surface refuses — so neither is drawn, and the marker is the whole of it.

**An empty `standingKey` is "not digested", not "unchanged".** It never equals a real key, so a
cockpit that compared it would mark every card on a deployment that produced no digest as moved. The
brief draws no marker for it.

#### Nothing gates on it

A Feature is exactly as delivered with a summary as without one, so a missing summary is silence
rather than a hold — `issue-retro`'s answer, one tier up ([dispatch](dispatch.md)). An agent that
crashes, is killed or spends its attempt cap costs the paragraph and nothing else, and no escalation
is raised: there is nothing a person can do about a summary that did not happen that they cannot do by
reading the board under it.

The orphan card carries **no summary**, and the omission is the point rather than a gap. A summary
says where a _Feature_ has got to; the orphan bucket is every item the tracker says answers to
nothing, which share no goal for anybody to have got anywhere with.

### A paused Feature rests, it does not leave

Ten Features open at once is a board that answers nothing, and the fix an operator reaches for first is
to un-watch the ones they are not on. That is the wrong instrument
([issue-pickup](snooze.md#a-pause-is-not-un-watching)), so the card carries its own:
a **Pause** control beside the court chips, writing `POST /api/features/:number/pause`.

A paused card is **blurred, not hidden, and keeps its place in the list** — sunk to the end under every
sort, including the ones that would otherwise pull it back up, because resting is the whole point of
the button and a sort that outranks it hands back the crowded board the operator paused their way out
of. Hidden would be worse than crowded: a Feature nobody is working and nobody can see is exactly the
silent hold this codebase spends its sharp edges avoiding. So the card stays, faded, with the line
saying what a pause means — nothing under it is picked up, and its tags are untouched — and the header
counts them: `· N paused`.

The fade lifts on `:hover`, on `:focus-within`, and whenever the card is **open**. All three, and all
three lift the card **whole**: a CSS `filter` on an ancestor cannot be undone by a descendant, so
nothing inside a rested card can opt out of the fade — the Resume control included. It stays clickable
and tabbable while faded, because the fade is ink and nothing else; focusing it clears the fade before
the click lands, which is what makes the keyboard path work. `focus-within` is not optional garnish
here: without it the one control that undoes the state is unreadable to anybody not using a pointer.

A paused card also drops its attention line. That line means _read this one first_, and the operator
has just said the opposite. What it does **not** drop is the count in the header — the line is a
ranking and the count is a fact.

### What it deliberately does not draw

**No verdict about a Feature.** There is no _at risk_, no _on track_ and no forecast date, and their
absence is the point rather than an omission: each would be a policy no config file states and no
module owns, and a card asserting one would be exactly the second opinion this surface is arranged to
avoid. What it draws instead is one line naming what is waiting on a person — and that line is a
**count of facts, phrased**: an appraisal the appraiser marked `unclear`, items that fell short, items
nothing can see, a reach the probe could not read. Ordered hardest-first, and it stops at the first
thing that bites, because a card that says four things says none of them.

**No age judgement.** `lastLandingAt` is drawn as an age and nothing is said about whether it is too
old. How stale is too stale is a policy nobody has stated.

**No sizing or forecast.** Extrapolating the remaining work from recent spend is the one reading that
would make the board feel finished, and it is the one it has no honest basis for.

The ordering is an **ordering and not a verdict**, the same distinction [Needs you's order](#the-order) draws: every
key is a count of facts, and none says a Feature is in trouble. The default — the absent value of
`?sort=` — is **wants you**: the most in your court first, then the most held inside the fleet, then
the most work. The alternatives are `moved` (newest landing first, `never landed` last), `done`
(delivered over total) and `spend` (unmeasured last, because null is not a small number). "Closest to
done" is offered and is **never the default**: it puts the Feature most blocked on the operator at the
bottom of the page that exists to surface it. The server's own
order on the payload (`byWantsYouThenSize`) is what the cockpit starts from; it re-sorts on read.

The feature page's stories carry a filter — `open` / `done` / `all`, on `Place` as `?prs=` — and under
each story its **pull requests in stack order**, bottom rung first, each wearing the three marks every
other pull request row wears (`CiMark`, `ReviewMark`, `CommentsMark`), its rung position
(`[2/3]`), its court's own leading reason, and `AgentOnIt` where a task names it. Which pull requests
are a story's is `goalOfPr`'s answer and the rung order is `state.stacks`' — both readings the cockpit
already holds, so `FeatureChildRow` carries no PR field.

### Reach folds with the same function, one tier up

A Feature is to its goals what a goal is to its landings, so the per-environment fold is
`rollUpReach` — the **same function**, exported from `src/environments/reach.ts` rather than copied
([environments](environments.md)). That is what keeps `unknown` from collapsing into `absent` one tier up,
which is the whole reason the verdict is three-valued: an expired credential and work that genuinely
has not shipped read identically on the glass, and only one of them is about deployment. A goal that
is `partial` or `unknown` counts as **unresolved** here — half a goal in an environment is not a goal
in it.

Only goals `allGoalReach` produced a row for are counted, which is that module's decision and not a
second one. A goal with nothing merged has been nowhere; counting it as `absent` would put every
never-started story in the denominator and make a shipped Feature read as a third deployed, for good.

### Where it sits

In `components/` and not in `console/`, because it rides its own route and **nothing under `console/`
imports `api.js`** — the tickets tab's arrangement exactly, asserted in `test/console.test.ts`. Its
styles are in `web/src/styles.css` for the same reason, drawing `--cn-*` tokens all the same: the
prefix boundary is by component family, [not by file](#tokens).

The board is a tab that is not on the bar, like Tickets ([a destination is not a nav
slot](#the-top-bar-and-the-panels)), because the two are one backlog read at two altitudes. A goal is still
opened, and still acted on, on its own page: the board links down and never grows a control of its
own.

Each card ships a bounded slice of its children, ordered so that what wants attention survives the
cut — an arrival ordering would show twenty delivered stories and drop the one that fell short. What
was cut is **said**, not silently trimmed: a list that simply stopped would read as the whole Feature.

## Settings

Everything an operator configures is one page, `?tab=config`, with seven tabs
(`TABS`, `web/src/components/ConfigPage.tsx`): **Values**, **Raw file**, **CI policy**, **Prompts**,
**MCP**, **Notifications** and **Theme**, addressed as `?section=` ([the address bar](#the-address-bar)).

The **prompt book's own modal nests inside the page**: `PromptModal` registers its own Escape, so
Escape and a backdrop click close the template being read and nothing behind it.

The tabs are Mantine's, one line that scrolls sideways where it does not fit, and what each opens is a
stack of cards.

The prompt book is one card listing the prompt ids (each with the opening sentence of its doc and an
_Overridden_ tag), and a row opens a modal carrying the doc in full, the placeholders an override may use, the
path of the override file, and the effective template text. It is read-only: the path is what makes it
actionable, since overriding is a file drop ([http-api](http-api.md#get-apiprompts)).

### Configuration

Configuration is a **page** (`web/src/components/ConfigPage.tsx`), reached from **Config** in
[the bar's menu](#the-bars-menu) and addressed as `?tab=config`. Fifty keys, five sections and a file to reconcile against
is a thing you work in rather than glance at and dismiss, and **a modal cannot be linked to**: "look
at what `agentMode` is set to on the box" is a URL.

It is not in the nav. The nav is where you **go** — the surfaces an operator moves between during a day
— and configuration is not one of them: a button beside the others would say it is another thing you
_do_ rather than the thing you set up once ([the bar's menu](#the-bars-menu)). `?settings=1` is honoured as a way in, for `?tab=backlog`'s reason.

Its place is on `Place`, never a `useState`: the section (`?section=`) and the group of keys it is
showing (`?keys=`). `keys` rather than `group` because the tickets tab already owns `?group=` — two
surfaces reading one parameter is a page that opens showing whatever the other one was set to, which
`test/cockpitPlace.test.ts`'s round-trip pins.

Seven sections: **Values**, **Raw file**, **CI policy**, **Prompts**, **MCP**, **Notifications**, **Theme**. Fetched on
open for the prompt book's reason — the config is read once at boot, so polling would be paying for a
constant; the page re-reads after a write and when the socket says the file moved. Values are grouped,
and each one that differs from the built-in default is marked: the question an operator opens this to
ask is not "what are the values" but "what did I change", and answering it needs a baseline, which is
why the server computes the comparison rather than shipping the object alone.

When a write takes effect differs per field, the harness knows which is which, and
the form says so **per row** rather than the surface claiming one answer for fifty keys. Three facts
per row all come from the server for `isDefault`'s reason — a browser that decided them would be a
second copy free to drift:

| Drawn from                  | Decided by                                                                  |
| --------------------------- | --------------------------------------------------------------------------- |
| the widget                  | `entry.type` — `configFields.ts` ([configuration](configuration.md#fields)) |
| applies now / needs restart | `entry.live` — true only where `configApply.ts` holds an arm                |
| not editable                | `entry.env` (the environment beats the file), or `access: 'fileOnly'`       |
| where the value came from   | `entry.env`, `entry.isDefault` and `entry.fromProject` — one of four words  |
| what else requires it       | `entry.requiredWhen` — the declaration, judged here against the staged edit |

**A row is the key and its one-line reason, the value, and where the value came from.** That last is small
grey words — _Default · at restart_ — and it is a tag only where somebody did something: _File_ for a key
the operator's file sets, _Staged_ for an edit not yet written, the variable's name where the environment
holds it, and _Needed_ for a value that blocks the write. Two boxes on every row would make the handful
that were changed impossible to find, and finding them is what the page is opened for. A yes-or-no value
is a switch with _On_ or _Off_ beside it, a closed set of values is a list, and a locked value is drawn
as text. The groups are a rail beside the card, and a strip above it on a phone.

**Four words, because there are four layers.** `env`, `file`, `project` and `default`: a harness
pointed at a repository carrying a `lubbdubb.project.json` is running a config assembled from two
files, and only one of them is the one this page writes ([configuration](configuration.md#the-project-layer)).
A team's value drawn as `default` would send an operator looking for a key their own file does not
have — and a row cleared while the project sets it says it will fall back to the project's value,
because it will. `isDefault` is therefore _what you would have without your own file_, which is the
same question as "what does clearing this leave", since the form writes one file and nothing else.

`requiredWhen` is the one row in that table whose _answer_ is not the server's, and the exception
proves the rule: the question is about the edit in front of the operator, not about the config the
harness booted on. `fleetId` is required while `integrations.pool` is anything but `fake`, and both
keys are edited here — so the row is marked, the value on offer (`userId@pool.project`) is drawn beside
it as a button, and **Review & write** is refused, naming the key and why, with a way to the group it
is in. The server still refuses the same save; what the page adds is that the operator never reaches
it ([configuration](configuration.md#a-key-another-key-requires),
[pool](pool.md#configuration)). A deployment that got the pool without the id anyway — a
team's committed project file arriving before the operator named their fleet — is asked by the `fleet`
row in Needs you rather than by a harness that will not boot
([pool](pool.md#a-fleet-with-no-name-yet)).

A `colourMap` is the one `entry.type` that draws more than a field: `issueStateColours` becomes a
swatch per state over a `datalist` of the state words the tracker is currently reporting, read off the
world the page already holds rather than fetched again ([configuration](configuration.md#fields)).

Each swatch is `ColourField` (`web/src/components/ColourField.tsx`), the same control the
[Theme](#the-theme) section uses — the picker and a hex field beside it. **That is the only thing the two
share, and deliberately so:** a tracker state's colour is a harness setting in `lubbdubb.config.json`
that every operator sees, and a theme is one browser's preference; tying them together would put one of
them in the wrong place. What is worth sharing is the mechanics of picking a colour, which are easy to
get wrong — `onChange` on a colour input fires only when the picker closes, and a colour
input speaks `#rrggbb`, so dragging one over an eight-digit value silently drops the alpha. Validity is
still the caller's: a state colour is `#rrggbb` only, a theme token admits three, four, six or eight
digits. `test/console.test.ts` asserts no second colour input exists anywhere under `components/`,
because writing one is a one-line temptation and only one of the two would get the next fix.

Saving writes `lubbdubb.config.json` and nothing else — never the project's file, which belongs to the
team and changes by a commit — and the files stay the source of truth: editing either by hand lands on
the same apply path ([configuration](configuration.md#the-watcher)). The project's path is named in the page
header when there is one, so an operator whose harness is behaving unlike their config says can see
that a second file is in play at all. A **reset clears the key**
rather than writing the default back — the browser is never told what a default _is_, only `isDefault`.
Staged edits are counted in a save bar and nothing reaches the file until the write; a save whose
baseline has moved is refused with "reload" rather than clobbering whoever moved it.

**The write goes through a review step** (`ReviewWrite.tsx`), which draws its diff from the _server's own
candidate bytes_ (`POST /api/config/preview`) rather than splicing the file in the browser. That is the
whole reason it can promise anything: the edit that preserves comments, key order and every untouched
line is server code, and a second implementation of it here would be free to disagree with the one that
actually writes — silently, and in the direction of "your file is fine, honestly". Beside the diff, each
change says whether it applies now or waits for a restart.

**The Raw file section** is the escape hatch that keeps the rest of the page a layer rather than a
replacement: the same bytes, edited as a file, for everything a form cannot draw — a key this build does
not declare, a comment, a block being restructured. It is not a way to brick a deployment, because the
check is the loader's own: the preview route builds the config the text would produce and hands back its
refusal, so a removed key is named here exactly as it would be at boot. The file moving under an unsaved
edit is a first-class state — the page is told, and says so, rather than writing over whoever moved it.

**Paths, Server and the agent command line sit behind an advanced disclosure** with a warning. Not
because they are harder, but because `repoRoot`, `dbPath`, `host`, `port` and `auth` can leave an
operator unable to reach their own cockpit, and an `--allowedTools` in `claudeArgs` silently drops the
harness's own MCP grants (`src/agents/CLAUDE.md`).

What has reached the file and is waiting for a restart is drawn as a **pending block**, with an
_Apply and restart_ control that pauses dispatch and hands this process off to the supervisor. Where no
supervisor launched it (`canRestart: false`) the reason is drawn instead of the button: a control that
would stop the harness without bringing it back is worse than none.

Two values would make the block a lie, and are drawn separately: `maxConcurrentAgents` and
`startPaused` are both shadowed at runtime by `RuntimeControl` ([execution](execution.md)) and revert on
restart. The page shows the live cap and pause state from `control`, naming the configured value it is
overriding where the two differ. Both halves of that pair are read out of the same fetched block, so
they can never come from two readings that disagree. Saving `maxConcurrentAgents` re-seats the live cap
as well as the configured one; the live one stays ephemeral.

Nothing is redacted, and that is not an oversight: `Config` holds no secrets by construction
([configuration](configuration.md)), which is the same rule that keeps `GITHUB_TOKEN`, `AZURE_DEVOPS_PAT` and
`LUBBDUBB_TOKEN` in the environment. `auth.tokenFile` is a path worth reading, and blanking it would
hide a useful value while implying the invariant is not real.

### Notifications

A preference of the _browser_ rather than of the harness — held in `localStorage` beside the token and
never sent anywhere, which is why two people on one deployment can want different things without either
being wrong. It is the one thing on this tab that is not a config key at all.

Everything the harness asks of a person lands in Needs you, and Needs you is only visible in an open
tab, on loopback, on the machine the harness runs on. Without a notification a parked agent holds its
slot and its worktree for as long as it takes somebody to happen to look, and the recovery queue holds _every_ pulse while it is up ([runtime](runtime.md#crash-recovery)), which
makes an unnoticed restart a stopped fleet.

**The Notification API, not Web Push.** Web Push survives a closed tab and costs a service worker,
VAPID keys, a persisted subscription and an outbound HTTPS connection from the harness to Google's or
Mozilla's push service. That last is the objection: this deployment binds loopback, keeps its token in
a 0600 file and sends nothing off the box, and a notification channel is a poor thing to make the
first exception. The cost is stated rather than hidden — **the tab must still be open**. Backgrounded,
buried behind another window, on another desktop all still notify; closed does not.

Two of those three take **`hasFocus()`, not visibility**.
`document.visibilityState` is `hidden` only when the tab is not the selected one in its window or that
window is minimized — a window merely _behind_ another, or on another virtual desktop, reads `visible`
in every engine. Gating on visibility alone would suppress the case the feature exists for, and
suppress it silently: a notification that never fires is indistinguishable from a fleet with nothing
to say. Both halves are asserted in `test/notify.test.ts` against a stubbed engine.

|            |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stored     | `localStorage` under `lubbdubb.notify`, beside the token — a property of this browser, so two people on one deployment can want different things. Not `Place`: the address bar holds where you are, and this is not somewhere you can be.                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Categories | `needsYou`, `errors`, `agents`, `validations`, `environments`, each independently switchable. `environments` fires on a health reading's change of state or tier ([environments](environments.md#being-told)). `validations` fires when a local validation reaches `passed`, `failed` or `blocked` ([validation](validation.md)) or a remote run reaches `ended` ([remote-validation](remote-validation.md)) — the browser-driven run is minutes long and its results wait on a person to read them. `abandoned` stays quiet: there is nothing to review. `agents` is described in the panel as frequent rather than quietly defaulted off — switchable is the answer to noise, not a default nobody finds. |
| Permission | Requested only from the button, never a mount effect: every engine requires a user gesture and some refuse silently. `enabled` is written only once the browser has actually granted, so a switch can never read on and do nothing.                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Suppressed | Only while the cockpit is **both** `document.visibilityState === 'visible'` **and** `document.hasFocus()`. A notification for a row you are looking at is noise, and the point is to reach you when you are elsewhere.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

#### Proving it works

**The feature is otherwise unfalsifiable, which is the one thing about it an operator reliably hits.**
Every quiet link in the chain presents identically: a grant that was never given, a browser with no
`Notification` constructor, a desktop dropping what the browser accepted, and a fleet with simply
nothing to say all look like _no notification_. Neither of the two gates above helps — they are also
silent, and a correct suppression is indistinguishable from a broken one. So there is a button.

`sendTestNotification` (`web/src/cockpit/notify.ts`) raises one on demand and reports how far it got:
`sent`, `undelivered`, `blocked`, `unsupported` or `failed`. It skips **both** gates
`fireNotifications` applies, each for its own reason. The focus gate cannot survive a button — a press
means the window is focused by definition, so keeping it would make the test unpassable. And
`enabled` is skipped because the switch is what the operator is deciding whether to trust; a
diagnostic that answers only after you have committed to the thing diagnoses nothing.

`sent` is deliberately the weaker claim. The constructor returning is the browser _accepting_ the
notification and nothing further; whether a banner is drawn belongs to the desktop, and Do Not Disturb,
a focus mode and a per-application mute all drop it past the point the page can see. The wording says
so rather than declaring success and sending an operator to look for a cockpit bug that is not there.
`undelivered` is the engine's own `error` event arriving late to say the desktop refused it — the one
signal that separates that case from "it worked and you were not looking", and best-effort, since an
engine that drops one silently reports nothing.

**A request the browser never answers has its own wording.** `requestPermission` resolving `default`
leaves `Notification.permission` on the value it already held, so without the `asked` flag the button
is indistinguishable from one that did nothing — press, no prompt, no change, no message. Firefox is
where this bites: _Block new requests asking to allow notifications_ (Settings → Privacy & Security →
Permissions → Notifications) answers `default` with no prompt at all, permanently, and the panel now
names that setting instead of leaving a dead button.

**Decided from state, not from websocket frames.** `notifiableChanges` (`web/src/cockpit/notify.ts`)
is a pure diff of two reduced snapshots, and the needs-you half diffs the **rendered** queue —
the server's `asks`, through the same `needsYouOf` filter. Watching frames instead would have covered escalations and missed human
tasks, plan approvals and recovery, the three that arrive as one coarse `dirty` and never announce
themselves; diffing the queue covers every kind by construction and stays true when a ninth is
added. Agents notify on the **transition** into a terminal status rather than on appearing, since an
agent is in the list from the moment it spawns and a dead one stays there.

**An ended agent is named by its work, never its id.** An id says nothing to someone away from the
cockpit, so the title is the ending and the task's title (_Finished: Fix login redirect loop_) and the
body is the origin, read through `standsFor` and drawn with `refLabel`, then the agent's last note —
or, for a run that did not finish and left none, how many turns it got through. The id is the body
only when there is nothing else to say.

**A folded batch names subjects, not bodies.** Every item carries a short `name` beside its body — the
row's title, the error's message, the run's task title, the environment — and `coalesce` lists those.
A body is written for a notification standing alone; three of them joined read as noise, and an
environment's body (_Red · Solr down_) does not even say which environment it is.

**One notification per category per batch.** The diff is per subject, and that is the right record of
what is new — it is not the right number of interruptions. A cascade records thirty errors inside one
pulse and a restart fills Needs you in one go, so unfolded an operator would get thirty desktop banners
for one event and ten for one glance's worth of work, every one of them saying the same thing: go and
look at the cockpit. `coalesce` folds a batch to a
single notification per category — three subjects named, the rest counted — because what each row _is_
lives in Needs you and the error list, which is where it gets answered. A batch of one is left
as it is, tag and all. The summary's tag is the first subject's plus the batch size: stable
for the same batch, so a re-render replaces rather than repeats, and different for the next one, so a
second burst stacks beside the first instead of overwriting its count with a smaller number.

**A null previous snapshot yields nothing.** The first state after a load, a reconnect or a token
entry seeds the comparison. Without it every row already waiting announces itself at once — a storm on
exactly the deployments with the most waiting.

### The theme

A preference of the _browser_, for [Notifications](#notifications)' reason exactly, and the second thing
on this page that is not a config key: `localStorage` under `lubbdubb.theme`, never sent anywhere, no
route and nothing on the wire. Two operators on one deployment want different colours and neither is
wrong. The whole feature is `web/src/cockpit/theme.ts`, `web/src/cockpit/tokens.ts` (its derived tints in
`tokenTints.ts`), `web/src/theme.css`
and `web/src/components/ThemeSettings.tsx`.

#### What is stored

A preset id and a **sparse** map of the tokens moved off it — not a snapshot of all hundred-odd. Two
things fall out of sparseness that a snapshot would lose. Switching Dark → Light keeps three deliberate
edits, where a snapshot would carry ninety dark values into Light and produce a hybrid nobody chose. And
a token added in a later build themes itself, because an absent key means "whatever the preset says"
rather than "the value that was current when this was written".

There is deliberately **no `version` field**. Every field is validated on the way in, as
`loadNotifyPrefs` does it; a version number is a promise to write migrations for a preference cheap
enough to lose. Two degradations are worth naming because both are one line to get wrong:

- **A renamed preset** resolves through `PRESET_ALIASES`, the `TAB_ALIASES` idea from `place.ts`. An
  unknown id falls back to Dark **keeping the overrides** — landing on Dark with your edits intact is
  recoverable, a wiped theme is not.
- **A token removed in a later build** has its override dropped on load, rather than retained and
  ignored, because a retained `--foo` gets re-applied the day someone adds a token by that name meaning
  something else. The drop is not persisted until the operator saves, so upgrading, looking and going
  back loses nothing.

Values are validated against a grammar per `kind`. That is not tidiness: they are handed to
`style.setProperty`, and a custom property substituted into a property that accepts a URL is the
ordinary shape of CSS-variable injection. A colour is a hex literal and nothing else — which is why the
four overlay tokens are eight-digit hex rather than `rgba()`, since alpha is part of their value and a
colour input cannot express it in any other form.

#### The presets

Seventeen, and **Dark has no block**: Dark _is_ `:root`, which is what makes it the default with no
second copy of the palette to drift. The other sixteen live in `web/src/theme.css` as
`html[data-theme='x']`. Thirteen are ports — Solarized Dark and Light, Monokai, Dracula, Atom One Dark,
Moonlight, Nord, Gruvbox Dark, Catppuccin Mocha, Tokyo Night, Night Owl, GitHub Dark and Light — one is
Light, one is High contrast, and **Amber is not a port of anything**: a warm low-blue palette for a room
with the lights off. Amber is deliberately _not_ monochrome, which is the obvious reading of an amber
phosphor screen and the wrong one here, because this cockpit carries verdicts in colour and a green that
is amber makes a passing pipeline look like a failing one.

Each preset declares a **ground**, `dark` or `light`, on its `PRESETS` entry in `theme.ts`. It is the
one fact about a palette the picker needs before the sheet is consulted — which row to draw the tile
in — and it is declared rather than read off `--bg` because the list is drawn where the sheet is not
loaded. Fourteen are dark; Light, Solarized Light and GitHub Light are the light row.

They are CSS rather than a TypeScript table because sixteen at sixty-three tokens each is over a thousand
values: in a module they would ship in the JS bundle and nobody could review them against the sheet they
override. `html[data-theme='x']` counts (0,2,0) against `:root`'s (0,1,0), so a preset wins on
**specificity, not order** — which matters because Vite injects styles through JS in dev and extracts a
stylesheet in production.

A block declares only the tokens whose `:root` value is a **literal**; the `color-mix` ones follow from
the core on their own. That rule is not written down anywhere but the CSS itself — the test derives the
required set by reading `:root` — so adding a core token makes every preset fail until it has an answer.
Each preset is built from ~27 anchors with the tints derived by the same ratios `:root` uses, and the
ratios differ between a dark theme and a light one on purpose: 31% of a hue over a dark ground is a
border you can see, and the same 31% over near-white is a tint you cannot. What stays constant is the
contrast against the ground, not the proportion.

Four of the ports needed a value changed to be usable rather than faithful. Dracula's comment grey and
Monokai's sit at 2.4 and 2.2 against their own panels, Tokyo Night's at 2.5 and Night Owl's at 2.9 —
fine for a comment, too quiet for the secondary text this UI puts there — so all four are lifted. Every
text pair in every preset clears 3:1.

#### How it reaches the DOM

Two mechanisms, one per half of the shape, mirroring the split VS Code makes between a theme
contribution and `colorCustomizations`:

- the **preset** is `data-theme` on `<html>`, because the palettes are CSS and a block wins on
  specificity;
- the **overrides** are inline custom properties on the root element, because only those express a
  sparse set — one `setProperty` per moved token.

The default preset **removes** the attribute rather than writing `dark`, so each theme has one spelling
in the DOM, for the reason `placeQuery` omits defaults.

`applyTheme` visits **every** registered token, not only the overridden ones. That is what makes it
idempotent and two-way: applying a draft that has dropped a token clears it, where tracking what was set
last time would leave a reverted edit standing — the bug that makes live preview one-way.

#### Before the first paint

Vite extracts the stylesheets to a blocking `<link>` and `main.tsx` is a deferred module, so the browser
can paint `body{background:var(--bg)}` from `:root` well before any of our code runs. Applying the theme
from the bundle therefore shows a dark frame and then a light one, on every load, to everyone not on
Dark. So `web/index.html` carries a **classic inline `<script>`** in `<head>`: synchronous at parse time,
before `<body>` exists.

It is a second implementation of "apply", and that is the cost of the feature. Two things contain it. It
knows the storage key and nothing else — no registry, no preset list — so it never needs editing when
either grows; and `applyTheme` runs moments later and _does_ filter against the registry, so a stale
override the script over-applies is corrected rather than needing to be kept in step. What has to stay in
step is the key, and `test/cockpitTheme.test.ts` asserts the HTML names the string `THEME_KEY` exports.
Renaming it otherwise leaves the script reading a key nothing writes, and the only symptom is a flash of
dark nobody can attribute.

`applyTheme` is then called once at **module scope** in `main.tsx`, not from a hook: `<StrictMode>`
double-invokes effects in dev, so a mount effect with a cleanup would apply, revert and apply again.

#### Paper is not a theme

The print block restates every literal colour token, and the mechanism is worth understanding because it
is what the rule rests on: it declares them **on `#print-sheet`**, and a declaration targeting an element
beats any inherited value — including an inline one on `<html>`. So the theme cannot reach paper. That
only holds for tokens the block actually restates, though: with Monokai or Dracula live, an unrestated
warm tint prints as a dark smudge on white.
So paper owes every literal an answer exactly as a preset does, and is held to it by the same test.
`theme.css` names no class selector at all, and in particular never `#print-sheet`.

#### The section

Live preview: a change applies to the whole cockpit as it is made, with **Revert unsaved** and **Save**.
"Revert unsaved" rather than "Revert" because with the preview already applied, "Revert" is ambiguous
between "undo my edits" and "back to the preset" — the latter is a third control, **Reset to ‹preset›**,
which sits beside the picker rather than in the save bar because it is a statement about the preset and
not about the edit.

Three things about the drawing that are decisions rather than details:

- **The picker writes the DOM, React does the bookkeeping.** `onInput` calls `applyToken` straight to
  `documentElement.style` — that _is_ the preview — and `setState` only so the rows and counts redraw.
  React never sits in the drag path. It must be `onInput` and not `onChange`: Chrome fires `change` on a
  colour input only when the picker is dismissed, so `onChange` alone gives no live preview at all.
- **Leaving the section with unsaved edits keeps the preview**, because the whole point is to go and look
  at a real goal page in the theme you are building. So the applier is a plain call and **never an effect
  whose cleanup reverts it**, and the bar states the cost: a reload drops them. Saving is not a visual
  event — the colours are already on screen — so the bar has to make a statement, or a Save that appears
  to do nothing gets pressed twice.
- **The bar's statement is carried off the section by a dot on the Config row.** The bar lives on the
  Theme section and the preview does not, so once you leave, an unsaved theme is drawn exactly like a
  saved one and nothing says an edit is pending — the cost stops being visible at the moment it starts to
  matter. The section publishes `dirty` to a module store in `theme.ts` (`setThemeUnsaved`), which
  [the bar's menu](#the-bars-menu) and the Theme tab inside Config read through `useThemeUnsaved`. It is
  a module store and not React state because the two ends are not in one tree, and it is **not** on
  `Place` and **not** persisted: an unsaved edit is a fact about this tab, not a destination, and a flag
  surviving a reload would mark a draft the reload dropped. The publishing effect has **no cleanup**, for
  the same reason the applier has none — unmounting the section must not clear the marker. A dot rather
  than a count on every surface, because what is pending is one edit however many tokens it moved, and
  Config carries no value at all.

  **It reaches the menu's own button as well as the Config row inside it** — `MenuEntry.pending` is what
  the row draws, and the button's flag dot reads it beside the tones: a mark visible only once the menu
  is open would be invisible one fold further in.

- **The dirty sentence never counts zero.** A preset change sets `dirty` but moves no token, so
  "**0** tokens changed · unsaved" would read as "nothing pending" and be left unsaved. With no
  token moved the bar names the preset instead: `Preset ‹label›, unsaved — a reload drops it`.
- **The picker is two rows of tiles and one caption.** A tile carries the four swatches and the name
  only, and the tiles sit in a Dark row and a Light row by the preset's `ground`. Nine cards with a
  blurb each fitted above the token editor; seventeen did not, and a picker that pushes the editor off
  the screen has made the page about choosing rather than tuning. The blurb is drawn once, beneath the
  rows, for the preset that is on — and stays on every tile as its `title` — because the question the
  picker answers is "which one", and the blurb is the answer to "what is it" about the one you chose.
- **The tokens are a card per group**, a row each: the label, what moving it changes, the property's name,
  the value and the reset. A moved row is tinted. A value is marked as refused only where the operator
  typed it: a preset's own value may be a `color-mix(…)`, which the picker cannot express and which is
  not a mistake.
- **A preview card cannot lie about its preset.** Each preset block in `theme.css` carries a second
  selector, `[data-theme-swatch='x']`, and a card is a `<span>` with that attribute whose swatches read
  `var(--bg)` and friends — so a card's colours arrive through the same declaration block as the theme.
  Dark has its own four-value block for this and only this: with no rule to match, the Dark card would
  inherit whatever theme is live and draw Monokai's colours while offering Dark. Those four values are the feature's only real
  duplication, and the test holds each against `:root`.

Each row names the property as well as labelling it, because `--panel-2` is what appears in a bug report
and a label alone cannot answer "which token is that". It also carries one line of _what will change_,
which is the question a colour picker actually raises. The registry (`tokens.ts`) holds all three, and the
reset control is drawn only on an overridden row — a hundred disabled buttons is furniture. Search covers
name, label and reason together, since someone typing "border" and someone typing "the line between two
cards" are both after `--border`. Radii and typefaces are in as well as colours: the two halves of the
cockpit disagree about corners today (`--r-*` are all `0`, `--cn-r` is `8px`), and the theme page is where
that becomes choosable.

Not on `Place` — see [the address bar](#the-address-bar). Deliberately untested: whether a colour _looks_
right. There are no WCAG assertions in the suite and no screenshot diffing, and the section offers the operator no opinion about what they pick.

### The CI policy tab

The ordered `ci.checks` rules as the running server has them: the glob, the **effective** `states`, the
**effective** `onFailure`, its `guidance` and `urgent` flag, numbered so "first match wins" is
readable. It is a table: states are words, and the routing is the one tag on the row. A rule that
omitted `onFailure` is drawn as `ignore` and said to have **inherited** it — an
operator reading the config file sees an absent field and has no way to know the omission means "leave
it alone" rather than "fall through to the default". `states` is marked the same way, and a rule that
watches `pending` without `failing` says so explicitly: a failure of that check falls through to a
later rule, which is the one consequence of `states` an operator would not predict from the file.
Below the table, the routing a failing check matching **no rule** takes: `dispatch` — and the note that
a check in any other state matching no rule does nothing, since watching one is opt-in per rule. Under
Azure, the branch-policy kinds and the mode each is surfaced under follow, marked default-or-chosen.

An empty policy is a full answer rather than a blank tab: no rules means every failing check takes the
unmatched routing, and the tab says so.

Every effective value is computed by `describeCiPolicy` on the server
([http-api](http-api.md#get-apici-policy)) — the component asserts nothing of its own about the policy, so
it cannot claim a routing the dispatcher would not take. Read-only, and deliberately: `ci.checks` is an
**ordered** rule list where the order is the semantics, so a rule editor is its own shape and its own
decision. The config tab saves the list _whole_.

### The MCP tab

`web/src/components/McpTab.tsx`, reading `GET /api/mcp` ([http-api](http-api.md#get-apimcp)). How the
operator points their **own** Claude Code at this harness, in the three steps it actually takes:
[install the plugin](#the-plugin), ask for something with `/lubbdubb:check 284:C` (and the other ten
skill names beside it), and what the channel can do when it answers.

**The tab exists because the one manual step in an otherwise unconditional channel had nowhere to be
read.** Every start binds the socket, mints the credential and rewrites the plugin bundle; the
operator's half — registering the channel ([tool-channel](tool-channel.md#the-desktop-channel)) — belongs
where somebody looks, not in a boot line that has scrolled away. A channel nobody registered fails the way this repo's sharp edges do — every _Open in Claude Code_ link
reaches nothing, and a harness that never asks for a check to be run here looks exactly like one that
has no checks needing it. The step is a button, and neither the tab nor the boot log offers a hand
command: a registration typed beside the plugin's is a second server of the same name.

**Nothing on the tab is written down in the cockpit.** The credential path and the tools come from the
channel itself — see [http-api](http-api.md#get-apimcp) for why each is asked rather than composed — and
the plugin's state from `GET /api/plugin`.

A channel that is not listening is said so, above the steps: the stable socket is refused when another
harness already holds it, and the honest answer is what the tab draws rather than a plugin whose tools
would connect to the other one.

### The plugin

**Step 1 is `PluginStep`** (`web/src/components/PluginStep.tsx`), over `GET /api/plugin` and
`POST /api/plugin/install` ([http-api](http-api.md#get-apiplugin), [tool-channel](tool-channel.md#installing-it)).
It draws a status line — installed and current, installed at an older build than this harness has,
not installed (naming the bare `/lubbdubb` skill when it is still there, which the links do not
call), or could not tell, with the reason — and, unless the plugin is current, an **Install** or
**Update** button (an `AsyncButton`, so a refused press flashes and says why). The press shows each
step the desk ran with its tick or cross and the failure's own line, and the status the install answered
with replaces the one on screen. **The tab and the band share one reading** (`usePluginStatus`): each
fresh read spawns a `claude` on the harness, and the band must drop the moment the tab's press lands
rather than at the next reload. The foot names what the click runs and where the bundle is written, so
an operator who would rather run the CLI by hand has what they need.

**The band is `PluginBand`** (`web/src/console/PluginBand.tsx`), drawn under the top bar on **every**
console page while the plugin is `missing` or `stale`, with a button to the MCP tab. Every deep link in
the cockpit ([below](#opening-the-operators-own-claude-code)) calls one of the plugin's skills, so a
missing plugin is not a configuration detail on one tab: it is every _Open in Claude Code_ on every
page doing nothing, and the band is where that is said before somebody presses one. **`unknown` draws
nothing.** It means the CLI could not answer, not that the plugin is absent, and a band that cried
_not installed_ whenever `claude` was slow to start would be the one everybody learns to scroll past.

## Data flow

One state object, one socket.

- `api.getState()` fetches `/api/state`. The whole UI renders from that object.
- A WebSocket connection delivers events. `dirty`, `world:changed` and `world:events` each trigger a
  refetch; `cycle:end` also resets the heartbeat countdown anchor.
- **`control:changed` triggers no refetch at all.** `ControlState` is exactly `{cap, paused}` and the
  frame carries both, so the cockpit applies it to the state it holds — pushing the fleet cap costs
  no request. ([http-api](http-api.md#controlchanged-is-the-delivery-not-a-signal-to-fetch))
- **A refetch asks for the sections the signals named.** A `dirty` carries `sections`, or carries none
  and means all of them ([http-api](http-api.md#sections)); the answer is a `Partial<AppState>` that the
  cockpit **merges over the state it holds**. That merge is the whole reason sections cost the
  presentation layer nothing: the cockpit's state stays one complete `AppState`, so `buildViewModel`
  and every surface under it go on receiving a whole object and never learn that anything arrived in
  parts. `refUrls` is merged rather than replaced — a ref's URL is stable, so an entry can only go
  stale by being absent, and a ref learned in one patch has to survive the next.
- **Refetches are coalesced** (`scheduleRefresh`, `REFRESH_COALESCE_MS`): at most one request in
  flight, at most one queued behind it, and a short trailing window so a burst collapses into one. The
  server pairs a `dirty` with almost every specific frame, so one pulse alone is four signals, and
  `agents.on('files')` fires once per file an agent writes — fetching per signal made the request rate
  a function of agent tool-call volume. The queued refetch **always runs**: coalescing may merge the
  signals in between but must never drop the last, or the cockpit settles on a state older than what
  it was told about. The initial fetch on mount is immediate, not delayed, and asks for everything.
- **Coalescing widens, never narrows.** The pending request is the **union** of what the merged
  signals named, and becomes "everything" the moment one of them names nothing. A signal that lands
  while a fetch is in flight is recorded before the early return, so it belongs to the queued fetch
  rather than being lost — narrowing past something a signal reported had moved is the one silent
  failure this machinery can have.
- **An operator's own write is followed by a full refresh**, through the same coalesced path — see
  [One refresh per click](#one-refresh-per-click). A click can move anything — a watch toggle
  re-decides pickup, a job lands in the queue and on the graph — and unlike a socket signal there is
  nothing on the client that knows what it touched. Sections are for the fleet's own chatter, which is
  what there is a lot of.
- `agent:output` frames go to the [live feed](#live-agent-output), not to React state.
- The WS client is held in a ref so subscribe/unsubscribe survives effect churn, and it reconnects on
  its own. It opens `ws(s)://<host>/ws` and **auto-reconnects with exponential backoff** on an
  unexpected close or error, **re-asserting its subscriptions** on the new socket — so a drawer left
  open across a dropped connection keeps receiving output rather than going quietly dead.
- **A reconnect re-reads everything, including the readings no event announces.** `reconnectWatch`
  (`web/src/cockpit/reconnect.ts`) marks the transition back to connected after a drop — never the
  first open, which the mount fetch already covered — and that transition schedules a full refetch
  and fires `lubbdubb:config-changed`, the one signal the setup reading and the Config page listen
  on. Without it a **restart** is the silent case: the socket that carried `config:changed` is the
  socket the restart closed, and the process that comes back has no change to announce, so the
  pending-restart card and the setup check that sent the operator to it go on saying the file is
  ahead of the process — of a process that is now running exactly what the file says. Everything
  else recovers on the next pulse's `dirty`; those two are fetched nowhere else, so they stayed
  wrong until a browser reload.

The drawer subscribes to full output on open and unsubscribes on close or switch.

### One refresh per click

**An action resolves when the refresh it queued has landed, and that refresh is the coalesced one.**
The bound actions (`useCockpitActions`) follow a write with `scheduleRefresh()` — the coalesced path,
asking for everything — rather than a `refresh(null)` of their own. The action's refresh and the
`dirty` the route broadcasts a moment later fall into one coalescing window, so a click fetches the
snapshot once; a direct call would bypass the coalescer and fetch it twice. `scheduleRefresh` returns a
promise that settles when the refetch covering that call has finished — the one its coalescing window
fires, or, if a refetch was already out when it was called, the queued one after it, since the
earlier request was sent before the write it follows. Every action awaits it: `then`, and the one
action that returns a value (`saveWatchCheck`). So `AsyncButton` holds its spinner
until the drawn state reflects the write; settled on the POST alone, a one-shot button re-enabled on
the stale state and a second click sent the request again. The promise settles on a failed refetch
too — `refresh` swallows the failure — and on unmount, so no button is left pending for ever. The
route does not hold its reply for a cycle ([http-api](http-api.md#routes-reply-before-their-cycle)), so
what the button waits for is the write and one snapshot, never a provider read. `actions.refresh()`
is the direct, uncoalesced refresh, for a caller that asked for nothing but the fresh state.

**A stale answer is dropped, not drawn.** Requests are numbered as they are sent (`RefreshOrder`,
`web/src/cockpit/refreshOrder.ts`), and `accept` gives each answer a verdict. A sectional answer is
drawn if some section it carries has not since been answered by a newer request, and dropped if a
newer whole answer has landed. A whole answer is dropped if a newer whole one has landed — and if
any section has been answered by a newer request it is **not drawn but asked for again**: drawn, it
would replace the whole state and regress that section to the older reading. Without the numbering
the mount fetch, `actions.refresh()` and the coalesced refetch could overlap, and whichever answered
_last_ won, however old it was.

**The re-request is bounded.** `useStateFetch` sends at most one at a time: while it is out, a stale
whole answer — including its own, if sectional answers kept landing past it — is dropped rather than
asked for again, so a stream of sectional refreshes cannot keep the cockpit refetching the whole
snapshot. What a dropped whole answer carried arrives with the next whole refresh, which every
`cycle:end` asks for. The re-request runs inside the refresh that triggered it, so a click's promise
settles only once it has landed.

### Live agent output

**Output lives outside React state**, in `LiveFeed` (`web/src/cockpit/liveFeed.ts`): a small
external store the socket handler writes and `useSyncExternalStore` reads. A frame wakes only the
components that read the feed: `useAgentOutput(id)` in the open drawer reads its agent's scrollback
(capped at ~1M characters), and nothing else re-renders. Held as root state, every chunk of an
agent's output would re-run the whole view model and re-render every surface — on a busy fleet,
several times a second, a lag an operator feels on every click. The server sends output only to the
socket subscribed to that agent, and sends no per-agent line to anyone else
([http-api](http-api.md#server-events)).

### The clock

**The view model is two layers: the state view, and the liveness laid over it.** `buildStateView`
derives everything the snapshot and the place decide — the rows, the asks, the pages — and
`useCockpit` memoises it on exactly those inputs (the state, the place, the setup reading, the applied
fixes and the goal's agents), never on the time. `withLiveness(view, { now, connected, lastPulseAt })`
adds the three values that move on their own — a tick, the socket dropping or rejoining, a
`cycle:end` — and nothing in the state view reads them, so any of them changing builds one small
object and every derived collection keeps its identity: a `useMemo` keyed on `view.state`,
`view.needsYou`, `view.upNext` or `view.live` (the Work tab's, for one) holds across them. A
`cycle:end` therefore rebuilds the state view once, for the refetch it triggers, not again for
`lastPulseAt`.

**The view's own clock ticks every ten seconds** (`VIEW_CLOCK_MS`). `view.now` feeds about a hundred
relative times across the cockpit — "4m ago", "in 2h", a stale chip — which read the same at ten-second
grain, and threading a per-second clock into each of them would be a hundred leaf hooks. The values
that do count seconds read `useNow(1000)` themselves, in the leaf that draws them. `useNow` reads one
shared ticker per interval (`web/src/hooks.ts`), started by its first reader and stopped with its
last, so a fleet of `<Elapsed>` rows ticks on one timer and in one commit a second rather than one
out-of-phase timer per row:

- **the scan countdown** in the top bar, from `nextPulseIn(interval, view.lastPulseAt, now)`;
  `lastPulseAt` is reset by each `cycle:end`;
- **a running span** — an agent's, a readying action's or a desk run's "for" — drawn by `<Elapsed>`
  (`web/src/components/Elapsed.tsx`), which ticks only while the span is open.

- **a countdown** — the escalation's "done in", a stall's or an ejection's `timeLeft`, the bot-PR
  page's next read, a schedule's next run — drawn by `<TimeLeft>`, `<UntilTime>`
  (`web/src/components/Elapsed.tsx`) or a leaf of the panel's own;
- **a running clock inside a panel** — the local run's "Starting / up m:ss", a tenant command's
  elapsed time and its "Nothing printed for", both read through `<Elapsed>` or the panel's own
  `useNow(1000)`.

**The rule: anything that shows seconds, or polls or times out faster than the view clock, reads its
own clock.** A second-grain value drawn off `view.now` sits still for ten seconds, and a poll keyed on
it — `Math.floor(now / POLL_MS)` — runs every ten seconds whatever `POLL_MS` says. So the local run's
output tail and the tenant command panel's output poll read `useNow(POLL_MS)` / `useNow(1000)`
themselves, which keeps them at the two seconds [local-runs](local-runs.md#the-cockpit) and
[remote-validation](remote-validation.md#what-the-gate-shows-while-it-runs) state. The one second-grain reading
left on `view.now` on purpose is an age — `relTime`'s "12s ago" — which steps in tens for the first
minute: an age says when something happened, not that a clock is running, and a hundred leaf timers
for it would be the cost the coarse tick exists to avoid.

## The agent drawer

`AgentDrawer` opens beside the page for one agent, asked for by `actions.select(id)` from wherever an
agent is drawn — the Fleet card, a goal page's part cards, the escalation card's own way in.

**The transcript is polled every five seconds while the run is live, and the poll is the load-bearing
half of how the pane moves**. The socket delivers an agent's output the moment it happens, but only
what it produced _since this drawer subscribed_ — so what arrives there is a suffix of a stream whose
earlier part came from `GET /api/agents/:id/transcript`, with no marker joining the two. Preferring
the socket buffer once it is longer than the fetched seed would show a run opened mid-flight as a
**frozen pane**: the socket would have to deliver more bytes than the entire transcript before it
before anything moved, which on a long run is never.

So the seed is re-read on a five-second timer, and the route is
[ranged](http-api.md#get-apiagentsidtranscript) — each poll names what the drawer already holds and
is answered with the tail, so a quiet run costs an empty string rather than the whole record. The
socket buffer is preferred where it is **safe**, which is exactly when the transcript was empty
when the drawer opened: the socket then carries the stream from its first byte, the two strings are the
same, and the pane moves at the speed of the agent rather than the timer. Anywhere else it is ignored
— appending a suffix to a prefix across an unknown gap would draw output that never existed.

Two things about the timer are deliberate:

- **It stops when the run does.** A finished transcript never grows again, so a closed-out agent left
  open on the glass is not a request every five seconds. A first read that has not landed yet is
  retried regardless of status, so a drawer opened on a slow response still fills.
- **A status change does not restart it.** `running ⇄ waiting` is every question an agent asks, and
  keying the seed effect on liveness would drop the buffer and reseed the pane on each one — every
  expanded tool call folding shut mid-read. Liveness is read through a ref inside the tick instead.

**The transcript pane is HTML, not a terminal.** What reaches the cockpit is already legible text in
every mode (`renderBlocks` output, or settled PTY session-file text), never raw TUI bytes, so it renders
into a scrollable `<div>` with `white-space: pre-wrap; overflow-wrap: anywhere`:

- Words wrap on their boundaries and the browser scrolls natively.
- The pane sticks to the bottom **only when you are already there**, and offers a "New output" jump pill
  otherwise, so a full-rewrite frame does not snap you away from where you were reading.
- The text is selectable.

The one terminal feature it reproduces is SGR colour, via the pure parser in
`web/src/components/ansi.ts` (`parseAnsi` / `ansiClass`, tested in `test/ansi.test.ts`), which handles
the five codes `renderBlocks` emits and threads the active style across streamed deltas.

**The pane is a component, `TranscriptPane`, and every surface showing a session's output draws it
there.** It is not the drawer's private business, because what a session emits is `renderBlocks` output
whoever is watching it: the local run panel's tail is the same bytes off the same `output` event
([local-runs](local-runs.md#the-cockpit)), and a `<pre>` would show an operator the SGR escapes raw,
with every tool call at full length, on the one surface there is to read when a bring-up did not
work. That is not a plainer rendering of the same text, and nothing in `check` has an
opinion about it: it compiles, it renders, and it is unreadable. The component takes the text, a
`streamId` naming which stream it is, and an aria label; `compact` on its wrapper caps it for a panel
rather than letting it fill a drawer.

**A reseed is any text that is not an extension of what was written**, as well as a `streamId` change.
The drawer's buffer only ever grows, so this is the agent-switch case there — but the local run's tail
is a rolling two hundred lines, and once it rolls, every poll drops lines off the top. That reseeds,
which is correct: those lines are gone. The cost is that the blocks come back collapsed while a
bring-up is still printing, and it is the right trade — the pane sticks to the bottom, and what is being
read at that moment is the newest output rather than an expanded call from four minutes ago.

### Tool calls fold out of the way

The pane is read to follow an agent's **reasoning**, and tool output drowned it — one `grep` filled the
view and pushed the thinking into fragments. So a tool call renders as a **collapsed block**: one dim
line carrying the time it started, the tool name, its one-line input summary, and — folded off the
result line — the time it returned and the `· N lines` suffix ([runtime](runtime.md)). Clicking
it reveals the output. Prose reads continuously between them.

The two times on that one line are the answer to "is this still going": a call with no result under
it has been running since the time it names, so the pane does not look the same whether an agent is
thinking or died an hour ago. Nothing derives a verdict from them — they are read, not judged,
for the same reason `Agent.notedAt` is (the longest quiet stretches are the long test runs).

- **An error result is never collapsed.** It opens expanded and red, because a failure that hides is
  worse than one that takes up space.
- **Expansion is DOM-only state.** A reseed — an agent switch, or a non-append change to the buffer —
  rebuilds the pane with every block collapsed. Nothing is remembered per tool call.
- **A result folds into the call above it only when that call is unambiguous.** Two tool calls with no
  result between them means the agent fired them in parallel, and the stream carries no ids to pair
  them by; each result then renders as its own standalone collapsed block rather than being attributed
  to the wrong call.
- **The stamp is part of the marker the parser matches.** `TOOL` accepts an optional leading
  `[HH:MM:SS]`; a mismatch there does not misrender, it silently stops folding, which is why the
  round-trip tests below feed stamped output too.
- **Text carrying no markers renders as plain prose** with nothing to collapse — an older transcript,
  or a settled session whose records the tail could not label. Both runtimes write the same markers
  ([runtime](runtime.md)), so this is the degraded case rather than a mode.

The structure is found, not shipped: the transcript is still a flat text stream, and
`web/src/components/transcriptBlocks.ts` (`feedBlocks`, pure, tested in `test/transcriptBlocks.test.ts`)
recognises the labelled lines the server writes and emits DOM operations the pane applies. Its tests
feed it **real `renderBlocks` output**, so the writer and the reader of those markers cannot drift apart
quietly. A partial trailing line is held in parse state — a marker split across two deltas must not
half-parse — and rendered separately so streaming text is still shown while it arrives.

**No xterm remains anywhere.** The browser-side `@xterm/xterm` and `@xterm/addon-fit` went first, and
`@xterm/headless` went with the server-side screen-scraping it existed to do.

Under the origin block, the drawer shows **why this run was dispatched** and, below it, **how it was
launched**: one wrapping row of small facts, each a label and a value. It carries the `agentModels`
profile the run's rule resolved to at dispatch — model, effort and the profile name with its source —
and the **permission mode** the agent was handed. Every one of them is read off the task row rather
than re-derived from config, so what is shown is what argv actually carried: the policy
moves, and a finished run must keep saying what it was dispatched under.

The permission mode is stamped on the task at dispatch as the **effective** one — the profile's own
`permissionMode` where it names one, and `agentPermissionMode` otherwise — because a run whose mode is
shown only when a profile overrode it reads as if it had none, which is the posture question an
operator opens a finished run to answer. A row is drawn quieter than the dispatch reason above it,
because it is context rather than the thing the drawer was opened to read, and the model half is absent
entirely on a deployment that assigns no models. The policy itself is visible in the running-config
panel, under **Agents** — [configuration](runtime.md#model-assignment-by-rule).

**On a live run the row ends in a `ProfilePicker`, and picking from it lifts the agent onto that
profile** ([http-api](http-api.md#post-apiagentsidprofile),
[runtime](runtime.md#lifting-a-live-run-to-another-profile)). It is the same control the queue
ends its rows with and the same choice, made at the other moment: Up next prices work nobody has
started, and this prices work an operator is **watching go wrong** — which is when a mis-priced job
actually announces itself, an hour into a conflict that read as mechanical. It sits beside the model
and profile facts and not with respond/interrupt/kill below, because the reading that makes an operator
reach for it is right there: this run is on `fast`, and it is not going to get there.

The empty option reads "Lift to…" rather than naming a fallback — there is nothing to fall back to
once a run is going, and clearing it would mean nothing. Picking the profile the run is already on is
not sent. The press replaces the agent, so the drawer follows the snapshot onto the successor row
rather than holding an id that no longer names anything live, and the picker then reads the new
profile with its `· pinned` source beside it. Like every other `ProfilePicker`, it draws nothing on a
deployment with no `agentModels`.

The drawer also shows the artifact chips, the **files changed** list, and offers respond, interrupt
and kill.

The files list is **fetched by the drawer**, on open and again on its five-second poll while the agent
is live — `GET /api/agents/:id/files` ([http-api](http-api.md#get-apiagentsidfiles)), the same seam and
the same beat as the transcript above. It came off `/api/state`, where a fleet-wide `files` list was
87% of the payload and existed so that this one panel could take one agent's slice of it in the
browser; `filesByAgent` is gone from the view model with it. Nothing else drew it.

**A usage-limit park replaces the reply box rather than sitting behind it.** An agent in
`parkedOnLimit` draws an amber notice above the transcript — the row's own reason, naming the window
and its reset — with **Resume** in it, and the reply box is gone for as long as the park is: the
process usually went with the limit, so typing there would reach nothing, and there is no question at
the other end of it to answer. Amber rather than red, because nothing failed. Kill stays where it is:
resume must not be the only thing an operator can ever say to a park.

## The plan sheet

`PlanModal` (`web/src/components/`) is the whole decomposition, on demand — the record of what was
agreed, not just the question that was asked: "show me the plan for #231" works at any time, before
or after it is answered, not only while the approval card is up.

**It is a page** ([How a surface opens](#how-a-surface-opens)), drawn in the console's place under a
crumb back to the goal or tab it was opened from, as one centred card at reading width, opened through `viewPlan(planId: string | null)` on
`CockpitActions`: one implementation, reachable from whichever surface mentions the plan. The head,
the rail and the decision bar stay put while the plan scrolls between them. Its sections are divided by
a rule each and carry no frame of their own, and the page has one filled button: the approval.

**One scroll with an anchor rail** (`PlanRail`), not tabs. A tab is a thing a reader has to know to
click: the write-up behind one would make the most considered thing a planner wrote the part least
likely to be read. The rail jumps to Verdict / Proof / The shape / Parts / Validation / Caveats / Write-up, and
scrolling reaches all of them anyway. The head, the rail and the decision bar are fixed and the middle
scrolls between them, because a plan is read _while_ deciding and the verdict buttons must not scroll
away from the part being read.

**The rail goes amber where something is being asked for.** Three do: `In short`, which counts the
choices still to answer, `Caveats`, which carries a ticked/total count and stays amber until the last
box is ticked, and the _What changed_ button on the right when a change is waiting on the operator. The rail is otherwise navigation, so the tint is the
only thing on it that means "not done", and it is what a held Approve points back to — the checklist
sits in the scroll, and an operator who has not scrolled that far would otherwise have a disabled
button and nowhere on the sheet saying where the boxes are.

### The verdict band

`diagnosis` and `approach` **side by side**, not stacked: stacked, a long "what's wrong" would push
"what we'll do" off the first screen, and the two answer different questions. `verification` sits under the
approach, labelled _How we'll verify it_, since how the goal is checked is part of what is being agreed
to — not _How we'll know it worked_, which is the [watch hint](#the-watch-digest)'s. **`evidence` is not
drawn here.** The band is the plan in the reader's own terms, and a list of file paths under
"what's wrong" is the one thing on it that only somebody with the checkout open can read — it
crowded out the prose that everybody can. The citations stay on the plan record and in the
write-up; the sheet's verdict band states the diagnosis and nothing else.

**`reason` is a caption, not a heading.** Once `approach` carries the summary, the split justification
renders as one muted line above the map — _"Split this way because: …"_ — because that is the size of
the question it answers. On a plan stored **before** `diagnosis` and `approach` existed both are null
and `reason` falls back to the headline under the label it always had ("Why the planner split it", or
"The approach" on a one-part plan). The fallback is why the fields are separate rather than `reason`
being retargeted: a stored plan keeps meaning what it meant when it was written.

### The proof band

`ProofBand` (`web/src/components/ProofBand.tsx`), directly under the verdict band, because it is the
other half of it: what we'll do, and what would show that it worked. Four cells, one per way a goal is
shown to work — the checks a person runs ([validation](validation.md)), the browser areas a test part
covers ([remote-validation](remote-validation.md#browser-coverage-is-a-plan-part-and-it-holds-the-goal)), the
post-deploy watch ([post-merge](post-merge.md)) and the state queries
([remote-validation](remote-validation.md#queries-are-per-goal-harness-held-and-never-committed)). All four are
decided in one sitting, by one planner, in one document, so they are read in one place.

**One of them is drawn nowhere else.** A part's `coverage` is what an area is declared on, it is
what holds the goal until the spec merges, and the operator at the approval gate, whose strike is the
pressure valve that makes the hold safe, has to see the thing they are being asked to approve. Every other cell restates something a section below already draws; this one is
the reason the band exists.

**It counts and it jumps, and it draws no row of its own.** Each cell lands on the section that holds
its rows — `manual` on the validation digest, `suite` on the parts, `watch` and `state` on their own
digests — so a number on the band and the rows it stands for cannot disagree, which a second rendering
of the same checks a screen higher would be free to do.

**A cell with nothing declared still draws**, its count in grey, and says which nothing:
_no test part_, _no watch declared_, _no state query_. This is [post-merge](post-merge.md#declaring-nothing-is-a-legitimate-answer)'s
rule one surface up — nothing declared is a third fact and not a synonym for clean — and drawing only
the cells that had something would invert it, since a plan would read as a fuller proof the less its
planner wrote.

**The manual cell counts checks with no `area`, not every check.** A check whose test plan names an
area in a `suite` step is the suite's to answer, and counting it in both would tell an operator that
more work is theirs than is. It follows that the two cells do not sum to the validation card's total,
and that is the split being stated rather than a discrepancy
([remote-validation](remote-validation.md#how-a-check-comes-to-have-an-area)).

The rail's `Proof` tab carries the four counts in the order the cells are drawn.

### The map

`PlanMap` draws the decomposition as a graph — the one thing about a plan only a picture can carry,
and the one that is expensive to get wrong, since the stack edge decides which branch each part is cut
from. It is the cockpit's only drawing.

- **Waves left to right, one column per `depth`.** The depth is the server's own (`partDepth`, shipped
  on `PlanPartView`) rather than one computed in the browser: a second implementation could draw a
  rejoin in a wave before the thing it waits for, be internally consistent, and disagree with what
  actually runs.
- **Two edge kinds, drawn differently because they mean different things.** One dependency is a
  **stack** — solid, work flowing along it, the part starting as soon as that sibling pushes. Several
  is a **rejoin** — dashed, because nothing flows down any single one of them and the part waits for
  every one to _merge_. An operator who reads a rejoin as a stack expects work to start far earlier
  than it will.
- **An edge that skips a wave is routed along a bus below the diagram.** Drawn directly it would pass
  through whatever sits between its ends, and a line crossing a node reads as an edge _to_ that node —
  exactly the wrong reading on the rejoin that needs it.
- A **human step** has a dashed accent border and no status stripe. Status is a 3px stripe rather than a
  fill: a fill dark enough to read on is a fill too dark to tell apart.
- Clicking a node scrolls to that part's card and marks it, which is what makes the map a way _in_
  rather than a second place the same facts are stated.
- **Every fill and stroke the map draws is stated in `.pm-*` rules of its own.** SVG inherits none of
  the document's colours: a shape with no rule for its class takes the UA default, which is a black
  fill on a `<rect>` and on a closed `<path>` — so a missing rule does not render an unstyled map,
  it renders black slabs with the lettering invisible inside them, and the drawing that carries the
  split's whole argument carries nothing. The classes are drawn from the same token family as the
  rest of the sheet ([tokens](#tokens)): a node's ground is `--panel-2` on a `--border` stroke, its
  status stripe the hue of its tone, edges and arrowheads `--border`.

### What the parts meet on

Under the map, the plan's `interfaces` are drawn as a list: each signature, where it lives, the part
that makes it and the parts that use it. Under the map because the map shows how the work is cut and
this shows what the cuts meet on, and both are read before approving. Drawn only when the plan declares
any, so a plan without a prototype looks as it did. →
[planning](planning.md#the-prototype-and-the-interfaces)

### The parts

Each part carries its prose `scope` under the heading **what this achieves**, `size`, its
`acceptance` as a plain list under _done when_, its status, its PR, its "Up next" queue state
(`unapproved` / `capped` / `▶ now`), and the stack edge spelled out as a sentence — a rejoin says
_both_ out loud, which a `dependsOn[0]` rendering structurally could not.

**The explanation is what the part achieves, not what it edits.** Leading with `touches` as path
chips would answer a question about the diff to somebody who is deciding whether the work is the
right work. `touches` rides in the part's prompt and is what scope drift is measured against — it is
only not the sentence the reader is given. For the same reason `rationale` ("why its own PR") is not
drawn: the split is the map's argument, made once and in a picture, and repeating it per part would
put the mechanics of the decomposition where its purpose belongs.

**Acceptance is read-only here.** The criteria say what the part is judged done by; the sheet does
not settle them, so there is no tick to click. A checkbox invited a reader deciding whether to
approve a plan to record a judgement about work that has not been done
([planning](planning.md#acceptance-ticked)). **Scope drift** draws under a part in red when its agents
wrote outside what it declared — the plan disagreeing with reality, which is the thing the surface
exists to surface.

**A part's atoms draw under it, read-only.** Where the planner declared them
([planning](planning.md#atoms--the-pieces-a-part-is-made-of)), each atom shows its title, its intent,
what it would touch, what it is done when, and the routes the planner rejected and why — the last of
these drawn as what it is, a reason from before any code existed, rather than as a claim about what
the code does. There is no control in the block: reading the plan and rearranging it are two
different sittings, and the grouping is changed on [its own surface](#regrouping-the-atoms) rather
than half-offered here. A part with no atoms draws its card without the atoms block, which is every part
of every plan written before atoms existed.

Its heading is two lines: the title, slug, status, pull request and queue state, then what it changes,
its kind and size, and its model. Status and queue state are tags; kind and size are plain text, because
they are facts and not states.

**A part in review carries a restart**, on the second of those: a two-step `ConfirmButton` that closes the
pull request, drops the branch and puts the part back to `ready`
([planning](planning.md#restarting-a-part)). Offered only on `in_review`, which is exactly the state that
means an open pull request with no agent running — the other states are refusals the route would have
to explain. And drawn **not at all** where `config.canClosePr` is false, the way the board draws no
drag where `canSetWorkItemState` is false: the whole feature is absent on a provider that cannot close
a pull request, rather than a control that fails on the deployments nobody tested.

### Regrouping the atoms

`PlanRegroup` (`web/src/components/`), reached from `PlanRail` once the plan is read — the operator
gets to the sheet through the approval card's **Read the full plan**, and the grouping is what they
reach _after_ agreeing the work is right. It is deliberately **not a question on the approval card**:
[planning](planning.md#the-approval-gate) took the split out of the ask body on purpose, and putting a
grouping exercise back at that moment undoes it. Which means the planner's proposed grouping has to
be good enough to accept blind, and this is a screen an operator visits when they want it.

**Offered exactly where the amendment rules already apply**, and drawn not at all otherwise: a plan
with no atoms, a plan that is not `awaiting_approval`, or a plan with work in flight on any part has
no control on `PlanRail`. Where the route would refuse ([planning](planning.md#regrouping)) the surface
does not offer — an operator is never handed a control whose only outcome is a sentence explaining
why it does nothing.

It draws the parts, each with the atoms it carries, and one control per atom: **move to**, a select of
the other parts. A part can be added — slug, title, what it achieves — and one that was added can be
dropped, but only once it is empty, because dropping a part cannot decide where its work goes. Its
save is outlined, since the page's filled button is the approval. Saving
posts the grouping and the sheet goes back to the plan, which is then waiting on approval again.

**Two things it must draw, and the first is the loud one.**

- **The cycle, before the save it blocks.** A grouping whose atom dependencies put two parts in a
  circle is refused by the schema — but a rejection string arriving after the click is a refusal an
  operator has to decode. So the surface finds it as they build the grouping and says which two atoms,
  which two parts, and which of the two to move, in a red band above the parts, with the save disabled
  under it. This is the one refusal that has to be loud, because the failure it prevents is silent: a
  part held `pending` forever with nothing red. `web/src/cockpit/regroup.ts` is the browser's copy of
  the walk `PartSchema`'s refinement does, and the harness's refusal stays the backstop — the surface
  can be wrong, the route cannot.
- **What the grouping costs, honestly.** A line of arithmetic nobody has to do: _n_ parts is _n_
  branches, _n_ pull requests, _n_ review rounds and _n_ merges. A part carrying one atom on its own
  is named, as a whole review round and a whole merge for one piece — _sometimes that is exactly
  right, and often it is not_. It is stated and never enforced: **nothing here refuses a grouping for
  its atom count**, for the reason [planning](planning.md#atoms--the-pieces-a-part-is-made-of) gives.

**Where the operator is inside the sheet is on `Place`**, not a `useState` — `regroup` in the query
string, under `plan`. The rule is [the address bar](#the-address-bar)'s: a view that is only in a
component's state is a view the back button and a reload both lose.

### The validation digest

`ValidationDigest` (`web/src/components/ValidationSection.tsx`) — the checks this plan proposes,
**read-only**, between the parts and the caveats, because the reading order is answer, then work, then
how anyone knows it worked.

A plan under review has to show what it intends to check; that is part of judging it. But a reading is
recorded against the _goal_, on [its own card](#validation-on-the-goal), so the sheet offers no verb
at all — no note field, no hand-over, no way back to `unrun`. Offering the verbs in two places is two
wirings of one set of refusals, and the surface that ends up wrong is the one nobody is looking at.
What the sheet draws instead is the way to the place that does: **Open the goal**, absent on a plan
that hangs off no goal ref, because then there is nowhere to send anyone.

Each row is the letter, the title, the state, the parts it `covers`, and the `do`/`expect` wording. A
plan with no checks says so rather than drawing nothing, the write-up section's rule.

**Checks an amendment withdrew stay here** rather than moving with the controls. What a plan dropped
is a fact about _this plan_; the goal's card lists what is still to be checked. They are drawn folded,
for the reason they always were: filtering them would leave a reader unable to tell a dropped check
from one nobody wrote.

The digest shares a file with `ValidationSection` rather than sitting beside it, because the two say
the same things about a check — its letter, its state, its wording, what an amendment withdrew — and
the failure worth designing against is the two drifting into describing one check differently on two
surfaces.

### The watch digest

The assessor's watch, written after `delivered`, is **not** drawn here: it is proposed and accepted on
the goal page's Signals card ([post-merge](post-merge.md#the-operator-accepts-the-set)), and the
sheet filters its unaccepted rows out. The sheet still draws a legacy `watch` block's executable checks,
for as long as a plan document may carry one. → [post-merge](post-merge.md#who-writes-it-and-when)

The goal page's **Watch** pane opens on the **outcome card** (`web/src/console/goalWatchOutcome.tsx`),
above the Signals card and the window's own: the goal's watch rolled up to one answer, folded once on
the server (`CockpitState.goalWatchOutcomes`) and drawn in that answer's hue through the shared tone
classes — `cn-t-green`, `cn-t-red`, `cn-t-amber`, and `cn-t-grey` for _Nothing was measured_,
_Not yet written_ and _Still watching_ — with one `.cn-outcome` rule reading `--cn-tone-*`. Its headline is the outcome's own
`headline`, never a second wording kept in the cockpit. It names what passed beside what did not, and
every check is still drawn on the cards below it. The card draws an **extend** per environment in the
outcome's `extendable` and **Discuss in Claude** where it is `discussable` — the server decided both —
the latter only where `discussionsDir` is set, never disabled. **Discuss in Claude** is a real link to
the deep link, not a button that navigates after its POST: a navigation made once a request has
settled has left the click's gesture, and a browser may drop it. It is a `DesktopLink` with `onOpen`,
which the click fires without awaiting, and a refusal shows on the link as an `AsyncButton`'s does. A check's numbers
read `before → after on <environment> over <span>`, the span in minutes under an hour; where the before
was read on another environment, it says so — `37 on staging before the merge → 2 on liveUk over 48h`.
→ [post-merge](post-merge.md#the-outcome), [post-merge](post-merge.md#discussing-an-outcome)

`WatchHintDigest` (`web/src/components/WatchHintDigest.tsx`) draws the plan's **watch hint** first, as
a _How we'll know it worked_ section: each intent's kind and source as chips, then what it `says`, its
`why` muted beneath — or _Nothing to watch_ and the `none` reason. It is the agreement the approval's
`watch` caveat box asks the operator to tick, which the card draws beside the risks; a plan from
before hints draws nothing. → [post-merge](post-merge.md#the-operator-ticks-the-hint)

`WatchDigest` (`web/src/components/WatchDigest.tsx`) — what a running system would have to show for
this work to have done what it claimed, drawn under the validation digest because it is the later
question: validation asks whether the goal was met, this asks whether the thing is behaving once it
is there ([post-merge](post-merge.md#the-watch-in-the-cockpit)).

Each row is the check's title, its kind, its query, its `presence` query where it declares one, what
it expects, and what the dry run read against the environment. The expectation is phrased by kind
rather than in one sentence over both: a signal declares a count it must not exceed, and a measure
declares a number against a threshold or against the baseline the dry run took before the work
arrived. A check nothing has asked about yet says so in those words — not yet put to an environment is
not a clean reading — and a goal that declared no checks draws nothing at all, because null is a third
fact and not a synonym for clean.

**Read-only, with no control at all**, for `ValidationDigest`'s reason ([store](store.md#retired-watch-proposals)). What is still not live — the assessor's proposed set — is filtered
out here by `isProposed` and accepted as a whole on the Signals card.

### The state digest

`StateDigest` (`web/src/components/StateDigest.tsx`) — the goal's state queries, drawn under the watch
digest because it is one question further on again: whether the thing works, whether it is behaving,
and then whether the data it wrote is shaped the way the plan said
([remote-validation](remote-validation.md#queries-are-per-goal-harness-held-and-never-committed)).

Each row is the query's title, the query itself, the `presence` query beside it, and whatever the dry
run read. A query the working agent declared at conclude time is marked as such, because it arrived
after the plan was approved and the diff is the only place its shape could have come from. Read-only,
for `ValidationDigest`'s reason and one more: a state query is not runnable anywhere until an operator
has read it and accepted it **against a named environment**, and that consent is given on the goal's
own sheet, where the environment is named. Nothing here is a verdict about anybody's data.

A goal that declared no queries draws nothing at all, the watch digest's rule.

**`stateQueries` reaches the cockpit beside `goalWatches`**, on the same section of the state snapshot
(`src/server/stateSnapshot.ts`). The band is their one cockpit surface before arrival: they are
written by three parties and dry-run against an environment, and otherwise legible only as rows on a
remote sheet that does not exist until the goal has arrived somewhere.

### The caveats

Four, folded shut behind their opening words, ordered by how much they bear on the decision:
**Considered and rejected**, **Least sure about**, **Risks**, **Deliberately out of scope**. Each
arrives at whatever length a planner writes it, and four open above the Approve button is four walls
where the answer to "what are we doing" is none of them. Folded is not hidden — the summary carries
the first ~110 characters flattened to plain text. **Least sure about opens by default while a verdict
is pending**: it is the field written for exactly that moment, and folded it is one more thing to click
before it can change a mind.

Every prose field renders as markdown through the same `renderMarkdown` the write-up uses — a planner
writes them with `**bold**` lead-ins, backticked identifiers and bullets, and printed raw those markers
are most of what a long one looks like.

### The decision bar

**The buttons say what they do.** Approve reads _"Approve — start N agents now"_; Reject names its own
arm, which differs between them (a refused decomposition falls back to one pull request, a refused
a refused plan goes back to the planner). Above them, what is being authorised in numbers: pull
requests, agents over time, `maxConcurrentPartsPerIssue`, how many start immediately, steps for a
person, parts that are large to review, and what the goal has cost so far.

**Nothing there is a forecast.** Every figure is read off state that already exists; the harness cannot
estimate what work will cost, and a made-up number on the button that authorises spending is worse than
no number. The spend shown is spend already made.

### The four answers to a plan

**One component, both surfaces.** `web/src/components/PlanAnswers.tsx` draws the four answers on the
inbox card and in the plan sheet's footer, and the sheet adds only what the card cannot know: the
`Decision` strip above them, which is what approving _starts_. Two rows of controls for one decision
would let the two surfaces offer different answers; both set the ticket answers apart under _"Not the
work you want?"_.

What the four are is [planning](planning.md#the-four-answers). What is
the cockpit's own:

**Replan from scratch is beside them, not one of them.** Under the answers on an `awaiting_approval`
plan, and beside Replan on a running one, the sheet offers **Replan from scratch** wherever the plan
may be replanned from scratch — the plan's `freshReplanRefusal`, which the snapshot computes with the
route's own function, so the button is never offered where the route would refuse. It is not a verdict on what the plan says but on when it was written: the planner
is not shown this plan ([planning](planning.md#replanning-from-scratch)).

**Nothing asks for words until an answer that needs them is chosen.** There is no note box at rest.
`Change something first` and `Close the ticket` each open a drawer under the row, focused, captioned
with what happens to what is typed, and **held until there is something** — `disabled` rather than left
to a 400, the same call the held Approve makes. The change drawer has an ordinary border and the close
drawer a red one, because only one of them writes anything outside this harness.

**A part carries no verdict of its own.** A per-part control that looks like an act but composes a
note reads as a plan that can be edited part by part, which it cannot. The one place to disagree with a plan is `Change something first`, in the
operator's own words.

**Escape closes a drawer and decides nothing.** A question you cannot back out of is a commitment.

Approve and the change arm appear only while the plan is `awaiting_approval`, and route through the
same `decideProposal` the escalation card uses — one verdict, one implementation, so the Needs you row
clears whichever surface you decided from. There is no separate abandon answer: a plan with no parts
is not a different kind of plan ([planning](planning.md#a-plan-is-a-list-of-parts)).

The sheet's hand-off is an `<a>`, not a button — the only control on the sheet that is. It carries
`desktopDeepLink(config.desktopFolder, discussPrompt(n))` (`web/src/cockpit/desktopLink.ts`), which
opens the operator's own Claude Code on the goal's checkout with `/lubbdubb:plan <n>` prefilled.
A destination belongs on an anchor rather than behind a click handler. It is drawn only when the plan's
origin names a goal number, which is what `plan_amend` resolves a plan by.

The sheet carries no conversation — no planner status, reply box or end control: a conversation
conducted one line at a time holds a fleet slot, and the deep link opens one in the operator's own
Claude Code instead.

### What changed

A replan and a discussion both rewrite the plan row, so ten minutes of conversation would come back as
the whole decomposition again with nothing saying which two parts moved. `PlanRail`'s right-hand control
opens the **diff** — the server's own (`GET /api/plans/:id/history`), never re-derived here — with the
revision list above it: parts added, dropped, changed (field by field) or unchanged, and which prose
fields the amendment rewrote. Prose is **named rather than diffed word by word**, because a planner
rewrites a paragraph wholesale and a word-level diff of one is two paragraphs marked entirely changed.

The control is absent until there is a second revision **or a change is waiting on the operator**, and
a fetch that fails leaves it absent rather than drawing an error for a view nobody has asked for.

### A change waiting on the operator

Above the history, when `history.pending` is set: a plan that is still running, with a correction
somebody has asked about it — the author's own words, the same `DiffBody` the applied diff is drawn
through, and the warnings saying what applying it would leave standing. It is the only part of this
view that is a **question** rather than a record, and the control on `PlanRail` says so (_Change
waiting_) rather than naming the history it will become. Drawn on the amber the cockpit already carries
(`--amber`, `--amber-line`, `--amber-fill`) and no token of its own, because "something is waiting on you"
is not a new meaning for colour here.

The reason it is on this sheet at all is that the inbox card is the other half of one reading: a plan
sheet that shows a running decomposition with no sign that a correction to it is pending reads as a
plan nobody has questioned, and this is the surface somebody goes to when they actually want to read
the plan.

**It carries no verdict.** Accepting or declining is the proposal's, on its card; a second pair of
buttons over one decision is two places for it to be answered differently. What this owes the reader is
the case and its consequences — including the sentence a running plan drawing its parts would otherwise
leave them to infer wrongly: nothing is paused while they decide.
→ [planning](planning.md#amending-a-running-plan)

**Every entry point is keyed on the plan existing, and none on what it is doing.** Entry points keyed
on a transient condition would leave the sheet reachable only during the approval window, so the click
that approved a plan would also take away the only way to read it back.

## The notepad modal

`ScratchpadModal` (`web/src/components/`) is a goal's shared scratchpad, on demand: every note every
agent working it left, oldest first, attributed to the origin that wrote it. It is the testimony the
retrospective is written _from_. The pad is written by agents (`scratch_append`), read by agents
(`scratch_read`), and quoted by one retrospective agent, so without this modal a claim in the write-up
would be checkable against nothing.

**Shell-owned**, opened through `viewScratchpad(issueRef: string | null)` — the plan and retrospective
modals' seam, and for their reason. The trail is fetched on open (`GET /api/scratchpads/:ref`); the
snapshot carries only the count and the age, which is what the goal page's tail draws its way in from.

**Three states, and the third is the point**: loading, the trail, and an **error** — a fetch that
failed must not render as "nobody wrote anything". That matters more here than for the write-up,
because an empty pad is unreachable by construction: nothing draws a way in unless the snapshot says
there are entries, so an empty trail on screen means the fetch and the snapshot disagree.

**Notes render as plain text with their newlines kept**, not as markdown — the opposite choice to the
plan and retrospective documents, which are written to be read as documents. A pad note is one agent's
testimony, and rendering it would let a stray backtick or hash change what that testimony looks like.

**A fork is drawn apart from a note.** An entry carrying a `decision`
([tool-channel](tool-channel.md#forks-on-the-pad)) gets a `fork` chip in its head and, under its note, a
labelled block: _chose_, _because_, the _rejected_ list with each alternative's reason, and the
_paths_ where the agent gave them. The rejected list is the part a diff can never show, so it is the
part given the room. Drawn on the blue tint the cockpit already uses for the fleet's own reasoning
(`--blue-line`, `--blue-line-2`, `--blue-fill`) — a fork is not a new meaning for colour to carry, so
it has no token of its own.

## Running locally

The running-locally panel opens from the **Local** tab's _Running locally_ button while the local queue
is off or cannot be read ([local-runs](local-runs.md#the-cockpit)); with the queue on, the tab is the queue and takes its
place. The top bar once carried a **Local** reading for it, which went with the bar's tidy: one way to
the machine's own work, the tab, rather than a tab and a chip.

`'localRun'` is a member of `ConsolePanel`, so the panel is a **place**: it survives a reload and the
back button steps out of it, exactly as every other panel does. It draws a card and two folds rather
than a table of runs — a list would imply two environments could be up, which is the one thing the
store refuses. The card is the environment: status, goal, ref and commit, the stage line while a turn
is in flight, the readings as tiles (the URL and whether its port answered, the ports the session holds,
how far the checkout is behind its branch, the spend), and the reply box. Its controls wear what they
are — Stop is the danger button with the two-click arm, Refresh is primary and drawn only while there is
something to pick up, Start appears once a row is picked — and none is ever disabled: a control that
would be is absent, and the stage line says why. The output and the picker are inline [folds](#the-fold), the
picker folded under "Run a different goal" while something is up, saying beside it that starting stops
what is running now. Which fold is open is local state, not `Place`
([local-runs](local-runs.md#the-cockpit)).

Beside the ref it draws **what the run has cost**, climbing while the environment comes up. It is the
only spend figure in the cockpit read while the money is still going out, and it is here because this is
where the decision to leave something running is made. Absent rather than `$0.00` when nothing was
measured, the convention every spend surface keeps. The goal page's Spend card names the count in a row
of its own for the same reason: the row above it says "Agents".

## Opening the operator's own Claude Code

Every control that hands work to the operator's own Claude Code rather than to the fleet — the goal
header's question hand-off, the top bar's, the plan sheet's, the validation rows', the Feature board's
story-order one, the Discussion tab's, the inbox's and the setup panel's among them — is a
`<DesktopLink>` (`web/src/components/DesktopLink.tsx`), over the scheme and the prompt builders in
`web/src/cockpit/desktopLink.ts`. **Every builder names a skill by its namespaced name**,
`/lubbdubb:<skill>`: the skills are the [plugin](#the-plugin)'s, and a plugin skill is never reachable
unqualified, so a builder that dropped the prefix would fill the composer with a command that does
nothing ([tool-channel](tool-channel.md#the-plugin)). Where a chat is listening, the link sends its
prompt there instead of opening one — [needs-you](needs-you.md#every-claude-button) owns that route.

**The label names the destination unless the act is something else.** `label` defaults to **Open in
Claude Code**, which is what a link drawn beside the thing it opens says: naming the destination ends
the argument about which verb each site deserves, and keeps one word for one act. A site whose act is
not _open the thing I am looking at_ names the act — **Make a ticket**, **Discuss in Claude**, **Check my
description**, **Set it up with Claude Code**, **Start listen loop**. What still differs between call
sites is what the session **arrives with** (`prompt`) and what it **does** (`explain`).

**Which kit it wears is the _row's_ answer, not the call site's.** `ControlGroup` publishes that its
children are being drawn in a control row, and `DesktopLink` reads it: inside one it wears
`CONTROL_CLASS`, everywhere else the shared button. The `control` flag is a prop for the one site that
is a control row without being a `ControlGroup` — the top bar's `cn-asks`, where it sits beside
`ControlButton` and `ExtLink` — and it wins over the context when it is given.

**The look is otherwise the component's, and it is the shared button kit's.** Outside a control row it
draws `buttonClass({ ghost: true, size: 'small' })` (`fullSize` drops the size), which carries `btn`
twice and so outranks a surface's own `button` rule: the same element is native inside the
console and outside it. A caller's `className` is a look the surface adds on top, never a replacement
kit.

**The command is in the title as well as the `href`, and the component is what puts it there.** The
link fires only on the machine the browser is on, and a client that is not installed answers _nothing
at all_ — no error, no tab, no window. So an operator reading the cockpit from another desk is left
with the line to type, and the title is the only place to put it. The title is **assembled** —
`Opens your own Claude Code with "<command>" <ready>, <explain>` — and a call site supplies only the
half that is its own. `test/validationDesktopPrompt.test.ts` pins the composition, and pins that no
other `.tsx` builds one of these links.

**`ready` is why the clause is a prop and not a constant.** Most commands are complete and send as
they land; the ones that start a **conversation** deliberately are not — the goal's fills the composer
with `/lubbdubb:ask 284 ` so the cursor sits after the number, the bar's with `/lubbdubb:fleet `, and
the Discussion tab's with `/lubbdubb:discuss 284 ` ([discussions](discussions.md#in-the-cockpit)). A title
promising a send that never comes is worse than none.

## Links

A surface that _names_ another thing and gives no way there is the cockpit's most repeated bug, and it
recurs wherever linking is something each site has to remember rather than the only way to draw a ref
at all — so there is one component and one vocabulary, in
**`web/src/components/refs.tsx`**.

**The vocabulary is the harness's own colon-form ref** — `issue:212`, `issue:212:part:writes`, `pr:412`
— which is what tasks, queue items, claims, world events and plan parts already carry. Most call
sites pass a value they are already holding rather than re-deriving a number.

**The destination is the ref's own business, not the call site's.** `<Ref to={ref} />` decides:

- A **goal opens its page in the cockpit, and its ticket on the tracker** — both, as
  [two doors on one token](#a-reference-carries-both-its-doors). The page is the richer of the two —
  the plan, the asks, the pull requests are all on it — and it is the one no other route from a row
  that merely mentions the goal can reach; the tracker holds the story as it was written, which the
  page can only summarise. A part ref resolves to its goal; the part has no page of its own.
- A **goal the world does not carry links to the tracker instead**. Whether a ref has a page is
  `goalIssue`'s answer, handed to the provider as `hasGoal`, for the reason Needs you asks it rather
  than guessing: `buildGoalPage` returns null for a ref the snapshot dropped, the console draws
  the tab behind it, and a link onto one is a click that appears to do nothing.
- A **pull request opens [its page](#the-pull-request-page) and the provider's**, the same two doors
  and for the same reason: the review threads, the checks and the work on its branch are all in the
  cockpit, the diff is not. Whether the cockpit has one is `hasPrPage`'s answer, handed to the
  provider as `hasPr`.
- A **pull request the world does not carry links to the provider instead** — a closed one on a
  deployment retaining none. `pr:412` and `#412` are both tried against `refUrls`; which of the two
  the snapshot happens to carry is not a row's business.
- **Anything the provider could not resolve renders as plain text.** A ref the provider could not
  resolve is absent from the map, which is what the `fake` provider produces, and a link that goes
  nowhere asserts more than a bare number does.

`<RefText text={…} />` is the second of them, for prose that mentions refs — a queue reason, a world
signal, an agent's note. Deliberately **not** routed through `<Ref>`: a bare `#412` in a sentence does
not say whether it is a goal or a pull request, and guessing would link onto whichever of the two
shares the number. The tracker's page answers either.

`<PrLink number={…} />` is `<TicketLink>`'s twin for a pull request — the `Open pull request ↗` its
page carries — and exists for the same reason, since a ref onto a pull request the world carries now
opens its page rather than the provider's. Two keys, most-trusted first: `pr:<n>` is unambiguous where
`#<n>` is shared with an issue of the same number.

`<TicketLink number={…} url={…} />` is the fourth, and the destination `<Ref>` deliberately does not
offer: a ref onto a goal the world carries opens its **page**, so the goal header's `Open ticket ↗`
needs a control of its own. Three keys are tried, in the order of how much each can be trusted — the
item's own `url`, then `issue:<n>`, then `#<n>` — and where it lives is the point. Both the ordering
and the inert `<span>` drawn when none of them resolves are judgements about _how a ref resolves_,
which is this module's job; written into the page instead, the next surface that wants a ticket writes
its own third ordering, and `#<n>` first is the one that opens a pull request on a tracker where issue
412 and PR 412 both exist.

`refLabel(ref)` is the third, and **the only place a ref becomes text** — `#212` for a goal from any of
its forms, `PR 412` for a pull request. Shortening a ref by hand is how a surface ends up naming a
thing instead of pointing at it. `test/refLinks.test.ts` pins that
nothing else strips a ref down to a number.

**The family is in the name because the marks cannot carry it.** The three marks below say where a
reference _goes_; none of them says what it _is_. Drawn as the same token in the same slot, `#412` for
a pull request and `#212` for the goal it delivers would leave the one question that pair raises —
which of these is the ticket? — answered by clicking one to find out. A goal keeps the tracker's
own `#`, which is what every tracker, commit message and operator already calls it; a pull request says
`PR`. Nothing has to be taught and no fourth mark is spent, which is the trade: a notch, a tint or a
second glyph would each have cost a legend, on a row that already carries lamps, chips and hairline
rules.

The `PR` belongs in `refLabel` and not in the token that draws it, for the reason the function exists:
a call site writing `PR ` in front by hand makes the rows that say `PR` the rows somebody remembered to
make say it. Every site passes a bare `<Ref>`.

### A `job:` origin stands in for other work

A crash recovery's **requeue** is dispatched at `job:<id>` and carries the origin it is redoing —
`issue:41:retro`, `pr:42:ci` — on `Job.originRef` ([jobs-and-tickets](jobs-and-tickets.md#standing-in-for-another-origin)). The task, the agent
row and the queue item all see the job ref and nothing else, so a surface that reads `task.originRef`
literally draws an opaque `job:job_F9Iy9o2rZQ`, which resolves against nothing and renders as plain
text: the fleet's most conspicuous row is the one row with no way anywhere.

The silent half is worse. A `goalOfOrigin` matching `issue:` and `pr:` only would answer null for a
requeued run — it would staff no goal, so the goal whose work is out on the fleet would read as
**unstaffed**, and an escalation it raised would route to no goal page.

So the origin is read through **`standsFor(state, ref)`** (`web/src/view/goalRefs.ts`) first: a
`job:<id>` becomes the origin that job stands in for, and every other ref comes back unchanged. A job
that stands in for nothing, and one the snapshot's 100-row job list has dropped, come back **as
themselves** — the job ref is a true statement about the dispatch, and null would trade an opaque
reference for none at all. The walk follows a chain (a requeue of a requeue) to a small bound, so a
cycle ends rather than spins. It is the cockpit's side of the same edge the work graph draws on the
server, off the same field ([http-api](http-api.md) — the work graph's arm C).

Three readers: `goalOfOrigin` (so `agentOnGoal` and the goal page see the requeue), `goalOf` in
`needsYou` (so its asks reach the right page), and the fleet row's `OnWhat`, which draws **both** refs
— the job it was dispatched at, and what that job is redoing — on the pair-position rule the PR-and-goal
pair already follows. The agent drawer draws both too, resolved at the shell since it is handed one
agent rather than the snapshot.

### How a reference is drawn

**Two marks**, in `web/src/styles.css`: the **link colour** means a thing you can go to, and an **arrow** means
it leaves for the provider (`.ext-ref`, `.ref-out`, and the arm of a pair).

**No reference is boxed or filled.** A tinted ground means _selected_, and it means nothing else anywhere in
the cockpit; and a row that carries a reference, a tag, marks and a button has shapes enough. So a reference
is the number in the link colour, standing alone or inside prose, and the arrow is what says one leaves the
cockpit. The arrow survives the print sheet and an operator who cannot separate hues.

`--link-ink` is a token of its own, restated under `#print-sheet`, since a dark-theme token on white drops its
lettering under AA. Every reference takes a `:focus-visible` ring shaped like `.pm-jump`'s, since `.ref-goal`
is a `<button>` reset to look like text and has no ring of its own. The treatment lives entirely in the shared
classes, so every `<Ref>`, `ExtLink`, `refLink` and `linkify` site has it without knowing.

**`cn-refs` is the other half, and the half no token style can do.** Anywhere but a list's rail it is
the references in a row at their own width, with no rule and no reserved space, so one beside a title
sits beside it. On a work row (`.cn-frow`) it is a ruled slot at the right, so a reference is findable by _position_ and not only by looking like one. The rule separates what
a row **is** from what it **names**. It is drawn on every row of a list, **empty where the row names
nothing** — a fleet row with no origin renders the group and puts nothing in it — because a rule that
comes and goes reads as ragged rather than as a column. Row anatomies differ after that slot (the rack carries two marks and
two buttons, a signal carries its count), so this is a slot rather than a table column, and there is no
header over it.

**Every selector in that block doubles its class** — `.ref-goal.ref-goal`, not `.ref-goal` — and it has
to. The same rule holds for the marks in the reading slot
([review](#the-fleet-reviews-mark), [checks](#the-checks-mark)):
each is drawn as a `button` on a row, and a surface's own `.row button` rule at (0,1,1) outranks a
single class: it would take the box off a goal token or the hue off a mark, right in the stylesheet and
on screen nowhere. The console's own reset is not one of those rules: it is written `:where(.cn button)`
and `:where(.cn a)`, so any class outranks it ([look](look.md#styles-that-apply)),
and `console.css` still names no shared class.

`test/refLinks.test.ts` pins the box, the **absence** of a fill, the arrow, the token count, the focus
rule, the doubled selectors and the slot's presence on every fleet row, because nothing in a render test
can see a stylesheet.

**One rule a call site still has to keep: a reference never goes inside a button.** A link nested in a
control is a second destination for one click, so a row that carries both draws its name as the control
and the refs beside it, in a `cn-refs` group — the fleet card, the rack and the tickets row all take
that shape. It is pinned structurally, because nesting one reads fine and renders fine.

**The provider is `RefLinks`, mounted at the shell** (`App.tsx`), carrying `refUrls`, the way onto a
goal's page (`selectGoal`) and `hasGoal`. At the shell rather than in the console because the drawer and
the modals draw refs too and none of them is inside `ConsoleRoot`. A `<Ref>` rendered outside it
**throws** rather than falling back to plain text: a silent fallback is the failure the module exists to
stop, and nothing would catch it.

`linkify` / `refLink` (`web/src/components/util.tsx`) are the primitives underneath, and remain in use
where a component is already handed `refUrls` — the markdown renderers, a branch name, a comment ref.
Nothing new reaches for them; new code draws a reference with `<Ref>`.

**Every reference the UI shows is routed through one of these, with no exceptions.** So the goal
page's pull requests and its plan waves, the fleet rows, the PRs tab's rack, the tickets rows,
escalations, the plan sheet, the recovery cards, the agent drawer and the work-tree panel all draw
links wherever there is somewhere to go.

For those link sites to resolve, five ref families the item lists do not cover are keyed on their own in
`buildRefUrls` (see [http-api](http-api.md#the-state-snapshot)): **world-event refs** (`pr:42`, `issue:13` — the
structured ref each signal draws), **task origin refs** (`pr:142:ci`, `issue:13:part:x` — what the
fleet, overlap and recovery cards link), **every goal's own canonical ref** (`issue:13` for each world
issue and each retained run — a family keyed only when a task or event happens to name it is one that
links on a busy world and renders plain on a quiet one), **each decision's subject ref**, and, on the
`/api/work` routes, the **work roots and stacked base refs**. A `job:<id>` origin, or anything the
provider cannot map, is simply omitted and renders plain.

**A decision's subject ref is derived on the server and shipped on the row**, not re-derived in the
browser from the action bag — [http-api](http-api.md#the-state-snapshot) has why.

### A reference carries both its doors

A goal and a pull request each exist in **two places**, and the two answer different questions: _what
does the harness make of this_ is the cockpit's page, _what does the tracker or the diff actually say_
is the provider's. Offering only the first would make the provider somewhere you have to go and find,
and a row fixing that locally with a **second token with the same number in it** would read `#412`
`#412` `#212`: two of the three a repeat, and all three the same mark.

So it is **one token with two hit targets**, drawn by `RefDoors`: the number
stays here, and the arm is the arrow that leaves. The arm shows when the pair is hovered or focused, and
always where there is no hover, so a list of references is a quiet column of numbers at rest. It holds its
space either way, and takes the same `:focus-visible` ring as the number, being the next tab stop along.

**The arm is absent, not inert, where the provider resolved nothing.** It stands against a token that
_did_ resolve, so a dead second target reads as a broken link where a missing one reads as a token with
one door — which is what it is. That is the opposite of `<TicketLink>`'s rule, and deliberately: a
page's lone control saying "no address for this" is a stated fact; a row's second target saying it, on
every row, is noise.

Which key each arm resolves against is the same judgement `<TicketLink>` makes and matters for the same
reason. A goal's arm tries `issue:<n>` then `#<n>`, a pull request's `pr:<n>` then `#<n>`: `#<n>` is
**shared**, and `buildRefUrls` walks the pull requests before the issues, so on a tracker where issue
412 and PR 412 both exist `#412` is the pull request's address. A goal's arm that tried it first would
open the wrong thing on exactly the deployments busy enough to have both.

**A pair of references is joined by its order, not by a word between them.** On the rack and the fleet
row a row's two refs are a pull request and the goal it delivers, always in that order, with no word
between them: a word would be the widest thing in the refs slot and push the pair over the reading
slot beside it. `--cn-w-refs` is wide enough for the two tokens, and the group is `overflow: hidden`
so it can never spill onto its neighbour. The relation stays in the
goal ref's hover, which is where a sentence belongs.

**What the clip must never take is the arm.** `--cn-w-refs` is a ceiling on a `minmax(0, …)` track, so a
narrow card takes it back, and the group clips on the right — where the arm is. A clipped arm is a
token that looks whole and has silently lost its way to the tracker, the linking bug this whole section
exists to prevent, arrived by a width. The track is sized for **two four-digit pairs**,
the group's **floor is its arms** (`min-width: min-content`, which with a shrinkable token comes to one
arm per reference and the gaps between them), and the pair itself **gives way from its number** —
`.ref-pair`'s token ellipses, the arm is `flex: none`. So the track can be squeezed to a phone's width
and what it costs is digits, never a door. Three references — the fleet's `OnWhat` draws a job's origin,
the work it stands in for and that work's goal — read as three shortened numbers with six live targets
rather than two and a half tokens.

**And on the grid the group packs from the rule, not from the card's edge.** The order being fixed is
what makes a position mean something, and packing right would throw that away: the _first_ reference
would sit at a different x on every row depending on whether there is a second, so a column of one
kind of thing would draw as a scatter. From the left each reference sits where its own kind always sits; the raggedness
moves to the end of the row, which the card's own border already closes.

## Agent-authored prose

Text an agent wrote for a human to read is drawn by **structure**, not as one run of characters. Three
rules, and the split between the first two is the whole of it:

- **Prose is markdown.** `renderMarkdown` (`web/src/components/markdown.ts`) — a hand-written subset
  (ATX headings, unordered and ordered lists, fenced and inline code, blockquotes, paragraphs,
  markdown links, and inline `code`, `**strong**` and `*emphasis*`), returning React nodes and
  **never** `dangerouslySetInnerHTML`.
  The same precedent as `ansi.ts` being hand-written rather than pulling in a library, and for a
  sharper reason here: agent-authored text meets a renderer that never interprets HTML, so there is no
  injection surface to reason about at all. Used by the goal page's bench detail, the plan and retro
  modals, a claim's evidence, and an escalation's `detail` — everything on the page an agent wrote.
  The ticket body is the exception, and the section below says why.
- **Captured output stays `<pre>`.** An escalation's `recentOutput` and a draft reply are what the
  process emitted, and preformatted is what they _are_. Markdown-rendering them would reflow columns
  that mean something.
- **A field the operator scans is drawn as one line.** A blocked goal's reason in Needs you is one
  line by `oneLine` and clamped in CSS regardless, because free text an agent wrote is free text
  however it was asked for.

#### A link's scheme is checked in the pattern, not after it

The link arm matches `https?://` and nothing else, so the refusal is the _match_ rather than a check
somebody could forget to run downstream: a `javascript:` written into an operator's config, or into
text an agent wrote, never becomes an `<a>` at all — it falls through and draws as the literal
a markdown link it is. That is the same argument the no-HTML rule makes one line up, made in the one
place a URL reaches the DOM. Every link opens in a new tab (`rel="noreferrer"`), because what
these point at is outside the cockpit by definition.

The renderer draws links because the post-deploy watch's finding points at the operator's own
telemetry tool, and the alternative is a URL to copy by hand
([post-merge](post-merge.md#the-bench-row)).

#### A fence that names a language carries a copy control

A bare fence draws the plain `<pre><code>` it always has. A fence carrying an info string — ` ```kql `
— draws through `CodeBlock` (`web/src/components/CodeBlock.tsx`), which adds a **Copy** button and, for
`kql`, wraps the query one operator per line with the pipe drawn as the operator it is.

Two things about that are load-bearing:

- **Copy hands over the fence's own text, never the wrapped display.** The wrap is presentation; a
  query an operator pastes into a portal must be the one the harness put to the environment, character
  for character, however the row chose to draw it. One is the source and the other is a view of it, and
  the day those two swap round is the day an operator debugs a query the harness never ran.
- **The button lives _inside_ the `<pre>`, not in a wrapper around it.** Several stylesheets reach a
  fence as a direct child (`.rp-rest > pre`, and others), so a wrapper element on every fence in the
  cockpit would unstyle them — a layout that quietly comes apart on surfaces nobody touched, with
  nothing red. Which is also why the control is gated on the info string rather than added to every
  fence: today exactly one caller names a language.

The `kql` wrap finds the pipe and nothing else. There is no parser and no keyword list, because a
highlighter guessing at a dialect nobody tested it against is confidently wrong in a place an operator
is reading character by character; a pipe inside a quoted string does not split a line, which is the
whole of the lexing.

### Tracker-authored prose

The **ticket body is not agent-authored**, and it is the one field on the page that isn't. Azure DevOps
stores `System.Description` as HTML — `<div>`, `<p>`, `<br>`, `<li>` — and GitHub stores markdown, and
the wire carries one `body` that never says which. Markdown-rendering an Azure body printed the tags as
text, which is what `renderRichText` (`web/src/components/richText.ts`) exists for: it sniffs for a
**structural** tag and hands the source to the renderer that understands it, so prose merely _mentioning_
`<script>` or `<T>` still goes to `renderMarkdown` unchanged.

`renderMarkdown` stays exactly as it is — its no-HTML rule is the whole safety argument for text an
agent wrote — and the HTML path earns the same guarantee by construction rather than by sanitising:
React elements only, an allow-list of tags (an unknown one unwraps to its children, so it costs a
wrapper and never the text), `<script>` and `<style>` dropped with their contents, **no attribute
carried over** but a scheme-checked `href`, and no `dangerouslySetInnerHTML` anywhere in the path. An
unclosed tag closes at the end rather than swallowing the rest of the ticket, and an inline `<img>`
becomes a link — a tracker attachment needs credentials the cockpit does not have, so it would draw as a
broken frame. `test/richText.test.ts` pins all of it.

A card suggesting a change to a ticket is the exception that wants **no** formatting: what the operator
needs there is what changes, so it draws a plain-text line diff of each part, the markup stripped,
rather than either body rendered ([feature-supervisor](feature-supervisor.md#tools)).

### How an escalation card is laid out

The rule behind it: **`prompt` is the harness speaking to you, and `context.detail` is text the harness
is _quoting_ from an agent.** Two mechanisms follow, doing two different jobs, and neither subsumes the
other.

- **The prompt splits at its first blank line.** The first paragraph is the headline; the rest is the
  body, rendered as markdown. Both halves are the same author's words — a rule writing "here is what
  happened" and then "here is what accepting does" is writing one message with two paragraphs — so the
  split is the card's and not the author's. Asking every rule and every operator override to file its
  second half somewhere else would be a second contract to get wrong.
- **Quoted text lives in `context.detail`**, never spliced into the prompt. It is up to two thousand
  characters of someone else's prose; interpolating it is what turned a shortfall card into one
  unreadable paragraph, and it leaves the cockpit unable to label a block whose edges it cannot see.
  `renderMarkdown` draws it, with `refUrls`, so a `#142` inside it stays a link.
- **`context.detailFrom` names who wrote that block, declared by whoever quoted it.** Never derived
  from `agentId`: the harness quotes an assessor on a shortfall and a planner on a decomposition and
  both arrive with no agent behind them, so "no agent, therefore an assessor" mislabels every plan
  approval. Absent, the card names no role.
- **The body is open and uncapped.** No `<details>`, no `max-height`. It is the thing you opened the
  band to read. Every block of prose is held to a ~72ch measure. `recentOutput` and `draft` keep their
  `<pre>` and their 180px cap — they are evidence you glance at, not the thing you are deciding — and
  `recentOutput` is **folded by default**: a grey block of terminal lines open on every card made each
  question read like an error log.
- **An ask is not a fault, so the card wears no accent.** Its frame is the plain `--border`, and the
  head names the kind in sentence case beside a small dot (`card.kind`: _Question_, _Approval_, _Needs
  a decision_, _Review reply_, or _Goal on hold_ for a block) — never the type id in an orange badge,
  which read as an alarm. The dot is blue, amber for a held goal. The headline is set larger than the
  body, since it is the ask.
- **A block is drawn from `context.blocked`, not from its prompt.** The headline is built from the
  block's origin (`Issue #412 is on hold — release it when you're ready.`), so a block raised under an
  older prompt reads the same; the prompt's prose restates the block, so the card drops it and draws
  the reason and the note as two labelled lines, _Why it stopped_ and _Done so far_, then one line
  saying nothing is dispatched until you release it. A `blocked` that is not an object with string
  `originRef` and `reason` is not a block. Its answers name the outcome: **Release with note** (the
  answer route, held until there are words) and **Release now** (the dismiss route, which releases
  with the reason alone — [issue-pickup](issue-pickup.md#blocked-parks-the-goal-for-you)), held while the box
  has words so an instruction is never dropped unsent. It carries no separate Dismiss and no Yes/No
  chips — a `?` in the agent's quoted reason is not a question to you.
- **A plan approval reads as _what the plan does_, plus a way into the plan.** The quoted block is the
  planner's diagnosis and approach ([planning](planning.md#the-approval-gate)) — not the decomposition,
  which is a diagram in the plan panel and a poor flat list here. `Read the full plan` is one of the
  answers, drawn in `PlanAnswers`' row beside Approve rather than as a full-width banner above the
  checklist: reading the plan is a thing you do here, and a card asking for a verdict should put it
  on the same row as giving one — a banner between the prose and the boxes read as a second heading
  and pushed the answers further from the question. Everything an approver would want that will not
  fit on a card — the split, the evidence, the risks, what it ruled out — is behind it. Where the
  card is **not** asking for a verdict (a plan already decided), there is no answers row to sit in
  and it keeps the full-width form. One control on the card, not two.

- **A plan approval with a card draws the card instead of the quoted block**, and the bullets below about
  tick boxes then cover only its real problems. → [The plan card](#the-plan-card)

- **A plan approval's caveats are tick boxes, and Approve is held until they are ticked.**
  `CaveatChecklist` draws what the proposal's action declares (`planCaveatsOf` reads the same row the
  accept route enforces against, so the boxes and the gate cannot disagree), each as a **short label
  with what it is about quietly beneath it** — the label weighted, the detail muted and behind a hair
  rule, one hairline between boxes. The detail is **read at body size, not as small print** (15px label,
  14px detail at 1.6 line height): it is what the operator is agreeing to, and an approver who strains to
  read it ticks it unread. **A detail that arrives as one long paragraph is broken into short ones**:
  `breakWall` splits a plain paragraph over ~280 characters at sentence ends into paragraphs of two
  sentences each, and leaves alone anything the planner already shaped — a blank line, a list, a heading or a code fence. The plan
  sheet's caveat sections run the same text through it, so one risk is never drawn two ways on one page. Drawn, not folded behind a disclosure, since a box ticked without
  the thing it is about on the page is the paragraph again; the split of label and detail is what keeps
  four of them a list rather than a wall of prose
  ([planning](planning.md#what-the-plan-raises-is-acknowledged-not-merely-rendered)). The header is
  `Tick to approve` and a count. Amber, not red: a caveat is a precondition on the verdict,
  not a fault. The button is **disabled with a hint naming how many are outstanding** rather than left
  to 400 — the route refuses it either way ([planning](planning.md#what-the-plan-raises-is-acknowledged-not-merely-rendered)),
  and this is that answer where the operator is already looking. Reject, Hold and Close stay live: only
  releasing the work is gated. The same checklist is drawn on the plan sheet, because that is the
  other surface the plan can be released from — and the surface where it has actually been read.
  There it sits **inside the scroll, as the last thing in the caveats section**, not in the decision
  bar: the sheet is one column whose middle scrolls between a fixed head and a fixed decision bar, so
  every line the checklist grew by in the bar would come straight out of the plan being read, and
  capping it would only trade that for a scroll inside a scroll. In the document it grows downward
  and costs the plan nothing, and it lands where `PlanRail`'s `Caveats` jump goes, beside the prose it is asking about. The held Approve stays in the bar with its
  hint naming how many are outstanding, which is what points back up to the boxes.

- **Each box takes an optional line of words, and it is drawn outside the label.** A caveat is often a
  question — which of two things the planner named, or an assumption it wants argued with — and
  without it the only answer would be _Change something first_, which pays for a whole replan to say one sentence
  ([planning](planning.md#a-tick-can-carry-words)). The field is quiet until it has something in it or has
  the cursor: a dashed edge and no fill, so a row of them reads as four readings rather than four
  questions. It sits **outside the `<label>`** — inside it, a click meant for the field would tick the
  box — and it does not gate anything: Approve is held by the ticks alone, and the words ride with the
  accept as `answers`. `useAcknowledgements` holds both, so the sheet and the inbox card behave
  identically.

- **What was answered stays on the plan sheet.** A released plan draws `Answered at approval` in its
  caveats section, from `planCaveatAnswers` in the snapshot: the caveat's label and the operator's
  words. It is above the write-up because it is the newest thing said about the work — the planner's
  prose is what was proposed, this is what was decided — and it is the same text the agents on the goal
  are reading ([execution](execution.md#what-earlier-agents-worked-out-reaches-the-next-one)).

#### The plan card

`PlanCard` (`web/src/components/PlanCard.tsx`) is what the operator approves from where the plan
[has one](planning.md#what-the-operator-is-shown), on the ask and at the top of the plan page, so
the two never say different things. In order:

- **The plan's title, and the purpose under it.** On the ask the card's title stands in for the ask's own heading
  and its tags, which said the same thing twice more above it; on the plan page the page has said it.
- **[The picture](#the-picture)**, where there is one.
- **Your call** — each choice as its question, why it is expensive to change later, and its options as
  radios, one under another. The planner's own is marked and **not preselected**: a default already chosen is approved the
  way the old card was. A pick against it says the plan will be written again.
- **How it gets built** — each part numbered, with its title and its tag (New, Reuses, Changes, Removes).
  New is the amber one and the only one that draws its note, since it is the one that has to be argued for.
  The other notes, scope, files and order are on the plan page.
- **The acceptance criteria**, folded to one line — _All 4 acceptance criteria covered_, or _3 of 4_.
  Unfolded, each is in the ticket's own words with the parts that meet it, numbered as the picture's pins
  are.
- **Not in this plan** — each gap, never folded, with _Add it to the plan_ and _Leave it out_.

Real problems follow as tick boxes, and a goal supervisor that has not looked yet as a muted line. The
answers are **Build this**, which becomes **Replan this way** the moment a pick goes against the plan;
**Not what I meant**, the refusal with a note; and the full plan. Claude Code and the ways out of the ticket
are on the quiet row below. Build is held until each choice and gap has an answer and each box a tick, and
while it is the button says what it waits for (_Choose one to build_, _3 to settle first_). Its hint counts both.

Each section is set off by a rule and its own space, with no box around it: a decision drawn as a warning on a
page with four other boxes is one more box.

On the plan page the card is the rail's first jump, _In short_, with how many are left to answer. The
planner's open questions, risks and watch hint are drawn in the caveats section there, without boxes.

A plan with no card is drawn as described above, with tick boxes for everything.

#### The picture

A mock-up is HTML an agent wrote after reading a ticket anybody may have written. `PlanPicture`
(`web/src/components/PlanPicture.tsx`) draws it in an `iframe` by `srcdoc` with an **empty `sandbox`**
and a policy that allows inline styles and `data:` images and nothing else: no script runs, nothing is
fetched, and it cannot reach the cockpit around it. An empty sandbox still lets a followed link move the frame
itself, so `inert` takes every link target, form action, nested frame and `meta` out of the markup before it is
drawn: no link leads anywhere. An element marked `data-criterion="2"`
is outlined and numbered by the frame's own stylesheet, so the pins work with no script. It is read when a card is
opened, from [its own route](http-api.md#get-apiplansidpicture). A `text` picture is two `<pre>` blocks.

A **shortfall proposal carries a third arm**, `Overrule the assessment`, beside Approve and Reject.
The other two settle what to _do_ about the assessor's finding; this one settles the finding itself.
Without it the card has no arm that says "that is wrong": approving spends an agent on a follow-up
part for work already done, and rejecting leaves the verdict standing, so rule `issue-assess`
dispatches again and the next assessor records the same shortfall from the same evidence — a loop
with no exit on the surface that raises it. It posts to
[`/api/issues/:number/shortfall/overrule`](http-api.md#post-apiissuesnumbershortfalloverrule) and
then rejects the proposal, which is the honest verb for "no follow-up part"; the two are separate
calls because they settle two different things, ordered verdict-first so a failed rejection leaves
the goal correct with a stale card rather than a settled card with the loop still running.

Two properties of the arm are deliberate. It is drawn **only when `context.issueNumber` is present**,
since it writes a verdict against a goal and a button that would 400 is worse than two arms. And its
note is **required** where the other two take one optionally — the words are the act: they become the
delivery's reason and the correction the ticket gets, and an overrule with an empty box records
"delivered" for a reason nobody can read, which is the assessment problem again with the operator's
name on it. So the button is disabled rather than hidden until there is text, and the placeholder
says which of the three arms needs it.

A **plan proposal carries two more arms**, `Close the ticket` and `Hold — stop watching`, set apart
below the two verdicts — because neither answers the question the card asked.
Approve and Reject are both about the plan, and a rejection sends the goal back to a planner; these
two are about the **ticket**, and they are what an operator reaches for when the plan is fine and the
work is not wanted ([planning](planning.md#backing-out-of-a-plan)). They post to
[`/api/proposals/:id/back-out`](http-api.md#post-apiproposalsidback-out). Close is disabled until
there is text, for the overrule arm's reason and one
more: those words go on somebody else's tracker as the reason the item closed.

**A card that asks for a verdict carries no Dismiss.** Clearing an item without answering it is drawn
on questions and permission asks, where there is otherwise nothing that settles the card. A proposal
already has that answer — Reject, and under a plan the two ticket arms — and a second control that
rejects under another name is one an operator presses meaning "not now", spending the verdict they
did not mean to give.

A card raised by an **unannounced stop** carries a clock. The chip in its head reads `done in 4m 12s`
and the row beside `Open agent transcript` gains **Give me 15 minutes** next to **Mark work done** —
the harness settles that agent itself when the countdown runs out
([runtime](runtime.md#when-nobody-answers-the-stop)), so the two controls are "zero now" and "not
yet". The deadline comes from the wire's `stallParks` (agent id → expiry) by way of
`view.stallExpiryByAgent`, never from reading the park's sentence — three parks wear the `waiting`
status and only the fleet knows which is which, the same argument `parkedOnLimit` is shipped under.
Every other card on this panel is a question somebody asked, and none of them counts down: a question
that answers itself after five minutes is worse than no question at all.

A **permission request** (`context.permission`) renders the command and **Allow / Deny** instead
of the answer box — the agent is blocked in a tool call, so the verdict goes to
`POST /api/escalations/:id/permission`, not `/answer`. A **questionnaire** (`context.questions`) is the
third replacement: a count chip and an **Answer N questions →** button opening `QuestionnaireModal`, one
card per question. The list does not unpack into the band — one ask that becomes three is no longer one
ask. Its options **fill** the box rather than sending, which is what separates them from the card's
one-click chips: those settle a question, where here every answer waits for the others. One **Send
answers** posts the whole array to `/answer`; a question left blank is sent as an explicit non-answer,
so the agent knows not to wait on it.

## Chips and verdicts

Three per-item verdicts are computed **on the server** and merely rendered here, so the UI can never
disagree with what the dispatcher does:

- **PR health** — `prHealth(pr, allOpenPrs)`, attached per PR. It names an inherited CI failure as
  `CI failing on base PR #n`.
- **PR attention** — `prAttentionStatus(pr, ctx)`, attached per PR and drawn as the court chip. The
  chip names the **court** and nothing else — `you`, `harness`, `elsewhere`, `settled`, `stalled`,
  `done`, `unwatched` — because scanning a list for "what is mine" is what it exists for; the full
  reasons are in the `title`. Four of the seven take a tone (`courtTone`); the rest print plain —
  `unwatched` says which arm it is in the chip and dims its whole row instead, since it is the one arm
  that is about whether the item was opted in rather than where the work got to.
- **Issue pickup** — `issuePickupStatus(issue, ctx)`, attached per issue. The tickets tab draws its first
  reason as the row's sentence, and its `container` arm is what disables a watch toggle.

**Nothing is derived in the browser that the server decided.** `attention.status`, `ciVerdict`,
`health.reasons`, `QueueItem.reason`, `pickup.reasons` and the appraisal summary are quoted, never parsed —
the rule that keeps the cockpit from holding a second opinion about a decision made elsewhere, drawn
inches from the first. The **lenses** that produce them — the work graph (`src/graph/`), `buildStacks`,
`prAttentionStatus` and `overlaps` — stay read-only views out of `src/dispatcher/`, asserted
structurally in `test/workGraph.test.ts`, `test/stacks.test.ts` and `test/prAttention.test.ts`.

### The fleet review's mark

The fourth per-item verdict, and the only one drawn as a **glyph alone**: the review mark
(`web/src/components/ReviewMark.tsx`), one pair of spectacles on a pull request's row and in its
masthead, tinted by what the reviewer said — green `clear`, red `findings`, dashed blue `deciding`,
faint `skipped` and `elsewhere`. It sits left of [the checks mark](#the-checks-mark), so the two
verdicts read in the order the harness produces them.

**`routed` takes no tint, alone among the arms.** Amber in this vocabulary is the harness stopped and
waiting, so a tinted `routed` would put an amber box on every row of a rack nobody has got to yet, and
the rows with a verdict to report would be the quiet ones. Not read _yet_ is the
state every pull request starts in: the glyph is enough to hold the column, and the tint stays for the
marks that are saying something.

**One badge slot on the glyph's shoulder, four meanings** — how many findings, a tick where they have
been dealt with, a dash for a review that will not happen, an arrow for one that happened somewhere
else. A mark drawn _through_ the lenses is mud at 15px; a badge beside them holds at every size a row
uses.

**Findings somebody dealt with take the clear arm's green**, tick and all: `addressed` on the reading,
which is the fleet's own findings threads reading resolved on the provider — the thread it published
into ([pull-requests](pull-requests.md#what-the-publication-is-recorded-as)), or every thread carrying the
project's declared stamp ([pull-requests](pull-requests.md#a-thread-the-harness-stamped)), the arm that reaches
a deployment publishing its findings itself rather than through the reviewer agent. The verdict is
unchanged and the findings are still listed — what changes is how loudly the row asks to be looked at,
and a mark that keeps shouting after the thread was resolved is one an operator learns to stop reading.

**The tooltip is a summary; the page is the record.** The heading the `aria-label` carries, what the
reviewer understood the diff to do, its first two findings and when it read — then `and N more` and a
line saying the click opens the whole thing. Every finding at full length would, on a four-finding
review, run past the bottom of the window with its own heading scrolled off the top, inside an element
that takes no pointer events and so cannot be scrolled. The
cockpit's own element rather than the browser's `title`, which arrives a second late, cannot be styled
and never arrives at all on a touch screen.

**And the mark is the way there.** On a row it is a `button` onto the pull request's page — where
`ReviewDetail`, from the same module, draws the same record at full length with the triage's reason
and every finding — rather than a span with a click handler, which no keyboard reaches. On that page's
own masthead it stays a plain span: a control that goes where you already are is a dead click. The
console owns the card, the shared component owns the words, so the two surfaces cannot come to word
one record differently.

**It is the exception to `icons.tsx`' rule that an icon never appears without its label**, and it
earns it the way `AgentOnIt` does: a dense rack of pull requests, one recurring subject, the words one
hover away. The checks beside it are a **chip and carry their name**, because they are the reading an
operator has to act on and the one nobody should have to learn. The `aria-label` carries the same sentence the tooltip heads with and the tooltip opens
on keyboard focus, so the glyph is never the only channel. The glyph is deliberately not `eye`, which
already means _watching_ — reading a diff and watching an item are different claims.

Absent where the deployment has no fleet review. → [pull-requests](pull-requests.md#where-the-operator-sees-it)

### The comments mark

The review threads nobody has answered, drawn as the **speech bubble** with how many on its shoulder
(`web/src/components/CommentsMark.tsx`). Amber, for the reason the cockpit's other ambers are: nothing
is going to happen to this on its own. A thread the harness has already handled is not counted, so a
row wearing this mark is a row with an answer outstanding — `PrComment.handled`, which is
[a record and never an identity](pull-requests.md#attribution-is-a-record-never-an-identity).

**It is a mark, not a `fact`.** `comments 1` on the row's sub-line beside `waiting 3d` would read as
though the two were the same kind of thing. They are not: `waiting` says how long
something has been true, and this says somebody asked a question and it is unanswered — a verdict
about the pull request, which is what the two marks beside it are. On the sub-line it would also read
at a caption's weight, which is the wrong weight for the one reading on the row that is a person waiting.

**The tooltip quotes whose question it is**, three threads at most, each clamped to two lines. A review
comment is written for somebody reading the diff, so each one is a paragraph; what the mark owes a
reader on a dense rack is _who is waiting_, and the threads themselves are on the page it opens.

### The checks mark

A pull request's CI, drawn as the **flask**, tinted by what the checks said, with a count on its
shoulder where a number is the reading (`web/src/components/CiMark.tsx`). One component on all
four surfaces that draw checks: the PRs tab's rack, the goal page's pull-request card, a plan part
carrying an open PR, and the pull-request page's masthead.

**It is not a ladder of 6px squares**, one per check the policy classified. Those would say all of it
in **hue alone**, with per-check names only in a native `title` — which arrives a second late, cannot
be styled and never arrives at all on a touch screen. A reader who did not already know what the dots
were would have nowhere to find out, and a reader who could not separate the red from the green would
have nothing at all.

**The fold is verdict first, aggregate second**, which is the harness's own order. `ciVerdict`
classifies the **failing** checks and is the only thing that knows which failure is the fleet's to fix
(`dispatch`, red), which is yours (`escalate`, amber — the policy says the harness must not touch it),
and which the operator has muted (`ignored`, grey — the absence of a verdict, which is what a muted
check is). Only where it says nothing does `ciStatus` speak, as `n/n`, `running`, `green` or `red`.

**It is not a chip of words either.** `CI 1 failed` says the obligation outright, but a chip of words
is the one variable-width thing on a row of 22px boxes, so it would have to be pinned wide to stop the
two marks behind it moving from row to row — four times its neighbours' width, on the densest card in
the cockpit. As a mark it is the same box as [the review's](#the-fleet-reviews-mark) and
[the comments'](#the-comments-mark), and the three read as one run.

**A count badge is filled in its mark's tone**, on the review, comment and check marks alike; a grey
mark's badge stays quiet.

**What the badge keeps and what it spends.** The hue says which kind of trouble and the number says
how much of it, which is the half a glance uses; the sentence is one hover away, where the two marks
beside it keep theirs. The distinction it does spend is worth naming: **amber is both `for you` and
`stalled`**, which words would tell apart and a count does not. Both are the same call — nothing will
happen to this on its own — and `said` separates them in the tooltip and in the accessible name, which
is where the mark's whole reading lives.

**The glyph is the flask — the test run, not its verdict.** A tick would be a green mark drawn red on
exactly the rows that matter.

**A pending check with nothing in flight is amber, not blue.** `CiCheck.expired` is the
provider saying the last run is stale against the branch and resolves only when somebody queues
another ([pull-requests](pull-requests.md)); a mark that read as running would be the row promising an
answer that is never coming. Amber, because it is waiting on a person.

**Advisory checks are in no count**, the same silence `ciNeedsAttention` keeps: they are reported for
visibility, nothing acts on them, and a comment policy counted here would hold a pull request at `3/4`
forever.

**Missing detail is not a clean bill of health.** Where the provider named no check the aggregate
speaks under its own name (`CI green`, `CI red`) rather than drawing nothing, and the tooltip says
whether the detail was never reported or **withheld** by an `off` policy mode
([configuration](configuration.md#azuredevopspolicychecks)) — two opposite instructions that would otherwise
look identical on the row. Only `ciStatus: 'unknown'` draws nothing at all: a column of grey chips on a
provider that reports no checks is a claim about a reading nobody took.

**No check name is written in this repository.** Every name in the chip's tooltip comes off
`ciChecks`, and every word about what will happen to a failing one comes off `ciVerdict` — the same
rule the ladder kept, and the reason the browser holds no second copy of the CI policy.

**And the mark is the way there**, on a row: a `button` onto the pull request's page, a plain span on
that page's own masthead, exactly as the review mark is. → `test/ciMark.test.ts`

### The tooltip the marks share

All three marks draw the cockpit's own hover card (`web/src/components/tip.tsx`) rather than the browser's
`title`, and it is **one module rather than one per mark**. The placement is measured rather than
declared — fixed to the window, from the anchor's left edge unless that would leave it, below unless
there is no room below — and every line of it is a bug somebody has already had: the marks sit in a
rack hard against the right edge of the window and in a masthead a few pixels under its top, so a
second copy is a second chance for one of them to be positioned against the wrong edge.

**It is portalled to the body**, which `position: fixed` alone does not achieve: a closed pull
request's row carries `opacity: .55`, which is a stacking context, so an unportalled card would be
positioned against the row rather than the window, painted under the cards around it, and dimmed to
55% along with the rest of the row.

**It opens on keyboard focus as well as hover**, which is what buys the glyph marks their exception to
`icons.tsx`' rule that an icon never appears without its label, and what makes the reading reachable
on a touch screen at all. It takes no pointer events — a tooltip that can be hovered is a tooltip that
flickers — so anything a pointer has to reach belongs on the page the mark opens, never in here.

## What ships and nothing draws

Stated rather than left to be discovered, because a snapshot field with no reader is indistinguishable
from a reader that broke, and because each of these is a decision rather than an omission:

- **File overlaps ship in `/api/state` and no console surface draws the list.** Only
  `liveOverlapCount` is folded on the view model. [artifacts](artifacts.md#file-overlap-detection)
  states this from the detector's side; it is not restated here.
  Each of these is a surface's absence, not a wire change: removing the field would make re-adding the
  surface a server change, and the fold under it is what a future one is built from.

## The fixture world

The cockpit tests render against one shared fixture world, `buildFixtureState` in
`test/support/cockpitFixtures.ts`. The fixtures exist to give the view-model and render tests a full,
coherent `AppState`, and the same world is what `npm run demo` serves to a live cockpit for design work
([development](development.md#the-demo-cockpit)) — so a fixture is also what a person planning a surface looks
at.

**The fixture world is one product, and the product is Inkwell Books** — a small online bookshop:
browse and search a catalogue, a basket, checkout and payment, orders, refunds, and one background job
that emails confirmations. Every goal, pull request, plan, claim, transcript and spend row in
the fixtures is work on that one codebase, with its real file paths and its real
vocabulary. The theme is load-bearing rather than decorative: an operator meeting the cockpit for the
first time is trying to follow one story across nine panels, and a fixture set drawn from three
unrelated products reads to them as a console that is showing them noise. A bookshop is chosen because
it needs no explaining and still reaches every surface — screens to look at, an `orders` table to
assert on, money changing hands, and a worker that can drop a claim. A new fixture joins that story or
it does not go in — and an old one that does not is a bug to fix rather than a quirk to keep: a goal
watch reading `Answers cite a renamed heading` on a goal about refunds, or a parent feature named
`Retrieval and answering`, reads as a second product bleeding through.

**The queue reads front to back as one pipeline.** The goals are laid out with one parked at each point
along the workflow, in roughly the order it runs: held at intake (#379), waiting on where it belongs
(#392) or on which profile it runs (#394), planning (#333 at the gate, #390 with parts in flight), in
flight (#332, #341, #368, #388, #376, #396, #399), delivered (#364, #395, #398), fell short (#382), and
closed (#352, #357). Scrolling the queue is meant to teach the loop, so a new fixture goes where its
stage puts it rather than wherever there is room.

**The goals hang off three Features** (`FEATURE_OF`: _Checkout and payments_, _Finding a book_,
_Running the shop_), so the headings and their folds are reachable, and the goals under none are too. **#390 is prioritised**, so a
⚡ row leads. Its plan runs `client` (merged, #406) → `payment` #413 → `refunds` #414 → `receipts`
#431 → `cutover`, so its stack is three open rungs over one merged part — the
[stack](pull-requests.md#stacks-on-the-prs-tab)'s whole shape, numbered `2/6`…`4/6` — and
`cutover` is `blocked` on the provider's live keys, a Held reading that is a part. **#368 carries a
second stack**, #435 → #436, with no plan behind it (so its rungs fall back to their positions) and held
on `#435 not approved`, the rung drawn red. **#332 is `sequenced`**, held behind #388 in
the Feature's accepted order, so a queue hold is quoted whole on a row. **The listener is busy on PR
413** with one queued, so the head's pill, the `in Claude` marks and the Claude buttons all draw; a test
that needs it off says so.

**One ask per goal, with two deliberate exceptions.** A goal carrying four cards reads as a pile rather
than a situation, and the thing the fixtures have to show is what _one_ ask looks like and what answering it
does. So each goal carries exactly one — `intake` #379, `placement` #392, `profile` #394, `plan` #333,
`escalation` #368 and #376, `permission` #399, `reply` #388, `describe` #396, `shortfall` #382,
`validation_plan` #364, `close_out` #398 — and the three goals that carry two do so because the second
is the point: **#390** carries a merge and a plan step only a person can do, which is the stack and its
human arm together; **#395** carries its bench row and its outcome marks, which are the two things
delivery asks for and neither of which holds anything up; and **#333** carries the plan proposal and the
discussion of that plan, which are one moment and two controls — approving and arguing are the two
things an operator does at the gate, and a fixture set showing only the first implies that the second does not
exist. The limitation and the judgement are also kept
apart deliberately, because they are different mechanisms: #359's missing email-provider key is a human
task nothing can route around, while #368's question about rows with no ISBN is an `answer_question` an
agent could have got wrong on its own.

**Every pickup status has a goal in the fixtures.** `issuePickupStatus` answers thirteen ways
([issue-pickup](issue-pickup.md)), and each answer is somebody's whole explanation of why nothing is happening
to their ticket — so `done`, `retained`, `has_pr`, `active`, `container`, `unwatched`, `planning`,
`delivered`, `appraisal`, `cooldown`, `escalated`, `blocked` and `eligible` are each carried by at least
one issue, with the reason string the real gate would have written. A fixture set carrying eight of them
leaves untested an operator that the rest are a bug on the day they first appear. The roll-call is
stated in a comment above the `issues` array, and the arithmetic around it has to hold as well: the cap
is 5 with four agents out, so exactly one goal is `eligible` — the one Up next is dispatching into the
last slot — and the rest of the ready ones are `blocked` for want of capacity. A world with six
eligible goals under a cap of three is one the dispatcher could not have produced. Twelve of the
thirteen are reachable by clicking — eleven through the tickets tab's watch filter,
and `retained` from Needs you, whose Goals in flight card (`GoalLine`) lists a retained run beside the live goals
while work is still on it and the rest behind its `kept` disclosure; `done` is
carried without being listed anywhere, because no surface lists a closed goal the harness holds no run
for — it is still a reading the wire ships and the goal page draws.

**Every goal is in a state the harness could have put it in, and the check set is the sharp edge.**
A check set is authored once, by a validation planner dispatched _after_ the assessor writes
`delivered` ([validation](validation.md#when-the-check-set-is-written)) — so a goal carrying passed and
failed readings while its plan still waits at the approval gate is a world no pulse could have
produced, and it is the one contradiction a visitor is guaranteed to notice, because the two
readings sit on the same masthead. **Nothing in the fixtures carries a check, a sheet, a watch window
or an arrival unless every part of its plan has merged and an assessor has answered `delivered`** —
which is #364, #395 and #398, and no other goal. A goal still planning has nothing to write a check
against, so `validationChecks`, `remoteSheets`, `goalWatchWindows` and `environmentArrivals` name only
those three; #390's plan has parts still open and it therefore has none of them, however
much a sheet would have filled its Validation pane.

The four showcases are four goals, one per point on that half of the loop. **#333 is at the approval
gate**: a three-part plan, `awaiting_approval`, with the proposal, the planner's caveats and the two
parts held `unapproved` in Up next — and no checks at all, so the goal page draws the plan's **hint**
in the empty validation section, which is the reading an operator actually gets before delivery.
**#364 is delivered with its set still a proposal**: three checks authored against merged code,
`authoredAt` stamped and `releasedAt` null, every row `unrun`, and its staging arrival carrying no
sheet — because `sheetableArrivals` reads the release stamp and not the authoring one
([remote-validation](remote-validation.md#when-a-sheet-is-assembled-and-what-runs-without-asking)). **#395 is
delivered and released**: its plan is `complete`, all four parts are `concluded` behind merged pull
requests #419–#422, the assessor has parked it, and its thirteen checks are what the validation
planner wrote against that merged code and an operator accepted. **#398 is finished with it**: two
checks, both passed, arrived on staging and prod, and nothing left but the close-out. No one goal can
demonstrate another's half, and a fixture that put two of them on one goal would be demonstrating a
bug.

**Every state a check can be in has a check in the fixtures.** Goal #395 carries thirteen, for the reason
the pickup roll-call carries thirteen: `passed`, `failed`, `waived`, `deferred` and `unrun` are each
weighted differently on the card ([Validation on the goal](#validation-on-the-goal)), and a weighting
is not a thing anybody can judge from a fixture set that only ever carries two of them. The three readings that
are not a pass are the ones a fixture set would otherwise never reach — recording one needs a note, and a note
needs somebody to type it — and the withdrawn check is there because nothing in the cockpit amends a
plan, so the fold that lists what an amendment dropped would never draw at all. The same fixture set
carries every marker for _who_ ran a check: by hand, by the fleet, from a desktop session, claimed by
one right now, handed back, and amended out from under a reading.

## Tests

Split on what they can see:

- `test/cockpitViewModel.test.ts` — the derivations `buildViewModel` folds, testable because they live
  outside a component.
- `test/askQueue.test.ts` — the merged queue and, first among them, its ordering;
  `test/askQueueState.test.ts` — that `/api/state` ships it in that order, with every reply, and that
  `askQueue` walks it one at a time; `test/overviewAskOrder.test.ts` — [the one-at-a-time order](#one-ask-at-a-time).
- `test/goalPage.test.ts` — the page's assembly: which parts, PRs, agents and decisions belong to a
  goal, and the prefix trap `issue:14` versus `issue:1`.
- `test/console.test.ts` — the structural rules and the renders, against the shared fixtures.
- `test/cockpitPlace.test.ts` — the [address bar](#the-address-bar)'s codec: the round trip, the one
  spelling per place, and what a hand-typed URL that names nothing reads as. Both whitelists are read
  off their types rather than listed, so a panel or a config section added to one and forgotten in the
  other fails here rather than becoming a control that cannot open.
- `test/cockpitTheme.test.ts` — [the theme](#the-theme) and the token layer, which is also the only
  thing in `check` that reads the stylesheets: no literal outside a declaration, every `var()`
  resolving, the registry and the sheets naming the same tokens in both directions, each token's kind
  matching the value it is declared with, every preset — and paper — answering every literal, and the
  two [field](#fields) guards: that the base's type exclusions stay inside `:where()` where they cost
  no specificity, and that `accent-color` is only ever declared on a container.
- `test/markdown.test.ts` and `test/richText.test.ts` — the two prose renderers, and the line between
  them: agent-authored markdown never interprets HTML, tracker-authored HTML is drawn as structure.
- `test/refLinks.test.ts` — [Links](#links): where each family of ref goes, that a goal with no page
  links out instead, that an unresolvable ref is plain text, that `refLabel` is the only shortener, and
  — structurally, over the rendered console — that no reference is ever drawn inside a button.

The renders are wrapped in a **clock pin**, because `buildFixtureState` stamps every timestamp relative to
`Date.now()` and the rendered relative times would drift between runs otherwise.

`test/console.test.ts` holds the three structural assertions the layer split rests on — nothing under
`console/` imports `api.js`, `console.css` never targets a shared component's class, and it reaches no
form control through `.cn` either, which is [the same rule](#fields) at the one selector shape that
gets past naming a class — and pins the
renders where being wrong would be worse than being absent: every blocking kind in one list, its
array order surviving the grouping, the holding count agreeing with its noun, a group with no rows
drawing no heading, the ask drawn above the plan, a goal with no ask drawing no band, the goal page
answering through the shared card, a held part quoting the reconciler, a retired plan drawing what it
proposed, an HTML ticket drawn as HTML, a goal with no measured spend drawing no `$0.00`, the
environments chip drawing only where something is not well, the tickets tab's rows being ways into
their goals, the fault log keeping its clear at zero, a panel's two ways out, the precedence between a
goal and whichever tab the nav is on, the recovery banner outside the situation area, a dropped
socket drawing nothing at all, and the shell rendering the drawer the console only asks for.

## Setup

The harness's own configuration is **rows in the ask queue**, not a surface of its own: a count
that opens a screen showing none of the checks, beside remedies that are sentences with no control
attached, is worse than no count.

A config row is `config` (red) or `config_gap` (amber), always in `yours` rather than `blocking`
(nothing is parked on a worktree, whatever else is stopped), and carries no age — the reading is
fetched, not stamped. Its **body** is the control that opens the key on the config page; its **fix**
sits in a strip beneath, because a control may not nest inside a control and the fix is a shortcut
past the config page rather than the only road to it.

The one screen left is the **confirm sheet** that points the fleet at a project, reached from the
`pointed` row. It is a modal and deliberately _not_ on `Place`: restoring it on a reload would restore
a review of answers the reload has already dropped. Same exception, and the same reason, as
`ReviewWrite`'s on the config page.

→ [setup](setup.md)
