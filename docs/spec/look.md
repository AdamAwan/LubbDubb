---
summary: 'How the cockpit is drawn: rounded corners, the calm palette, spacing'
area: cockpit
owns:
  - web/src/console/console.css
  - web/src/components/Page.tsx
  - web/src/cockpit/{tokens,tokenTints,theme}.ts
---

# The look

How the cockpit is drawn: calm and rounded rather than square and dense. It replaces the
"square, everywhere" shape and the Dark palette in `cockpit.md#tokens`. Everything
else there (tokens only, presets, the print sheet, links) still holds.

## Invariants

- **A surface draws with the cockpit's shared components and never adds a second one that does the same job.** → [§](#what-to-draw-with) · _no test_
- **Every corner comes from a radius token**: `--r-xs`, `--r-sm`, `--r-md`, `--r-lg`, `--r-pill`, `--cn-r` or `--cn-r-sm`, or is `0` / `50%`. → [§](#shape) · `test/cockpitTheme.test.ts`
- **The goal page's header is one row of main actions, with the rest behind More.** → [§](#the-goal-page) · `test/console.test.ts`
- **Every colour is still a token** (unchanged from v1). → [§](#palette) · `test/cockpitTheme.test.ts`
- **A page on the component library takes its colours from the same tokens, and a filled tag has a stronger ground than a plain one.** → [§](#the-component-library) · `test/kit.test.ts`
- **Every tab is drawn in `Page` (`web/src/components/Page.tsx`), centred, with one heading row.** → [§](#the-page) · `test/console.test.ts`
- **The console's element reset has no weight, so a style written for a class is the style drawn.** → [§](#styles-that-apply) · `test/cockpitAlignment.test.ts`
- **At 1440px every full-width page starts at the same left edge, the top bar is one line, and the PRs tab's columns line up.** → [§](#alignment) · `test/cockpitAlignment.test.ts`
- **Every theme has one red, and a filled tag never looks like a plain one.** → [§](#palette) · `test/cockpitTheme.test.ts`
- **Nothing is set in capitals, and every font size is one of five.** → [§](#the-component-library) · `test/cockpitTheme.test.ts`
- **Every control in a control bar is 28px tall.** → [§](#alignment) · `test/cockpitAlignment.test.ts`
- **On a phone (720px or less) no page is wider than the screen, and no control or text is cut off at its edge.** → [§](#phone) · `test/phoneWidth.test.ts`

## Shape

- Corners are rounded everywhere. Cards take `--cn-r` (12px); buttons `--r-md` (10px); chips,
  inputs `--r-sm` (6–8px); bars and marks `--r-xs`; tags, counts and
  pills `--r-pill`.
- A literal radius in a sheet is refused by a test, so the whole cockpit rounds as one and a theme
  can change it in one place.

## Palette

The Dark preset (`:root`) is a low-contrast, cool ground with soft hues:

- Ground `#0e0f13`, cards `#16181d`, raised `#1d2027`, borders `#262a33`.
- Text `#e9eaee`, muted `#a3a9b6`.
- Accent orange `#ff7a59` (the filled primary button), link blue `#8ab4ff`, green `#5fd39a`,
  stopped/attention a soft orange `#ff9466`, failed a soft red `#ff6b6b`.

Red is one colour: `--red` and `--cn-red` hold the same value in every preset, so a failure is the same
red on a page, in a dialog and in a list.

Other presets keep their own colours and take the new shape.

The filled button's lettering (`--on-warm` on `--accent`) reads at 4.5:1 or better in every preset, so it is
white where a preset's accent is dark. A test holds it.

## The component library

The cockpit is drawn with [Mantine](https://mantine.dev) in the cockpit's own colours.

- `web/src/components/kit.tsx` is the one place the library is set up. `App` mounts it; `Card` and
  `CardHead` draw a card and its heading row. `Button`, `AsyncButton`, `ConfirmButton`, `LinkButton` and
  `Tag` draw the library's button and badge, so no surface names those itself.
- **The library takes its colours from the cockpit's tokens, never its own palette**, so all the presets
  and a custom theme reach every page with nothing to map.
- **Type is 11, 12, 14, 16 or 22px**: 22 a page's title, 16 a figure or the headline of an ask, 14 a card's
  title and a row's title, 12 what sits under it, 11 a tag. A row's title is 600, its detail 400 and dimmed.
- **Spacing is 4, 8, 12, 16, 24 or 32px.** Cards sit 16px apart.
- **Monospace is for ids, code, paths and times on a clock**, never for a label, a count or a sentence.
- **Everything is in sentence case**: headings, buttons, tags, column heads. Nothing is set in capitals.
- **One filled button to a card, and one that leads the page.** It is the act most wanted there. The rest
  are outlined, and a way out (Cancel, Dismiss, Ignore) is a ghost.
- **A tag says a state, in its tone; it is not a label for a fact.** An id in a tag is `lower`.
- **A reference is a plain link**, and its way out to the tracker shows on hover.
- Claude's own controls are violet, tinted rather than solid.
- `main.tsx` imports only the sheets of the components in use, before `styles.css`, so the cockpit's own
  rules win a tie. The library's global and baseline sheets are never imported.

### What to draw with

**Look here before drawing anything new.** If a row fits, use it; if it nearly fits, extend that component
rather than adding a second one beside it. A new shared piece gets a row here in the same change. All are
in `web/src/components/`.

| To draw                                       | Use                                                                         | In                              |
| --------------------------------------------- | --------------------------------------------------------------------------- | ------------------------------- |
| A page and its title                          | `Page`                                                                      | `Page.tsx`                      |
| A card and its heading row                    | `Card`, `CardHead`                                                          | `kit.tsx`                       |
| A button                                      | `Button`; `AsyncButton` if it waits; `ConfirmButton` if it cannot be undone | `button.tsx`, and one file each |
| A form's submit                               | `SubmitButton`                                                              | `AsyncButton.tsx`               |
| A link that looks like a button               | `LinkButton`                                                                | `button.tsx`                    |
| A press with a look of its own, such as a row | `BareButton`; `SvgButton` inside an `<svg>`                                 | `button.tsx`                    |
| A state                                       | `Tag`; `StateTag` for a tracker's state; `RarityTag` for a pet's tier       | `tag.tsx`, and one file each    |
| A goal, ticket or pull request                | `Ref`                                                                       | `refs.tsx`                      |
| A choice of one from a few                    | `Segmented`                                                                 | `segmented.tsx`                 |
| Something that folds                          | `Collapsible`, `FoldToggle`                                                 | `collapsible.tsx`               |
| A dialog                                      | `Modal`                                                                     | `Modal.tsx`                     |
| A line saying what was saved or refused       | `Notice`                                                                    | `notice.tsx`                    |
| A small heading over a field or a figure      | `Label`                                                                     | `label.tsx`                     |
| Tabs                                          | the library's `Tabs`, its list wearing `kit-tabs`                           | `@mantine/core`                 |
| A field, switch, checkbox, table or progress  | the library's own                                                           | `@mantine/core`                 |

Lint refuses the library's own button, badge, card, dialog and the like outside the files that wrap them.
It cannot see a card or a tag drawn by hand from a `<div>` and a new class; that is for the author and the
reviewer to catch.

### Frames

- A dialog, whatever its `face`, has the card's corner and inset, its title at 14px, and a ghost Close at the
  top right. Its foot holds a ghost Cancel and the filled act, on the right.
- A row of tabs is words over one line, the open one underlined in the accent.
- A field is the raised ground with one line round it, whether the library draws it or the page does.
- A set of exclusive choices is one track with the chosen one raised, in every bar. Blue means a switch is on,
  not that a choice is made.

## Styles that apply

`console.css` resets `<button>` and `<a>` inside the console. The reset is `:where(.cn button)` and
`:where(.cn a)`: no weight, so every class outranks it. Written `.cn button` it outranked every single
class, and a card's border, a tab's underline or a chip's size could sit in the stylesheet, correct,
and never be drawn, which is how a page came out different from its mockup.

## Alignment

- One gutter, `--cn-gutter` (20px), sets the left and right edge of the top bar and of every page.
  A page narrower than the window (the reading width, or any width on a big screen) is centred instead.
- Inside a card, the heading, the rows and the text start on one line: `--cn-inset` (18px) in.
- What varies in length never moves what follows it. In a list, references, marks and buttons each
  hold a fixed width, so they form columns. A sentence that does not fit its slot goes on a line of its
  own under the row, as the PRs tab's Claude strip does.
- Controls that share a bar share one height, 28px, a `<select>` included.
- The marks beside a pull request (checks, comments, review) each hold one width, so each kind is a column.
- References take only their own width ([cockpit](cockpit.md#links)); the ruled column is for a list's rail.

A cockpit change is looked at in the running demo (`npm run demo`), at 1440px and 390px, before it is
called done. A mockup is a proposal; the screenshot of the demo is what shows the change.

## Spacing and type

- The UI font is Inter first, at 14px.
- Card heads pad 14px 18px; rows 12px 18px; the top bar is at least 54px tall.
- A button is at least 36px tall (28px small). The primary button is filled with the accent.
- A tag is a soft pill in its tone. The `quiet` one is an outline with no fill, for a tag read beside a sentence ([cockpit](cockpit.md#the-plan-card)). The `fill` one has a
  stronger ground and brighter lettering, for the tag that ranks first.
- A box with its own ground or border is rounded too: a note, a refusal, a code block, a table inside a dialog.

## The page

Every tab is framed by one component, `Page`, so the tabs read as one product rather than fifteen:

- The column sits in the middle of the window, never against its left edge. It grows to one of
  three widths: **reading** (1040px) for lists read top to bottom (PRs, Bot PRs, Handled, Sources); **wide** (1400px) for the rest; **full** (1800px) for the surfaces that use the room
  (Needs you, Tickets, whose table still caps itself at 1400px while its board columns
  run out).
- One heading row: the title (22px), a quiet count beside it, the page's own controls on the right
  (the feature board's modes, Config's reload, the listener), and an
  optional one-line blurb under it.
- A page that is loading, empty or failed keeps the same frame and title, so the heading does not
  jump when the reading lands.

A goal or pull request page is not a tab and keeps its own crumb and header.

## The top bar

The bar is one line at 1440px wide. To fit, it is the one place controls stay compact: its
buttons are 26px tall, its tabs pad 7px a side, the fleet gauge's cap stepper drops its "cap" label
(Fleet already names it), the pull requests tab is named PRs, search is its
icon and its keys without the word, and the Needs you tab carries no "new"
tag, since it is the page the cockpit opens on. It
still wraps rather than crops when it runs out of room on a narrower window, and grows to hold the
second line rather than drawing it over the page.

## Phone

At 720px wide or less the cockpit is laid out for a phone. It does not have to be as good as the
desktop, only usable: nothing makes the page wider than the screen, so the browser never zooms out.

- The page scrolls as one, so the top bar scrolls away instead of holding a third of the screen.
- The top bar folds to two lines: the logo with a Fleet button showing live/cap (or "paused"), and
  the tabs, which scroll sideways in their own strip. The Fleet button opens the rest of the bar
  (fleet controls, the usage pill, the town, the pets paw, the menu) under the tabs. While folded it carries the
  menu's dot when the menu has something to look at, so folding hides no warning. On a wider screen the button is not drawn and the bar is unchanged.
- A row that no longer fits folds instead of being cut off: a control bar's groups wrap inside themselves, and on
  Home an ask's tag and reference go under its title.
- Multi-column layouts (the config rail, the orchestrator's split, the insights grid, one column) stack.
- The tickets table drops its columns: each row is a small card, the title (wrapping) and its
  reference on top, the feature under it when the list is flat, then watch, state, cost and changed
  on one line. The plain `#id` is hidden, since the reference already names it. Only the sortable
  headings stay.
- A card's one-line rows wrap: the title takes the
  line, and the state word, readings and references drop under it at their natural width. On Needs
  you, a goal's line does the same.
- Titles wrap instead of being cut off with an ellipsis: goal titles and stage names, card
  row names, the PRs tab's row titles (each row drops its marks and buttons under the title), and
  Insights' bar names.
- Wide tables (errors, the orchestrator's cycles, the pet catalogue) keep their columns and scroll
  sideways inside their card.
- A card's heading and the goal page's control rows wrap, so a link such as Open in Claude Code
  drops to the next line rather than pushing the page wider.
- The goal line's map scrolls sideways inside its card, and the ask rail stands under it.

All of it is in `@media (max-width: 720px)` blocks in `web/src/console/console.css`: the main one
near the end, and two beside the rules they change (the description columns and the Watch page's
reading rows).

`test/phoneWidth.test.ts` holds it: it starts `npm run demo` on a free port and, in a 390px-wide
Chromium, opens every tab and a goal page and checks none is wider than the screen. It skips with
the install command when Playwright has no Chromium on the machine; CI installs one, so it always
runs there.

## The ask in front

On Needs you ([needs-you](needs-you.md#the-ask-in-front)) the ask in front reads as the one question on
the page: its headline is 22px and wraps rather than cutting off, its body 14px.
That holds in the modal an ask opens in.

## The goal page

The goal page is kept minimal. This replaces the header in `cockpit.md#the-headers-controls`
and `#who-is-on-the-goal`.

- The header is the goal's number and title, its type and state, and any problems on it. It draws
  no verdict, appraisal or investigation chips, and no agent count or cost.
- Under it, one row: Give instructions, Open in Claude Code, Open ticket, and More.
- More shows the rest: the run state (working, done, abandon), watch, prioritise, the profile pin,
  and filing a bug.
- Every control on that row is an ordinary one. Give instructions is not filled: the page's one filled
  button belongs to the ask that is waiting.
- The stage tabs are an underlined row on the page's ground, with the chosen stage's cards on the page
  under it ([the tabs and the pane](cockpit.md#the-tabs-and-the-pane)).
- Every card on a pane is the library's card: its heading, a count as a tag where it is a number, a
  dim line where it is a sentence ("0 of 3 done", "never run"), and its controls at the right end.
- The environments of a stage that has more than one are a segmented control above the cards, each with
  its standing as a tag.
