---
summary: 'Capture now, work later: drops, sorting, Later, and coming back'
area: fleet turns
owns:
  - src/inbox/**
  - src/system/systemInbox.ts
  - src/types/inbox.ts
  - src/wire/inbox.ts
  - src/server/routes/inbox.ts
  - web/src/components/{InboxPage,LaterMatches,SourcesPage,inboxLater}.tsx
---

# The inbox

Work turns up in conversations long before anyone wants to start it: a call, a chat, a meeting
transcript, a screenshot. Some of it is work to do; some is feedback on something planned, a
decision, or a preference someone holds. A ticket is too early for it — a watched ticket is work the
fleet dispatches for — and a discussion file ([discussions](discussions.md)) belongs to one story,
which most of this has no story yet.

The **inbox** is where it goes. The operator drops it in; a short model turn splits it into items and
suggests where each belongs; the operator checks each one; what has no home yet is **parked in
Later**, and is offered back on the goal page of any goal it looks related to. **Nothing in the inbox
ever starts work**, and **nothing in it leaves the operator's machine until they say so**: the
harness can read Teams for it, but never posts there, and what the inbox writes into a discussion
file is private — kept from every agent, and so from every pull request, ticket and comment an agent
writes — until the operator shares it.

## Invariants

- **Nothing captured is dispatched, filed or labelled by the harness.** A drop is stored; an item reaches a discussion file, Later, or a ticket only when the operator presses for it. → [§](#checking-what-it-found) · `test/inbox.test.ts`
- **With `discussionsDir` unset the inbox is off**: no file is written, a drop is refused, no sorting turn runs and the Sources tab draws no Inbox view. → [§](#where-it-is-kept) · `test/inbox.test.ts`
- **The sorting turn names only homes it was shown**; any other number becomes "park it". → [§](#the-answer) · `test/inbox.test.ts`
- **The match turn names only items it was shown**; any other id is dropped, and at most five are kept. → [§](#coming-back) · `test/inbox.test.ts`
- **A goal's match verdict is judged again only when its or its feature's title changes or an item it has not judged is in Later**; an item leaving does not, and a failed turn is not retried until one of those changes. → [§](#coming-back) · `test/inbox.test.ts`
- **Every write to Later re-reads the file and replaces only its own section**, keeping every line the operator wrote. → [§](#later) · `test/inbox.test.ts`
- **An item already written to a discussion file is not undone from the inbox**; it is changed in the file, which is the record ([discussions](discussions.md#what-it-is-not)). → [§](#checking-what-it-found) · `test/inbox.test.ts`
- **A suggestion that a parked item is related never holds a goal.** It is a box on the Discussion tab, not an ask and not a hold. → [§](#coming-back) · `test/inboxAgents.test.ts`
- **The raw drop never reaches a worker's prompt.** Only what the operator accepts, written as a discussion entry, is handed to agents — and only once shared. → [§](#checking-what-it-found) · `test/inboxAgents.test.ts`
- **An entry the inbox writes is private until the operator shares it**: `discussionSection` hands no agent an entry authored `operator (via the inbox)`. → [§](#private-until-shared) · `test/inboxTeams.test.ts`
- **The Teams scan can only read.** It may call only the MCP tools `inboxTeams.readTools` names, under `--permission-mode dontAsk`, so any other tool — sending, replying, reacting — is refused, not asked. → [§](#teams) · `test/inboxTeams.test.ts`
- **A Teams message already saved is not saved again**: its id is kept in `teams.json`. → [§](#teams) · `test/inboxTeams.test.ts`

## Where it is kept

Beside the discussion files, in the same `<discussionsDir>/<repo>/` folder, so it can sit inside the
same Obsidian vault. `InboxFiles` (`src/inbox/inboxFiles.ts`) owns both:

- **Each drop is a folder**, `inbox/<id>/`, holding `drop.json` (the text as pasted, who it came from,
  what it is about, the sorting status and the items) and each screenshot as `image-<n>.<ext>`. The id
  is the local time it was saved plus four hex digits. A `drop.json` that cannot be parsed, or lacks
  its `createdAt`, `text`, `images` or `items`, is left out of the list and recorded through `errors.record`.
- **Later is one Markdown file**, `later.md` ([below](#later)).
- **The match verdicts** are `matches.json`, one per goal ([below](#the-match-turn)).
- **The Teams scan's state** is `teams.json`: when the last answered scan started, when one was last
  tried, its failure, and the message ids already saved ([below](#teams)).
- Neither is read as a discussion file: the discussion listing takes only `.md` files whose name leads
  with an issue number.

No store table holds any of it, for the reason discussion files have none: the files are the record.

## Dropping something in

`POST /api/inbox` takes `text`, an optional `from` and `about` (an issue number), and up to four
images as `attachments`, under the same checks and size limits as a job brief's
([jobs-and-tickets](jobs-and-tickets.md)): PNG, JPEG, GIF or WebP, 5 MB each, recognised by their bytes. A
drop with neither text nor an image is refused. Saving a drop asks the sorter to run straight away.

## Teams

Set up, the harness reads named Teams chats and saves what is worth keeping as drops, which are then
sorted like any pasted drop (`TeamsScanDesk`, `src/inbox/teams.ts`). Teams is reached through an
MCP server the operator configures, or a claude.ai connector their Claude login already has (such as
Microsoft 365) — LubbDubb holds no Microsoft credential:

| Key                       | Meaning                                                                                                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `inboxTeams.mcpConfig`    | An MCP config file (`{ "mcpServers": … }`) naming the Teams server, resolved against `repoRoot`. Optional when every `readTools` entry is a claude.ai connector's. `fileOnly`. |
| `inboxTeams.readTools`    | The tools the scan may call, each `mcp__<server>__<tool>` — only reading ones; a connector's are `mcp__claude_ai_<Connector>__<tool>`. Anything else is refused. `fileOnly`.   |
| `inboxTeams.chats`        | The chats and channels to read, by name.                                                                                                                                       |
| `inboxTeams.everyMinutes` | How often to read them; default 30, raised to 5 if lower.                                                                                                                      |
| `inboxTeams.model`        | The scan's model; default `"sonnet"`, and an empty one is the default.                                                                                                         |
| `inboxTeams.effort`       | The scan's effort; default `"low"`. Empty passes no `--effort` ([configuration](configuration.md#effort)); an unknown level turns Teams off.                                   |

- **Off** unless `readTools` and `chats` are set, `mcpConfig` too unless every read tool is a
  claude.ai connector's (`mcp__claude_ai_…`), and the inbox is on. A
  half-set block is recorded through `errors.record` and the Inbox page says what is missing; a
  `readTools` entry that is not one named MCP tool — a bare server (`mcp__teams`) or a `*` — turns
  it off the same way, since either would allow the server's sending tools too.
- **The turn** is one headless `claude` turn on `inboxTeams.model` at `inboxTeams.effort`, with the `inbox-teams-scan`
  template as its system prompt and only the Teams server loaded (`--strict-mcp-config`). When any
  read tool is a connector's, the turn launches without `--strict-mcp-config` — that flag drops every
  claude.ai connector, and a connector cannot be named in a config file — and passes `--mcp-config`
  only if a file is set. Every other MCP server the operator's own Claude setup names then starts in
  the turn too (their other connectors, and user- and local-scope servers), with whatever start-up
  that server does; their tools are refused like any tool outside `readTools`. No
  settings file is loaded (`--setting-sources ''`), so no allow rule or hook the operator keeps for
  their own sessions reaches it. Its allowed tools are `readTools` alone, under `--permission-mode dontAsk`; `Bash`, `Edit`, `Write`,
  `Read` and the web tools are refused. The user message names the chats and the time to read from:
  the start of the last scan that answered, or the last 24 hours on the first.
- **Every read tool must be in the turn.** Before the answer counts, each `readTools` entry is looked
  for in the turn's init event tool list, or among the tools the turn called — a connector can
  finish connecting after init (`HeadlessTurns.run`'s `needs`). One missing — a connector not
  connected, a server that failed to start, a misspelt name — fails the scan with the missing names
  as its reason and keeps the read-from point. A turn that ended in error, a usage limit or a refused
  login keeps that outcome instead. Without this a turn with no Teams tools answers
  `{ "drops": [] }`, which reads as "nothing new" on every scan.
- **Name only chat and channel tools.** A broad connector tool, such as one that reads any resource
  by URI (mail, files, sites), reaches far more than chats; `readTools` should list only the tools
  that read chats and channels.
- **The answer** is one JSON object, `{ "drops": [{ chat, from, text, ids }] }` (`parseScan`), at most
  20 drops. Each becomes a drop carrying `teams: { chat }`. A drop whose every message id is already
  in `teams.json` is skipped; the last 2,000 ids are kept. An answer with more than 20 keeps the
  read-from point where it was and says so, so the next read covers the same time again.
- **When**: at the end of a cycle once `everyMinutes` have passed since the last try, and on **Read
  Teams now** (`POST /api/inbox/teams/scan`). A failed turn keeps its reason and leaves the read-from
  point where it was; a usage limit pauses scanning until the reset.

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
  is loaded. The model and effort are `inbox.model` and `inbox.effort`, `"sonnet"` and `"low"` by
  default; `inbox` is deep-merged across layers, `model` may not be empty, and an empty `effort` passes
  no `--effort` ([configuration](configuration.md#effort)). Either can be dropped to the small model: a sort
  splits and labels one drop and judges little.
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
  and `ticketFiler` ([jobs-and-tickets](jobs-and-tickets.md#filing-a-ticket)), never by the inbox.
- **Undo** puts a parked, dropped or ticketed item back to `open`; a parked item's Later section is
  removed. An item already added to a discussion file is not undone here, and neither is a parked
  item whose Later section is gone — moved into a discussion or dropped from Later — since adding it
  again could write it twice.
- A drop whose items are all settled can be removed, which deletes its folder and screenshots.

## Private until shared

Every entry the inbox writes into a discussion file — an item added, a parked item moved or pulled
in — is authored `operator (via the inbox)`, and that author makes it **private**
(`DiscussionEntry.private`, set by the parser). `discussionSection` (`src/discussions/promptSection.ts`)
leaves private entries out of every agent's prompt, standing decisions included, so nothing an agent
writes — a pull request, a ticket, a tracker or review comment — can carry it. While a story's or
its feature's file holds a private entry, the section names "the operator's discussion file" in
place of its path, so an agent is not pointed at the file to read it whole. This changes what v1's
[discussions](discussions.md#what-agents-read) says agents read.

- **Share with agents**, on the entry in the Discussion tab
  (`POST /api/discussions/:number/entries/:id/share`, `DiscussionFiles.share`), rewrites its author to
  `operator (via the inbox, shared)`; from then on it is handed over like any other entry. Editing
  the heading's author in the file does the same.
- `discussion_read` marks a private entry `private: true`, and `discussion_publish` drafts its summary
  without them unless the operator names one: publishing is the operator's own say-so.
- Making a ticket from an item is the operator's own press in their own Claude, so it is not held back.
- **Shared, an entry on a story reaches the story's feature supervisor** as an `inbox_shared` event,
  and never before ([feature-supervisor](feature-supervisor.md#inbox-entries)); so does its feature's module
  supervisor, where it has one ([module-supervisor](module-supervisor.md#what-wakes-it)).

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

- An item **matches** when its `About` is the goal or the goal's feature, or when a **match turn**
  judged it related. Named items come first, then the judged ones in the turn's order; at most five.
  Each judged item shows the turn's one-line reason.
- Until the goal has a fresh verdict, or where its turn failed or none may launch, an item matches
  instead when its title and body share **at least two words** with the goal's and its feature's
  titles — words of four letters or more, common words left out, a trailing plural `s` dropped —
  ordered by words shared.
- **Pull in** moves the item into the goal's discussion file as a private entry: no agent reads it
  until the operator shares it ([Private until shared](#private-until-shared)), and then the planner,
  coders and reviewer read it through the existing prompt section
  ([discussions](discussions.md#what-agents-read)). Nothing new is put into any prompt template.
- **Not related** adds the goal to the item's `Not related:` line, so it is not offered there again.

### The match turn

Reading a goal's matches asks `InboxMatchDesk` (`src/inbox/matchDesk.ts`) to judge that goal, and the
read answers at once from what is already known. The desk runs one headless `claude` turn at a time on
`inbox.model` at `inbox.effort`, with the `inbox-match` template (`src/inbox/prompt.ts`) as its system
prompt and no tools. Its message (`renderMatchMessage`, `src/inbox/matchJudge.ts`) names the goal, its
feature, and every Later item not named for either and not turned away from the goal, at most 100,
each with its id. The answer is one JSON object, `{"related": [{"id", "why"}]}`; an id not shown is
dropped and at most five are kept (`parseMatch`). With nothing to ask about, no turn runs.

The verdict is kept per goal in `matches.json` beside `later.md`: the goal's and feature's titles, a
fingerprint (id and a digest of title and body) of every item in Later when it was judged, the related
ids with their reasons, and any failure. It holds while the titles are unchanged and every item now in
Later is among those fingerprinted, so pulling an item in or dropping one costs no turn, while a new or
edited item, or a renamed goal, is judged again on the next read. A failed turn is recorded through
`errors.record` and kept as the verdict, so it is not retried until one of those changes; until then
the word overlap stands in. A usage limit pauses the desk until it resets, and the goal waits.

A judged match is wrong in the same safe direction the word overlap is: a missed match leaves the item
in Later, and a false one costs one press.

## In the cockpit

### The Sources tab

**Sources** is a tab in the top bar, always drawn (`SourcesPage`, `web/src/components/SourcesPage.tsx`,
`?tab=inbox`, so links saved to the Inbox still land). It holds what the harness reads, so the
Orchestrator tab is left with what it does. Its view is `Place.sourceView` (`?src=`): **Inbox**,
drawn only where `discussionsDir` is set, **Signals** ([signals](signals.md#in-the-cockpit)) and
**Reads** ([source-reads](source-reads.md#in-the-cockpit)), **Decisions**, what supervisors told the work
under them and why ([guidance](guidance.md#in-the-cockpit)), **Step-ins** (`?src=step-ins`), each time the operator
had to step in and why ([step-ins](step-ins.md#in-the-cockpit)), and **History**, what the supervisors asked and
read ([source-reads](source-reads.md#the-history)). With no view named it opens on the first one
drawn. A link to the Orchestrator's old Signals or Reads view (`?tab=feed&ov=signals`, `ov=reads`)
lands on that view here. A source the mission names next — email, meeting transcripts — is another
view of this tab.

### The Inbox view

The Inbox view (`InboxPage`, `web/src/components/InboxPage.tsx`) has:

- **Drop something in** — the text box, who it came from and what it is about. A screenshot pasted
  into the box, dropped on the card, is attached; each shows as a thumbnail that can be removed.
- **Drops**, newest first. A drop is a row: its headline (one line, cut short) over where it came from,
  when, its Teams chat and its screenshots, with its linked story and status at the right.
  An item's kind (work, feedback, decision, preference) is dim text beside its title. Each has its status (waiting, sorting, could not sort, check _n_,
  sorted), its text, its screenshots (read through `GET /api/inbox/:id/images/:file` with the
  operator's token), and its items with their presses.
- **Later**, every parked item with Move, Make a ticket and Drop.
- **A Teams line** under the Drops heading, where Teams is set up: the chats, when they were last read, the last failure and
  **Read Teams now**. A drop the scan saved names its chat.

The page polls every ten seconds. The "From Later" box on the Discussion tab is `LaterMatches`
(`web/src/components/LaterMatches.tsx`).

## Routes

| Route                             | What it does                                                  |
| --------------------------------- | ------------------------------------------------------------- |
| `GET /api/inbox`                  | `InboxPayload`: on or off, sorter, drops, Later, Teams status |
| `POST /api/inbox`                 | Saves a drop                                                  |
| `GET /api/inbox/:id/images/:file` | One screenshot's bytes                                        |
| `POST /api/inbox/:id/again`       | Sorts a drop again                                            |
| `POST /api/inbox/:id/remove`      | Deletes a drop and its screenshots                            |
| `POST /api/inbox/:id/items/:item` | `accept`, `park`, `drop`, `ticketed` or `reopen` an item      |
| `POST /api/inbox/later/:id`       | `move`, `drop` or `not-related` a parked item                 |
| `GET /api/inbox/related/:number`  | The parked items that look related to a goal                  |
| `POST /api/inbox/teams/scan`      | Reads Teams now; 409 where Teams is not set up                |

A write with the inbox off answers 409; one that fails on the disk is recorded and answers 500.

## Not built yet

- **Email as a source.** It would arrive as drops like Teams does. Pasting and Teams are the only
  sources today.
- **Meeting transcripts are pasted, not scanned.** The official Teams MCP server reads chats and
  channels, not meeting transcripts, so a transcript is pasted in as a drop and sorted like any
  other. A server that reads transcripts could be added to `inboxTeams.mcpConfig` later.
- **The supervisor pulling in a strong match itself** when a goal is planned.
