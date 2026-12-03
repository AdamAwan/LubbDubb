# 16 — The inbox

Work turns up in conversations long before anyone wants to start it: a call, a chat, a meeting
transcript, a screenshot. Some of it is work to do; some is feedback on something planned, a
decision, or a preference someone holds. A ticket is too early for it — a watched ticket is work the
fleet dispatches for — and a discussion file ([40](../v1/40-discussions.md)) belongs to one story,
which most of this has no story yet.

The **inbox** is where it goes. The operator drops it in; a short model turn splits it into items and
suggests where each belongs; the operator checks each one; what has no home yet is **parked in
Later**, and is offered back on the goal page of any goal it looks related to. **Nothing in the inbox
ever starts work.**

## Invariants

- **Nothing captured is dispatched, filed or labelled by the harness.** A drop is stored; an item reaches a discussion file, Later, or a ticket only when the operator presses for it. → [§](#checking-what-it-found) · `test/inbox.test.ts`
- **With `discussionsDir` unset the inbox is off**: no file is written, a drop is refused, no sorting turn runs and the tab is not drawn. → [§](#where-it-is-kept) · `test/inbox.test.ts`
- **The sorting turn names only homes it was shown**; any other number becomes "park it". → [§](#the-answer) · `test/inbox.test.ts`
- **Every write to Later re-reads the file and replaces only its own section**, keeping every line the operator wrote. → [§](#later) · `test/inbox.test.ts`
- **An item already written to a discussion file is not undone from the inbox**; it is changed in the file, which is the record ([40](../v1/40-discussions.md#what-it-is-not)). → [§](#checking-what-it-found) · `test/inbox.test.ts`
- **A suggestion that a parked item is related never holds a goal.** It is a box on the Discussion tab, not an ask and not a hold. → [§](#coming-back) · _no test_
- **The raw drop never reaches a worker's prompt.** Only what the operator accepts, written as a discussion entry, is handed to agents. → [§](#checking-what-it-found) · _no test_

## Where it is kept

Beside the discussion files, in the same `<discussionsDir>/<repo>/` folder, so it can sit inside the
same Obsidian vault. `InboxFiles` (`src/inbox/inboxFiles.ts`) owns both:

- **Each drop is a folder**, `inbox/<id>/`, holding `drop.json` (the text as pasted, who it came from,
  what it is about, the sorting status and the items) and each screenshot as `image-<n>.<ext>`. The id
  is the local time it was saved plus four hex digits. A `drop.json` that cannot be parsed, or lacks
  its `createdAt`, `text`, `images` or `items`, is left out of the list and recorded through `errors.record`.
- **Later is one Markdown file**, `later.md` ([below](#later)).
- Neither is read as a discussion file: the discussion listing takes only `.md` files whose name leads
  with an issue number.

No store table holds any of it, for the reason discussion files have none: the files are the record.

## Dropping something in

`POST /api/inbox` takes `text`, an optional `from` and `about` (an issue number), and up to four
images as `attachments`, under the same checks and size limits as a job brief's
([13](../v1/13-jobs-and-tickets.md)): PNG, JPEG, GIF or WebP, 5 MB each, recognised by their bytes. A
drop with neither text nor an image is refused. Saving a drop asks the sorter to run straight away.

## Sorting a drop

`InboxSortDesk` (`src/inbox/sortDesk.ts`) sorts **one drop at a time, oldest first**, at the end of
every cycle and whenever a drop is saved. It marks the drop `sorting`, sends one headless `claude`
turn (`ClaudeInboxBrain`, `src/inbox/runner.ts`) and records the answer. A restart finds any drop
left `sorting` and sets it back to `new`; a turn cut short by shutdown records nothing, so its drop
stays `sorting` for that reset rather than reading `failed`. Once a look finds no `new` drop, the cycle-end runs skip the
folder until a drop is saved or sorted again (`nudge`).

- **The system prompt** is the `inbox-sort` template (`src/inbox/prompt.ts`), operator-overridable like
  every other. **The user message** (`renderSortMessage`, `src/inbox/sortMessage.ts`) is the drop as
  pasted, who it came from, what it is about, the absolute path of each screenshot, and the open
  issues of the world snapshot — number, story or feature, title, parent — up to 300.
- **The turn may only read.** Its tools are `Read` alone, with the drop folder added as a readable
  directory so it can open the screenshots; `Bash`, `Edit` and `Write` are refused and no MCP server
  is loaded. The model is Sonnet at low effort, fixed in code.
- **A usage limit** puts the drop back to `new` and pauses sorting until the reset. **A failed turn or
  an unreadable answer** leaves the drop `failed` with the reason, and **Sort again** (`resortDrop`) sets it back to
  `new` — only while none of its items has been settled, since re-sorting replaces them.
- Where no real `claude` may launch (a test, a faked runtime), there is no sorter: drops wait `new`
  and the page says so.

### The answer

The turn ends with one JSON object, `{ "items": [{ kind, title, quote, home, why }] }`, read by
`parseSort` (`src/inbox/sortAnswer.ts`) from the last JSON object in its text. `kind` is `work`,
`feedback`, `decision` or `preference`; an item with any other kind, or no title, is dropped. A
`home` that is not one of the numbers the turn was shown becomes null — park it. At most 30 items
are kept.

## Checking what it found

Each item waits `open` until the operator settles it (`actOnItem`, `src/inbox/actions.ts`):

| Press              | What it does                                                                                                      |
| ------------------ | ----------------------------------------------------------------------------------------------------------------- |
| **Add**            | Writes the item into the named story or feature's discussion file, through the discussion writer. Needs a number. |
| **Park for later** | Appends it to Later, carrying its suggested home (or the drop's `about`) as its `About`.                          |
| **Make a ticket**  | Opens `/lubbdubb:file` in the operator's Claude with the item as the draft, then marks it ticketed.               |
| **Drop**           | Lets it go.                                                                                                       |

- **Add** writes a work item as an `idea`, a decision as a `decision`, and feedback and preferences
  as `note`s (a preference's body leads with "Preference:"), authored `operator (via the inbox)`. The
  number must be one the world lists or a discussion file holds (`knownDiscussionSubject`). Decisions
  stay the operator's: the sorter only proposes one, and only the operator's press writes it.
- **Make a ticket** files nothing itself. Everything a ticket must carry is set by `/lubbdubb:file`
  and `ticketFiler` ([13](../v1/13-jobs-and-tickets.md#filing-a-ticket)), never by the inbox.
- **Undo** puts a parked, dropped or ticketed item back to `open`; a parked item's Later section is
  removed. An item already added to a discussion file is not undone here, and neither is a parked
  item whose Later section is gone — moved into a discussion or dropped from Later — since adding it
  again could write it twice.
- A drop whose items are all settled can be removed, which deletes its folder and screenshots.

## Later

`later.md` holds the parked items, one `##` section each (`src/inbox/later.ts`):

```md
## Work · 2026-12-03 ^l-ab12

Order history page is slow

> can we look at the slow order history page at some point? not urgent

From: Priya
About: #412
Not related: #430
```

The heading's kind, date and `^id` are read; the first line is the title (written on one line, as
is `From:`); `From:`, `About:` and
`Not related:` lines are read wherever they sit; the rest is the body. A section whose heading cannot
be read is left exactly as it is and not listed. Every write re-reads the file, swaps only its own
section, and replaces the file through a temp file and a rename.

From the **Later** list the operator can **move** an item into a story or feature's discussion (which
removes it from Later), make a ticket of it, or drop it.

## Coming back

The goal page's Discussion tab asks `GET /api/inbox/related/:number` which parked items look related
to the goal (`relatedLater`, `src/inbox/related.ts`), and draws them in a "From Later" box above the
entries with **Pull in** and **Not related**:

- An item **matches** when its `About` is the goal or the goal's feature, or when its title and body
  share **at least two words** with the goal's and its feature's titles — words of four letters or
  more, common words left out, a trailing plural `s` dropped. Named items come first, then by words
  shared; at most five.
- **Pull in** moves the item into the goal's discussion file, where the planner, coders and reviewer
  read it through the existing prompt section ([40](../v1/40-discussions.md#what-agents-read)).
  Nothing new is put into any prompt template.
- **Not related** adds the goal to the item's `Not related:` line, so it is not offered there again.

The match is a word overlap, not a model turn: cheap enough to run on every read, and wrong in the
safe direction — a missed match leaves the item in Later, and a false one costs one press.

## In the cockpit

**Inbox** is a tab in the top bar, drawn only where `discussionsDir` is set (`InboxPage`,
`web/src/components/InboxPage.tsx`). It has:

- **Drop something in** — the text box, who it came from and what it is about. A screenshot pasted
  into the box, dropped on the card, is attached; each shows as a thumbnail that can be removed.
- **Drops**, newest first, each with its status (waiting, sorting, could not sort, check _n_,
  sorted), its text, its screenshots (read through `GET /api/inbox/:id/images/:file` with the
  operator's token), and its items with their presses.
- **Later**, every parked item with Move, Make a ticket and Drop.

The page polls every ten seconds. The "From Later" box on the Discussion tab is `LaterMatches`
(`web/src/components/LaterMatches.tsx`).

## Routes

| Route                             | What it does                                                   |
| --------------------------------- | -------------------------------------------------------------- |
| `GET /api/inbox`                  | `InboxPayload`: on or off, whether a sorter runs, drops, Later |
| `POST /api/inbox`                 | Saves a drop                                                   |
| `GET /api/inbox/:id/images/:file` | One screenshot's bytes                                         |
| `POST /api/inbox/:id/again`       | Sorts a drop again                                             |
| `POST /api/inbox/:id/remove`      | Deletes a drop and its screenshots                             |
| `POST /api/inbox/:id/items/:item` | `accept`, `park`, `drop`, `ticketed` or `reopen` an item       |
| `POST /api/inbox/later/:id`       | `move`, `drop` or `not-related` a parked item                  |
| `GET /api/inbox/related/:number`  | The parked items that look related to a goal                   |

A write with the inbox off answers 409; one that fails on the disk is recorded and answers 500.

## Not built yet

- **Teams, email and meeting transcripts as sources.** They would arrive as drops like any other,
  read on demand from the chats the operator names. Pasting is the only source today.
- **A model-judged match** in place of the word overlap, or the supervisor pulling in a strong match
  itself when a goal is planned.
