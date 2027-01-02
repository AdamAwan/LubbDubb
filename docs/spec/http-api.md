---
summary: 'The HTTP server: its shape, authentication, request validation, the shared routes, the state snapshot and its sections, the wire contract and the WebSocket'
area: core
owns:
  - src/server/{apiUrl,app,askReads,auth,byteRange,hub,stateAsks,stateConfigRules,stateIssueReads,stateReads,stateSnapshot,validation}.ts
  - src/server/CLAUDE.md
  - src/server/routes/{agents,context,control,escalations,humanTasks,issues,jobs,plans,readings,schedules,state,upstreamFiling}.ts
  - src/wire/{state,agents,settings}.ts
  - src/wire.ts
  - src/types.ts
  - src/schemaErrors.ts
---

# HTTP and WebSocket API

`src/server/app.ts` builds the Fastify instance; `src/server/hub.ts` fans events out to sockets. The
server listens on `config.host:<port>`, defaulting to **loopback** (`127.0.0.1`), and every `/api/*`
route and the `/ws` socket require a **bearer token** — see [Authentication](#authentication) below.
The MCP tool channel still uses a Unix socket rather than a second HTTP surface: a socket with 0600
file permissions is a stronger boundary than a token for a channel with fleet-wide write access to
the store, and it needs no credential in an agent's argv.

Rate limiting is registered with `global: false`: only routes that opt in are limited, so the
cockpit's frequent state polling is never throttled.

## Invariants

- **Every `/api/*` route and the `/ws` upgrade require the bearer token, matched by path prefix** so a route added later is guarded without opting in. → [§](#authentication) · `test/cockpitAuth.test.ts`
- **A route outside `/api` authorizes itself and refuses a bare request** — moving one out of the guard is safe only because of this. → [§](#authentication) · `test/cockpitAuth.test.ts`
- **Origin and Host are answered before the token** so a leaked credential never turns a rebinding attempt back into a way in. → [§](#authentication) · `test/cockpitAuth.test.ts`
- **The refusal throttle counts only refusals that read a credential; a success never counts and a `429` never extends its own block** or a polling cockpit throttles itself, or renews its block forever. → [§](#authentication) · `test/cockpitAuth.test.ts`
- **Binding a routable address with `auth.enabled: false` is refused at config load.** → [§](#authentication) · `test/cockpitAuth.test.ts`
- **A request carrying a file extension is never answered with the app shell** — a stale chunk answered `200 text/html` leaves a cockpit that will not start, with nothing naming the bundle. → [§](#the-spa-fallback) · `test/appShell.test.ts`
- **A handler reads no request itself; it takes `checked` input, and a refusal is a returned `400`, never a throw** — a malformed request recorded as a harness fault buries real faults under other people's typos. → [§](#request-validation) · `test/requestValidation.test.ts`
- **Every field states its own refusal in full; no 400 opens in zod's stock words** since the 400 body drops field paths and the message is the caller's only statement of what was wrong. → [§](#request-validation) · `test/requestValidation.test.ts`
- **Every shape a route ships is declared once under `src/wire/`, type-only, and `src/wire.ts` is the only server module `web/src/` names** — two copies of the shape compile green while a panel renders empty. → [§](#the-wire-contract) · `test/wireContract.test.ts`
- **A `dirty` without `sections` means all of them, and slot-taking events plus `cycle:end` and `world:events` stay unscoped** — an over-narrow frame silently stops a surface updating. → [§](#what-a-dirty-may-narrow-itself-to) · `test/hub.test.ts`

## Shape

`app.ts` is **wiring and nothing else**: the auth hook, the error handler, the `/ws` socket, the
static SPA, and a list of route modules it mounts in order. Everything else lives beside the thing it
is about.

| Module                                                      | Holds                                                                                                                                                                                                                 |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `routes/state.ts`                                           | `/api/state`, `/api/prompts`, `/api/config` and its writes, `/api/ci-policy`, `/api/mcp`, `/api/health`                                                                                                               |
| `routes/agents.ts`                                          | One agent's transcript and the files it wrote, and respond / kill / complete / interrupt / resume / profile / extend a stall park                                                                                     |
| `routes/artifacts.ts`                                       | `/artifacts/:id`, `/attachments/:id`, `/local-validations/:id/files/:name` and the `/validation-captures/…` routes, their capability signers, and the path confinement ([artifacts](artifacts.md))                    |
| `routes/control.ts`                                         | `/api/pulse`, `/api/errors/clear`, `/api/control`, `/api/prs/:number/watch`                                                                                                                                           |
| `routes/escalations.ts`                                     | Escalations, proposals, recovery                                                                                                                                                                                      |
| `routes/humanTasks.ts`                                      | Work only a person can do: filing one, and the ways it settles                                                                                                                                                        |
| `routes/issues.ts`                                          | One goal's verbs: watch, state, profile, parent and area path, priority, conclusion, instructions, delivered, the environment gate, shortfall, appraisal, investigation, bug, dismiss-run, snooze, and its older runs |
| `routes/upstreamFiling.ts`                                  | `/api/issues/filing-target` and `POST /api/issues` — filing an issue on the LubbDubb project's own tracker                                                                                                            |
| `routes/jobs.ts`                                            | `/api/jobs`, `/api/jobs/:id/cancel`, `/api/upnext/order`, `/api/upnext/push`, `/api/upnext/profile`                                                                                                                   |
| `routes/plans.ts`                                           | Plan history, replan, acceptance ticks, part model pins, regrouping, restarting a part                                                                                                                                |
| `routes/validation.ts`                                      | One validation check's current reading — result, defer, waive, reset, pass, handover ([validation](validation.md))                                                                                                    |
| `routes/schedules.ts`                                       | Recurring briefs: write, edit, run now, delete                                                                                                                                                                        |
| `routes/readings.ts`                                        | `/api/retrospectives/:ref`, `/api/scratchpads/:ref`                                                                                                                                                                   |
| `routes/prs.ts`                                             | `/api/prs/agents`, the reviewer picker and assignment, reopening a review thread                                                                                                                                      |
| `routes/work.ts`, `routes/tickets.ts`, `routes/features.ts` | The work graph, the tracker mirror and the feature board ([cockpit](cockpit.md))                                                                                                                                      |
| `routes/listen.ts`                                          | `POST /api/listen/send` ([needs-you](needs-you.md#the-wait))                                                                                                                                                          |
| `routes/guidance.ts`                                        | What supervisors told the work under them ([guidance](guidance.md))                                                                                                                                                   |
| `routes/stepIns.ts`                                         | Each time the operator had to step in ([step-ins](step-ins.md))                                                                                                                                                       |
| `routes/handled.ts`                                         | Handled for you ([handled](handled.md))                                                                                                                                                                               |
| `routes/discussions.ts`                                     | A goal's discussion file ([discussions](discussions.md))                                                                                                                                                              |
| `routes/pets.ts`                                            | The vivarium ([pets](pets.md#routes))                                                                                                                                                                                 |
| `routes/town.ts`                                            | Robot Town ([robot-town](robot-town.md#routes))                                                                                                                                                                       |
| `routes/usage.ts`                                           | `POST /api/usage/events` ([usage-metrics](usage-metrics.md))                                                                                                                                                          |
| every other `routes/*.ts`                                   | The routes of one subsystem, specified by the spec that owns that file (`npm run spec:map src/server/routes/<file>`)                                                                                                  |
| `stateSnapshot.ts`                                          | `buildStateSnapshot`, its sections, and the cockpit-only lenses (stacks, PR attention) it folds                                                                                                                       |
| `askReads.ts`                                               | The asks and pull requests as Claude Code reads them — `askQueue`, `askSnapshot`, `prInputs` — off the snapshot's reads                                                                                               |
| `stateAsks.ts`                                              | The `asks` section, read off whatever else the reply built ([below](#the-asks-section))                                                                                                                               |
| `stateReads.ts`                                             | The snapshot's shared reads: world, plans, verdicts, pickup context and the shift log                                                                                                                                 |
| `stateIssueReads.ts`                                        | Each world issue enriched with its pickup, verdicts, spend and validation readings                                                                                                                                    |
| `stateEnvironmentViews.ts`                                  | Environment reach, health, watch windows, remote sheets and tenant commands                                                                                                                                           |
| `stateLocalRunViews.ts`                                     | The local run, its per-ref facts and targets, and a goal's local validation                                                                                                                                           |

Each module exports one `register(app, ctx)` — the `RouteModule` type in `routes/context.ts` — and
takes a `RouteContext` of `{system, hub, artifactKey, artifactSigner}`. It is the facade shape
`Store` has over `src/store/`, for the same reason: one closure holding every route, its schemas and the
state snapshot has no natural stopping size.

Two structural tests walk the **directory** rather than a filename, so a group added as a new module
is covered on the day it is written: `test/cockpitAuth.test.ts` reads the route table out of
`routes/` and requires a refusal from each, and `test/requestValidation.test.ts` asserts that no file
there reads a request itself.

A schema that encodes a **domain rule** rather than a request shape lives with the rule, not with the
route: `ShortfallBody` is in `src/delivery/shortfall.ts` beside `SHORTFALL_CAUSES` and
`shortfallArm`, which routes on the same fact its cross-field refinement checks.

### The SPA fallback

`web/dist` is served by `@fastify/static` off the root, **read from disk per request**: the plugin
snapshots nothing at boot, so a rebuild under a running server is picked up by the next request and
restarting to see a cockpit change is unnecessary. What the restart in `npm run serve` actually buys
is the `web:build` in front of it ([development](development.md#scripts)).

Anything the static plugin misses reaches `setNotFoundHandler`, which decides between the app shell
and a 404 through `wantsAppShell` in `app.ts`. Deep links are the reason the shell arm exists —
`/goals/42` is a route in the bundle, not a path on disk, and a reload of one has to be answered with
`index.html`. **A request carrying a file extension is never given the shell.** Vite hashes asset
names and `emptyOutDir` deletes the previous ones, so every browser still holding the last
`index.html` goes on asking for chunks that no longer exist; answering those with the shell returns
`200 text/html` for a JavaScript module, which the browser refuses on the MIME type. The cockpit does
not start, a reload does not clear it, and the server logged a successful request — the symptom is a
harness that looks broken after an upgrade, with nothing anywhere naming the bundle. A 404 says the
same staleness out loud, and one reload fixes it.

The extension is the test, rather than `Accept`: a module request and curl both ask for any type at
all, so deciding on that header would 404 a deep link typed into a terminal and fix nothing. Cockpit
routes are ref ids and slugs, which carry no dot. `test/appShell.test.ts` asserts both directions
against the predicate rather than through `buildApp` — the test job builds no `web/dist`, so the
static plugin is never registered there and an injected request would prove nothing.

## Authentication

`src/server/auth.ts` holds the whole decision as one pure function, `authorizeRequest`, with a
Fastify `onRequest` hook as a thin adapter. Three layers:

1. **Loopback binding.** `config.host` defaults to `127.0.0.1`. Binding a routable address with
   `auth.enabled: false` is refused at config load — the pair publishes an endpoint that spawns
   agents with write access to the repo.
2. **A bearer token.** `Authorization: Bearer <token>` on every `/api/*` request; `?t=<token>` on the
   `/ws` upgrade, because browsers cannot set headers on a WebSocket. The token is 32 CSPRNG bytes,
   base64url, taken from `LUBBDUBB_TOKEN` or minted into `auth.tokenFile` (0600, reused across
   restarts). It is **never** a config-file key and never a cookie — the cockpit holds it in
   `localStorage` and attaches it by hand, which is what makes the surface CSRF-proof by
   construction rather than by a second token.
3. **Host and Origin checks.** When bound to loopback, a non-loopback `Host` is refused (DNS
   rebinding). A present `Origin` that is not loopback is refused whatever it is; an absent one is
   fine, since no non-browser client sends it. Any loopback origin passes, so the Vite dev proxy on
   another port keeps working.

**The routes outside the guard each authorize themselves.** `/artifacts/:id` and `/attachments/:id`
are reached by a browser navigation and an `<img src>`, neither of which can carry the bearer header.
`test/cockpitAuth.test.ts` walks the whole route table and asserts that
every route outside `/api` refuses a bare request, which is what makes moving one out there safe.

Origin and host are answered **before** the token, so a leaked credential never turns a rebinding
attempt back into a way in. The refusal is `403` for those two and `401` for the token.

**Refusals are throttled**, at 20 per source per minute, after which that source gets `429` without
its credential being read at all. Only refusals count — a successful request never does, so the
cockpit's continuous `/api/state` polling can't throttle itself, which is the same concern that makes
rate limiting `global: false`. This is not what makes the token unguessable (256 bits already does,
and no feasible number of attempts changes that); it bounds the cost of someone hammering the port.
Once tripped it is indiscriminate — a valid token from a source that has just been guessing waits out
the window too. **The window is measured over the refusals that read a credential**, and a `429` is
not one: counting a throttled refusal would stamp a fresh entry into the window that produced it, so
a client that kept polling — the cockpit reconnects its socket every eight seconds forever — would
renew its own block with a correct token and never wait anything out. The block is in-process, so a
restart clears it as well. The counter lives in the hook (`guardRequest`, which is the whole sequence
in one place because the order of it is the property), not in `authorizeRequest`, which takes the
answer as a `throttled` boolean so the verdict stays a pure function of its inputs.

The guard matches a **path prefix**, so a route added later is protected without opting in;
`test/cockpitAuth.test.ts` asserts this by walking the route table out of `src/server/routes/` and
requiring a 401 from each. The SPA shell and its assets are deliberately unguarded: the token
arrives in a URL fragment the browser never sends, so the page has to load before it can
authenticate, and it holds no world state of its own.

**The first refusal of a run is recorded; the rest need `LUBBDUBB_DEBUG`.** A refusal that says
nothing is indistinguishable, server-side, between a wrong token and a client sending none at all —
and the second is the common one, because `web/dist` is gitignored, so a bundle built before the
token guard existed attaches no header and no `?t=` and keeps doing so through every restart and hard
refresh. So the entry names the path, the **channel** the credential arrived on (`bearer` / `query` /
`malformed` / `none`) and the `Host`/`Origin`, never the credential itself; `credential=none` also
carries the rebuild hint, and nothing else does — a refusal that did carry a token is a token
problem, and pointing its operator at the bundle would send them where the fault is not. Only the
first is recorded because a locked-out cockpit polls, which would bury it under copies of itself.
The channel comes from the same `presentedToken` the verdict used, so the line cannot contradict the
decision beside it, and it is `JSON.stringify`d before logging because every field in it is an
attacker-controlled header — a newline in an `Origin` would otherwise forge a second, fake log line.

A refused **upgrade** is answered with `Connection: close` and its socket destroyed. Without that the
connection belongs to neither side's bookkeeping and `app.close()` waits on it forever, so anyone
probing `/ws` would stop the harness shutting down.

`auth.enabled: false` removes all of it. That is how the test suite drives the routes, and it is a
supported local choice — but only while bound to loopback.

An unanticipated throw in any route is caught by `setErrorHandler`, recorded to the error log (which
mirrors it to stderr and streams it to the cockpit), and returned as a plain `500 {error}` — **for an
error that carries no status of its own**. An error that already carries a 4xx is passed through with
that status and **not** recorded: the framework has classified it as the caller's fault before any
handler ran, and the body parser's `FST_ERR_CTP_INVALID_JSON_BODY` / `FST_ERR_CTP_EMPTY_JSON_BODY`
reach every mutating route on the surface.

## Request validation

Every route reads its path params, its query string and its body through a **zod schema**. A handler
does not read the request at all: it is **wrapped in `checked(schemas, handler)`**
(`src/server/validation.ts`) and handed `{params, body, query, req, reply}` already parsed. `checked` is the only caller of `readRequest` and
the only place a refusal becomes a `400`.

That is the shape and not an implementation detail. `req.params as { number: string }` is a claim
about data the server does not control, and a hand-written check per route validates whatever its
author remembered. A handler that is _handed_ checked values has no raw request to assert about and no
check to skip.
`test/requestValidation.test.ts` asserts both structurally, over every file in `src/server/routes/`.
(The two artifact routes still read `req.query` directly — each asserts the value to `unknown` and
tests its type before use, so the assertion claims nothing about the data. A query string can be
_declared_ instead, and a route whose parameters are filters should declare one: those are the
half an operator hand-edits in the address bar, so they are the half that most wants validating.)

Four properties hold across the surface:

- **A refusal is a value, never a throw.** `setErrorHandler` means "an unanticipated throw" and
  records every one to the error log; a malformed request is neither unanticipated nor the harness's
  fault, so routing it there would bury real faults under other people's typos. `readRequest` returns
  `{ok: false, error}` and `checked` sends it as a `400 {error}`. The property is held by the **error
  handler** as well, because a body that is not JSON is refused by the content-type parser before
  `checked` can see it: a framework 4xx is returned as-is and recorded nowhere.
- **Every field states its own refusal in full** — `cap must be a number`, `invalid issue number` —
  because the 400 body joins the schema's messages and drops their field paths. A field declared
  without a message refuses with zod's stock text, which names nothing.

  The trap is that a message on the **refinement** looks like a message on the field:
  `z.string().min(1, 'slug is required')` words the _blank_ case and leaves absence and a wrong type
  stock. Zod's schema-level `error` option is the one that reaches absence, a wrong type and — on an
  enum — a string that is not one of the values. So a required string takes `requiredText`, which
  words all three arms alike, and an enum takes `{error: '…'}`. Where absence and a wrong type need
  different words, the field takes `absentOr(absent, wrongType)` (`src/schemaErrors.ts`). A strict
  object whose refusal of an unknown key needs its own words is built with `strictObject(shape, message)`
  from the same module — never `.strict()` beside a hand-written `error` callback, which is one forgotten
  half away from Zod's stock wording.
  `test/requestValidation.test.ts` drives every declared `POST`/`DELETE` with an empty body and with
  a junk one, and every `/api/tickets` filter with a bad value, and refuses any 400 whose message
  opens in zod's words — structural for the same reason the two greps above are: the module written
  next is covered on the day it is written.

- **Params are read first, then the query, then the body**, so a request naming no such item is
  refused for that whatever else it got wrong. Where a route answers 404/409 off the store first
  (`/api/work/:ref/file`, `/api/issues/:number/bug`), it reads the params, asks the store, and reads
  the body after — an item that does not exist is a 404 whatever the body says. Those two apply
  `checked` **a second time,
  by hand**, inside the outer handler (`return checked({body: X}, inner)(req, reply)`) rather than
  reaching past it, so the ordering costs nothing in refusal paths.
- **A missing body is read as `{}`**, so a route whose fields are all optional may be called with no
  body at all, while a required field still refuses by name.

The shared shapes are `IssueNumberParams` / `PrNumberParams` (a `:number` path segment parsed with
the `Number` + `Number.isInteger` pair), `IdParams`, `RefParams`, `TicketTitleBody`, `requiredBoolean`,
`requiredText` and `optionalText`.
`requiredText(message, max?)` is `requiredBoolean`'s argument applied to the type most of this
surface is made of: the schema's `error` and the `min(1)` message are one sentence,
and the value is trimmed, so `"   "` refuses as blank rather than passing as a value.
Optional text — a note, a summary, an operator's reworded title — is **trimmed, with blank read as
absent**, so a route falls back to its own default.

A **non-string** where text is expected is a `400` naming the field, never a silent fall back to the
default. Silently ignoring a field the caller clearly meant to set is the failure this is about.

## Routes

The routes below are the ones no other spec owns. A route of a subsystem with a spec of its own —
the supervisor and the feed, Insights, the inbox, the local queue, remote validation, sources and
signals, standups, priorities, snooze, cooldowns, stacks, pets, the town — is specified there, and
[Shape](#shape) says how to find it.

### Routes reply before their cycle

**A route that "runs a cycle" starts it with `harness.startCycle('manual')` and replies without
waiting.** The reply carries the route's own write — never a cycle `report`, which nothing read — and
what the cycle then decides reaches the cockpit as every cycle's does, on `cycle:end` and its `dirty`.
Awaiting it would hold every click open for a provider read and every pulse pass. A
background cycle that rejects is recorded on the error log, never left unhandled. `POST /api/pulse`
is the exception, because a cycle is what it asks for. → [pulse](pulse.md#a-route-starts-its-cycle-and-replies)

### `POST|GET /api/goals/:number/parts/:slug/description`

Both live in `src/server/routes/prDescriptions.ts` and are always mounted.

The write is what the panel posts. The read is one part's whole chain, oldest first — the cockpit
reads the goal-level route below instead, which answers for every part at once.

The write refuses an empty description and one over `PR_DESCRIPTION.maxChars`, and asserts nothing
else about its shape — the rules over the agent's body are about a party that games shapes, and an
operator is not that party.
→ [pull-requests](pull-request-descriptions.md#the-field-is-free-and-the-four-questions-are-hints)

### `GET /api/goals/:number/descriptions`

The newest description of every described part of one goal, keyed by the part's slug; a part absent
has none. It is what the plan board badges each part from, and one read rather than one per part,
because the board draws all five at once. Mounted under the same flag as the two above, so the badges
and the panel learn the same way.
→ [cockpit](cockpit.md#it-is-written-where-the-change-is-read)

### `GET /api/prs/:number/description` · `POST /api/prs/:number/description`

The same description, keyed by the pull request rather than by the part — which is how the pull
request's own page reads and writes it, because that page is where a description is written and it
holds no plan. The part is resolved from the record `open_pr` wrote (`pr_description_bodies`), never
from `plan_parts.pr_number`, which is a reading of the world filled in by a later cycle: a page keyed
off that would offer the field whenever the next world read happened to land, and never at all for a
branch the observer could not match. A pull request with no such record answers `originRef: null` and
the panel draws nothing; the `POST` refuses it, because a description has nowhere to be written.
The read also carries `draft` — the part's `PrDescriptionDraft`, or null.
→ [pull-requests](pull-request-descriptions.md#the-pull-requests-own-page-is-where-it-is-written)

### `POST /api/prs/:number/description/handoff`

Uses the agent's draft: stamps `handed_at` on the part's `pr_description_drafts` row, idempotent, and
the desk pushes it. With no draft the row is created empty and rule `pr-describe` dispatches for it. A `400` for a pull request that is not a part's, and for one the
operator has already described — their own version outranks the agent's.
→ [pull-requests](pull-request-descriptions.md#the-agents-draft)

### `POST /api/prs/:number/description/dismiss`

Leaves the current version's findings as they are: stamps `dismissed_at`, idempotent, and its rail row
goes. A `400` where the pull request's newest description has no findings.
→ [pull-requests](pull-request-descriptions.md#leaving-it-as-is)

### `GET /api/state`

The cockpit snapshot, whole or in named parts. See [_The state snapshot_](#the-state-snapshot) below
for what it carries and [_Sections_](#sections) for how it is asked for in pieces.

A bare call answers everything, which is what the first load asks for. `?sections=fleet,activity`
answers those and `refUrls`, and builds nothing else. An unknown name is a **400 naming it**, never a
narrower answer: a typo that quietly ships less is a cockpit surface that quietly stops updating,
which is the one failure this route must not have.

**The world in it is `Store.getWorldBaseline()` — the reading the last pulse persisted — never a fresh
`connector.getState()`.** That call is a provider fan-out (for `azure`, `2 + 3N` REST calls for `N` open
PRs), and the cockpit refetches this route on every `dirty`, one of which rides _every file an agent
writes_: reading the provider here made the request rate a function of agent tool-call volume and of how
many cockpit tabs were open. The pulse is the only provider reader. Two properties make it sound: the
baseline is written **before** the dispatch world is filtered, so it is the unfiltered world and an
unwatched PR stays visible here with its health; and the reading's age is shipped as
`worldObservedAt` rather than implied, the same way `world_read` hands an agent an `observedAt`.

Before the first cycle there is no baseline, and the route ships an **empty** world with
`worldObservedAt: null` rather than falling back to a live fetch — a fallback re-arms the failure loop
this removes (boot while the provider throttles → the boot cycle fails → no baseline → every `dirty`
refetches → each fan-out fails → recording the error broadcasts another `dirty`, unbounded).

### `GET /api/prs/agents`

`{ prs: [{ number, agents }] }` — the live agents grouped by the pull request each is on, for the
Azure DevOps overlay's bridge page. An experiment; how an agent is matched to a pull request is
[integrations](integrations.md#which-pull-request-an-agent-is-on).

### `GET /api/step-ins`

Each time the operator had to step in ([step-ins](step-ins.md#in-the-cockpit)): `{ days, stepIns }`, the last
`days` (28), newest first, each with its cause, its fix and whether it came back.

### `GET /api/guidance` · `POST /api/guidance/:id/correct`

What supervisors told the work under them ([guidance](guidance.md#in-the-cockpit)). `GET` answers
`{ guidance }`, the last fifty, newest first, for one goal with `?goal=<n>`. `correct` takes
`{ correction }` and answers `{ ok, guidance }`: a **400** where it is empty, a **404** for an unknown id.
It broadcasts `world:changed` and starts a cycle.

### `GET /api/handled` · `POST /api/handled/check` · `POST /api/handled/:id/undo|redo`

The small asks the harness answered itself ([handled](handled.md)). `GET` answers
`{ actions }`, the last 24 hours, newest first. `check` takes `{ ids }` and marks the open ones
checked. `undo` writes the recorded _before_ value back and marks the row `undone`; `redo` writes the
_after_ value again and reopens it. Either is a **400** when the row is already in that state or the
write fails, and changes nothing. All three broadcast `world:changed`. The snapshot's `handledOpen` is
the count of open rows, which the rail draws.

### `GET /api/autonomy` · `POST /api/autonomy/switch` · `POST /api/autonomy/spot-check` · `POST /api/autonomy/passes/:id/send-back`

The sign-off switches per kind of work and what they let through ([autonomy](autonomy.md#in-the-cockpit)).
`GET` answers the `AutonomyReading`. `switch` takes `{ kind, signOff, state }` and is the only way a
switch is let go; an unknown kind, sign-off or state is a **400**. `spot-check` takes `{ seen }`, the newest pass
shown, records the spot-check up to it and settles the open card. `send-back` takes `{ note }` (a **400** without one) and is a **404** for an
unknown pass and a **409** for one already sent back. Every POST answers the fresh reading.

### `GET /api/search?q=`

Every stored record a number or some words match, grouped by goal. Rate limited.
→ [search](search.md#the-route).

### `POST /api/listen/send`

Hands one item to the Claude chat running `/lubbdubb:listen` ([needs-you](needs-you.md#the-wait)). The body
is `{ item: ListenItem }` — `{ kind: 'ask', id }` or `{ kind: 'pr', number }` — and anything else is a
**400**. An optional `again: true` first lets go of the item if it is the one the chat is on — for a
chat closed mid-item ([needs-you](needs-you.md#the-claude-button)) — so it queues afresh. Answers
`{ ok: true, sent }`: `sent: false` when the item is already queued or, without `again`, already the
one the chat is on, which changes nothing. The item goes straight to an open `ask_wait`, or queues for the
next one. The listener broadcasts `dirty` for its own `listener` section, which the snapshot reads. Its one
caller is the Needs you page.

### `GET /api/health`

`HealthPayload`: `{ ok: true, runtime }`, where `runtime` is the runtime watch's
`RuntimeHealthReading` — the last closed event-loop window (`eventLoop`: mean, p50, p99 and max delay
in ms, or `null` before the first window closes), the statements that have crossed the slow-read
threshold since boot (`slowReads`, most recent first), the last cycle's step timings (`lastCycle`,
null before one has run), the last cycle that read the world (`lastWorldCycle`, null before one has),
the five slowest steps of that one — of `lastCycle` before any cycle has read the world —
(`slowestSteps`), and `/api/state`'s recent build times in two windows, `stateBuilds.whole` for
whole snapshots and `stateBuilds.sections` for sectional builds (each last, max and p95 over its last
50, null before the first)
([observability](observability.md#where-the-time-goes)). It reads in-memory numbers only, so a probe
that times out is itself the reading: the loop it would have answered on is blocked.
→ [observability](observability.md#the-runtime-watch)

### `GET /api/agents/:id/transcript`

`{ agentId, from, total, transcript }`. 404 when the agent is unknown.

**Ranged, because the drawer polls it.** `?from=<characters>` is what the caller already holds;
`transcript` is the slice from there to the end, and `total` is the whole record's length. `from` is
echoed back **clamped to `total`** rather than refused — a transcript only grows, so an offset past
the end is a client that read across a flush, not a bad request, and it wants to be told where the
end is. A bare call (no `from`) answers with the lot, which is what the first read of a drawer asks
for.

The range exists because the agent drawer re-reads this every five seconds while the run is live
([cockpit](cockpit.md#the-agent-drawer)): the socket carries only what an agent produced since the
drawer subscribed, so the fetch is the only complete copy, and re-fetching it whole per poll would
ship megabytes of unchanged text per open drawer. A poll on a quiet run costs an empty string.

### `GET /api/agents/:id/files`

`{ agentId, files }` — every path this agent wrote, newest first, as `agent_files` holds them. 404
when the agent is unknown, exactly as the transcript above: an agent that wrote nothing and an agent
that does not exist are different answers, and only the first is a row a drawer can be open over.

**Fetched when the drawer opens, and again on its five-second poll while the agent is live.** It used
to ride the snapshot as a fleet-wide `files` list — every file every agent ever wrote, on a table
nothing deletes from — so that `filesByAgent.get(openAgent.id)` could take one agent's slice of it in
the browser. On a seeded profile of 1,500 completed agents that list was **8.8 MB of a 10.1 MB
payload**: 87% of `/api/state`, built, serialised, transferred and parsed on every `dirty` to draw a
list about one agent. Moving it here took the snapshot to 1.35 MB and its build from ~1.4 s to
~130 ms. It is the same trade as the transcript, made for the same reason — see
[_Bulk text_](#bulk-text).

### `GET /api/issues/:number/agents`

`{ ref, agents, tasks }` — every agent that has worked this goal, newest first, with the tasks they
were dispatched on. `?prs=42,57` names the goal's pull requests; omitted, only the goal's own subtree
is matched.

**Fetched when a goal page opens.** The snapshot carries the fleet's live agents and a bounded tail of
ended ones ([_Bulk collections_](#bulk-collections)), and this is the one surface that draws a goal's
whole run history — the same trade as the transcript and the files list, for the same reason.

Three things it deliberately does not do. It does not **resolve the goal's pull requests**: that is the
cockpit's three-way match (`ownsPr`), and a second copy here would be free to disagree with the pull
requests drawn beside the agents it selected — so the caller names them, and an agent dispatched at an
unnamed pull request is not this goal's as far as this read is concerned. It does not **404** for a goal
the world has dropped: a run whose ticket closed still has a page and still has a history, which is the
case this card most exists for. And it does not **replace** the snapshot's agents on the page — the two
are merged, since the fetch is blind to anything dispatched after it landed.

The subtree match is `origin_ref = ? OR origin_ref LIKE ? ESCAPE` in `Store.listGoalTasks`, so
`issue:70` is not pulled onto `issue:7`'s page by a prefix — the failure a `startsWith` would produce
silently, on the goals whose numbers happen to share digits.

### `GET /artifacts/:id`

Serves a local artifact an agent flagged, **addressed by flag id**. Rate-limited to 120/minute.
Confined, sandboxed and content-typed — see [artifacts](artifacts.md). 404 for an unknown flag,
a missing agent or a path that escapes confinement; 400 for a URL ref (the cockpit links those
directly).

**It is deliberately outside the `/api` prefix**, so the prefix guard below does not apply to it, and
it authorizes itself with a per-flag capability instead. Opening a chip is a browser navigation,
which cannot carry the bearer token — see
[artifacts](artifacts.md#the-route-lives-outside-api-and-authorizes-itself) for why
the exception is a separate route rather than a hole in the guard.

### `GET /attachments/:id`

Serves an image an operator attached to a brief (issue #249), **addressed by attachment id**.
Rate-limited to 240/minute. 404 for an unknown id, or for a stored path that no longer resolves inside
`attachmentRoot`. Responds with the **sniffed** mime, `x-content-type-options: nosniff`, a `sandbox`
CSP, and `cache-control: private, max-age=300, immutable` — an attachment's bytes never change and its
id is minted with them.

**Outside the `/api` prefix, for the artifact route's reason and one more.** The cockpit loads these
as `<img src>`, a subresource fetch the browser makes on its own; it can no more carry the bearer
token than a navigation can. So it authorizes itself with the same per-run key the artifact
capability uses, signed over `attachment:<id>` — namespaced so a capability for a flag cannot open an
attachment. `/api/state` mints one URL per attachment into `attachmentUrls`; with auth off nothing is
minted and the bare path is the whole URL.

The expiry is **bucketed** rather than `now + ttl`, unlike an artifact's. An artifact URL is minted for
a click that may never come; a thumbnail is an `<img src>` the browser is loading now, and a URL that
changed on every state poll could never be cached — the image would be re-fetched every few seconds.
Bucketing makes the string identical across the polls inside one bucket, at the cost of a capability
living between one and two buckets instead of exactly one.

The path served comes from the **stored row**, never from the request, and is re-confined to
`attachmentRoot` before it is read — the belt-and-braces the artifact route applies to a flag's ref.

### `POST /api/pulse`

Runs a cycle and answers when it has: `{ ok: true, report }`. The one route that awaits its cycle —
running one is the whole of what it was asked. Every other route that "runs a cycle" below starts it
and replies without waiting ([Routes reply before their cycle](#routes-reply-before-their-cycle)).

### `GET /api/errors/reports`

The last 500 entries of the error log, grouped and scrubbed into `FaultReport`s for LubbDubb's own
author: `{ reports, unavailable }`. Each report carries a `title`, a markdown `body`, an `issueUrl` on
LubbDubb's new-issue form with both prefilled, or — when the leak check caught something — empty text,
a null URL and a `withheld` reason. Read-only, and it files nothing: sending is the operator's press.
`unavailable` says why there are no reports when LubbDubb is not running from a git checkout, since
the scrub needs its own source to check words against. → [observability](observability.md#reporting-a-fault-to-lubbdubb)

### `POST /api/errors/clear`

Deletes the whole error log and returns `{ ok: true, cleared }` — how many rows went. Broadcasts a
coarse `dirty`, so a second cockpit watching stops showing rows that are gone rather than holding
them until its next poll. Idempotent (`cleared: 0` on an empty log), and it stops nothing: a fault
recorded after a clear lands as usual.

All of it, never a slice. "Clear the faults I can see" is a different sentence on a list the snapshot
truncates at 100, and two cockpits would disagree about which those were. It is a **delete**, not an
acknowledged-up-to watermark, because nothing in the harness reads `error_events` back — the log is a
list an operator reads and clears, so the only thing a clear can lose is a row nobody had read.

A `POST` rather than a `DELETE`: the auth hook and the structural route-table test that walks it both
key on the `/api` prefix, and one verb for one meaning on this surface is worth more than matching
HTTP's.

**Rate-limited to 60/minute**, for the reason the artifact and `/api/work` routes are and `/api/state`
is not: it writes the store on demand rather than on the cockpit's poll, and a delete over a table with
no bound on its row count is unbounded work behind a fixed-size request. One deliberate two-step click
never approaches the ceiling.

### `POST /api/control`

Body `{cap?, paused?}`. `cap` must be a number and `paused` a boolean, else 400. Applies via
`RuntimeControl.apply`, which additionally rejects a `cap` that is not a non-negative integer (400,
state untouched). On success it broadcasts `control:changed` so every open cockpit updates without a
refetch, and returns `{ ok: true, cap, paused }`.

Changes are **in-memory and ephemeral**; a restart reverts to `maxConcurrentAgents` / `startPaused`.

### The harness's own build

`src/server/routes/upgrade.ts`. Its own module rather than two more routes on `control.ts`: that
file owns the _fleet's_ live controls, and this owns the process they run inside. They share a pause
flag and nothing else. Full behaviour is [self-update](self-update.md).

#### `POST /api/upgrade/check`

Takes a fresh reading of the install directory against its upstream, skipping the interval that
otherwise bounds how often the remote is touched. Rate-limited to 30/minute — it is the one route on
this surface that reaches the network on request rather than on the pulse. Broadcasts `dirty` to
every open cockpit (a reading one operator took is a fact for the others) and returns
`{ ok: true, build }`.

#### `POST /api/upgrade/snooze`

Body `{target: 'upgrade' | 'projectPull'}`; anything else is a 400. Hides that one update ask on the
Needs you rail for `selfUpdate.snoozeMs`, broadcasts `dirty` and returns `{ ok: true, build }`.

Its own route rather than a fourth `action` below, because it is not one: that route drives the upgrade
state machine, and a snooze changes nothing about the build — it is a statement about the queue. The
window is held in memory by the desk, so a restart clears it
([self-update](self-update.md#snoozing-an-ask)).

#### `POST /api/upgrade`

Body `{action: 'drain' | 'cancel' | 'apply', interrupt?: boolean}`; anything else is a 400. Applies
the transition and returns `{ ok: true, build }`.

A refused transition is a **409 with the desk's own wording**, not a 400: the request was well-formed
and the operator is not wrong, the world moved — an agent started, a second cockpit already drained,
the build is current. That is the shape the recovery route uses for a verdict someone else settled.

`apply` ends the process it is talking to. The reply and the broadcast are written first — the
handoff is deferred past them in `main.ts` — so a cockpit learns the answer from the response rather
than from a dropped socket.

### `POST /api/prs/:number/watch`

Body `{watched: boolean}`. Adds or removes the `${labelPrefix}-watch` label through the provider,
folds the tag onto the world baseline, broadcasts `world:changed`, and runs a cycle so a now-watched
PR is picked up (or a now-unwatched one dropped). 400 on a non-integer PR number, a non-boolean
`watched`, or a provider failure.

It also records a `pr_watch_seeds` row, in **both** directions: the seeding desk
([pull-requests](pull-requests.md#watching)) must not answer for a pull request a person has answered for, or
un-watching one the harness opened would be undone on the next pulse.

### `GET /api/prs/assignees?q=`

Anyone the tracker would accept on a pull request whose id or name matches `q` — `PrPerson[]`, through
`PrAssignDesk.search` ([pull-requests](pull-requests.md#asking-who-should-look-at-it)). Empty when the tracker
cannot assign, or the search failed (recorded to the error log).

### `POST /api/prs/:number/assign`, `POST /api/prs/:number/assign/decline`

Answer the assign ask ([pull-requests](pull-requests.md#asking-who-should-look-at-it)). `assign` takes
`{personId, name?}`: a person on the current shortlist, or one the tracker's search (by `name`, else
`personId`) returns with that exact id, is accepted (409 otherwise). It writes the
assignment through `PrAssignSink.assignPr` and then records the answer. A tracker refusal is a 409
naming it, and no answer is recorded, so the ask stays. `decline` records "Nah" and writes nothing
to the tracker. Both refuse (409) an ask already answered, or one whose assignment is still with the
tracker. Both return 404 for a pull request the world does not carry.

### `POST /api/prs/:number/threads/:threadId/reopen`

Body `{reopened: boolean}`. Puts one review thread back in front of the fleet, or takes the ask back
([pull-requests](pull-requests.md#reopening-a-thread)). `:threadId` is the thread's root comment id — the same
id a `PrComment` carries and a reply threads under.

A store mark and **nothing else**: no write to the provider, and no write to the world baseline. The
snapshot folds the marks over the stored world as it serves it, so the change is on the next
`/api/state` whether or not a cycle has run — which matters, because `runCycle` coalesces and a click
that lands during a cycle is followed by no world read at all. Writing it into the baseline instead
would cost the harness its record of what the provider said, and with it any way to put the thread
back.

404 on a pull request the world does not carry, and on a thread that pull request does not carry:
reporting either as done would leave the operator believing the fleet had been asked for something it
will never see. **No cycle is run** — the reopened thread is picked up by rule `pr-review-comment` on
the next pulse under its own steam, and a pulse per click would buy a beat of latency at the cost of a
provider read per click.

### `POST /api/issues/:number/watch`

Body `{watched: boolean}`. Writes the one label — sets `${prefix}-watch` to `watched`. Folds the tag
onto the baseline **and onto the ticket mirror**, broadcasts, and runs a cycle.

**On a container it cascades.** The tag is written on every item `watchCascadeTargets` names — the
issue itself and, for a Feature or Epic, every descendant beneath it — because a container is never
dispatched at and a tag on one alone would change nothing
([issue-pickup](issue-pickup.md#watching-a-container-cascades)). Un-watching walks the same tree. On success:
`{ok: true, watched, cascaded}`, `cascaded` being the number of descendants written.

400 on a non-integer issue number or a non-boolean `watched`, and on a provider failure — including a
**partial** one, where the error names how many of how many landed and which numbers kept their old
tags. Every failed write is recorded on the error log. `world:changed` is broadcast either way,
because whatever landed has already changed the world the cockpit is showing — and only the items
whose write the provider took are folded onto the baseline.

#### Why both watch routes patch the baseline

`store.patchWorldLabels` runs **before** the broadcast, and the ordering is the whole of why the
toggle changes under the click. `GET /api/state` serves the baseline and never a live provider read
(above), so a broadcast ahead of the fold only makes the cockpit redraw the state it already had.
The cycle the route starts cannot supply it either: it starts after the reply, `runCycle` coalesces
to nothing while another cycle is in flight ([pulse](pulse.md#coalescing)), which is most
clicks on a busy fleet, and where it does run it reads the world only after the cockpit has already
refetched.

The fold is not optimism — it only ever runs for a write the provider confirmed, so it is observed
fact arriving early, and the next pulse reads the same tag back off the tracker and writes the same
baseline. It is deliberately not sticky: a world read that disagrees wins, because the tracker stays
the source of truth and a patch that outlived its observation would be the cockpit lying about a tag
nobody can see ([pulse](pulse.md#the-world-baseline)).

#### And why the issue route also patches the mirror

There are **two** readers of this tag, not one. `GET /api/state` serves the baseline; `GET /api/tickets`
is built from `tracker_items`, and the Tickets tab is the one surface carrying an explicit **Unwatch**
button. So `store.patchTicketLabels` folds the same confirmed write, over the same `landed` set, onto
the mirror ([store](store.md#folding-a-watch-click-onto-the-mirror)).

Without it the argument above holds twice over and then some: the mirror's own writer is `TicketSweep`,
which runs **last** in a cycle — the same cycle that coalesces away — so the row an operator just
un-watched goes on reporting `watched`, the `watch=unwatched` filter cannot find it, and clicking again
does exactly as little. The tag is off the tracker throughout. That is a toggle which reads as broken,
and it is what issue #417 reported.

The PR route has no equivalent because the mirror holds tracker items and a pull request was never one.

### `POST /api/issues/:number/state`

Body `{state: string}`. Moves a work item to one of the tracker's own states — the Tickets tab's card
view drags onto it, and it is the first thing in the cockpit that writes a state at all. Answers
`{ok: true, state}`.

**It does not validate the state word.** The provider owns its process template: a check against the
states the mirror has seen would refuse a legitimately configured but still-empty column, and a check
against nothing at all is what lets the provider's own refusal reach the operator intact. The schema
asks only that a state was named, so `{state: ""}` is a 400 rather than a blank write. An unsupported
transition comes back as the provider's own sentence, recorded through `errors.record` on the way past
and quoted verbatim in the refusal — the board puts it on the card it is returning, and a snap-back
with no words attached reads as the board being broken.

**The capability is checked, though.** `ActionSink.setWorkItemState` _throws_ where no integration
implements it, so without the check a GitHub deployment would answer every drop with an exception that
reads as this write failing rather than as the operation not existing. `connector.canSetWorkItemState()`
answers it, the same predicate `/api/state` ships to the cockpit as `canSetWorkItemState` — which is
why the board draws no drag at all there and says so once, instead of failing one drop at a time.

On success it does what the watch route does, in the same order and for the reasons stated there:
`store.patchWorldState` folds the state onto the baseline, `store.patchTicketState` folds it onto the
mirror, `world:changed` goes out, and a manual cycle runs. Both patches, because these are the same
two readers — `/api/state` serves the baseline and the board's own rows come from `tracker_items`.

### `POST /api/issues/:number/profile`

Body `{profile?: string}`. Pins this goal's work to a model profile; absent or empty **clears** the
pin, which is the state a ticket starts in rather than a third value. Like the watch route it writes
**labels on the tracker** — `${prefix}-model-<profile>` set, every other model label cleared, so the
ticket carries at most one answer — and it is the only reason this is a tracker write rather than a
store one: a pin is visible where a human already looks, which is what makes "does it expire?" a
question with no mechanism behind it ([configuration](issue-pickup.md#pinning-one-goal-to-a-profile)).

The same call **answers a standing profile proposal from the appraiser**, whichever way the operator
went. That is what makes "keep mine" a decision rather than a refusal to answer: the tag goes on
deliberately disagreeing with the proposal, and a gate that re-read the disagreement would ask the
same question for ever. What is recorded is that the question was answered, never what it was answered
with — the tag is that. Broadcasts `world:changed` and runs a cycle, so a goal released from the gate
moves immediately.

400 when the deployment configures no profiles, when `profile` names one that is not configured
(by name, with the configured set listed — the boundary half of the boot rejection), and on a provider
failure, which is recorded on the error log. Returns `{ok: true, profile, answered}`.

The sweep, the refusal and the settlement are `applyProfilePin` (`src/intake/profilePin.ts`), shared
with the desktop channel's `goal_control`
([tool-channel](tool-channel.md#the-escape-hatches-a-gate-has-to-have)); what stays here is the broadcast, the
cycle and the reply's shape.

### `POST /api/issues/:number/parent` · `POST /api/issues/:number/area-path`

Bodies `{parent?: number}` and `{areaPath?: string}`. Settle one of a goal's two **placement**
questions — which container it hangs off, and which area node puts it on a team's board. The refusal,
the write and the stamp are `settlePlacement` (`src/intake/placementSettle.ts`), shared with the
desktop channel's `goal_placement`. Each takes
the three answers the appraisal's proposal has: the value proposed, a different value the operator picked,
or **absent**, which is "this goal wants no such thing". The route does not distinguish the first two,
because nothing downstream does.

The write goes through `ActionSink` (`setWorkItemParent` / `setWorkItemAreaPath`) — the harness's own,
never an agent's and never a shell command in a prompt ([jobs-and-tickets](jobs-and-tickets.md#filing-a-ticket)).
It is then recorded on the appraisal row (`parent_settled_at` / `area_path_settled_at`), scoped to the
`goal_ref` the operator was looking at so a superseded proposal cannot be settled. The stamp is
written on **all three** answers and not only the dismissal: whether the question still stands is
otherwise derived from the live work item, and that read is a pulse behind this write.

The row is stamped **after** a successful write, never before — a stamp on a write that then failed
would settle a question nobody answered and leave the operator with an unchanged tracker and a cockpit
that had stopped asking. Broadcasts `world:changed` and runs a cycle, which is only what refreshes the
world the cockpit is showing: nothing here holds anything up.

400 when no configured integration can place a work item (asked of the connector, never inferred from
the provider name) and on a provider failure, which is recorded on the error log. Returns
`{ok: true, parent | areaPath, settled}`.
→ [issue-pickup](issue-pickup.md#where-the-goal-belongs-the-placement-proposals)

### `POST /api/issues/:number/priority`

Body `{priority: boolean}`. Marks this goal a priority, or clears the mark: every origin under it —
its pickup, its plan, its parts, its appraisal, its assessor, its validation checks and the pull requests
its branches opened — is ranked ahead of the natural cross-rule order and ahead of an
`/api/upnext/order` drag, behind rule `manual-job` only
([dispatch](dispatch.md#marking-a-goal-a-priority)).

**The harness's own record, not a tracker label** — unlike the watch and profile routes above, and for
the reason that separates them: those two state something about the _goal_ that a human reading the
ticket needs, while this states something about **this deployment's queue**, which is not a fact the
tracker can honour and not one every other board reader should inherit.

Idempotent both ways, and a second flag keeps the original timestamp — the row records when the
operator decided, and clicking a button that is already on decides nothing new. Broadcasts
`world:changed` and runs a cycle, safe inline for `/api/upnext/order`'s reason: it re-orders and never
un-holds. 400 on a non-integer issue number or a missing/non-boolean `priority`. Returns
`{ok: true, priority}`.

### `POST /api/issues/:number/conclusion`

Body `{verdict: 'done' | 'more_work' | null, note?: string}`. The operator's override of whether an
issue is finished — it wins over the agent's declaration and over the plan derivation (see
[issue-pickup](issue-pickup.md#concluding-an-issue)). `null` **clears** the row, returning the issue to
whatever its plan derives or to `undeclared`.

It writes the harness's own record and **does not touch the tracker**: concluding an issue here is
what stops the re-pickup, while moving the work item to a done state stays a human act. Broadcasts
`world:changed`, and runs a cycle only for `more_work`, so an operator's "there's more here" on an
item parked in the review state is asked about immediately rather than on the next heartbeat — the
harness never moves the item back itself ([dispatch](dispatch.md#work-item-in-review--work-item-back-to-pickup--work-item-state)). 400 on a non-integer issue
number or a verdict that is not one of the three. The cockpit writes `more_work` through
[`/instruction`](#post-apiissuesnumberinstruction) rather than here — a bounce-back carrying none of
what the operator wants is the weaker half of what they were doing — and this arm stays as the API's
way to say it, and as what `null` clears.

### `POST /api/issues/:number/instruction`

Body `{text}`, required and non-empty (max 4 000). What the operator wants done on this goal, in their
own words — _change the button to primary_, _the permission is wrong_. This is what the cockpit's
**More work** control writes, and what the bare `more_work` toggle became. The three writes below are
`writeGoalInstruction` (`src/goalInstructions.ts`), shared with the desktop channel's `goal_instruct`
([tool-channel](tool-channel.md#the-escape-hatches-a-gate-has-to-have)); the withdrawal below is
`withdrawGoalInstruction` beside it.

It writes the instruction and then **restarts the goal**, and those are two different jobs. The
instruction is what reaches the agent, appended to every dispatch on the goal until one concludes it
([execution](execution.md#the-operators-own-instructions-reach-the-agent)). Restarting the goal is
everything else the route does, and it is the half that used not to happen: the two states an
operator presses **More work** in are exactly the two the funnel has already stopped in — a standing
delivery, which holds the goal out of `eligibleIssues` altogether, and a settled plan, which
`resolvePlanRoute` answers `parts` whatever its status, so no planner is owed while rule `plan-part`
finds every part finished. The words landed, the cockpit drew them and no agent
was ever dispatched to read them. That is the gap [`src/delivery/shortfall.ts`](../../src/delivery/shortfall.ts)
names for the _assessor's_ negative verdict, reached through the operator's door instead.

So:

- **The `more_work` conclusion is written whatever is standing**, including on a delivered goal, where
  `VERDICT_EXCLUSIONS.conclusion` clears the delivery. That is the point rather than a cost:
  `delivered` and "there is more here" are opposite answers to one question, and
  `resolveIssueConclusion`'s first arm already says the operator outranks the assessor on it. It used
  to be skipped there, on the grounds that the retrospective would read the instruction anyway — and it
  does, but rule `issue-retro` dispatches a **desk agent with no branch and no worktree**, deliberately,
  so the one agent the words reached was the one agent structurally unable to act on them; once it had
  written the run up, nothing was dispatched for that goal again. `issue-retro`, `validate-check` and
  the close-out obligation all stop while the goal is back in play, which is the honest reading of a
  goal whose owner has just said it is not finished. None of that is a new path: `closeOutPass` already
  declines an open close-out with _"the goal went back into production — there is no delivery to close
  it out"_ and reopens it once the goal is delivered again, which is exactly the retraction
  [`/delivered`](#post-apiissuesnumberdelivered) has always been able to cause. A retrospective already
  written stays written.
- **A settled plan goes back to a planner** — `complete` becomes `planning`, one status write, which is
  `shortfallArm`'s replan arm through this door: rule `issue-plan` already routes a `planning` plan to a
  planner with the `issue-replan` prompt and `currentPlanSummary`, and `plannerVerdict` already narrows
  the cooldown to decisions since `plan.updatedAt`. The goal is planned out again and put to the
  operator for approval as usual. Nothing is torn down, exactly as
  [`POST /api/plans/:id/replan`](#post-apiplansidreplan) tears nothing down. It also keeps the assessor
  off the planner it just asked for: `planInFlight` is true of a `planning` plan and rule `issue-assess`
  skips on it. A plan **still in flight** — `planning`, `awaiting_approval`, `active` — is left exactly
  where it is: it already has a next dispatch or a decision the operator owes, and rewinding it would
  throw away the decomposition they are in the middle of.

The verdict's note deliberately does **not** repeat the instruction, and neither does the plan's reason
— one fact rendered twice in one prompt reads as two; the prior-work briefing renders a conclusion's
note, and the replanning agent reads the operator's words through `operatorInstructionsNote`, whose
`padOriginFor` scope covers the `:plan` origin. Broadcasts `world:changed` and runs a cycle, for the
toggle's reason sharpened: an operator who has just said what they want should not wait a heartbeat to
be listened to. 400 on an empty `text` or a non-integer issue number. Returns
`{ok: true, instruction, conclusion, replanned}`, where `replanned` is the plan that was sent back or
null.

### `DELETE /api/issues/:number/instruction/:id`

Take one back — the escape hatch free text sent to an agent has to have, and the only way an
instruction stops standing other than an agent concluding the goal. Withdrawing the **last** one clears
the operator's `more_work` with it, so nobody is asked to move the item back to pickup for words nobody is going
to read; an **agent's** own declaration is left exactly where it was found, because it is about the
work rather than about the instruction.

It does **not** undo the rest of the restart: a delivery the write retracted stays retracted, and a
plan it sent back to a planner stays in `planning`. Neither can be undone by guessing — a cleared
verdict has no row to resurrect, and a plan re-marked `complete` from here would be claiming a roll-up
nothing re-derived. Both have their own control, [`/delivered`](#post-apiissuesnumberdelivered) and the
approval of whatever the replan draws, which is where an operator who meant to take the whole act back
goes. 409 when there is no standing instruction with that id, so a
double click is refused rather than silently succeeding. Returns `{ok: true, standing}`.

### `POST /api/issues/:number/delivered`

Body `{delivered: boolean, summary?: string}`. The operator's arm of the delivery verdict — the
harness's own park, which gates pickup and nothing else (see
[issue-pickup](issue-pickup.md)). `false` **clears** the row, which is a delete so that "no verdict" has
exactly one representation. Like the conclusion route it writes the harness's own record and **never
touches the tracker**: `closed` stays the human's.

### `POST /api/issues/:number/environment-gate`

Body `{released: boolean, note?: string}`. The operator saying this goal is **not waiting on an
environment** — a docs change, a config change, work whose deployment nothing here can see — or
putting it back to waiting. It lifts every gate on that goal at once, so its `validate` and
`close_out` rows are filed on the next pulse, which the route runs itself rather than leaving to the
next beat. `false` **clears** the row, a delete so that "not released" has one representation.

`note` is **required** when `released` is true, and that is the schema's own `.refine` — `GateReleaseBody`
in **`src/environments/arrival.ts`**, beside the rule it encodes rather than in the route, for
`ShortfallBody`'s reason. Every other operator verdict's summary is optional because it records a
judgement about the work; this one records a decision to stop waiting for evidence, on a goal that
will then read as closed-out with nothing on the glass to say no environment ever confirmed it. 400
on a release with no note, or a non-integer issue number.

The escape hatch has to exist wherever a gate does: without it a goal that is never going to reach an
environment sits delivered with an empty bench for good, which is the harness losing an obligation
rather than holding one. → [environments](environments.md#lifting-the-hold). The desktop channel's `goal_gate`
takes the same two answers and makes the same refusal on a release with no note
([tool-channel](tool-channel.md#the-escape-hatches-a-gate-has-to-have)).

### `PUT /api/issues/:number/proof-plan/items/:itemId`, `POST …/read-now`, `POST …/discuss`

The Watch tab's three presses on one item of a goal's proof plan
([post-merge](post-merge.md#the-operator-edits-or-reads-an-item)). The `PUT` takes `{what, how,
passWhen, seenWhen?}` and answers `ProofItemEditPayload` (`{ok, version}`); `read-now` takes no body and
answers `ProofItemReadPayload` (`{ok, by}`, `harness` or `supervisor`); `discuss` writes a `note` to the
goal's discussion file and answers `{ok, entry, path}`. Refusals: **404** for a goal with no plan or no
such item; **409** for a plan that is not accepted, a `local` item read now, a goal with no live
supervisor to ask, or (`discuss`) no `discussionsDir`; **400** for an edit that adds a problem the plan
did not already have.

### `POST /api/issues/:number/watch/accept`

No body. The operator's accept on the post-deploy watch the assessor wrote with `watch_plan`
([post-merge](post-merge.md#the-operator-accepts-the-set)): every proposed check goes live together,
keeping what its dry run read and the baseline it took, and `watch_plans.accepted_at` is stamped. An
arrival held for the watch opens its window on the next pass, sized from the arrival — the accept being
fresh is what lets an arrival older than the freshness guard open at all. The accept also files the
baseline ask for every accepted check that reads its source only through a person
([post-merge](post-merge.md#a-source-only-the-operator-can-run)). 409 where nothing
authored is waiting — never written, sent back, or already accepted — because answering `ok` would leave
the operator believing they had released something.

### `POST /api/issues/:number/watch/send-back`

Body `{words}`, required and non-blank: what the next author should do differently. Takes the authoring
stamp off, keeps the words on the record, and leaves the proposed rows as the account of what was refused;
rule `watch-plan` dispatches again with the words appended. 400 on blank words, 409 where nothing authored
is waiting. → [post-merge](post-merge.md#the-operator-accepts-the-set)

### `POST /api/issues/:number/watch/:environment/extend`

No body. Gives a post-deploy watch window more time — the honest answer for one that closed before the
weekly job it was about ever ran. It **re-opens the window it names** rather than opening a second
one, and the readings it already took are untouched, so the verdict that was fixed stays readable
under the ones it is about to take. The new end is measured from **now** by the environment's own
`forMs`, through the one function the arrival pass sizes a window with. It goes through
`WatchAsks.extend`, which also clears the window's closing asks for a reading only a person can take —
answered or not — so they are asked again over the new period when the window settles.

Two refusals, each a different kind of no. **404** where there is no window on that goal and
environment — a stale page and a wrong name look identical from here, and reporting either as done
would leave the operator believing they had extended something. **409** where the environment declares
no `watch`: a window re-opened there would run to its new end reading nothing at all.
→ [post-merge](post-merge.md#closing)

### `POST /api/issues/:number/watch-limit/extend`

Body `{note, environment?}`. Gives one goal's **maximum watch** more time when production arrived late:
the new limit is `supervisor.maxWatchMs` from now, or from the goal's arrival in `environment`. `note` is
required and non-blank (400), as for the environment-gate release. It drops an undelivered `watch_limit`
event so one is raised again at the new limit, wakes the supervisor with `watch_extended`, and answers `{ok, watchLimitAt}`. **404** for a goal
with no supervisor or no arrival in the named environment; **409** for a watch not yet started, a
limit that would already have ended, or one not later than the current limit. It is a different path from `…/watch/:environment/extend` so no
environment's name can shadow it. → [post-merge](post-merge.md#extending-the-maximum-watch)

### `POST /api/watch-asks/:id/answer`

Body `{answer, presence?}`: what a person's run of a `watch_reading` ask returned — the rows as JSON, or a
measure's one number — and, for a signal, its presence query's rows. It goes through `WatchAsks.answer`,
the object the desktop `watch_reading` tool records through, so a paste and an answer from Claude are
one write: a closing answer is the window's reading of the check, `read_by: 'operator'`; a baseline
answer is the check's dry run and a measure's baseline; and the row settles `done`. **400** on an answer
off the output contract, or a signal without its presence rows — nothing is recorded, and the person can
paste it again. **404** where the id is no `watch_reading` row, **409** where it is already settled or
its check has changed or gone — the same test the pass retracts an ask on and the listing leaves one out
by. → [post-merge](post-merge.md#a-source-only-the-operator-can-run)

### `POST /api/issues/:number/shortfall`

Body `{cause: 'plan'|'part'|'goal'|null, part?: string, summary?: string}`. The operator's arm of the
assessor's _negative_ verdict — the issue was worked and its goal is still not reached — and, more
importantly, the escape hatch it has to have. `cause: null` **clears** the row (a delete, so "nothing
fell short" has one representation); anything else records one, which clears any standing delivery in
the store. `cause: 'part'` requires the part slug in `part`. 400 on a non-integer issue number, an
unrecognised cause, or a `part` cause with no slug.

The body's schema is `ShortfallBody` in **`src/delivery/shortfall.ts`**, not in the route: an
**absent** `cause` and an explicit **null** are the same value in JSON and opposite acts, and the
cross-field rule is the same fact `shortfallArm` routes on. Both belong beside the rule they encode,
where the next person changing shortfall semantics is reading.

The escape hatch matters here in a way it does not for the other two verdicts. A shortfall lives
until the arm it named has been performed, and **rejecting** rule `issue-shortfall`'s proposal deliberately leaves
it standing — the verdict is still true; you simply declined to act on it. Without this route the row
and its cockpit chip would stand for good, with no way to settle it short of marking the issue
delivered, which claims something different.

### `POST /api/issues/:number/shortfall/overrule`

Body `{text}`, required and non-empty (max 4 000). The operator saying the assessment itself is
**wrong**, and why. 409 when no shortfall is standing — the route says one specific thing, and with
nothing standing there is no verdict to be wrong; an operator who means the plain thing has
[`/delivered`](#post-apiissuesnumberdelivered). 400 on empty `text` or a non-integer issue number.
Returns `{ok: true, delivery, instruction}`.

It exists because neither arm of the card says this. Accepting spends an agent on a follow-up part
for work already done; rejecting leaves the verdict standing, so rule `issue-assess` dispatches
again, the fresh assessor reads the same repository and records the same shortfall. Nothing typed
into that card survives the loop either — `shortfallRef` is nobody's dispatch origin, so
`rejectionGuidance` reaches no agent with the note. Without this the operator has no way to say
"that finding is mistaken" that anything reads.

It writes **two** rows, `/instruction`'s arrangement for its reason — half of it does nothing. Both
are `overruleShortfall` (`src/delivery/overrule.ts`), shared with the desktop channel's `goal_gate`,
because two rows written together are a rule and a second copy of it is free to write one of them.

The **delivery** is the verdict. It clears the shortfall through `VERDICT_EXCLUSIONS` rather than a
`DELETE` of its own, parks the assessor that would otherwise re-derive the finding, and releases the
three things gated on `deliveryParked`: rule `issue-retro`, rule `validate-check` and the close-out
obligation. Those are the steps that follow delivery, and while a shortfall stands none of them can
run at all — which is why overruling is what _unblocks_ verification rather than skipping it.

The **instruction** is what gets the correction into the record. The harness never edits the ticket
itself — only an agent can tell "this changes the goal" from "this is a note about how to do the
work" ([execution](execution.md#the-operators-own-instructions-reach-the-agent)) — so the instruction
block, which already carries the tracker's own read/amend commands, is the one mechanism there is.
On a delivered goal it lands in front of the retrospective agent, dispatched by the delivery this
same call writes. One `text` fills both: the operator's words are the reason the goal is delivered
_and_ the correction to be written down, and quoting them twice from one field is what keeps the two
from drifting.

The proposal is **not** settled here — rejecting it is the cockpit's existing call and the honest
verb for "no follow-up part". Folding it in would give this route a second opinion about a
settlement `POST /api/proposals/:id/reject` already owns. Broadcasts
`world:changed` and runs a cycle, so the retrospective it releases is dispatched now rather than on
the next heartbeat.

Unlike the delivery it gates nothing, so recording one never parks an issue; see
[issue-pickup](issue-pickup.md#the-shortfall--the-same-verdicts-other-polarity).

### `POST /api/issues/:number/appraisal`

Body `{verdict: 'workable'|'unclear'|null, summary?: string}`. The operator's arm of the goal appraisal,
and the escape hatch a blocking gate has to have: `workable` releases an issue the appraiser refused,
`unclear` parks one without waiting for an agent to agree, and `null` **clears** the row — a delete,
so "not appraised" has exactly one representation (which is also what a crashed appraiser leaves, i.e.
the fail-open). An operator verdict is fingerprinted against the issue as the last world snapshot saw
it, so it expires on the next edit exactly as an agent's does; an issue absent from that snapshot is
a 404 rather than a guess, since a verdict fingerprinted against an empty goal would be a silent
no-op dressed as an override. 400 on a non-integer issue number or an unrecognised verdict. The
desktop channel's `goal_gate` takes the same three answers, with the same refusal on an issue the
snapshot does not carry ([tool-channel](tool-channel.md#the-escape-hatches-a-gate-has-to-have)).

### `POST /api/issues/:number/investigation`

Body `{resolution: 'plan'|'close'|'ask'}` or `{clear: true}`. The operator's answer to a bug
investigation's findings ([bug-investigation](bug-investigation.md#resolving-the-findings)): _plan_ releases the
planner with the findings appended, _close_ and _ask_ keep the issue held while the label is on, a
withdrawn `pickup` is a 400 ([bug-investigation](bug-investigation.md#no-fix-without-a-plan)), and `clear` deletes the row — which, with the label still on, investigates again.
**404** when no investigation is recorded for the issue; **409** on a resolution when the record is
not in force, read through `investigationStanding` — the issue is not in the last world snapshot, its
text has been edited since the findings, or it no longer carries the investigate label — so a row
that gates nothing is never answered (`clear` is accepted either way); **400** on a
non-integer issue number or any other body. Broadcasts `world:changed` and runs a cycle, so the planner or pickup it releases is
dispatched now rather than on the next heartbeat. The issue's snapshot carries the current record as
`investigation` — null when there is none, or when the ticket has been edited since — and the
standing's hold as `investigationHold`, null unless the label is on and the findings hold the goal.

### `POST /api/issues/:number/bug`

Body `{summary: string, title?: string}`. The operator ran the thing and it does not do what they
expect — **raise a bug**. The one route on this surface that files into the _tracker_ rather than
writing the harness's own record, and the only one carrying a fact no agent can derive, since none of
them ran the feature.

- **The story's verdict is untouched.** The bug is its own work item and carries the work; the story
  keeps whatever it had. That split is what puts the operator's actual words in front of the fleet as
  the goal — a `more_work` written here instead would re-open the story with a brief carrying none of
  them (see [issue-pickup](issue-pickup.md)).
- **`summary` is required**, where every other body on this surface takes an optional one. Elsewhere
  the operator has the row in front of them and a default says who decided; here their report _is_ the
  feature, so an empty one asks for nothing. Trimmed, capped at 4000 characters, **400** outside that.
- **Refusals in order:** **404** when the issue is absent from the last world snapshot (the `appraisal`
  route's check, for its reason), then **409** when no tracker is configured to file into, then the
  body's 400. The cockpit hides the button off the same `canFileTickets` flag, so a 409 means a direct
  call.
- **It queues a desk job and nothing more.** The `raise-bug` template is rendered with the report
  verbatim and the tracker named, duplicate candidates from the ticket mirror are appended to it, a
  `desk` job is created, an `issue_bug_filings` row opens at `filing`, and a manual cycle runs so the
  report reaches the fleet now rather than on the next heartbeat. The agent writes the bug up; the
  **harness** files it — with its type, its assignee and the relation back to this story — when the
  agent hands over the title and body through `link_ticket` ([tool-channel](tool-channel.md#link_ticket)). Two
  writes are what make a bug traceable, and neither is a sentence an agent could drop
  ([jobs-and-tickets](jobs-and-tickets.md#filing-a-ticket)).
- **Repeatable.** The filing row is keyed on the job, so a story can carry several bugs — it can be
  wrong in more than one way, and each is its own bug ([store](store.md)).

### `POST /api/issues/:number/dismiss-run`

End the harness's run at a goal. A run is otherwise retained — minted while the
issue is still live, and drawn _and acted on_ even once the tracker has forgotten the issue — so this
is the **one** thing that ends it. No body. It is terminal for the dispatcher as well as for the card: a dismissed run is not unioned back into the issue list, and an issue whose run is
dismissed is **taken out** of the dispatch world even while the tracker still returns it open and
tagged ([world-model](world-model.md)) — so nothing further is scheduled for the goal, which is what makes
this the way to abandon one: otherwise the next cycle would read a goal whose ticket is still open and
watched as fresh work and pick it up again. How it ended is stamped from
the row — `judged` if the harness had judged the work, `abandoned` if it had not — so the outcome is
never claimed beyond the evidence. The write is one-way and idempotent: dismissing a goal with no run,
or one already dismissed, is a **409** rather than an error state, and the dismissal persists across a
restart. The report itself is untouched — the row is the run, not the write-up. 400 on a non-integer
issue number.

**It also clears the goal out**, and that is the half that makes it destructive. Stopping the
dispatcher is a statement about what will be _started_: on its own it left the goal's live agents
mid-turn, its queued jobs waiting for a slot and its standing instructions waiting for whoever picked
the goal up — so a run the cockpit had already drawn as over went on producing commits and costing
money. `clearGoalWork` (`src/runs/endRun.ts`) runs **below** the dismissal, so a 409 clears nothing,
and does three things over the `issue:<n>` subtree — so a `pr:` agent is not swept and `issue:1` never
sweeps up `issue:12`. The goal page counts a pull request's agents as the goal's, which this
deliberately does not kill: a pull request outlives the run at the goal, and a review round or a CI
fix on one is work somebody may still want landed. The two numbers therefore differ, and the
confirmation modal **says which is which** rather than leaving an operator to infer it
([cockpit](cockpit.md#the-headers-controls)):

- **Live agents are killed**, not completed. `kill` records the abandonment (task `interrupted`, the
  worktree kept for the reap), which is what happened; `complete` would stamp a clean `done` on work
  nobody read.
- **Queued jobs standing in for the goal's work are cancelled** — matched on `Job.originRef`, the
  field that says whose work a job redoes. A job's own `job:<id>` origin says nothing about a goal.
- **Standing instructions are settled**, not deleted: the append-only record of what the operator
  asked for survives, and only its standing-ness ends.
- **The watch tag is dropped** from the ticket, cascading as `POST /api/issues/:number/watch` does
  ([issue-pickup](issue-pickup.md)), so the tracker says what the harness now does. A tag write that fails is
  recorded and does not fail the abandonment: the dispatch-world cut above is what holds the goal, the
  tag is its visible half.

The response carries the counts — `{ok: true, cleared: {agents, jobs, instructions}}`, the
`RunClearOut` on the wire — so the cockpit can report the destruction rather than a bare `ok`. None of
it is undone by an un-dismissal, because there is none: a goal worked again is worked afresh.

Body `{note?}`, and **required when the goal's validation plan is flagged** — this is the button that
ends the harness's run at a goal, it is one-way, and it is exactly the "close the goal and move on"
it is named after. The 400 states the counts. It blocks nothing else: the note is the whole of the
requirement, and it is kept on the run as `dismissNote` so what the goal owed and what was said about
it survive together. A clear goal, or one with no checks at all, is dismissed with no body as before.
→ [validation](validation.md)

### `GET /api/issues/filing-target`

Whether a report **about LubbDubb** can be filed right now, where it would land and as whom — the live
half of the gate on the top bar's compose modal (issues #413, #449). Answers a `FilingTargetProbe`:
`{available: true, target, identity, watchable, reason: null}`, or
`{available: false, target: null, identity: null, reason}`. A **union, not five independent fields**:
an available target always names itself and an unavailable one always says why, so there is no way to
draw a modal head naming nowhere.

The target is always `AdamAwan/LubbDubb` and never the tracker the fleet is pointed at, which is the
whole of issue #449 — a fault in the cockpit belongs on the cockpit's tracker. The identity is the
operator's own `gh` login, and it is asked live because that is the one thing about filing here that
config cannot state. `watchable` is the exception that still depends on config: the watch label is what
makes a fleet pick an issue up and a fleet only sweeps its own tracker, so it is true only where this
deployment's issues provider is GitHub pointed at that same repository — the dogfooding case. Elsewhere
the modal draws no watch box rather than an inert one.

Every failure arm is a **200**, never a 5xx. A logged-out CLI is an answer to the question that was
asked, and the caller is a modal that wants to say why it is falling back to the external new-issue
form rather than one that wants an exception. Two arms reach it: the CLI threw (absent, logged out, or
refused), or it did not answer inside eight seconds — the last one because a request that never returns
leaves the modal that fired it spinning, which is worse than the fault it was checking for. Both are
**recorded** to the error log: an operator whose `gh` login has lapsed should find that in the Errors
panel and not only in a modal they closed.

Not on `/api/state`: it costs a round trip to the CLI and the only reader is a modal that opens
rarely.

### `POST /api/issues`

File the operator's own report about LubbDubb, directly (issues #413, #449). Body
`{title, body, watch?}`; answers `{ok: true, number, url}` — the new issue's number in LubbDubb's repo
and its address. A **URL and not a `ref`**, unlike every other filing on this wire: `issue:<n>` is the
harness's vocabulary for an item in the tracker the fleet is pointed at, and the cockpit resolves it
against that tracker, so a ref here would draw a link to whichever issue of the customer's repo shared
the number.

The one filing route with **no desk agent between the click and the create**. `/api/issues/:number/bug`
dispatches one because the dedupe and the write-up are the judgement being delegated; here the operator
has already written the thing up, and spending a model call to re-type it would add nothing.

It files through `system.upstream` and **not** `ticketFiler`: `ticketFiler` files into the tracker the
fleet is pointed at, and this is a bug report about the cockpit ([integrations](integrations.md)). The
type/assignee resolution the other filing arms need does not arise — one repository, no work item
types, and the byline is the operator's own `gh` login. **`watch` defaults to false**, and is honoured
only where the probe says `watchable`: the label is what makes the fleet pick an issue up, so
defaulting it on would mean a half-formed thought is being worked before the operator has finished
reading it back, and applying it on a deployment whose fleet sweeps some other repo would tag an issue
nothing here ever looks at.

Refusals: **400** for a missing or blank `title`/`body` or a non-boolean `watch`, through
`checked({body})` like every other route here; **502** carrying the CLI's own words when it refuses the
create, so the modal can keep what was typed. There is no 409 arm — no configured tracker gates this
route, which is why the top bar's compose button is no longer behind `canFileTickets`.

**No cycle and no `world:changed`**, unlike every other filing route. What was created is in LubbDubb's
tracker, which on all but the dogfooding deployment this harness does not sweep at all — and on that one
the next pulse finds it. The modal's success state is the address of the thing, not a row in the world
the cockpit draws.

### `GET /api/work`

The durable work graph's roots — every node with no parent — plus `unrecorded`: work the harness did
that nothing in the tracker accounts for. Rate-limited rather than polled; **two cockpit surfaces**
fetch it on open — the record panel for the roots, and the tickets tab's unrecorded-work call-out for
the rest — because `/api/state` comes round every couple of seconds and the graph only ever grows. One
route for both is also what stops the two disagreeing about what is outstanding. Returns
`{ roots, unrecorded, refUrls }`. Each unrecorded entry carries `ignored` — an item the operator cleared
is still reported, because the call-out is what hides it and a row filtered out at the source has no
title left to offer back under the un-ignore. `refUrls` keys the root and unrecorded-item refs those
surfaces draw, resolved through the connector's own `resolveRefUrl` for the same reason the subtree
route does (#199): this route ships no snapshot, and a PR the graph remembers merging left the world
hours ago.

**Unrecorded means parentless, and a job is adopted by three arms.** A dispatched code job with no
parent is what the detector reports, so what counts as unrecorded is decided entirely by the fold's
adoption: **A** — a job owns the pull request its own branch carries; **B** — a job is adopted by the
issue its own PR names; **C** — a job is adopted by the origin it stands in for, resolved by walking
`Job.originRef` down to the longest prefix the graph holds a node for, so `issue:41:retro` lands on
`issue:41` while `issue:41:part:api` — itself a node — lands on itself.

Arm C is what makes the list honest. Arms A and B can only adopt a job that produced a pull request,
and a requeued appraisal, plan, retro or review-comment job opens none — so every one of them was
parentless forever and the call-out offered to file a second tracker item for work an existing one
already named. Not a stale row that ages out: the condition is permanent until acted on, which is how
the list came to be mostly `Requeued: Plan issue #35699` and read as noise.

A prefix walk rather than a table of known suffixes, because an origin vocabulary the fold does not
recognise must fail to the **visible** mistake — the row staying in the list, where an operator sees
it — and a table would silently adopt the next origin added under whichever parent its author last
thought about. The walk cannot invent an edge either: every candidate is a ref something emitted, or
one `existing` already holds, so a closed issue the world no longer sweeps still adopts its own
requeued work.

Arm C runs last and **only ever fills a null**, so arm B's adoption and an operator's own filing both
outrank it, and a job with no origin — the hand-launched one, which stands in for nothing — stays
unrecorded. That is the case the detector was written for. → [store](store.md#work-graph)

### `GET /api/work/:ref`

One subtree, walked from the given root by `parent_ref`. **Two consumers**: the record panel, for a
root the operator expanded, and the goal page's record card, for `issue:<n>` — the goal it is drawn on.
The second is why a 404 here is not a fault and is not recorded through `errors`: a goal picked up
minutes ago, or one the harness never worked, has no node yet, and filing an error report for the
ordinary case is worse than the empty state. 404 when the ref names no node. Refs carry
colons (`issue:12`, `pr:41:ci`), so the route has to survive one in a path segment. Each node's URL is
resolved through the connector's own `resolveRefUrl` rather than read off the snapshot's `refUrls` —
that map is built from the world, and a PR the graph remembers merging left the world hours ago.
Returns `{ nodes, refUrls }`.

### `GET /api/tickets`

One page of the **ticket mirror**: every item the tracker's assignment filter has returned since the
harness first swept, worked or not, live or frozen (issues #329, #351). Rate-limited and fetched rather
than polled, for `/api/work`'s reason — the list is all-time and only grows.

Six query parameters, every one defaulting so a bare call is the tab's own first request:

| Parameter  | Values                                                                      |
| ---------- | --------------------------------------------------------------------------- |
| `watch`    | `any` \| `watched` \| `unwatched`                                           |
| `tracking` | `any` \| `live` \| `frozen` — the harness's reading. **Defaults to `live`** |
| `state`    | `any`, or a provider-native state exactly as the tracker spells it          |
| `feature`  | a feature number, or `none` for the items the tracker says have no parent   |
| `order`    | `added` \| `changed` \| `cost`                                              |
| `cursor`   | opaque; this route's own output handed back                                 |

They default **here** as well as in `Place`, which is what keeps a bare `?tab=tickets` and a bare
`/api/tickets` the same place. `tracking` defaulting to `live` is a deliberate change of what a bare
call means: the tab is a work surface now, and opening it on a thousand frozen rows would bury the ones
that are still work.

**`state` is free-form, and validated only for length**, because the vocabulary is the tracker's and
this route cannot hold the list. A state no item carries narrows to an empty list — a filter that found
nothing, not a place that does not exist. The two literals `open` and `closed` are read as the _old_
two-valued `state` axis and mapped onto `tracking`: no tracker spells a state that way, and a saved link
that silently matched nothing would be worse than an alias that is written down. `place.ts` carries the
same alias, and has to. Any other hand-edited value is a `400` naming the field; a stale cursor is not —
a cursor whose row has left the filtered set restarts the list, because repeating rows is a failure a
reader can see and a silently skipped page is not.

Returns `{ rows, total, kept, live, totalCostUsd, nextCursor, states, features, orphanCount, anchorAt,
backfilling, refUrls }`. `total` and `totalCostUsd` describe the **whole filtered set**, not the page —
an infinite list with no total says nothing about whether a reader is near the end — while `kept` and
`live` describe the mirror itself, which no filter changes. `states` and `features` are the facets, and
they are counted over the **whole mirror** rather than the filtered set: a facet counted after its own
filter shows `1` beside whichever value was selected and nothing beside the rest, which is a control
that erases its own alternatives. Each state facet carries `live` beside `count` — how many of its rows
are still in the open set, and **zero** for every closing state the tracker has, which is what lets the
cockpit widen the `tracking` axis on a pick that would otherwise return nothing
([cockpit](cockpit.md#three-axes-because-they-are-three-questions)). `states` is **empty for a provider
with no native states**, which is what tells the cockpit not to draw that filter tier at all. `anchorAt` is the frozen one-month floor and
`backfilling` says whether the first sweep has landed; both are shipped because the tab has to _say_
them, an empty list mid-backfill being indistinguishable from an empty tracker. `refUrls` covers the
page's own rows, resolved through the connector's `resolveRefUrl` rather than read off the snapshot —
that map is built from the world, and most rows here left it long ago.

Note what it does **not** ship: the pickup reasons and the appraisal. Those are live readings the cockpit
already holds on `/api/state`, and a second copy of them here would be a second answer to a question
the dispatcher has already answered.

Three readings are quoted rather than re-derived: cost from `buildSpendGoals`, the outcome word from
`resolveIssueConclusion` (folded server-side by `src/tickets/outcomes.ts`), and the watch bucket from
`src/watchLabels.ts` — the same precedence the dispatcher's gate resolves through. It is a lens: no
rule under `src/dispatcher/` reads the table behind it. → [cockpit](cockpit.md#the-tickets-tab),
[store](store.md#the-ticket-mirror)

### `GET /api/features`

The **feature board**: every container the mirror's items hang off, with the work beneath it folded.
No parameters — the board is the whole of what the tracker's hierarchy holds, and the narrowing an
operator wants is the tickets tab one click down. Rate-limited and fetched rather than polled, for
`/api/tickets`' reason.

**Gated once, and a refusal is a `404`.** It exists wherever the connector answers `canPlaceWorkItem`
— a flat tracker has no hierarchy to roll up, so on GitHub the route is absent rather than empty. The
operator's `featureBoard` flag ([configuration](configuration.md)) is **not** a gate here: it switches on the
summariser, and a board without summaries is still the board ([cockpit](cockpit.md#the-two-gates)). The
gate is not about permission, which is why the refusal is a 404 and not a 403: a 403 would say the
operator may not see a page that is there, and send whoever reported it looking for a token problem.
The predicate is `featureBoardOn` (`src/features/featureBoard.ts`), read by exactly two callers — this
refusal, and the `config.featureBoard` on `/api/state` the nav draws its tab off. One predicate,
because two would drift into a tab whose every fetch 404s. `/api/state` carries
`config.featureSummaries` beside it, `featureSummariesOn`'s answer, which the board draws its banner
off.

Returns `{ features, orphans, unresolved, environments, backfilling, refUrls }`. Each feature carries
its identity and hue slot, a six-way `counts` of its children, a `briefing`, a bounded slice of the
child rows, its rolled-up `costUsd`, its per-environment `reach`, `lastLandingAt`, its bounded
`landings` (stamps, newest first) and its current `standingKey` — the same digest rule
`feature-summary` compares, so the cockpit can say a summary was written against a standing that has
since moved ([cockpit](cockpit.md#the-stamp-says-three-facts-and-never-what-moved)). The briefing is
three bounded lists — what is being worked, what a delivery verdict stands on, and what is blocked,
each carrying the sentence its author wrote, and each with the total it stood for
([cockpit](cockpit.md#two-questions-one-card)); the cockpit now draws the delivered list and reads the
other two off the snapshot, which knows more. It reads escalations as well as the verdicts the rest of the
payload folds, and quotes all of them: the route prepares nothing and filters nothing, so the lens
holds the one definition of which escalations block. `orphans` is the same fold over
the items the tracker says hang off nothing, and is `null` where there are none; `unresolved` counts
the items whose parent link could not be read at all, which is **neither** of the other two — the same
three-valued distinction `TicketRow.parent` keeps by being optional rather than nullable.

Each feature also carries `paused` — the operator's own `goal_pauses` row, or `null`
([issue-pickup](snooze.md#a-pause-is-not-un-watching)). It is the one field on the
payload that is not a reading of the tracker, and the server sorts a paused feature to the end.

Every reading on it is quoted rather than re-derived: the outcome word from `src/tickets/outcomes.ts`,
cost from `buildSpendGoals`, the watch bucket from `src/watchLabels.ts`, which items are containers
from `isContainerType`, and the environment fold from `rollUpReach` — the **same function** a goal's
own landings are folded with, so `unknown` cannot collapse into `absent` one tier up. It ships **no
verdict about a Feature**: no risk word, no forecast, no age judgement. It is a lens, and no rule under
`src/dispatcher/` reads it.

**`refUrls` is resolved off the connector, not read from the snapshot's map**, and covers every number
the board draws — each Feature, each child row and each orphan. The board's subject is the tracker's
hierarchy, so most of what it lists is exactly what the world slice does not carry: a settled story, a
Feature nobody watches, an orphan. The cockpit merges this map over the shell's for that reason
([cockpit](cockpit.md#the-feature-board)). → [cockpit](cockpit.md#the-feature-board),
[environments](environments.md#the-three-verdicts)

### `GET /api/features/:number/progress`

The feature page's second read: a `FeatureProgress` (`src/features/featureProgress.ts`) — the stories
under the Feature in wave order, each with its plan's parts in `seq` order and their states, the
stories it waits on, and its reach per environment; the queue holds on those stories grouped by cause;
the fleet's cap, running count and usage; and why the Feature has no written account, where it has
none. Gated behind `featureBoardOn` with the board's 404. Read on its own route rather than added to
`GET /api/features`, because it reads the harness's in-memory queue and every part of every plan,
which the board — one payload for every Feature — has no use for.
→ [cockpit](cockpit.md#where-the-feature-has-got-to)

### `POST /api/features/:number/pause`

`{paused}`. Parks a Feature, or lifts the park: one `goal_pauses` row, gated behind `featureBoardOn`
with the same 404 as the board itself. It writes **nothing to the tracker** — no label, no state, no
link — which is the whole of what makes it a different instrument from `POST /api/issues/:n/watch`
([issue-pickup](snooze.md#a-pause-is-not-un-watching)). It broadcasts
`world:changed` and does **not** run a cycle: a pause only ever takes work away, so there is nothing
for a cycle to pick up that the next pulse will not see.

### `GET /api/discussions/:number`

The Discussion tab's one read: a story's or feature's discussion file, parsed, with the related entries
gathered. Returns a `DiscussionReading` — `{ enabled, number, kind, title, path, obsidianUrl, entries,
related }`. **Mounted whatever `discussionsDir` says**: with it unset the answer is `enabled: false` and
nothing else, which is how the tab knows to say how to turn the feature on, and an issue with no file
yet is `enabled: true` with `path: null` and no entries — never a 404, because "nothing written yet" is
an ordinary answer. `related` is the feature's standing decisions and open questions for a story, and
each story's for a feature, leaving out a file with neither. It reads through `System.discussions`
alone, so it writes nothing and a file it cannot read is recorded and answered as absent. A number that
is not an integer is a 400 (`IssueNumberParams`). → [discussions](discussions.md#in-the-cockpit)

### `POST /api/discussions/:number/watch-outcome`

No body. **Discuss in Claude** on a post-deploy watch's outcome: writes one `note` to the goal's
discussion file through `System.discussions`, authored `LubbDubb (watch)` — the outcome, each check's
expectation, its before and after, its query in a fence named by its source's language, and the goal's
merged pull requests — and answers `{ok, entry, path}`. The cockpit's control is a link that opens
`/lubbdubb:discuss <n>` itself and fires this POST from the same click without awaiting it. It is
idempotent per reading: where the goal's file already holds a `LubbDubb (watch)` note carrying this
outcome's key (`watchOutcomeKey`: the answer and the windows it was read off, as each settled), it writes
nothing and answers that note. The outcome is built by `goalWatchOutcome`, the same per-goal builder
`/api/state` ships, gate included. **409** with discussions off (`discussionsDir` is what turns them on),
**404** for a number the last world snapshot does not list and no discussion file holds
(`knownDiscussionSubject`, the desktop tools' own check) — never an untitled story — and **409** where the
outcome is not `discussable` — anything but _It made something worse_ or _Couldn't tell_, or no
outcome at all because no environment declares a `watch` — there is nothing for a conversation to decide about a watch that
worked or has not settled. It writes no `WorldEvent` and changes no hold; it broadcasts `dirty` for
`goals` and `queue`, as a desktop discussion write does. → [post-merge](post-merge.md#discussing-an-outcome)

### `GET /api/retrospectives/:ref`

One goal's write-up in full, by `issue:<n>` ref. Fetched when a reader opens it rather than shipped
on `/api/state`, which is polled continuously — a document per issue would be paid for on every poll
by every open cockpit; the snapshot carries the summary and `hasDocument`, which is all the Manifest
station needs to draw itself. Returns `{ retrospective }`, and `null` rather than a 404 for a goal
nobody wrote up: "no retrospective" is an ordinary answer here, not a missing resource.

### `GET /api/pool`

The [cross-fleet pool](pool.md), a **view** and never a database: this fleet's own side plus the
mirror — what has been published and when, when the pool was last polled, and which fleets have been
heard from, including the ones **ahead of this build**, which is a third verdict rather than a quiet
absence. Its `status` is `null` on a deployment with no pool, and that null is load-bearing: a
deployment on the `fake` default and a pool that has never published are different facts. No cockpit
page reads it ([pool](pool.md#in-the-cockpit)).

The pool has **no write**: what is published is derived from rows this fleet already holds, and the
desk's own clock decides when it goes out. It does not ride on `/api/state`: the mirror is ninety days
of rows per fleet, and the snapshot comes round every couple of seconds for every open cockpit.

### `GET /api/app-errors`

The errors nobody declared, read from each environment's own `errors` command. Returns
`{ project, environments, bands }` — per environment its latest reading (with the query the last answered
read ran and its link, where the script printed them), its recorded head and its
error groups with their state, key, dense fourteen-day series and, for a moved group, the goal it is
probably the work of; per band the roll-up. Not on `/api/state`: it is heavy, and the snapshot comes round every couple of seconds. The
link asks the clone, and the route waits on it for at most five seconds; a linked payload is reused for
thirty seconds while nothing it was built from has moved ([app-errors](app-errors.md#where-it-is-computed)). Each group's `tracker` is what the last search for its
key found, and its `triage` what the triage agent said about its current episode, kept apart from the
`link` ([app-errors](app-errors.md#agent-triage)). See [app-errors](app-errors.md#on-the-wire).

### `GET /api/app-errors/detail`

One group's `AppErrorDetail` — `{message, stack}`, each null when the script printed none — by
`?environment=&fingerprint=` (a 400 without either, a 404 for a group the store does not hold). The
Errors tab fetches it when a row's fold is opened; the poll above carries only `hasDetail`
([app-errors](app-errors.md#the-output-contract)).

### `POST /api/app-errors/file-bug`, `/reopen`, `/search`

The Errors tab's tracker presses ([app-errors](app-errors.md#the-presses)). `file-bug` takes
`{environment, fingerprint, investigate?, unsearched?, confirmGuess?}` — `investigate: true` is the row's Investigate,
which files exactly as File bug and also asks for an investigation; there is no separate route for it.
`confirmGuess: true` is **Yes, file bug**: the bug is related to the goal the triage agent named, and
with no such guess the press is a 409 ([app-errors](app-errors.md#the-presses)).
`reopen` and `search` take `{key}` (an `err:` key, or a 400). Each searches the tracker for the key
again before it writes; an open ticket found is answered with `reused: true` rather than filed twice.
`file-bug` and `reopen` answer `AppErrorPressPayload` (`{ok, ticketRef, reused, investigation}`) through
one `pressRoute` mapping — a refusal is its status, a tracker that throws is a 502 recorded through
`errors.record`, and success broadcasts `world:changed` — while `search` answers `{ok, search}`.
Refusals: **409** with no tracker configured, a tracker that cannot search or reopen, nothing closed to
reopen, or a press already running for the key; **404** for a group the store does not hold; **502**
for a search that failed (unless `unsearched: true`) or a tracker that refused the write. Never a
`WorldEvent`.

### `POST /api/app-errors/dismiss`

**Not it** ([app-errors](app-errors.md#not-it)). Takes `{key, goalRef}` — an `err:` key and an `issue:<n>`
goal, or a 400 — stores that the error is not the goal's and answers
`AppErrorDismissPayload` (`{ok, goalRef}`). It searches and files nothing, so it needs no tracker.
Never a `WorldEvent`.

### `POST /api/app-errors/snooze`, `POST /api/app-errors/unsnooze`

**Snooze** and **Ignore** ([app-errors](app-errors.md#snooze-and-ignore)). `snooze` takes `{key, days}` —
an `err:` key and a whole number of days from 1 to 365, or null to ignore for good, else a 400 — and
answers `AppErrorSnoozePayload` (`{ok, snooze}`). `unsnooze` takes `{key}` and answers `{ok, snooze:
null}`, or a 404 where nothing was held. Neither needs a tracker. Never a `WorldEvent`.

### `POST /api/app-errors/triage`

The row's **Triage** press ([app-errors](app-errors.md#agent-triage)). Takes `{environment, fingerprint}`
and opens a triage run over that one group — whatever its link, the day's `appErrorTriagePerDay` cap or
an earlier verdict on its episode — from the same linked payload the tab drew. Answers
`AppErrorTriagePressPayload` (`{ok, runId}`) and broadcasts `world:changed`; the run is dispatched by
rule `app-error-triage` on a later pulse. Refusals: **404** for a group the payload does not hold,
**422** for one with no episode (steady, gone or muted), **409** while a triage run is already out,
**502** (recorded through `errors.record`) when the linked read throws.

### `POST /api/usage/events`

The cockpit's batch of `ui` events, and the only writer of `surface_reach`
([usage-metrics](usage-metrics.md#surface-reach)). Body is `{ events: [{ subject, verb, place, arrival }] }`,
at most 500 rows; the response is `{ ok: true }` and nothing else, because a body carrying counts
would be a reading the cockpit could act on and nothing about telemetry may change what a control
does.

**The schema is the privacy boundary, restated where the bytes arrive.** There is nowhere in it to
put a ref, an id, a title or a note, and both keys are closed vocabularies checked against the
registry — as a _pair_, since `plan.defer` is two independently valid halves and a combination that
means nothing. `at` is not on the wire: the store stamps the batch as it lands.

**A malformed row refuses the whole batch** with the ordinary 400 rather than being dropped. A server
that silently recorded nothing for a cockpit sending a subject the registry does not have is the
permanent silent zero this whole reading exists to make impossible. The client is fire-and-forget and
never reads the refusal, which is the correct arrangement and not an oversight: a lost row is the cost
this design accepts, and a navigation must never break over a metric.

### `GET /api/scratchpads/:ref`

One goal's — or one pull request's — shared scratchpad in full: every entry every agent on it left,
oldest first, each fork with its `decision` ([tool-channel](tool-channel.md#forks-on-the-pad)). Fetched on
open for the reason the write-up above is, with more force: a pad is unbounded prose from every agent
on the goal, where a retrospective is one document. The snapshot carries `issue.scratchpad`
(`{entries, updatedAt}`, and `null` when nothing has been written), which is all a way in needs to
draw itself.

Until this route existed the pad was readable only _by an agent_ (`scratch_read`) and quotable only by
the retrospective that was handed it — so the account of a run was checkable against nothing, and an
operator watching a goal go wrong could not read the reasoning as it was written.

The ref is resolved through the **same `padOriginFor`** an agent's write goes through, so any origin
on the goal (`issue:12:part:schema`, `issue:12:plan`) names the one pad, any concern on a pull
request (`pr:42:ci`, `pr:42:comment:<id>`) names the pull request's own (`pr:42`), and the cockpit
cannot disagree with the tool channel about which pad a ref means. Returns `{padRef, entries}`. An
untouched pad is an empty list — an ordinary answer — while a ref inside neither an issue nor a pull
request (`job:<id>`) is a **400**: "nobody has written here" and "that is not a pad" are different
answers, and only the first is silence.

### `POST /api/work/:ref/file`

File a tracker item for unrecorded work. The mirror of the `ticket` exit on a claim, and an
**operator click** for that route's reason: creating tracker items on the harness's own initiative
would be a new outbound capability on the world, and the condition would be permanent until acted on,
so a throttle would only set the rate at which a backlog fills.

404 when the ref names no node; 409 when a filing already stands for it (naming whether one is in
flight or already filed); 409 when the node is not unrecorded work; 409 when no tracker is configured,
the same `config.canFileTickets` predicate the cockpit hides the button on. The not-unrecorded check is
asked of the very predicate the panel draws from, so the route can never refuse what the button
offered, and it is asked **before** the tracker check, so a deployment with nowhere to file still gives
the honest answer about a node that was never eligible.

Body may override `title`; the default is the work's own. **No agent and no job**: the item's body was
already the harness's own walk of the work subtree, so all a desk agent added was one API call
([jobs-and-tickets](jobs-and-tickets.md#filing-a-ticket)). The route claims the filing row first — `target_ref`
is the primary key, so a double-click loses there rather than after a second ticket exists — renders
the `work-item-ticket-body` template, files it, links the row, broadcasts and runs a cycle. Returns
`{ ok: true, filing }` with the filing already `filed`. A tracker that refuses the create
releases the claim and answers **502**, so the button comes back rather than the node sitting on a
filing that will never complete. The node is parented to the new item by the **fold** on that cycle,
not by the route — the recorder stays the graph's only writer ([store](store.md)).

### `POST /api/work/:ref/ignore`, `DELETE /api/work/:ref/ignore`

The other verdict on the same row: **no** tracker item is wanted for this work. 404 when the ref names
no node; otherwise idempotent — the refusal of a second click lives in the write, `target_ref` being the
primary key. The `DELETE` undoes it and is silent when nothing stood, so "not ignored" has exactly one
representation.

A standing ignore makes `POST /api/work/:ref/file` **409**, asked of the same predicate the panel draws
from, so the route cannot file a ticket for work the operator has dismissed. It is a table of its own
rather than a third `work_item_filings` status because a filing is the harness creating the item, and
an ignore is the operator saying nothing should be.

### `GET /api/prompts`

The rule dispatcher's prompt book: `{ dir, dispatcher, templates }`, where each template carries its
id, doc, declared placeholders, **effective** text (the override where one exists) and `overridden`.
`dir` is `promptTemplatesDir` — the path an operator would drop `<id>.md` into — which is what makes a
read-only view actionable.

Fetched on open rather than shipped on `/api/state`, the inverse of `/api/work`'s reason: the graph is
fetched because it only ever grows, this because it never changes at all — the override directory is
read once at boot, so re-sending the book every couple of seconds would be paying for a constant.

**Read-only.** Overriding stays a file drop: a write route would have to answer "when does this take
effect", and the honest answer is "at the next restart".

### `GET /api/config`

The configuration this process resolved at boot, for the cockpit's config page
([cockpit](cockpit.md#configuration)): `{ groups, file, projectFile, text, revision, pending, canRestart }`. Each group is a
titled list of entries — dotted paths into the config object, with nested blocks expanded to leaves so
one overridden member of `planning` does not make the other three read as chosen — carrying:

| Field                | What it answers                                                                                                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `value`, `isDefault` | what it is, and whether _this operator_ chose it — the baseline is the built-in default with the project layer folded in ([configuration](configuration.md#the-project-layer)) |
| `fromProject`        | set when that baseline came from the project's shared config, so a row can name the file it came from and a reset can say what it falls back to                                |
| `type`, `options`    | what widget draws it, from `CONFIG_FIELDS` ([configuration](configuration.md#fields))                                                                                          |
| `access`             | `plain`, `advanced` (behind the disclosure) or `fileOnly` (not offered)                                                                                                        |
| `live`               | whether saving it takes effect now, because `configApply.ts` holds an arm for it                                                                                               |
| `env`                | the environment variable currently beating the file, or null                                                                                                                   |
| `why`, `ms`          | the one line under the key, and whether the number is a duration                                                                                                               |

`file` is the absolute path a save writes, and `text` is its current contents. `projectFile` is the
targeted project's shared config, or null when that repository carries none — read, never written: it
belongs to the team and changes by a commit. `text` is what the raw editor edits and what the review
step diffs against. `revision` fingerprints that file's current text and rides
back on the save, which is what makes a stale one refusable. `pending` is what has reached the file and
is waiting for a restart. `canRestart` says whether this process has a supervisor to hand off to.

`isDefault` is computed here rather than in the browser, against `defaultConfig()` — the built-in
defaults put through the **same path resolution** `loadConfig` applies. That indirection is the whole
point of the function: `repoRoot`, `worktreeRoot`, `deskRoot` and `promptTemplatesDir` are resolved
to absolute paths after merging, so comparing against the raw literals would report four of the
most-read keys as operator-chosen on every deployment — a viewer whose job is to say what you changed
getting it wrong in the same four places every time. `test/runningConfig.test.ts` asserts a config
that configures nothing reports nothing as configured.

Keys with an `undefined` value are omitted entirely (an unset optional is not a configured value),
arrays and label→weight maps are shipped whole (their shape is the thing worth reading, and expanding
them would key rows on an array index), and a top-level key naming no group falls into **Other**
rather than vanishing — the grouping is a display hint, never a filter, so a config field added later
is visible on the day it is written.

Fetched on open rather than polled, for `GET /api/prompts`' reason. Nothing is redacted: `Config` holds
no secrets by construction ([configuration](configuration.md)), and a write path is a new reason that has to
hold rather than a reason to weaken it — no field on the form accepts a credential.

### `POST /api/config`

Save it. Body is `{set?, clear?, baseline}` — dotted paths to set, dotted paths to clear, and the
`revision` the form was built from. Answers `{ok, revision, changes, pending}`, each change saying
whether it was applied or is waiting.

The order is the whole of it, and every step before the write is a refusal that leaves the file
untouched:

1. **409** when `baseline` is not the file's current revision — an editor, or Claude, wrote it in
   between, and a form that wrote anyway would clobber them. The refusal says to reload.
2. **400** for a path nothing declares, one whose field is `fileOnly`, one the environment is already
   beating, or a value of the wrong type for its declared one — `port: "4300"` is refused here rather
   than booting and failing at the point something tries to listen on a string.
3. **400** with **the loader's own message** when the config the candidate file would produce does not
   load. The candidate is built and run through `loadConfig` ([configuration](configuration.md#two-loaders)),
   so the CI policy, the policy kinds, the model policy, the burn watch and the
   reachable-host-with-`auth.enabled: false` refusal all answer for themselves. The form cannot save a
   config the next boot would reject.

Only then is the file written — surgically and atomically ([configuration](configuration.md#writing-the-file))
— and the result applied through the one `LiveConfig.apply` a hand edit also lands on. Broadcasts
`config:changed`.

### `POST /api/config/preview`

The same ladder `POST /api/config` walks, stopping short of the write: `{ok, text, changes}` — the bytes
that would be written, and what applying them would do. Body is the save's, plus an alternative `text`
for the raw arm.

It exists so the review step can promise something about the file. The splice that preserves comments,
key order and every untouched line is server code; a second implementation of it in the cockpit would be
free to disagree with the one that actually writes. One function answers both routes, for the same
reason inverted — a preview that refused _less_ than the save it previews is worse than no preview.

### `POST /api/config/raw`

The whole file, written by hand from the cockpit's Raw file section. Body is `{text, baseline}`.

Deliberately the same ladder and the same apply as the field save. It skips only the per-field checks,
which have nothing to check when the operator has handed over every byte — and it does **not** skip the
loader, so a removed key is refused by name here exactly as it would be at boot. That is what makes the
section an editor rather than a way to brick a deployment.

### `POST /api/config/restart`

Apply a restart-only change: pause dispatch and hand this process off to the supervisor, which
relaunches it on the config the file now holds. Body is `{interrupt?}`.

Two **409**s, with the upgrade route's reasoning — the request is well-formed and the operator is not
wrong, the world is simply not ready. Agents still running is the first (`interrupt: true` stops them;
they come back on the next boot). The second is the honest degradation: a deployment the supervisor did
not start has nothing to come back from an exit, so the restart is refused by name rather than stopping
a harness nothing will relaunch.

### `GET /api/bot-prs`

The open pull requests `botPrs.authors` names, as a `BotPrsReading`:
`{ configured, readAt, pullRequests, error }`, each row a `BotPr` carrying its `DependencyUpdate`. From
`System.botPrs.read()`, which reuses a reading for a minute and keeps the last good rows beside `error`
when a read fails. `configured: false` reads nothing from the provider. → [bot-prs](bot-prs.md)

Each row also carries `risk` — the verdict an agent wrote on **this head**, or null — and `outcome`,
the latest [CI outcome](bot-prs.md#when-ci-fails-on-one) on whatever head it was written. The payload
carries `risk` as a `BotPrRiskStanding`: the schedule, when it next fires, and the latest run.
→ [bot-prs](bot-prs.md#the-risk-summary)

### `POST /api/bot-prs/risk`

Opens a risk run now, as `botPrs.riskSchedule` would: `{ ok: true, prs }` with how many pull requests
it took. 409 when a run is already out or there is nothing unread, 422 when no bot is named, 502 when
assembling the briefing failed at the provider. It dispatches nothing itself; the next pulse does.
→ [bot-prs](bot-prs.md#the-risk-summary)

### `POST /api/bot-prs/:number/claim`

Puts the credential's own identity on that bot pull request — an optional reviewer on Azure, an
assignee on GitHub — and drops the cached reading. 404 for a number not in the current bot reading, 409
when you are already on it or the provider cannot name you, 502 when the provider refuses. →
[bot-prs](bot-prs.md#taking-one-on)

### `POST /api/bot-prs/:number/close`

Closes that bot pull request — abandons it on Azure — drops the cached reading and runs a manual cycle,
so the world drops it too. Both bots then leave that version alone and raise the next one. 404 for a
number not in the current bot reading, 502 when the provider refuses. → [bot-prs](bot-prs.md#closing-one)

### `POST /api/bot-prs/:number/unclaim`

Takes the credential's own identity off that bot pull request — the assignee on GitHub, the reviewer on
Azure — drops the cached reading and runs a manual cycle. 404 for a number not in the current bot
reading, 409 when the provider cannot name you, 502 when the provider refuses. Being off it already is
not refused. → [bot-prs](bot-prs.md#stepping-off-one)

### `GET /api/ci-policy`

The **effective** per-check CI policy, for the settings modal's CI tab ([cockpit](cockpit.md)):
`{ policy: { rules, unmatched, policyKinds } }`, from `describeCiPolicy` in `src/ci/describeCiPolicy.ts`.

Its own route rather than another group on `/api/config` because it is a _derivation_ and not a
reading. `ci.checks` is already on that payload — as a raw JSON leaf, because `flatten` treats an
array as one. What the array does not say is everything that matters: each rule ships its
**effective** `onFailure` (`rule.onFailure ?? 'ignore'`) with `inherited` marking the ones that got it
by omission, its **effective** `states` (`ruleStates(rule)`, i.e. `['failing']` when the rule names
none) with `statesInherited` doing the same job, and `unmatched` states the constant
`classifyCiFailures` applies to a failing check no rule claims — `dispatch`. All are decided in
[pull-requests](pull-requests.md) and none is visible by reading the config file, which is what made a
mis-scoped glob invisible until a PR behaved oddly.

`policyKinds` is the Azure branch-policy kind → effective mode map read back through
`policyCheckMode`, each entry marked default-or-chosen. **Null when `integrations.sourceControl` is
not `azure`**: under any other provider these modes are consulted by nothing, and a table of defaults
nothing reads is a worse answer than no table.

Derived on the server for `isDefault`'s reason on `/api/config`: the web bundle imports no server code,
so a cockpit-side derivation would be a second copy of these defaults, free to drift from the rule
that consults them with nothing to catch it. `test/ciPolicy.test.ts` covers the empty policy, the
inherited `ignore`, a partial `policyChecks` map merging over the defaults, and Azure absent.

Fetched on open and **read-only**, both for `GET /api/prompts`' reasons. `POST /api/config` can save
`ci.checks` whole, which is a different thing from a rule editor: the list is ordered and the order is
the semantics, so editing it rule-by-rule is its own shape and its own decision.

### `GET /api/mcp`

How the operator points their **own** Claude Code at this harness, for the config page's MCP tab
([cockpit](cockpit.md#the-mcp-tab)): `{ running, credentialPath, tools }`, read off the live desktop
channel ([tool-channel](tool-channel.md#the-desktop-channel)). The skills are
[the plugin](tool-channel.md#the-plugin)'s, answered on [`GET /api/plugin`](#get-apiplugin).

Fetched on open and read-only, both for `GET /api/prompts`' reasons — the bridge path, the credential
path and the tool descriptions are all fixed for the life of the process.

**Every field is asked of the channel rather than composed here**, and that is the whole of the route.
`tools` is `advertised()`, which is what `tools/list` would answer; a cockpit that wrote it down would be
correct on the day it was written and silently wrong after the next rename. The plugin's own `.mcp.json` is the
registration, so the route carries no registration command.

`running` is the channel's own `token !== null`. It is a real state and not an error: the stable socket
is refused when another harness holds it, and the tab says so rather than handing over a command that
would reach the other one.

The payload **carries no secret**. The credential is a file the bridge reads at spawn, and this route
names its path only.

### `GET /api/plugin`

Whether the operator's Claude Code has [the LubbDubb plugin](tool-channel.md#the-plugin) — for the MCP
tab's first step and the band under the top bar ([cockpit](cockpit.md#the-plugin)):
`PluginStatusPayload` — `{ state, bundle: {marketplaceDir, version} | null, skills, legacySkill }` with
`reason` on `unknown` and `installed` on the rest, a union rather than nullable fields. `state` is
`missing`, `stale`, `current` or `unknown`, and `unknown` is never folded into `missing` — it means the bundle was not written at boot or
`claude plugin list` could not answer, and a cockpit told _not installed_ on that would ask every
operator to reinstall a plugin that is fine. `missing` is the plugin absent at user scope. `bundle`
is the version this harness wrote; `installed` is the version Claude Code holds
([tool-channel](tool-channel.md#installing-it)).

`skills` is the `lubbdubb` plugin's skill names, which the tab lists rather than a copy of its own. Held for a
minute by `PluginDesk.status()`: each fresh read spawns `claude plugin list --json`, and the minute is
how long an install from a terminal goes unseen.

### `POST /api/plugin/install`

Installs or updates each plugin at user scope, then removes the old `/lubbdubb` skill (only a file
carrying the _Managed by LubbDubb_ marker) and the hand-registered `lubbdubb` MCP server
([tool-channel](tool-channel.md#installing-it)). Returns `PluginInstallPayload` — `{ ok, steps: [{label, ok,
detail}], status }`, `status` read afresh so the cockpit needs no second round trip — with `200` whether
it worked or not: a failed step is a reading for the operator, with
the CLI's own line in `detail`, not an unanticipated error. It stops at the first placing step that
fails, so `steps` ends at the one to look at. **Rate-limited to 6/minute**: each press spawns up to
four `claude` processes, and a double-click should not queue eight.

### Launching a brief

#### `POST /api/jobs`

Queue an operator job. See [jobs-and-tickets](jobs-and-tickets.md). 400 on a missing/empty prompt, a bad `kind`,
a non-string `title` or `branch`; **409** when a code job names a branch a live task holds. Returns
`{ ok: true, job }`. A **code** job with a tracker configured is a _brief_: the harness
files it as a watched ticket that enters the planning funnel and queues **nothing**, returning
`{ ok: true, ticketRef }` with no `job` at all ([jobs-and-tickets](jobs-and-tickets.md#filing-a-ticket));
a tracker that refuses the create answers **502**. The branch-collision 409 applies only to the
direct-dispatch arm (a desk job, or a code job with no tracker).

**Attachments (issue #249).** The body may carry `attachments: {name?, data}[]` — images the operator
pasted, dropped or picked in the composer, `data` base64 of the raw file.

- **Base64 in the existing JSON body, not `@fastify/multipart`.** A second request-parsing style would
  mean a route that reads the request directly, which this surface's one rule forbids, plus a new
  dependency; a third on the wire for a payload measured in single-digit megabytes is the cheaper
  trade.
- **A per-route `bodyLimit`** (`ATTACHMENT_BODY_LIMIT`, 32 MiB) replaces fastify's 1 MB default on
  this route **only**. A body over it is fastify's own **413**, before validation runs. This route
  already sits behind the bearer-token guard.
- **There is no `mime` field.** A client-declared type is attacker-controlled; the type stored — and
  the type an agent is told to trust — is sniffed from the decoded bytes.
- **Bounds** are `src/jobs/attachments.ts`, and only there: at most **4** images, **5 MB** each
  decoded, and **png / jpeg / gif / webp** decided by magic bytes. Each failure is a **400** naming the
  file (by the operator's own label) and the bound it broke, and **no job row is created** — validation
  runs before `createJob`, because a brief that says "make it look like this" without the "this" is
  worse than no brief.
- **The filename is never used as a path.** Files are stored `<index>.<ext>` from the sniffed format
  under `attachmentRoot`, which removes traversal as a category rather than sanitising it; the
  operator's name is kept as a display label. See [store](store.md#brief-attachments) and
  [execution](execution.md#an-operators-attachments-reach-the-agent).
- The images are written under **the ref the work ends up on** — `job:<id>` for a brief that
  dispatches, `issue:<n>` for one the harness files as a ticket. The number is known before any byte is
  written, so nothing is keyed on a job and then moved, and the image is in front of the whole planning
  funnel from the moment it lands. A create that succeeds and an attachment write that fails is
  recorded rather than raised: the ticket is what the operator asked for. See
  [store](store.md#brief-attachments).

### `POST /api/upnext/order`

Re-order the "Up next" queue (issue #128). Body `{origins: string[]}` — the operator's desired
priority order of candidate origins. **400** when `origins` is not an array of strings, or contains a
duplicate. Replaces the whole override set (ranked `0..n-1`), broadcasts `world:changed`, and runs a
cycle so the new order takes effect immediately. It only re-orders — it never un-holds a held item,
and `manual-job` items stay first regardless — so this is safe to run inline. Returns `{ ok: true }`.

### `POST /api/upnext/push`

Push one item through, or drop the push. Body `{origin: string, pushed: boolean}`: `origin` is a
dispatch origin, or `pr:<n>` for whatever that pull request needs next. Pushed work starts over every
cap ([dispatch](dispatch.md#pushing-one-item-through)), and the push clears once it starts. **400** when
`origin` is empty or `pushed` is not a boolean. Broadcasts `world:changed` and runs a cycle inline, so
the push takes effect at once. Returns `{ok: true, pushed}`.

### `POST /api/upnext/profile`

Price one queued row. Body `{origin: string, profile?: string}` — which `agentModels`
profile the next dispatch on that origin runs on. Absent or empty **clears** the override, which is
the state a row starts in rather than a third value; the row goes back to its plan's part profile,
its goal's tag, or its rule's own entry.

**400** when `origin` is missing or empty, and when `profile` names one this deployment does not
configure — refused by name at the boundary exactly as the goal pin is, because a control that can
only send what the server sent it is reachable with a bad name only from a stale tab or a hand-rolled
request, and either way a profile that resolves to nothing would price nothing while reading as a
decision taken.

It prices and nothing else: the override never un-holds a held row and never lifts one over the
headroom cut, so like `/api/upnext/order` it is safe to broadcast `world:changed` and run a cycle
inline — which it does, so the queue redraws with the new price and a row that was about to dispatch
takes it. The override is standing rather than one-shot, and is pruned by the same
`upNextOverrideTtlMs` sweep once its origin stops being tracked
([dispatch](dispatch.md#pricing-one-queued-row)). Returns `{ok: true, profile}`.

#### `POST /api/jobs/:id/cancel`

409 when the job is absent or no longer queued. Returns `{ ok: true, job }`. Any attachments are
dropped with it — rows first, then the files — the one deletion in the attachment story, since nothing
downstream can want a brief that never ran.

### Schedules

Recurring briefs — the prompt an operator wants queued on a clock. See
[jobs-and-tickets](jobs-and-tickets.md#schedules). **Nothing here dispatches**: a firing writes the same `jobs`
row `POST /api/jobs` writes, which rule `manual-job` then drains under the cap and the pause flag
like any other, so these four routes add a way for work to arrive and no way for it to be run.

#### `POST /api/schedules`

Body `{cron, prompt, title?, kind?}`. **400** on a missing/empty `cron` or `prompt`, a bad `kind`, or
an expression the parser refuses — and the refusal is the **parser's own sentence**, naming the field
and what that field accepts, because it is read by whoever just mistyped it and a second wording here
would be a worse one written further from the syntax. The title falls back to the prompt's first line
through `deriveJobTitle`, the same derivation the launch route uses. Created **enabled**, with
`nextRunAt` computed from the clock. No cycle is run: the first firing is due at a time that is by
construction still in the future. Returns `{ ok: true, schedule }`.

#### `POST /api/schedules/:id`

Every field optional (`{cron?, prompt?, title?, kind?, enabled?}`), so the pause toggle and a
reworded prompt are one route. **404** when absent, **400** on a refused expression — checked before
anything is written. `nextRunAt` is **recomputed from now** when the cron changed or the enabled flag
moved, and cleared when it is paused; an edit that only rewords leaves the recurrence exactly where
it was. Returns `{ ok: true, schedule }`.

#### `POST /api/schedules/:id/run`

Fire one now. **404** when absent. It ignores both gates the pulse applies on the operator's behalf —
a paused schedule still runs, and a previous firing still in flight does not hold it — because those
exist to stop agents stacking up unattended, which a click is not. It does **not** move `nextRunAt`:
running early is not a change of cadence. Broadcasts `world:changed` and runs a cycle, the launch
route's reason. Returns `{ ok: true, job }`.

#### `DELETE /api/schedules/:id`

**404** when absent. The jobs it queued are untouched — they are its history, and they are ordinary
jobs whether or not the intention behind them still stands. Returns `{ ok: true }`.

### `POST /api/human-tasks`

Body `{title, detail?, originRef?}`. The operator's own arm beside the `request_human_task` tool; the
row is the same one with no agent behind it, which is exactly what a null `agentId` means. Validated
through the **same** pure `validateHumanTask` the tool uses — a one-line title is a property of the
panel row, not of who typed it — so a newline or an over-long title is a 400 naming `detail` as where
the rest belongs. Broadcasts `dirty`. Returns `{ ok: true, humanTask }`.

### `POST /api/human-tasks/:id/done`

Body `{note?}`. 409 when the task is absent or already settled — compare-and-set against `open` in the
write, so a second click cannot overwrite the first verdict. When the task backs a plan part, the task
is settled **first** and `Store.concludeHumanPart` second (a failed part write then leaves a settled
task an operator can see, where the other order would leave a concluded part nothing accounts for),
and a cycle is run so the dependents it releases are dispatchable immediately. Returns
`{ ok: true, humanTask, part }`.

**A `close_out` task on a goal whose validation is flagged refuses without a note** (400, stating the
counts), and the note lands on the row as its resolution. Only that kind, only while open, and only
when flagged: asking a note of somebody ticking off "plug the cable in" is the friction that gets the
whole flag ignored. The harness's own settlement of the same task, when it observes the ticket
closed, is unaffected — that is not an operator deciding to move on.
→ [validation](validation.md)

### `POST /api/human-tasks/:id/decline`

Body `{note}`, **required and non-empty**: a planner shown only "declined" has no reason to decide
differently to the way it just decided. 409 when absent or already settled. **The backing part is
deliberately not concluded** — that would release every dependent waiting on the thing that was
refused. The next pulse's reconciler blocks it with its own account of why; see
[planning](planning.md#a-step-for-a-person). Returns `{ ok: true, humanTask }`.

### `POST /api/human-tasks/:id/close-ticket`

Body `{note?}`. The close-out row's own act: closes the tracker item the row names through
`ActionSink.closeIssue` (reason `completed`) and settles the row `done` with it, worded as the act —
`Closed #12 in the tracker from the cockpit.`, with the note appended where one was asked for.
Broadcasts `world:changed` and runs a cycle, so the goal stops calling the item open without waiting
for the heartbeat. Returns `{ ok: true, humanTask }`.

Four refusals, and each is a different kind of no:

| Condition                                             | Code | Why                                                                                |
| ----------------------------------------------------- | ---- | ---------------------------------------------------------------------------------- |
| not a `close_out`, absent, or already settled         | 409  | only that row asks for a close, and it has been answered                           |
| origin is not an `issue:<n>`                          | 409  | there is no tracker item to close                                                  |
| `connector.canCloseIssue()` is false                  | 400  | the deployment has no such operation — `closeIssue` would throw                    |
| the goal's validation is flagged and no note was sent | 400  | the same sentence `/done` costs, for the same reason → [validation](validation.md) |

The provider's own sentence is quoted whole on a failure (400) and recorded through `errors.record`;
the row is left exactly where it was, so the obligation still stands. The sweep in
[jobs-and-tickets](jobs-and-tickets.md#the-step-after-the-launch-the-close-out) remains the authority for a close
taken anywhere else, and is idempotent against a row this settled.

### `POST /api/human-tasks/:id/dismiss`

No body. Clears a **settled** row off the bench: it is not a third verdict, so it takes no note,
concludes no part and runs no cycle — the status and the resolution are left exactly where they were.
**409 when the task is absent, still open, or already dismissed** — compare-and-set on both halves,
and the open arm is the guard that keeps this from being a quiet way to make an obligation go away.
The row is updated rather than deleted (the close-out sweep finds its own row by looking for it, so a
delete re-files the same obligation next pulse) and the snapshot keeps shipping it; the bench is what
stops drawing it. Broadcasts `dirty`, `dismissFinding`'s reason — nothing in the world moved. Returns
`{ ok: true, humanTask }`. → [jobs-and-tickets](jobs-and-tickets.md#getting-it-off-the-bench--post-apihuman-tasksiddismiss)

### `GET /api/plans/:id/history`

404 when the plan is unknown. Ships `{ revisions, diff, pending }` — every verdict this plan has had,
oldest first, the last amendment read as a change (`latestPlanDiff`, null on a plan with one verdict),
and **the change still waiting on the operator**, if there is one.

`pending` is a running plan's amendment as the sheet reads it: the note, the author, the warnings, and
`proposedPlanDiff` against the latest revision — deliberately the same reading `latestPlanDiff` gives
once it is applied, so a change does not look like a different kind of thing either side of the
decision that applies it. Null is the ordinary case, and there is at most one — a second pending
amendment is refused where it is proposed. The stored document is **not** shipped: the operator decides
on the diff, which is what the card carries too, and it is the largest prose the store holds. A row
that no longer validates degrades to its note and no diff rather than failing the whole history — a
plan sheet that will not open is the worse failure, and `applyPlanAmendment` settles such a row where
it is applied. → [planning](planning.md#amending-a-running-plan)

**A route of its own rather than a field on `/api/state`**, for the reason the work graph and the
retrospective have theirs: it is read when a plan sheet is opened rather than on every poll, and the
write-ups it carries are the largest prose the store holds — a plan replanned three times would put
three of them into each snapshot. The diff is computed here rather than in the browser because it is a
_reading of the plan_, and a second derivation in the cockpit would be a second answer to a question
the server already answers. → [planning](planning.md#on-the-plan-sheet)

### `GET /api/plans/:id/picture`

`{ kind: 'html'|'text', before: string|null, after }`, the planner's sketch of what changes on screen. 404
when the plan has none. Its own route because a mock-up is up to 60,000 characters a side, read only where a card is
open; `Plan.card.picture` says whether to ask. It is written by an agent, so a page that draws it draws it
in a sandbox ([cockpit](cockpit.md#the-picture)). → [planning](planning.md#what-the-operator-is-shown)

### `POST /api/plans/:id/acceptance`

`{ slug, criterion, met }`. 404 when the plan or the part is unknown; **409 when the text names no
criterion the part declares** — a tick the sheet could never draw again would report a confirmation
nobody would see. Keyed on the criterion's **text**, which is what the store holds, so a re-worded
criterion loses its tick. Broadcasts `dirty` and **runs no cycle**: a reviewer's note about finished
work schedules nothing, and a pulse per checkbox is a pulse per checkbox. Returns `{ ok: true, part }`.
→ [planning](planning.md#acceptance-ticked)

### `POST /api/plans/:id/part-profile`

`{ slug, profile? }`. Overrides which model profile one part's work runs on — the planner's own sizing
of the part it cut, edited. 404 when the plan or the part is unknown; 400 when `profile` names one this
deployment does not configure. Absent or empty **clears** it, which is not a synonym for naming the
goal's current profile: a cleared part _inherits_, so re-pinning the goal later moves it too.

Unlike the acceptance route above it **runs a cycle**, because this changes what the next dispatch of a
pending part costs and an operator re-pricing one about to go out wants that to land before it does. A
part already dispatched keeps what its task row stored, since resolution happens once, at dispatch.
Returns `{ ok: true, part }`. → [configuration](issue-pickup.md#pinning-one-goal-to-a-profile)

### `POST /api/plans/:id/regroup`

`{ groups: [{ slug, atoms, title?, scope? }] }`. Moves atoms between the parts of a plan still
**awaiting approval**, as an amended plan document rather than a write into `plan_parts`: the whole
document is rebuilt from the stored plan, its atoms and its parts with only the grouping replaced, and
ingested by `ingestPlanDocument` like any other. 404 when the plan is unknown; 400 with the reason when
the plan is not `awaiting_approval`, declares no atoms, has work in flight on a part, names a new part
without a title and a scope, or produces a document the schema refuses — the atom-dependency cycle
among them, which is the refusal the surface draws before it ever gets here. Broadcasts `world:changed`
and runs a cycle. Returns `{ ok: true, detail, retired }`.
→ [planning](planning.md#regrouping), [cockpit](cockpit.md#regrouping-the-atoms)

### `POST /api/plans/:id/restart-part`

`{ slug }`. Takes one plan part with an **in-flight pull request** back to `ready`, so rule
`plan-part` works it again against the declaration the plan carries now — the operator's way out of an
amendment that rewrote a part somebody is already halfway through building. 404 when the plan or the
part is unknown.

Three writes, in this order, and skipping any one of them makes it a no-op or worse:

1. `ActionSink.closePr` — `observePartPr`'s first reading is "an open PR on the branch → `in_review`",
   so a row reset on its own is undone by the reconciler on the very next pulse. This is the only step
   that aborts the rest: it is the write on somebody else's system, and a part handed back to the
   fleet with its pull request still open is one the reconciler drags back into review having deleted
   its branch. On a failure nothing else has run, the part is exactly where it was, and the provider's
   own sentence comes back as the 400.
2. The branch, local then remote — `Worktrees.deleteBranch` (the lease _and_ the ref) and then
   `ActionSink.deleteBranch`. `WorktreeManager.ensure` is reuse-first, so a branch left standing hands
   the re-dispatched agent the commits the amendment just invalidated as its own starting point, and a
   remote copy still carrying them refuses its push as a non-fast-forward. Both are best effort, as
   [the reap](pull-requests.md#reaping-a-merged-branch)'s are: each failure is recorded and named in
   `detail` rather than failing the restart.
3. `Store.updatePlanPart` — `status: 'ready'`, `prNumber: null`, `branch: null` — **last**, so nothing
   is dispatched until every step that could hold it back has been attempted.

Then `world:changed` and a cycle, so the new run starts rather than waiting out a heartbeat. Returns
`{ ok: true, part, detail }`, where `detail` is what actually happened in the operator's terms.

Four refusals, all 400 and each naming its reason (`partRestartRefusal`, so the route and any surface
that explains itself read one function):

| Condition                         | Why                                                                                        |
| --------------------------------- | ------------------------------------------------------------------------------------------ |
| the part is `merged`/`concluded`  | restarting it asks the fleet to redo delivered work; amend the plan for a new part instead |
| the part has no `prNumber`        | there is nothing to close, and it is already scheduled against the current declaration     |
| a live agent on it                | the restart would delete the worktree an agent is sitting in                               |
| `connector.canClosePr()` is false | `closePr` would throw, and the reconciler would put the part straight back into review     |

**Nothing automatic reaches it.** Applying an amendment does not close a pull request: closing a
reviewable one on the strength of a diff in a scope field is outward-facing and effectively
irreversible, so it stays a person's act. → [planning](planning.md#restarting-a-part)

### `POST /api/issues/:number/validation/:checkId/{result,defer,waive,reset}`

Four routes, one write. `result` takes `{result: 'passed'|'failed', note}`, `defer` takes
`{reason, until?}`, `waive` takes `{reason}`, and `reset` takes no body and undoes any of them. The
note is **required and non-empty on all three that carry one**, `/decline`'s discipline: a reading an
operator acts on in a month must not be a state with no account of itself.

`:number` is the **goal**, not a plan: a check belongs to the goal, and the plan was only ever standing
in for it ([validation](validation.md)). `:checkId` is the check's author-chosen id, never its letter — the
letter is what a person types, the id is what the store is keyed on. **409** when the goal has no such
check _or an amendment has superseded it_: the commonest cause is not a typo but an amendment landing
between the sheet being drawn and the click.

Each writes the check's whole current reading, clearing whatever the last one left behind, and
broadcasts `world:changed`. **None of them runs a cycle** — nothing here schedules work, and a pulse
per checkbox is a pulse per checkbox. Returns `{ ok: true, check }`. → [validation](validation.md)

### `POST /api/issues/:number/validation/pass`

Body `{checkIds: string[]}`, non-empty: _Mark all passed_. Records an operator `passed` on each listed
check that is still owed by a person — actor `human`, not already `passed` or `waived`, and **not
`failed`** — and skips the rest rather than refusing the batch, since the page that sent the list may
be a pulse behind. The goal's `validate` row is settled and `world:changed` broadcast **once**, after
every write. Returns `{ ok: true, passed }`, the ids it recorded; **409** when it recorded none.
Like the per-check routes, it runs no cycle. → [validation](validation.md#marking-them-all-passed)

### `POST /api/issues/:number/validation/:checkId/handover`

Body `{to: 'fleet' | 'human'}`, and **the only writer of a check's `actor`**. Handing a check to the
fleet is an operator act by construction: no plan document, no amendment and no agent reaches this
route, which is what keeps "an agent may run this" a statement about the deployment rather than a
planner's guess about it. `fleetCandidate` is the planner's argument for pressing it; it is not this.

**409** on an unknown or superseded check, the four routes above's rule. **400** on handing over a
check that already reads `passed`, `failed`, `waived` or `deferred`, pointing at `reset`: rule
`validate-check` only ever runs an `unrun` check, so accepting would take and then never move — and
refusing also protects the reading, since an agent re-running a check behind the person who settled
it would overwrite their answer with its own. Taking a check **back** is always allowed; it stops
something from happening.

Broadcasts `world:changed` and **runs no cycle** — the rule picks the hand-over up on the next pulse
like any other world fact. Returns `{ ok: true, check }`. → [validation](validation.md#the-hand-over)

### `POST /api/plans/:id/replan`

404 when the plan is unknown. Flips the plan to `planning`, **withdraws any pending plan proposal**
(the amended plan is a new proposal, and the superseded card must not release a plan its
reader never saw), broadcasts, runs a cycle. **Tears nothing down** — see [planning](planning.md).
Returns `{ ok: true, plan }`.

The body is optional: `{ fresh?: boolean, why?: string }`. `fresh: true` asks for a **replan from
scratch** — the planner is given the cold `issue-plan` prompt and not the plan it replaces
([planning](planning.md#replanning-from-scratch)). It is refused with 409, naming why, where
`freshReplanRefusal` refuses: a replan already in flight, a settled plan, or a plan with a part already
started. `why` is what the planner is told changed; without it, that the plan predates recent changes.

It is also the **only** way out of a plan approved onto an issue whose flat `issue/<n>` branch was
already taken, whose parts block on the ref collision. There was a `POST /api/plans/:id/abandon`
beside it that retired the unstarted parts and worked the issue as one pull request; that was a
distinct act only while a plan with no parts was a different kind of plan, and it is gone with the
shape. → [planning](planning.md#when-the-collision-arrives-after-approval)

There were two routes here for discussing a plan, `POST /api/plans/:id/discuss` and `/discuss/end`.
**Both are gone, and nothing replaced them.** Discuss is a `claude://code/new` deep link into the
operator's own Claude Code, which reads the plan and amends it over the desktop MCP channel — so the
click writes nothing at all, and there is no state to restore afterwards. →
[planning](planning.md#discussing-a-plan), [tool-channel](tool-channel.md#the-desktop-channel)

### `POST /api/escalations/:id/answer`

Body `{response}` **or** `{answers}`, exactly one — a request carrying both is a 400, because which
text the agent would receive is ambiguous. `response` is the free-text answer to a single question.
`answers` is one entry per question of a questionnaire (`context.questions`, raised through
`escalate`), positional, `null` for the ones left blank; the server folds them into the single reply
the agent reads via `formatAnswers` in `src/escalation/questionnaire.ts`. **The fold is the server's,
not the cockpit's**: the wording an agent is answered in is a domain rule, and a second client must
not be able to phrase it its own way. An unanswered question is sent as an explicit non-answer rather
than omitted — an agent that asked three things and heard about two would sit waiting on the third.
The arm is a 400 when the item carries no questionnaire, when the array's length disagrees with it
(a client that disagrees about what was asked would put answers under the wrong questions), and when
every entry is blank.

400 when the response is missing, the escalation is unknown, or it is not `open`.
**409 when the item carries a pending proposal** (a merge, a drafted reply, or a plan's
decomposition): free text cannot be branched on, so answering here would settle the inbox item while
leaving the proposal pending. The error names the accept/reject routes that do settle it.
Returns `{ ok: true, escalation, routing }`, where `routing` is `typed_into_agent` (the escalation is
tied to a live agent, and the answer went straight into its session) or `queued_for_dispatch` (the
answer is recorded and the next cycle acts on it). **Also 409 when the item is a permission request**
(`context.permission`, issue #130) — the agent is blocked in a tool call, not at a prompt, so the
error names the permission route below. **Also 409 when the agent that asked it is awaiting a crash
recovery decision** — it is dead, so there is nothing to type into, and answering would settle a
question a `restore` is about to hand back to the same agent. The error names the recovery route.

### `POST /api/escalations/:id/dismiss`

Body `{note?}`. Clears an item without answering it, for when the thing was dealt with outside the
harness. The gap it closes: parking is only a _request_ — the `escalate` tool returns at once — so an
alert can outlive the situation that raised it, and before this the only way to empty it was to type a
message nobody wanted sent, least of all the agent that has to interpret it.

Offered on **every** item, which means the two kinds carrying a verdict cannot simply have their row
dropped: a permission request has an agent stopped inside a tool call, and a proposal has a rule held
off a PR. Each is routed to its own "no" instead, so dismissing means the same thing everywhere —
nothing goes out, nobody is left blocked. The arms, in order, mirroring the 409s on `/answer`:

| item                       | effect                                                | `dismissedAs`       |
| -------------------------- | ----------------------------------------------------- | ------------------- |
| carries a pending proposal | rejects it (`ProposalDesk.reject`, the note recorded) | `proposal_rejected` |
| a live permission request  | denies it, unblocking the agent                       | `permission_denied` |
| anything else              | marks it `dismissed`                                  | `cleared`           |

A cleared item records the reason in its own `context.dismissal` (no schema change) and in the
decision log under cycle id `human:<escalation id>`. **Nothing is typed into the agent** — that is the
point — but the agent's park latch _is_ released, which is load-bearing rather than tidy: while it is
held `AgentParks.handleWaiting` early-returns, so an agent whose alert was dismissed would otherwise
be unable to raise another one. 400 when the item is unknown or not `open`.

### `POST /api/escalations/:id/permission`

Body `{allow: boolean, note?}`. Allow or deny a permission request an agent is blocked on (issue #130).
Resolves the blocked `--permission-prompt-tool` call with the operator's verdict and settles the inbox
item; the same live agent then continues (allow) or reads the denial (deny). 400 when `allow` is not a
boolean; **409 when no pending permission request is attached** (already decided, or the agent died
first). Returns `{ ok: true, allowed }`.

### `POST /api/proposals/:id/accept`

Body `{note?, acknowledged?: string[], answers?: {id, answer}[]}`. Authorizes the proposed act and performs it inline, through
the same `ActionSink` auto-send would have used. `409` when the proposal is unknown or already decided;
returns `{ok, proposal, outcome, detail}` otherwise, where `ok` is false for an act that was authorized
and then failed.

`acknowledged` is the caveat ids the operator ticked on a **plan** approval. A plan that raises caveats
([planning](planning.md#what-the-plan-raises-is-acknowledged-not-merely-rendered)) is refused with **400**
and `{error, unacknowledged}` — the caveats still unticked — while any of them is unnamed. `ProposalDesk`
asks **before** the compare-and-set, so a refusal decides nothing: the proposal is still `pending`, its
inbox item still open, and the same click works once the boxes are ticked. Absent means none were
ticked, which is the right reading of an older client — it releases a plan that raises nothing and
refuses one that does, rather than waving through the case the gate exists for. Every other proposal
kind ignores the field.

`answers` is what the operator wrote **beside** a tick — the option they picked between two the plan
offered, or the question they still have
([planning](planning.md#a-tick-can-carry-words)). Each entry names a caveat id and the words; an entry
naming a caveat this proposal never raised, or one whose words are blank, is dropped. It is recorded
against the plan and changes nothing else about the accept: the verdict is still an approval, and the
plan is still released. Answering is never a substitute for ticking — a plan with an answer on every
caveat and a box unticked is refused exactly as before.

A `choice` or `gap` caveat is the exception: its answer must be one of its `options`' labels, and that is what
clears it. Until then it is in `unacknowledged`. An answer the plan is not built on **sends the plan back**: the
proposal returned is `rejected`, its note the picks, and nothing is released
([planning](planning.md#picking-against-the-planner)). A `note` caveat needs neither.

### `POST /api/proposals/:id/back-out`

Body `{verdict: 'close'|'hold', note?}` — the two ways out of a **plan** verdict that are not verdicts
on the plan ([planning](planning.md#backing-out-of-a-plan)). `close` comments on the ticket with the
note, closes it where the provider can, drops the watch tag, concludes the goal `done` and abandons
the plan; `hold` drops the watch tag **and refuses the plan** (`refusePlan`, Reject's own
settlement), so nothing is scheduled while it is un-watched and watching the ticket again gets a
freshly written plan rather than this one put back up.

**`note` is required for `close`** and optional for `hold` — the one place on this surface where a
note is a 400 rather than a nicety. It is posted on somebody else's tracker as the reason the item
closed and it outlives this harness, so a close with an empty box would shut a ticket for a reason
nobody can read. **409** when the proposal is unknown, already decided, or not a `plan`: a merge and a
drafted reply are acts on a pull request with no ticket to close, and the kind is checked _before_ the
transition so a wrongly-aimed call leaves the proposal decidable. Broadcasts `world:changed` — the
watch tag has moved, which is what the pickup gate reads. Returns `{ ok: true, proposal, outcome, detail }`,
where `detail` names each write that landed and each that did not.

### `POST /api/recovery/:taskId`

Body `{verdict}`, one of `restore` / `requeue` / `remove` — what happens to work the previous run
left orphaned. **Keyed on the task, not the agent**: a restart can orphan a task before its agent was
ever spawned, so the task is the only identity every candidate has (see [runtime](runtime.md#crash-recovery)). **While any of these is outstanding the
harness runs no cycles at all**, so this route is the only thing that can un-hold a booted-after-a-crash
harness; it therefore applies the verdict inline rather than emitting an action for a pulse that cannot
run to pick it up.

400 on an unknown verdict. **409 when the task is not awaiting a decision** (already decided, or never
a candidate), and **409 when the verdict cannot be applied** — a `restore` for work with no agent at all,
or for an agent with no session id, no worktree, or on a runtime that cannot resume. A refusal is not a decision: the item stays
pending, so `requeue` and `remove` are still available. Returns
`{ ok: true, verdict, agentId, taskId, detail, job?, remaining }`, where `job` is the job a
`requeue` filed; the route starts a cycle when `remaining` reaches 0.

### `POST /api/agents/:id/respond`

Body `{text}`. 400 when text is missing, 409 when the agent is not live. Types the text into the
session and flips it back to `running`.

### `POST /api/agents/:id/kill`

409 when the agent is not live. Marks the agent `killed` and its task `interrupted`; the agent is not
resumed on the next boot and its worktree is kept.

### `POST /api/agents/:id/complete`

409 when the agent is not live. The other verdict on a live run: the operator says the work is
**done** rather than abandoned. Takes no body. The session is killed the way `kill` kills one — the
process subtree first ([runtime](runtime.md#reaping-the-process-subtree)) — but the agent and its
task settle `done`, so the branch, the commits and whatever the run produced are the outcome of a
finished piece of work rather than of an interrupted one. A decision row is written under
`human:<agent id>` naming the operator, which is what separates it in the audit from the same ending
reached by a stall park expiring (`stall:<agent id>`, [runtime](runtime.md#when-nobody-answers-the-stop)).

### `POST /api/agents/:id/profile`

Body `{profile}` — lift a run that is **already going** onto another `agentModels` profile, usually a
deeper one, because the job turned out to be harder than the profile its rule priced it at
([runtime](runtime.md#lifting-a-live-run-to-another-profile)). 400 when the name is not one this
deployment configures, and the error lists the ones that are, the way
[`POST /api/upnext/profile`](#post-apiupnextprofile) does — the two are the same choice made at
different moments, one before the work is dispatched and one after. 404 when there is no such agent.
409 when it is no longer live, or is already on the profile named.

The profile is resolved against the **task's own rule**, so `permissionMode` and `autoApprove` come
from the new profile exactly as they would have at dispatch. On success the named agent is gone and a
new one is running in its place: `{ok: true, profile, agentId, taskId}` carries the successor's ids,
because the id the operator pressed on no longer names anything live. Broadcasts `dirty`.

### `POST /api/agents/:id/interrupt`

409 when the agent is not live. Sends raw `\x03`. Mutates no status.

### `POST /api/agents/:id/extend-stall`

"No, wait" — adds `agentStallExtendMs` to the countdown on an agent parked because it stopped without
saying why ([runtime](runtime.md#when-nobody-answers-the-stop)), before the harness records it
`done` itself. Takes no body and records nothing: pressing it says only "I am looking at this", not
what the operator has decided. Returns `{ok: true, expiresAt}` and broadcasts `dirty`.

409 when that agent has no countdown running — it was answered, dismissed, killed, or has already
ended. The refusal is deliberate rather than an idempotent success: an operator told they had bought
time on a run that is already over is worse off than one told they cannot.

### `POST /api/agents/:id/resume`

The one way out of a usage-limit park (issue #318, [runtime](runtime.md#the-limit-park)). Takes no
body: there is no question and nothing to type, and the session is usually gone, since `claude` exits
with the exhausted account. Re-opens **that** conversation in **that** worktree and tells the agent to
carry on, then broadcasts `dirty` — the row, the fleet's live count and the park chip all ride the
snapshot rather than a frame of their own.

Not `respond`, and the 409 says which of the two ways it was reached: an agent parked on a question of
its own is _answered_, and one whose park a restart has already handed to the recovery desk is decided
there instead. The refusal is the manager's own sentence rather than a flat "not live", because those
are different situations with different next steps.

`POST /api/agents/:id/kill` stays available on a park — it is the only other verdict — and settles it
the way it settles any other agent.

### `POST /api/issues/:number/validate-locally`

`{swap?, refresh?}` — bring this goal's code up in the machine's dev environment and put one agent on
driving it. Answers `{ok, validation}`.

**Two consents, and both can only be given before the runner is called.** A different goal's run live
and no `swap` is a **409** naming what is running, its ref and its status, because by the time
`start` is reached that environment is already coming down. `refresh` moves the checkout to the tip
first — a `reset --hard` under a running server, so never automatic. A second press on a goal already
being validated is a **409** carrying the row, and nothing configured to start is a **400** naming
`localRun.instruction`.

The row is recorded against the run that is **now** up rather than the one that was, because a
refresh rewrites the commit and the pin has to be what is actually checked out.

**It runs a cycle**, unlike every route in the local-run group below: the rule dispatches into the
_beginning_ of the bring-up, and waiting for the next heartbeat would spend those minutes on nothing.
→ [validation](validation.md#the-press)

### `POST /api/issues/:number/validate-locally/cancel`

Settles an open validation `abandoned`; **404** when there is none. Required rather than a
convenience: an operator who kills the validator from its drawer otherwise leaves a row nobody will
ever report against, and the control on the goal stays absent for good.

### `GET /local-validations/:id/files/:name`

One screenshot a validating agent saved. Outside `/api` and capability-authorized for
`/attachments/:id`'s reason word for word — it is loaded as an `<img src>` beside the finding it
belongs to, and a subresource fetch carries no `Authorization` header.

The **directory** comes from the stored row and the **name** from the request, which is the one thing
here the two routes above do not do: so the name is refused as a path before it is joined, and the
join is re-confined to the row's own directory afterwards. Either check alone would do; both are what
keeps that true if the schema ever widens.

### `GET /validation-captures/:originRef/:checkId` and `GET /validation-captures/run/:runId/:rowId`

The screen a `screenshot` step handed back, on each of the two rows that can hold one: the goal's own
validation check, and the remote validation sheet's row. Outside `/api` and capability-authorized for
`/attachments/:id`'s reason — both are loaded as an `<img src>`, and a subresource fetch carries no
`Authorization` header.

**Neither takes a file name.** The name is read off the row the key names, and so is the goal whose
validation directory it is resolved against: that directory also holds the goal's resources, and a
route that took a name would serve any of them. The join is re-confined to the goal's directory
afterwards, `/local-validations/:id/files/:name`'s belt and braces.

They are **two keys rather than one** because a run writes onto the check row only where the reading
there is `unrun` or was one it took itself. A run that declines keeps its reading — and its screen — on
the sheet, and borrowing the check's key made exactly those captures unreachable. Neither route reads
or writes a check row's result.
→ [remote-validation](remote-validation.md#where-a-sheet-kept-capture-is-looked-at)

### `POST /api/local-run`

`{issue, ref?}` — start the machine's one dev environment on that goal's code, stopping whatever was
running. **Start is also swap**: one environment, so there is no separate route and no second name for
one transition. Refuses with a 400 and the reason when nothing is configured to start or the checkout
will not prepare.

`ref` runs another part of the goal rather than its default branch. The schema checks its shape
only; that it is one of **that goal's own** part branches is a question about the plan, so the runner
asks it and refuses with the goal named. Both halves are load-bearing — a schema that accepted any
string and a runner that trusted it would make this route a way to check out anything in the
repository. → [local-runs](local-runs.md#routes)

### `POST /api/local-run/stop`

No body and no id. There is one run, and "stop whatever is running" is the whole request — an id would
let a stale panel stop a run that had already been swapped out from under it, and would mean the same
thing whenever it was right.

**Answers before the stop has finished.** Taking a dev environment down is a session's turn — the
project's own stop command, because a dev environment is not a process tree and no signal reaches a
container — so the handler starts the teardown, the run goes to the live status `stopping`, and the
runner's own `changed` events carry the rest. Awaiting the turn here would hold a request open for up
to two minutes. → [local-runs](local-runs.md#stopping-is-a-turn-not-a-signal)

### `POST /api/local-run/message`

`{text}` — type into the session holding the environment: run the migrations, restart a service. No id,
for `stop`'s reason. Refuses with a 400 and the runner's own reason while nothing is running, while it
is starting or stopping, while another turn is in flight, or when nothing holds the session after a
restart. The reply is immediate; what the session does with it arrives through its output, exactly as an
agent's reply does through the drawer. → [local-runs](local-runs.md#talking-to-the-environment)

### `POST /api/local-run/refresh`

No body: move the run's checkout to the tip of its own ref and tell the session what moved. **Awaited**,
unlike `stop` — a refresh returns once the checkout has moved and the message is sent, which is seconds
of git and not a model turn. Refuses with a 400 when the checkout is already at the tip (found out
before anything is touched), when the run is not `running` with no turn in flight, or when the tree
would not move. → [local-runs](local-runs.md#refreshing-the-code-under-a-running-environment)

### `GET /api/local-run/output`

The session's last lines. Fetched rather than shipped on the snapshot: the tail is up to two hundred
lines and the snapshot goes out on every heartbeat and every `dirty`, so putting it there would pay for
a log nobody has open — the argument that keeps the work graph and the prompt book off it too.

### `GET /api/tenant-commands/:environment/output`

The tail of the environment's current or last tenant command, `{lines, lastOutputAt}` — read from the
log the harness tees it into, so it survives a restart. Fetched for the same reason as the local run's.
→ [remote-validation](remote-validation.md#where-an-operator-sees-it)

### Static SPA

When `web/dist` exists it is served statically, with a not-found handler that returns `index.html` for
anything that is not `/api` or `/ws` — so client-side routing works.

## Byte ranges

The routes that serve a validation's files — `/local-validations/:id/files/:name` and the three
`/validation-captures/…` routes — stream the file and answer one `Range: bytes=…` request with a
`206` and its `content-range`, which is what lets a `<video>` seek before it has loaded. Every answer
carries `accept-ranges: bytes`. `parseByteRange` (`src/server/byteRange.ts`) reads the header: several
ranges, another unit or anything malformed serve the whole file with a `200`, which a server may always
do, and a range starting past the end is a `416`.

## The wire contract

Every shape these routes ship is declared once, in a module under **`src/wire/`** — one per area of
the cockpit, `CockpitState` in `state.ts` — and re-exported by the **`src/wire.ts`** barrel, which is
what both ends name: `buildStateSnapshot` returns `CockpitState`, the fetched-on-open routes
`satisfies` their payload types, and `web/src/types.ts` re-exports the lot under the cockpit's own
names (`AppState` is `CockpitState`). So a key renamed, dropped or re-nested in the builder is a
compile error at the site that caused it. The domain types a wire type is or extends are laid out the
same way: modules under `src/types/`, re-exported by the `src/types.ts` barrel.

The barrels re-export their own modules with `export type *`, so splitting a module or moving a type
between two never touches an import site — and never moves the boundary, because a type-only star
export can carry no value. What `src/wire.ts` passes on from _elsewhere_ in the server stays a named
list in the barrel itself: a deliberate, reviewable selection of domain names, and the one place a
value may cross (below).

Four properties hold it together:

- **Type-only, so the runtime constraint is untouched.** "The web bundle imports no server code" is
  about what gets bundled; `import type` is erased first. `test/wireContract.test.ts` asserts it
  structurally rather than trusting it: the shared modules — both barrels and every module under
  `src/types/` and `src/wire/` — must declare no runtime, import nothing by value and re-export
  nothing by value, and `src/wire.ts` must be the **only** server module anything under `web/src/`
  names.
  A **re-export** of a value is invisible to those checks — they read declarations and `import`
  lines — so `test/wireRuntime.test.ts` pins the modules `src/wire.ts` may pass a value through from
  (and refuses a value `export *` there outright, which would carry a whole module past the list),
  and walks each one's transitive relative imports refusing a node builtin or a package value import.
  The list is the ask queue's three pure modules under `src/asks/` — `buildAskQueue`, which the
  cockpit test fixtures derive their queue with, and the line-wording helpers the cockpit shares with the
  rows it draws ([cockpit](cockpit.md#one-list-for-the-cockpit-and-for-claude-code)) — among the
  others the test names, `isProposed` (`src/validation/watchProposed.ts`), so the Signals card reads a
  proposed watch check exactly as the window pass does
  ([post-merge](post-merge.md#the-operator-accepts-the-set)), and `prOnYouReasons` and `sameItem`
  (`src/listen/`), so the Needs you page and the listener read one table of why a pull request is on
  the operator ([needs-you](needs-you.md#pull-requests)), and `pushCovers` (`src/dispatcher/push.ts`),
  so a pushed part's line names the same work the dispatcher starts
  ([dispatch](dispatch.md#pushing-one-item-through)).
- **Domain types are reused, never re-declared.** A wire type either _is_ the server's type or
  `extends` it. A widened copy loses the check exactly where the cockpit compares against a literal;
  a re-declared one silently narrows when a member is added server-side.
- **Every key is required unless the value is genuinely conditional.** The SPA is built from this tree,
  so there is one version of the wire and a missing key is a bug rather than deployment skew to
  tolerate. A key that may be _absent_ is optional; a key always sent but possibly empty is `| null`.
- **The open list and the closed list are different types.** `OpenPullRequest` requires `health`,
  `attention` and `ciVerdict`; `PullRequest` leaves them optional, because the recently-closed list
  carries none of them — nothing acts on a dead PR, so nothing folds a verdict for one.

## The state snapshot

`buildStateSnapshot(system)` assembles everything the cockpit needs in one response. Several values are
read **once** and shared, so two parts of the UI cannot disagree.

| Key                             | Contents                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `config`                        | `heartbeatIntervalMs`, `maxConcurrentAgents`, `watchLabel`, `containerTypes`, `canFileTickets`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `control`                       | The **live** cap and pause state. The cockpit reads these, not the frozen `config` block.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `worldObservedAt`               | When `world` was observed — the baseline's `takenAt`. **Null** before the first cycle, when `world` is empty.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `world`                         | The snapshot, with `health`, `attention` and `ciVerdict` per open PR and `pickup`, `conclusion`, `shortfall`, `appraisal`, `investigation`, `completion` and `spend` per issue.                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `archivedPullRequests`          | Every pull request the world has reported closed, as it was last read — `world.closedPullRequests` is `closedPrWindowMs` wide, and these are the same rows kept past it in `pr_archive` ([store](store.md#the-closed-pull-request-archive)). No verdicts are folded, for the reason the world's closed list carries none: nothing acts on a dead pull request. Beside `world` rather than in it, so every reader entitled to take `closedPullRequests` for _recently_ still can.                                                                                                                     |
| `retainedRuns`                  | Runs whose issue the world has forgotten (#203, #234), rebuilt from their stored snapshots by the same `retainedRunIssues` the dispatcher unions into its issue list, through the same per-issue enrichment a live one takes — plus `stale`, the one field a live issue never carries: `lastSeenAt` (the last pulse the run row was refreshed by a live issue) and `tracker` (the ticket mirror's reading of the item's state, native state and last change, or null with no mirror row). The tracker's fields on the stub are the harness's copy from `lastSeenAt`; every other reading is current. |
| `plans`, `planParts`            | The plan graph — the same rows the per-issue chip reads, with `statusCommentRef` as a canonical ref and each plan's `freshReplanRefusal` ([planning](planning.md#replanning-from-scratch)).                                                                                                                                                                                                                                                                                                                                                                                                          |
| `uncardedAmendments`            | Pending amendments to running plans with no card past their grace, the `amendment` ask ([needs-you](needs-you.md#an-amendment-nobody-was-asked-about)).                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `tasks`                         | The tasks the shipped `agents` were dispatched on, **without prompts** — `TaskSummary`, not `Task`, and not the all-time list. See _Bulk text_ and _Bulk collections_ below.                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `jobs`                          | Operator jobs, newest first.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `schedules`                     | Recurring briefs, oldest first — **every** one, paused included, since this is the only surface anywhere that says a paused one exists. What a firing produces is an ordinary entry in `jobs`.                                                                                                                                                                                                                                                                                                                                                                                                       |
| `agents`                        | Every **live** agent and the last `ENDED_AGENT_TAIL` to have ended, newest first, including usage and the progress note. A goal's older runs are `GET /api/issues/:number/agents`. See _Bulk collections_ below.                                                                                                                                                                                                                                                                                                                                                                                     |
| `endedAgents`                   | How many agents have ended in all, tail or no tail — what the fleet card's "N shifts ended" counts, so the heading cannot settle at the cap and stay there.                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `flags`                         | Every artifact chip, grouped by the cockpit onto agents.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `attachments`, `attachmentUrls` | Images an operator attached to a brief (#249), every ref in one list, plus the capability-carrying URL to load each one's bytes. The cockpit filters by `targetRef`: `job:<id>` while queued, `issue:<n>` once filed.                                                                                                                                                                                                                                                                                                                                                                                |
| `overlaps`                      | Paths two concurrently-live code agents wrote — read server-side over the newest `OVERLAP_AGENT_WINDOW` agents, never over the whole of `agent_files`. See [artifacts](artifacts.md#file-overlap-detection).                                                                                                                                                                                                                                                                                                                                                                                         |
| `humanTasks`                    | Work only a person can do — open ones and a settled tail, newest first. Its own list rather than part of `escalations`: nobody is parked on one.                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `escalations`                   | The escalations still waiting on a person — **open only**. See _Bulk text_ below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `recovery`                      | Work the previous run orphaned (a dead agent, or a task no agent ever started), each awaiting restore / requeue / remove. Non-empty ⇒ **the harness is running no cycles**.                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `fleetStall`                    | Null, or the standing stall: `{since, cycles, candidates, refusal}` — the harness has had a candidate above the cut-line and room under the cap and started nothing for `fleetStallCycles` cycles running. → [pulse](pulse.md#when-the-fleet-stops-dispatching)                                                                                                                                                                                                                                                                                                                                      |
| `decisions`                     | The last 100 decisions, each with `subjectRef` — the one external thing the act is about (`issue:13`, `pr:42`), or null.                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `upcoming`                      | The last cycle's ranked queue with the headroom cut. Null until a cycle has run.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `errors`                        | The last 100 recorded failures.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `refUrls`                       | The `ref → URL` map.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `asks`                          | Every ask on the deployment, in the rail's order, each with its `focusRank` in the one-at-a-time order and the `subject` record it is about — derived on the server by `buildAskQueue` so the cockpit and Claude Code read one queue ([cockpit](cockpit.md#one-list-for-the-cockpit-and-for-claude-code)).                                                                                                                                                                                                                                                                                           |
| `dispatchRules`                 | `DISPATCH_RULES` as data, so a decision row can expand into the rule that fired.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `usage`                         | `{windows: {fiveHourCostUsd, sevenDayCostUsd}, rateLimits, unattributedCostUsd}`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

### Sections

**The snapshot is a partition of eleven named sections, and `/api/state` will build any subset of
them.** `STATE_SECTIONS` in `src/server/stateSnapshot.ts` is the list; `StateSection` is the type, and
it lives in `src/wire/state.ts` while the list does not — the cockpit type-imports the wire, so a runtime
value there would become server code in the SPA bundle
([the wire contract](#the-wire-contract)).

| Section      | Holds, among others (the section builders in `src/server/stateSnapshot.ts` are the list)                                                                                                   |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `harness`    | `config`, `build`, `fleetStall`, `recovery`, `pulse`, `pets`, `town`, `localRun`, `localQueue`, `localRunTargets`, `tenantCommands`, `planning`, `dispatchRules`                           |
| `control`    | `control`                                                                                                                                                                                  |
| `goals`      | `worldObservedAt`, `world`, `archivedPullRequests`, `retainedRuns`, `stacks`, `environmentReach`, `environmentArrivals`, `stackLandings`, the watch windows and outcomes, `remoteSheets`   |
| `plans`      | `plans`, `planParts`, `uncardedAmendments`, `planAtoms`, `validationChecks`, `validationPlans`, `validationResources`, `goalWatches`, `stateQueries`                                       |
| `fleet`      | `tasks`, `agents`, `agentProgress`, `endedAgents`, `readying`, `parkedOnLimit`, `stallParks`, `flags`, `artifactUrls`, `attachments`, `attachmentUrls`, `overlaps`, `usage`, `runOutcomes` |
| `queue`      | `jobs`, `schedules`, `upcoming`                                                                                                                                                            |
| `inbox`      | `escalations`, `proposals`, `humanTasks`, `bugFilings`                                                                                                                                     |
| `activity`   | `decisions`, `errors`                                                                                                                                                                      |
| `asks`       | `asks`, `handledOpen`                                                                                                                                                                      |
| `listener`   | `listener`                                                                                                                                                                                 |
| `supervisor` | `supervisor` ([feed](feed.md))                                                                                                                                                             |

`refUrls` is in **all** of them and rides every response, whatever was asked for. Every other section
names things the cockpit draws as links, and this is the map it resolves them in — a patch carrying
new rows and no way to reach them would be the dead end `<Ref/>` exists to prevent
([cockpit](cockpit.md#links)), arriving one section at a time. The cockpit **merges** it rather than
replacing it: a ref's URL is stable, so an entry can only go stale by being absent, and a ref learned
in one patch has to survive the next.

**The lines are drawn by what invalidates a section, never by what draws it.** A section earns its
place when some frequent signal touches it and leaves the rest alone. `fleet` and `goals` are the pair
that matters: an agent's usage report, its progress note and every file it writes are all `fleet`, and
none of them can change a goal's pickup verdict.

#### The asks section

**`asks` is read off every other section, so it is built from whatever the reply already built.**
`askInputs` (`src/server/stateAsks.ts`) takes each input from the section the reply built for it, and
reads what it was not given off the same `once()` readings that section would have used — so
`?sections=asks` alone answers exactly the queue the whole snapshot carries, and a patch never ships
a queue derived from a different reading than the rows beside it.

**Which signals carry it is the hub's to say, once.** Every section feeds the queue, but `fleet` is the
one the frequent signals touch — a progress note, a file written, a usage report — and none of those
can move an ask; ride them and the queue's inputs, the pickup and PR-attention passes among them, are
rebuilt for every file an agent writes, which is the cost the sections exist to avoid. So
`Hub.broadcast` appends `asks` to any `dirty` naming `goals`, `plans`, `queue` or `inbox`, the two
fleet signals that do move an ask — an agent parking on a limit (`waiting`) and resuming — name it
themselves, and a bare `dirty` already means everything. A route that broadcasts a section-scoped
`dirty` therefore needs no knowledge of the queue to keep it fresh. `/api/setup` broadcasts `asks`
alone when its checks change: it keeps its last reading on the route context for the state route,
because a reading's probes spawn processes and cannot be taken per snapshot.

#### The listener section

**`listener` is the listen loop's state alone** ([needs-you](needs-you.md#the-wait)). Its signal — an
`ask_wait` opening or returning, a send — moves nothing else, so it is a section of its own and the hub
broadcasts `dirty` for `listener` and nothing more; folded into `asks` it would rebuild the queue each
time a chat waited. The other way round holds: a broadcast that names `asks` names `listener` too, because the
listener prunes against the queue. It reads the queue only to prune a sent ask, and then the reply's own `asks` where it built
them, so `?sections=listener` alone builds the queue only when an ask is in `sent`.

#### What it is for

Not payload — the rebuild. The cockpit refetches on every `dirty`, one pulse is four of them, and
`agents.on('files')` fires once **per file an agent writes**. Rebuilding all 48 keys for one of those
meant running `issuePickupStatus` over every goal on the board and `prAttentionStatus` over every open
pull request: on a seeded 150-goal profile, ~75 ms of a ~125 ms build, per signal, per open cockpit.

Measured on that profile, one refetch:

| Asked for  | Build  | Wire    |
| ---------- | ------ | ------- |
| everything | 130 ms | 1345 kB |
| `fleet`    | 63 ms  | 1174 kB |
| `goals`    | 57 ms  | 108 kB  |
| `activity` | 34 ms  | ~0 kB   |
| `control`  | —      | —       |

`control` costs nothing at all because it is never fetched: see [_The WebSocket_](#server-events).

There is a **~30 ms floor** under every sectioned response — the shared reads and `refUrls`, which is
built from most of them. It is why sections stop at about ten rather than one per key: below that size a
section costs about what its neighbours cost, and the partition is only harder to keep true.

`tasks` and `agents` are bounded ([_Bulk collections_](#bulk-collections)), so the snapshot does not
grow with the age of the deployment.

#### How a patch reaches the cockpit

`buildStateSections(system, want, opts)` assembles one section literal per requested name. It first
takes the shared readings — `snapshotReads`, a chain of read phases (base, plans, verdicts, contexts,
issues, PRs), each handed what the phases before it produced — and then calls one top-level builder
per requested section (`harnessSection`, `goalsSection`, …) over that one set of readings. What it
reads eagerly is only what every call owes whatever `want` says — the world baseline and the rows
`refUrls` is keyed from. **Everything else is a `once()` thunk, called at its use site**, so a store
read happens only when a requested section actually needs it, while the snapshot's "read once and
share, so two parts of the UI cannot disagree" discipline still holds for a value two sections want:
the enriched open-PR list, the plan parts and their per-plan index, the pickup and PR-attention
contexts, the fleet history, the spend roll-up, the overlap detection, the validation checks, the
goal verdict rows and the remote sheets are all taken that way. A value added to the prologue belongs
behind `once()` too — read eagerly it is paid for by `?sections=control`, which ships nothing else at
all.

The browser holds **one complete `AppState`** and merges each patch over it, so `buildViewModel` and
every surface under it go on receiving a whole object and never learn that anything arrived in parts.
The coalescing refresh in `useCockpit` accumulates the **union** of what the signals in a burst named,
and widens to "everything" the moment one of them cannot say — collapsing a burst can only ever ask
for more, never for less than something in it reported had moved.

`test/stateSections.test.ts` holds the partition against a built snapshot rather than against a
hand-written key list: a key added to the wire and to no section would otherwise never be shipped, on
every snapshot, with nothing red.

### Bulk text

**A collection on this snapshot carries no text nobody draws.** The snapshot is refetched on every
`dirty`, `world:changed`, `world:events` and `cycle:end` — several times a pulse,
per open cockpit — so a bulk column that rides on one of them is not a size cost but a **rate** one,
and it is silent: the payload still validates and the cockpit still renders. The symptom is that every
action takes seconds.

So:

- **`tasks` ships no rendered prompt.** It is `TaskSummary[]`, and `Store.listTasks` reads named
  columns ([store](store.md#tasks)); nothing in `web/src` reads `task.prompt`.
- **`escalations` ships the open ones only**, `Store.listOpenEscalations`, a `WHERE` rather than a
  filter over the all-time read: every surface that reads them filters to `status === 'open'` first.
- **No agent's files ride the snapshot.** The drawer fetches its own agent's through
  `GET /api/agents/:id/files`; the only server-side reader of every agent's is the overlap detector,
  which reads a window ([artifacts](artifacts.md#file-overlap-detection)).

The remaining collections hold none: `agents` carries usage counters and a one-line progress note (its
transcript is already a route), `decisions` and `errors` are capped at 100, and `humanTasks` and `plans`
carry short prose that is drawn in full.

**The pattern for text a surface does need is a route of its own, fetched on open** —
`GET /api/agents/:id/transcript` and `GET /api/agents/:id/files`, and `/api/work`,
`/api/retrospectives/:ref` and `/api/scratchpads/:ref` too. No route ships a task's prompt,
because no surface asks for one; a surface that wanted one would gain a per-row route beside the
transcript's, never a widening of `tasks` back to `Task`.

`test/snapshotShape.test.ts` pins both: that a shipped task has no `prompt` key and that no prompt text
reaches the payload by any route, and that a settled escalation stays on the server.

### Bulk collections

**No collection on this snapshot is an all-time read.** `agents` and `tasks` read two tables nothing
deletes from; every other feed here has a cap — `decisions` and `errors` at 100, the overlap detector
at `OVERLAP_AGENT_WINDOW` — and unbounded, these two would make what an operator pays per action grow
for the life of the deployment with nothing red: the payload validates, the cockpit draws, and a
harness up for months feels slower than one installed yesterday.

The bound is `ENDED_AGENT_TAIL` (200) in `src/server/fleetHistory.ts`, and it has three parts:

- **Every live agent is shipped, whatever the cap.** The bound is on _history_, and an agent that is
  out is not history. Dropping a running row would make the console's fleet card a sample of what the
  fleet is doing, which is the one thing it must never be.
- **The tail is ordered by when each agent _ended_**, not by when it started. A long run that finished
  this morning is more recent history than a short one dispatched after it and finished last week, and
  a started-at cut drops exactly the rows an operator is looking for.
- **`tasks` is narrowed to the agents shipped**, rather than capped on its own. Every cockpit read of a
  task starts from an agent — `taskFor(agent)`, `agentOnBranch`, `agentOnGoal`, the needs-you rows — so
  a task row with no agent to reach it from is a row nothing can draw.

**The count travels even when the rows do not.** `endedAgents` is how many have ended in all, because
the fleet card's heading is "N shifts ended" and a number read off the shipped list would settle at 200
and stay there for the life of a deployment that had run twenty thousand — a wrong number that looks
exactly like a right one. The disclosure says so in words as well, and names where the rest are.

**Where the rest are is `GET /api/issues/:number/agents`**, fetched when a goal page opens — the
`/api/agents/:id/files` pattern applied to the one surface that draws a goal's whole run history. The
route matches the goal's own subtree in SQL (`issue:12`, `issue:12:part:signer` — the predicate every
gate in the dispatcher keys on) and takes the goal's **pull requests from the caller**, because which
pull requests are a goal's is the three-way match the cockpit already makes to draw the page; a second
copy of it server-side would be free to disagree with the pull requests drawn beside the agents it
selected. The page **merges** the answer with the snapshot's own agents rather than replacing them: the
fetch is blind to anything dispatched since it landed, and the snapshot is blind to anything older than
the tail, so only the union is the goal's list. A failed fetch is drawn as a shorter list, not an
error — the snapshot's own rows are still there.

`test/fleetBounds.test.ts` pins the pair: that a live agent survives a cap of zero, that the tail is
the newest-ended, that a task nothing can reach is off the wire, that `endedAgents` counts all of them,
and that a goal's older runs come back from its route — including that `issue:70` is not pulled onto
`issue:7`'s page by a prefix match.

Eight consistency points:

- **The pickup verdict uses the same inputs the dispatcher's issue rules consult** — the policy, `DEFAULT_COOLDOWN`, the
  world's `takenAt`, tasks, the last 200 decisions, the **unfiltered** open PR list, the plan graph,
  the planning policy, and the same headroom arithmetic — so the chip predicts what happens next cycle.
- **PR health is passed the full open-PR list** as stack context, so an inherited CI failure names the
  PR underneath; otherwise a stacked PR reads as "CI failing" with no agent and no visible reason.
- **The attention verdict sits beside health, never inside it** — health answers _can this merge_,
  attention answers _whose turn is it_, and they have different right answers for the same PR (see
  [pull-requests](pull-requests.md#prattentionstatuspr-ctx)). It reads the same unfiltered PR list and the
  same decision window, plus the proposals and the world events since the oldest standing rejection
  (`rejectionSignalQuery` → `Store.listWorldEventsSince`, so nothing is read until an operator has
  rejected something). Nothing in the dispatcher reads it.
- **The CI verdict is `classifyCiFailures(pr.ciChecks, config.ci)`**, beside `health` and `attention`
  and computed from the **same call the dispatcher makes** (see [pull-requests](pull-requests.md)). The
  alternative — shipping `config.ci` and re-matching in the browser — means a second glob matcher and
  a second first-match-wins ordering living nowhere near the rule they duplicate, and it fails
  silently: the cockpit would say _repair_ while the harness held. `test/ciPolicy.test.ts` asserts the
  shipped value against the function itself rather than against a transcribed literal, so a second
  expectation written out by hand cannot become a second implementation.
- **The appraisal verdict sits beside `conclusion` and `shortfall`, not inside `pickup`** — pickup answers
  "would an agent start next cycle", the appraisal answers "is there anything here to start on" (see
  [issue-pickup](issue-pickup.md)). `{verdict, summary, by, decidedAt}`, or **null**, and null is a third
  reading rather than a synonym for `workable`: `pickup.reasons[0]` already carries the refusal text,
  but "refused" and "awaiting a verdict" differ _only_ in that prose, and telling them apart by reading
  a string written for a human is what `signalPolarity` refuses to do. `goalRef` is deliberately not
  shipped — it is the fingerprint the hold is measured against, not a reading. `commentRef` rides
  beside the verdict: the standing comment the appraisal desk keeps on the ticket, as a canonical ref.
- **A comment the harness maintains ships as a ref, never as the provider's id** (#171). Both records
  that keep one — `plan.statusCommentRef` and `issue.appraisal.commentRef` — are stored as a provider
  comment id and translated on the way out by `issueCommentRef` into `issue:<n>:comment:<id>` (see
  [integrations](integrations.md#comment-refs)). The store is untouched; the id is what `upsertIssueComment`
  round-trips, and it is exactly what must not reach a resolver, which reads a bare number as an issue
  number. The same function feeds `buildRefUrls`, so the ref the cockpit holds is always the ref the
  map was keyed by. **Null means no comment was written**, and a ref absent from `refUrls` means the
  provider could not build a URL — both draw nothing rather than a boolean nobody can act on.
- **`refUrls` covers closed PRs too**, since the cockpit's "recently closed" section links their
  numbers, and it resolves finding refs directly (a finding often names an item not in the world).
- **`refUrls` also keys world-event refs, every task's origin ref, every goal's own ref and every
  decision's subject** (#199), on top of the `#n` item keys. The world-signals card draws a world
  event's structured `ref` (`pr:42`, `issue:13`); the recovery and agent cards draw a task's colon-form
  origin (`pr:142:ci`, `issue:13:part:x`); the up-next queue draws a candidate's own origin, which is
  `issue:<n>` for every world issue **and every retained run** (the latter by definition absent from
  the issue list); and `decision.subjectRef` is keyed for whatever reads the audit rows. None of those
  is the `#n`
  the item lists key by, so each is resolved on its own. A `job:<id>` origin resolves to nothing and is
  omitted, and the feed's `#n`-in-prose still links off the item keys through `linkify`.
- **A decision's subject ref is derived on the server and shipped on the row** (`decisionSubjectRef`,
  `src/server/refUrls.ts`), not re-derived in the browser from the `action` bag the cockpit also
  holds. The same string keys `refUrls` and is looked up in it, and two readings of that bag are two
  chances to key one shape and look up another — a failure whose only symptom is a ref rendering
  plain, on exactly the action types the two readings disagree about. It is a `switch` on
  `action.type` rather than a scan for likely-looking fields, because `number` is a work item on
  `set_work_item_state` alone and would be read as one on any action that later grows a field by that
  name. An unknown type, or an act about nothing external, is null: the column draws a dash.

`usage.windows` are summed from `usage_events` (all modes, self-computed); `usage.rateLimits` is the
freshest reading any stream agent reported, or `null`, in which case a reader falls back to cost. **Nothing in the cockpit draws it** — see [observability](observability.md#usage-accounting).

`issue.spend` is the same money asked per **goal** rather than per window — `rollUpIssueSpend` over
`agents`, `tasks` and the work graph, so a pull request's CI agents and a plan's parts are charged to
the ticket they came out of. It is `null` where nothing was measured (every PTY agent), which is not
the same reading as zero. `usage.unattributedCostUsd` is its remainder — spend that reached no goal —
shipped so the per-goal figures read as a partition of fleet spend rather than an unbounded subset of
it. Neither is stored: cost is durable on the `agents` row, the origin on the `tasks` row, and the
lineage in `work_nodes`. → [observability](observability.md#per-goal-spend)

## The WebSocket

`GET /ws`. On connect the socket immediately receives `{type:'dirty'}`.

Clients may send `{type:'subscribe'|'unsubscribe', agentId}`. Malformed frames are ignored.

### Server events

| Event                  | Payload                           | Delivery                                    |
| ---------------------- | --------------------------------- | ------------------------------------------- |
| `dirty`                | `sections?`                       | broadcast; "re-fetch these of `/api/state`" |
| `cycle:start`          | `cycleId`, `source`               | broadcast                                   |
| `cycle:end`            | `cycleId`, `rationale`, `summary` | broadcast (+ `dirty`, unscoped)             |
| `world:events`         | `events`                          | broadcast (+ `dirty`, unscoped)             |
| `world:changed`        | —                                 | broadcast by mutating routes                |
| `control:changed`      | `cap`, `paused`                   | broadcast; **no refetch** — see below       |
| `config:changed`       | —                                 | broadcast                                   |
| `agent:output`         | `agentId`, `delta`                | **subscribers only**                        |
| `agent:flag`           | `flag`                            | broadcast (+ `dirty` `fleet`)               |
| `agent:status`         | `agentId`, `taskId`, `status`     | broadcast (+ `dirty`, unscoped)             |
| `agent:waiting`        | `agentId`, `taskId`, `reason`     | broadcast (+ `dirty` `fleet`)               |
| `agent:done`           | `agentId`, `taskId`, `status`     | broadcast (+ `dirty`, unscoped)             |
| `escalation:created`   | `escalation`                      | broadcast (+ `dirty` `inbox`)               |
| `escalation:answered`  | `escalation`, `routing`           | broadcast (+ `dirty` `inbox`)               |
| `escalation:dismissed` | `escalation`                      | broadcast (+ `dirty` `inbox`)               |
| `error:logged`         | `error`                           | broadcast (+ `dirty` `activity`)            |
| `supervisor:feed`      | `row`                             | broadcast ([feed](feed.md#streaming))       |

Agent **output** is high volume, so it is delivered scoped to subscribers: the hub serialises a
chunk only when some socket is subscribed to its agent, and sends nothing for it otherwise. Everything
else is low-volume and fleet-wide. There is no fleet-wide per-agent output frame — no "last line" for a
card — because nothing draws one, and a frame per output chunk to every socket is the largest traffic
the socket could carry; a card's account of what an agent is doing is its
[`note_progress`](tool-channel.md#note_progress) note and its progress reading, both on the row.

#### What a `dirty` may narrow itself to

`sections` names what the signal touched ([_Sections_](#sections)); **a frame without it means all of
them**, which is what a signal that cannot say should send. That asymmetry is the whole discipline
here: answering "everything" is never wrong, only expensive, while an over-narrow frame is silent —
the cockpit simply stops updating a surface, with a payload that still validates and a page that still
renders.

So the rule is not "scope whatever can be scoped". Two groups stay **unscoped on purpose**:

- **Anything that takes or frees a slot** — `agent:status` and `agent:done`. `countLiveAgents` is the
  headroom in `pickupCtx`, so a transition moves the pickup verdict on **every** goal, not just the row
  that changed. `agent:waiting` is scoped because a park is still a
  live agent, so headroom does not move.
- **`cycle:end` and `world:events`** — a pulse dispatches, files, concludes, plans and reaps; a world
  event is what expires a delivery hold and re-opens a goal for pickup. There is no section either
  cannot have moved.

`test/hub.test.ts` pins both halves.

#### `control:changed` is the delivery, not a signal to fetch

`ControlState` is exactly `{cap, paused}` and the frame carries both, so the cockpit applies it to the
state it holds and **makes no request at all**. Refetching for it would rebuild the snapshot and ship it, per open cockpit, for two numbers the
socket has already sent. The `control` section still exists for the first load and for a client that missed a frame.

Three events deliberately have **no dedicated frame** and produce only a `dirty` — `usage`, `progress`
and `files`, all scoped to `fleet`. Their payload is already on a row the refetch brings. These three are also
the reason sections exist at all: `files` fires once per file an agent writes, and none of the three
can change anything outside `fleet`.

#### The local run is coalesced

The local run's `changed` is a fourth dirty-only signal, and the only one that is **rate-limited**: it fires per line of
output, and every `dirty` costs every connected cockpit a whole snapshot. So the hub gathers them for
`LOCAL_RUN_COALESCE_MS` (400) and asks once, for `harness`. The watch's `changed` rides the same
coalescer: its readings ship on the same section, and a port coming up in the same window as a phase
line is one refetch, not two ([local-runs](local-runs.md#watching-the-environment)). Unsubscribed, the panel's status, phase and log would move no sooner than the next heartbeat, so a
bring-up in progress and one that had hung would look identical for a whole pulse at a time ([local-runs](local-runs.md#saying-what-it-is-doing)).

## Setup

Two routes, and **neither writes anything**. What the first-run surface produces is a set of config
keys, and those go to `POST /api/config` like any other edit — so there is exactly one path that
writes `lubbdubb.config.json`, with one refusal ladder and one surgical splice behind it.

| Route                     | Answers                                                                                                 |
| ------------------------- | ------------------------------------------------------------------------------------------------------- |
| `GET /api/setup`          | `SetupPayload` — the checks with their fixes, and the two prefills; kept as the ask queue's config rows |
| `POST /api/setup/resolve` | `SetupResolvePayload` — an email and a directory, read into everything they imply                       |

`resolve` is a `POST` for a read because its answers are a body rather than a path, and because it
resolves a directory the caller names and may reach the provider to ask who they are — which earns
the rate limit a `GET` would invite caching around. Neither is polled: the reading shells out to git
and to the agent binary, so it is fetched on open and on `config:changed`.

→ [setup](setup.md)
