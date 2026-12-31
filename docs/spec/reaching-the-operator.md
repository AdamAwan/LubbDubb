---
summary: 'A card or a conversation, chosen by the supervisor'
area: core
owns:
  - src/supervisor/{cards,cardNews,conversation,answers}.ts
  - src/supervisor/tools/{askOperator,openConversation,cardWithdraw}.ts
---

# Reaching the operator

When a goal needs a person, its supervisor chooses how to reach them: a card for something answered
in one tap, a conversation for something that has to be talked through. When nothing needs a person
it says nothing.

## Invariants

- **A conversation that no chat is listening for becomes a card**, so choosing a conversation can never lose the ask. → [§](#a-conversation) · `test/supervisorReach.test.ts`
- **The operator's answer reaches the supervisor as an event**, never typed into a worker or left for a later dispatch to find. → [§](#the-answer) · `test/supervisorReach.test.ts`
- **A goal holds at most three open supervisor cards**; a fourth is refused. → [§](#a-card) · `test/supervisorReach.test.ts`
- **No ask chases another**: an `ask_operator` or `open_conversation` whose question names an ask already open on its goal, by id or by quoting it, is refused, at every level a question can start from but the fleet's. → [§](#no-chasing) · `test/supervisorReach.test.ts`
- **A supervisor takes down only its own card, and is told when a pull request the card names has moved.** Otherwise a card for a merged pull request stands until a person reads it. → [§](#taking-a-card-down) · `test/staleAsks.test.ts`
- **A goal held at intake with a supervisor card open shows that card alone**, carrying the override. → [§](#a-card) · `test/askQueue.test.ts`
- **A conversation decides nothing by itself**: the session it opens acts only on the operator's word. → [§](#a-conversation) · `test/supervisorReach.test.ts`
- **Only a supervisor sends a goal item**; the page's send route refuses one. → [§](#a-conversation) · `test/supervisorReach.test.ts`
- **Writing an instruction records the words and, if the goal was delivered, clears that delivery — nothing else**: no verdict, no plan rewind. → [§](#the-answer) · `test/goalInstructions.test.ts`
- **A review-state item whose plan a replan sent back to `planning` is asked about, not left silent**, the same way an unresolved `more_work` verdict is. → [§](#a-replan-can-strand-a-review-state-item-too) · `test/workItemState.test.ts`
- **The listening chat's tools outlive a harness restart**: the call waiting when the harness went away is answered with an error, and the next call reaches the new harness. → [§](#across-a-harness-restart) · `test/bridgeReconnect.test.ts`

## Which one

The choice is the supervisor's and is recorded with its reason, like any other
([feed](feed.md)). The prompt gives it this rule of thumb:

| Situation                 | Reach the operator by | Example                                       |
| ------------------------- | --------------------- | --------------------------------------------- |
| Nothing needs a person    | Nothing               | A routine reading found nothing               |
| A one-tap answer          | A card                | Should an empty account export an empty file? |
| Something to talk through | A conversation        | A release test failed; the watch regressed    |

A project's judgement skill can sharpen it ([project-knowledge](project-knowledge.md#the-judgement-skill)).

## A card

`ask_operator { prompt, situation, expected, options?, recommend?, recommend_why?, reason, blocking?, operator_only? }` (`src/supervisor/tools/askOperator.ts`)
raises one escalation of type `answer_question` on the goal, through the escalation inbox every other
ask uses (`raiseCard`, `src/supervisor/cards.ts`). It appears on Needs you like any other ask, under
the goal, since its context's `originRef` is the goal's root origin.

- `options` are up to four short answers. `recommend` names the one the supervisor would choose, and
  must be one of them when both are given.
- **A recommendation says why.** `recommend` without `recommend_why` is refused: one line, for the
  operator, saying why the supervisor would choose it. A pick with no reason asks the operator to
  trust it or work the reason out again; with one they can check it in a glance. It travels with the
  question when a feature or module passes it on (`recommend_why` on `feature_questions` and
  `module_questions`), and the passing supervisor's wake reads it beside the pick.
- The prompt is the supervisor's alone: the options and the recommendation travel in the context, not
  in its text, so the cockpit draws each once.
- The cockpit draws the recommendation as a line above the buttons, **Recommended: _answer_ — _why_**,
  even on a card with no options, and the recommended button first, in the primary tone and marked `★`
  (`RecommendedLine` and `recommendedFirst`, `web/src/components/recommended.tsx`). A feature's or
  module's waiting question draws it the same way. A card from before `recommend_why` draws the line
  without the why.
- The context is `{ originRef, supervisor: { goal, kind: 'card' }, options, recommend, recommendWhy, whyYou, blocking,
situation, expected }`, `whyYou` being the call's reason; a reserved (fleet or environment) or module
  supervisor's card carries no `originRef`. `supervisor`
  is the mark that makes it the supervisor's (`supervisorMark`, `src/escalation/context.ts`).
  `options` is the field the cockpit's escalation card already reads as one-tap answers, so each
  option is a button.
- A goal with three open supervisor cards is refused a fourth, the refusal listing the three. Counted
  together: open escalations marked for the goal with kind `card`, `conversation_fallback` or
  `story_change`, its open questions to its feature, and its open questions with its feature's module
  (`cardLimitRefusal`, `src/supervisor/cards.ts`).
- It writes an `asked` feed row: `card: <prompt, shortened> — <reason>`.
- **A goal held at intake shows one card, not two.** While any supervisor card is open on a goal whose
  appraisal is `unclear`, the queue raises no `intake` ask for it (`intakeRows`,
  `src/asks/issueAsks.ts`); the supervisor's card draws the hold under its question with the same
  _Override → workable_ button (`heldAtIntake`, `web/src/console/appraisalAsks.tsx`). Once the card
  is settled the `intake` ask stands again if the hold does.
- **A goal under a live feature supervisor raises no card**: the question goes to that supervisor
  first, which answers it or passes it on — up to its module's supervisor where it has one
  ([module-supervisor](module-supervisor.md#questions)), else as this same card — and open questions count toward
  the three ([feature-supervisor](feature-supervisor.md#questions)). A feature supervisor's own card goes to its
  module's supervisor first the same way.

## No chasing

The operator already sees every open ask on Needs you, so an ask whose point is another ask
(_please answer the two questions below_) only doubles what they have to read. That is what a
supervisor wakes to do least well: an ask it did not raise, such as a worker's question or a plan's
approval, is the harness's to keep in front of the operator, and the supervisor's part is what it
can do meanwhile. Woken by `worker_waiting`, that is: shelve the worker so its slot goes to other work
([shelving](shelving.md)), move the goal on around the wait, or hold.

So `ask_operator` and `open_conversation` refuse an ask that names one already open on its goal,
before the card limit or the listening chat is consulted (`chaseRefusal`, `src/supervisor/cards.ts`).

- **What is read** is only what the operator is asked: the prompt, `expected` and the options of a
  card, the `why` of a conversation. `reason`, `situation` and `blocking` are the supervisor's
  account, where citing the ask that led to a new question is natural, so they are not read.
- **Names** means holding an open escalation's id, or the first line of its question where that line
  is at least 24 characters, case and runs of whitespace ignored.
- **On its goal** means the escalation carries the caller's supervisor mark, or its `originRef`, or
  its task's origin, is in the caller's issue subtree or on a pull request it delivers. An ask that points at another goal's is not
  refused. The fleet and environment supervisors are not checked at all: pointing at a stuck ask
  across goals is their job ([fleet-supervisor](fleet-supervisor.md)).

The refusal lists what it named and the moves above, offering `shelve_worker` only to a goal's
supervisor, the one that has it. Like any refusal it is a `refused` feed row and is listed as _Not
asked_ on the next wake. The supervisor prompt says the same in rule 6. A goal's ask under a live
feature supervisor, and a feature's under a live module supervisor, is checked before it goes up, so
neither is handed a chase (`askChaseRefusal`, `src/supervisor/tools/askOperator.ts`). The other paths
that raise a card (`judge_goal`, `suggest_change`, `suggest_doc_change`, and a note a feature or
module adds when it passes a question on) are not checked: none of them is a question of the
supervisor's own.

## Taking a card down

`card_withdraw { card, reason }` (`src/supervisor/tools/cardWithdraw.ts`) takes down a card the caller
raised that no longer needs an answer. Every kind of supervisor has it. The harness cannot do this
itself: what a card asks is prose, and only its author knows whether an event answered it.

- It is refused for a card that is not the caller's, one already settled, and any kind but `card` and
  `conversation_fallback`: a proof plan, a story change and the harness's own cards are each settled by
  something else.
- The escalation is dismissed with `dismissal.by: 'supervisor'` and the reason, with a decision row and
  a `decided` feed row. Its author gets no event for its own act; a feature or module that passed the
  question on is told it was dismissed.

**The wake says when to look.** Where a card's text names a pull request (`PR #12`, `#12`) that has
merged or closed since the card was raised, or whose CI has moved since and now passes, its line in the
wake message says so and names `card_withdraw` (`cardNews`, `src/supervisor/cardNews.ts`). A bare `#12`
counts only for a pull request the goal delivers, since on some trackers an issue has the same number. A card left standing in that wake is looked at
[once more](supervisor.md#stranded).

## A replan can strand a review-state item too

Dispatcher rule `work-item-back-to-pickup` (`docs/spec/dispatch.md#issue-shortfall--routing-a-failed-assessment`)
already asks the operator once when a work item parked in the review state has an unresolved
`more_work` verdict and no open PR — the harness never moves a tracker item backwards, so only a
person can send it back to pickup. Sending a plan back to a planner is the same shape of dead end
from the other side: both `POST /api/plans/:id/replan` and accepting a plan-cause shortfall
(`actOnShortfall`, `src/plans/planApproval.ts`) set the plan's status to `planning`, which
`planInFlight` reads as work already in hand, so the rule's existing check (`workItemRelease`) stays
silent and nothing ever asks. `work-item-back-to-pickup` now also fires when the item's plan is
`planning` with no open PR, regardless of verdict, asking the operator to move the item back so the
fleet can pick up the new plan. → `test/workItemState.test.ts` ("a replan on a review-state item asks
the operator once, and never moves it")

## A conversation

`open_conversation { why, skill?, reason }` (`src/supervisor/tools/openConversation.ts`) sends one
item to the listen loop (`needs-you.md`), which opens a linked desktop session for it.

The item is a new `ListenItem` kind:

```
{ kind: 'goal', goal, why, skill, title }
```

- `skill` is the line the session runs. It defaults to `supervisor.conversationSkill` followed by the
  goal number, and to `/lubbdubb:ask <goal>` when that is empty (`conversationSkill`,
  `src/supervisor/conversation.ts`). A supervisor passes its own to run a project skill, such as the
  one that reads a failed release test.
- `title` is `Talk through #<goal>`.
- `why` is given to the session as its opening context.

`ask_wait` (`src/mcp/desktopListen.ts`) returns a goal item with its own `skill`, `title` and `why`,
and a `next` that tells the loop to give the session `why` and to have it end by leaving a note on the
goal with `goal_instruct` saying what was decided — with a `gap` when the operator corrected something
the supervisor should have known ([insights](insights.md#from-a-conversation)). The listen skill
(`plugin/skills/listen/SKILL.md`) says the same; the session it opens decides nothing and acts only on
the operator's word, as every listen-loop thread does.

**If no chat is listening** (the listener reads `off`), nothing is sent. A card is raised instead,
exactly as `ask_operator` raises one but with kind `conversation_fallback`, with `why` as its prompt
and a line saying the supervisor wanted to talk it through. It counts toward the three open cards.
The tool's answer says which happened (`opened: 'card'` or `'conversation'`).

A goal item stands, and stays in the page's sent list, for a day or until the goal's supervisor
retires (`goalItemStands`, read by `askSections` in `src/server/stateAsks.ts`). The same goal is not
sent twice while one is queued, on the chat or standing in the sent list: the call is refused as
already open. Either way an `asked` feed row is written.

Only the supervisor sends a goal item, straight to the listener. `POST /api/listen/send` accepts an
ask, a pull request or a prompt from any other Claude button
([needs-you](needs-you.md#every-claude-button)), and refuses a goal. In the cockpit a goal item draws as a reference to the goal,
in the sent strip and in **Claude is on …** (`web/src/console/listenControls.tsx`).

This widens the listen loop beyond the page it was first wired to: the supervisor is a third sender,
beside the page's button and sending by itself.

### Across a harness restart

The listen loop runs for a whole day, and the harness restarts under it whenever it is updated. v1's
bridge ([tool-channel](tool-channel.md#transport)) exits when its socket closes, and `claude` never
respawns a stdio MCP server that exited, so one restart took `ask_wait` and every other desktop tool
away for the rest of the session: the loop's next call found no tool, and it stopped.

So `bridge.mjs --desktop` (`src/mcp/bridge.mjs`), once it has connected, is no longer
byte-transparent. It splits frames so it can track the requests in flight, and when the socket drops:

- **The call that was waiting is answered**, with a tool error for a `tools/call` ("the harness
  restarted … call it again") and a JSON-RPC error for anything else, so the loop's `ask_wait` returns
  instead of hanging. The listen skill already treats an error as a restart and calls again.
- **It reconnects**, re-reading the credential file each time — the token is minted fresh at every
  start — and backing off from a quarter second to five.
- **A call made while the harness is down waits for it**, up to a minute, then is answered with an
  error; a `ping` is answered by the bridge itself.
- **On reconnecting it sends `notifications/tools/list_changed`**, and `initialize` now declares
  `tools.listChanged`, because an update may have changed the desktop tools.

Nothing has to be replayed: the harness answers `tools/call` on a connection that never sent
`initialize`, and the only state a desktop connection holds — its validation claim — is released
when it closes, as before.

What is unchanged: before its first connection the desktop bridge still fails open and exits, so a
Claude Code started with no harness running reports one unavailable server, as in v1. A fleet
agent's bridge still exits with its socket; its agent does not outlive the harness either.

## The answer

`wireOperatorAnswers` (`src/supervisor/answers.ts`), wired once in `src/system/system.ts`, turns each
of these into an `operator_answered` event for the goal. Like every source it only enqueues,
but for one thing: an answered question is also recorded as a [step-in](step-ins.md#what-counts), for its supervisor to explain.

- **A card** — any escalation whose context carries the `supervisor` mark: `card`,
  `conversation_fallback`, a proof plan's `proof_plan`, the budget's `not_waking`, a shelf's `shelved` — answered or
  dismissed. A `not_waking` card the desk settles itself once wakes recover
  ([supervisor](supervisor.md#budget)) sends nothing. The `login_expired` card ([supervisor](supervisor.md#a-login-that-has-expired)) sends nothing
  however it ends: answering it lets the login gate try a turn again, and no supervisor owns it. The summary is `<kind> answered: <response>` or `<kind> dismissed`; the payload carries
  the kind, the response and the context; the dedupe key is `escalation:<id>:answered|dismissed`.
  A card a feature supervisor passed on carries `feature` in its context, and that feature is
  told too ([feature-supervisor](feature-supervisor.md#questions)); one a module supervisor passed on carries
  `module`, its key, and that module is told too ([module-supervisor](module-supervisor.md#questions)).
  `EscalationInbox.answer` routes such an escalation `settled_by_event`: it is never typed into a
  worker, even one that is live, and never left `queued_for_dispatch`.
- **A conversation** ends by the operator's session leaving a note on the goal with `goal_instruct`.
  Every goal instruction, from that tool or the cockpit, is written by `writeGoalInstruction`
  (`src/goalInstructions.ts`), which tells the listeners `onGoalInstruction` registered: the event's
  summary is `note: <text>` and its payload the full text. A conversation the operator closes without
  a note tells the supervisor nothing, and it may ask again.

  `writeGoalInstruction` does exactly that one thing and, when the goal is parked as delivered,
  un-parks it: it records the instruction, clears a standing delivery directly
  (`store.verdicts.clearDelivery`) if one is standing, and fires the listeners. It writes **no**
  operator `more_work` verdict and rewinds **no** plan — a goal whose plan had rolled up `complete`
  stays `complete`; nothing here routes it back to a planner. The two HTTP and desktop callers go through `leaveNote`, which also records a
  [step-in](step-ins.md#what-counts), and
  (`POST /api/issues/:number/instruction`, the `goal_instruct` tool) carry that through: their
  response is `{instruction}`, with no `conclusion` and no `replanned`. This supersedes
  `docs/spec/planning.md`'s "An instruction written on a goal whose plan has rolled up `complete`"
  bullet (the door into `planning` it names) and its amendments-section sentence "more work on a
  delivered goal is an instruction on the goal", and supersedes `http-api.md`'s account of
  the `/instruction` route writing a `more_work` conclusion and rewinding a settled plan, and of
  `DELETE /instruction/:id` describing a plan "sent back to a planner" that stays in `planning`. A
  goal whose plan is already finished and that is not delivered is left exactly as the instruction
  found it; whatever happens to it next happens through the ordinary dispatch rules reading its words,
  not through this call forcing a route. → `test/goalInstructions.test.ts`

- **An ask on the goal that is not the supervisor's own** — a plan's approval, a worker's question —
  answered or dismissed, where its context's `originRef`, or its task's origin, is in the goal's
  subtree, or is a pull request the goal delivers (`goalOfOrigin`) and the goal has a supervisor. One
  taken down by anything but the operator (the harness's sweeps, or its worker ending) is a `world` event instead, saying why: nobody
  answered it, so it is not the operator's word and does not travel up to the feature. The summary is `ask answered: "<prompt, shortened>" — <response>` or `ask dismissed: "<prompt, shortened>"`; the
  payload carries the escalation's type, the response and, where that origin is one of the goal's
  parts, its slug as `part`. Without it a supervisor that picked a
  plan's approval would not hear that the plan was approved until the menu changed.
- **A plan released** — `releasePlan` settling an accepted `plan` proposal, heard through
  `onPlanReleased` — is `plan released by <who>: <parts>`, of kind `plan_released`, keyed
  `plan_released:<plan id>:<released at>`. The answered ask above says only "Accepted."; this says the
  plan is released, and its `text` tells the supervisor to lift any gate its notes keep on those parts
  ([planning](planning.md#a-release-is-news)).
- **A verdict** — an operator task of kind `outcome` settled through `settleHumanTask`
  (`src/humanTaskSettle.ts`, heard through `onHumanTaskSettled`) — is `verdict signed off: <note>` or
  `verdict declined: <note>`, keyed `human_task:<id>`.
- **A proof plan** decided by the operator is a card of kind `proof_plan`, above
  ([post-merge](post-merge.md)).
- **A shelved worker's question** is the worker's own card, handed to the supervisor as kind `shelved`.
  Its summary says the resume is queued, or that the work is released ([shelving](shelving.md#shelving)).

Each of these that carries the operator's words, on a goal under a live feature supervisor, is also
sent up to that feature as `goal_decision`, and no further
([feature-supervisor](feature-supervisor.md#decisions-travel-up)).
