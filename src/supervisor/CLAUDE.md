# CLAUDE.md — `src/supervisor/`

Sharp edges for work under this directory, loaded when you read or edit a file here. It holds the
same genre as the root [`CLAUDE.md`](../../CLAUDE.md) — what breaks **silently** — which keeps the
documentation rule, the conventions and the edges that can be tripped from anywhere.

## The wake

- **Every way a wake ends must acknowledge or release the events it claimed.** A claimed event is
  invisible to `goalsWithUndeliveredEvents`, so a path that leaves it claimed silences the goal for
  good — nothing errors, its supervisor simply never wakes again. Boot releases every claim because
  no wake survives a restart. → [02](../../docs/spec/02-supervisor.md#the-wake)
- **The goal a tool acts on is the one its wake was built for, never an argument.** The channel
  token resolves to `{goal, wakeId}`; a tool that read a goal from its input would let one
  supervisor act on another's goal and every check would still pass. → [02](../../docs/spec/02-supervisor.md#tools)
- **A session's first turn carries `--session-id`, every later one `--resume`, so a session that
  never completed a turn is replaced, not resumed.** `sessionTurns` counts completed turns; a fresh id
  on a session at zero is what stops `claude` refusing `--session-id` on an id it already has a
  transcript for. → [02](../../docs/spec/02-supervisor.md#the-turn)
- **The wake message is the turn's user message, appended after the `supervisor` prompt, never a
  placeholder in it**: an operator's override of the prompt must not be able to drop the events.
  → [02](../../docs/spec/02-supervisor.md#the-prompt)
- **Nothing on the cycle's path may await a wake.** `SupervisorDesk.run` starts turns and returns;
  a turn takes up to ten minutes, and a cycle that waited for one would stall the fleet.
  → [02](../../docs/spec/02-supervisor.md#the-wake)

## Shelving

- **A shelf row is written before its worker is killed.** The kill dismisses the worker's card
  synchronously, and `dismissedByShelving` reads the row to keep that dismissal from reaching the
  supervisor as the operator's; killed first, the supervisor is told the operator dismissed a question
  they never saw go. → [15](../../docs/spec/15-shelving.md#shelving)
