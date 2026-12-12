# CLAUDE.md — `src/supervisor/`

Sharp edges for work under this directory, loaded when you read or edit a file here. It holds the
same genre as the root [`CLAUDE.md`](../../CLAUDE.md) — what breaks **silently** — which keeps the
documentation rule, the conventions and the edges that can be tripped from anywhere.

## The wake

- **Every way a wake ends must acknowledge or release the events it claimed.** A claimed event is
  invisible to `goalsWithUndeliveredEvents`, so a path that leaves it claimed silences the goal for
  good — nothing errors, its supervisor simply never wakes again. Boot releases every claim because
  no wake survives a restart. → [supervisor](../../docs/spec/supervisor.md#the-wake)
- **The goal a tool acts on is the one its wake was built for, never an argument.** The channel
  token resolves to `{goal, wakeId}`; a tool that read a goal from its input would let one
  supervisor act on another's goal and every check would still pass. → [supervisor](../../docs/spec/supervisor.md#tools)
- **A session's first turn carries `--session-id`, every later one `--resume`, so a session that
  never completed a turn is replaced, not resumed.** `sessionTurns` counts completed turns; a fresh id
  on a session at zero is what stops `claude` refusing `--session-id` on an id it already has a
  transcript for. → [supervisor](../../docs/spec/supervisor.md#the-turn)
- **The wake message is the turn's user message, appended after the `supervisor` prompt, never a
  placeholder in it**: an operator's override of the prompt must not be able to drop the events.
  → [supervisor](../../docs/spec/supervisor.md#the-prompt)
- **Nothing on the cycle's path may await a wake.** `SupervisorDesk.run` starts turns and returns;
  a turn takes up to ten minutes, and a cycle that waited for one would stall the fleet.
  → [supervisor](../../docs/spec/supervisor.md#the-wake)

## The fleet supervisor

- **Goal `0` is the fleet supervisor, not an issue.** It lives in every supervisor table, so anything
  that lists supervisors as goals — a retirement pass, a cockpit list, a source sorting news to goals —
  must skip `isFleet(goal)`, or it draws an issue `#0`, retires it, or hands it a goal's news. Its feed
  rows are written with `goal` null for the same reason. → [fleet-supervisor](../../docs/spec/fleet-supervisor.md#one-more-supervisor)

## Feature supervisors

- **A feature's supervisor lives under the Feature's issue number, in the same tables as a goal's.**
  Only `feature_supervisors` says it is not a goal, so anything that lists supervisors as goals — a
  cockpit list, `fleet_read`, a source sorting news to goals — must skip `store.features.isFeature`,
  or it treats a feature as a goal; `SupervisorEvents.enqueue` drops every kind outside
  `FEATURE_EVENT_KINDS` for it. → [feature-supervisor](../../docs/spec/feature-supervisor.md#one-more-supervisor)
- **A goal's question is never lost.** `ask_operator` under a feature stores a question and raises no
  card; every path that leaves one open must reach `passOnQuestion` or `forwardQuestion` — the end of a feature wake, the
  desk's wait, a feature with no live supervisor. → [feature-supervisor](../../docs/spec/feature-supervisor.md#questions)
- **A plan review or whole check left `pending` is never lost either**: every path that leaves one open
  must reach `passOnUnreviewed` or `passOnStaleReviews`. Rule `plan-approval` stops waiting after
  `REVIEW_WAIT_MS` on its own, so a lost review delays a plan silently rather than holding it — which
  is why the delay is the thing to watch. → [feature-supervisor](../../docs/spec/feature-supervisor.md#the-plan)

## Module supervisors

- **A module's supervisor lives under a negative key, `-<module id>`, in the same tables as a goal's.**
  Anything that lists supervisors as goals must keep to `isIssueKey(goal)`, or it draws an issue
  `#-1`, gives it an `originRef`, or hands it a goal's news; `SupervisorEvents.enqueue` drops every
  kind outside `MODULE_EVENT_KINDS` for it. → [module-supervisor](../../docs/spec/module-supervisor.md#one-more-supervisor)
- **A question passed up to a module is never lost either**: every path that leaves a module question
  open must reach `forwardModuleQuestion`. → [module-supervisor](../../docs/spec/module-supervisor.md#questions)

## Shelving

- **A worker's question is handed to the supervisor _before_ the worker is killed.** The kill dismisses
  every open escalation still carrying the agent, so `shelveWorker` detaches the question first; in the
  other order the operator's question vanishes from Needs you and the shelf can never be answered.
  → [shelving](../../docs/spec/shelving.md#shelving)
