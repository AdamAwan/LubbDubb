---
summary: 'What supervisors tell the work under them: the route, what it rests on, and putting it right'
area: fleet turns
owns:
  - src/supervisor/guidance/**
  - src/store/guidance.ts
  - src/store/schema/guidance.ts
  - src/types/guidance.ts
  - src/wire/guidance.ts
  - src/server/routes/guidance.ts
  - web/src/apiGuidance.ts
  - web/src/components/guidanceList.tsx
---

# What supervisors say

A supervisor stands where a senior, a lead or a product owner would ([mission](../mission.md)). So an
agent that is stuck asks its supervisor, not a person, and the person sees what was said and why.

An answer nobody can trace is worse than none: told to build a new component rather than use the one
that exists, a reader wants to know whether the feature's ticket says so, or a document, or nobody. So
everything a supervisor tells the work under it carries what it **rests on**, quoted, and the operator
can put any of it right.

## Invariants

- **An agent's question goes to the supervisor above it before the operator**, except an approval or a review, which are the operator's from the start. → [§](#an-agents-question) · `test/guidance.test.ts`
- **No agent is left waiting on a supervisor that does not answer**: the question becomes the agent's own card at the end of the turn that left it, after `QUESTION_WAIT_MS`, or at once where no supervisor is live. → [§](#an-agents-question) · `test/guidance.test.ts`
- **A goal a supervisor has not released is parked exactly as one on the operator's card is**, and after two releases by supervisors its next block is the operator's. → [§](#a-block) · `test/guidance.test.ts`
- **A quote from a ticket, a plan or a repository file is looked up, and refused where it is not there.** What cannot be looked up is shown as not checked. → [§](#the-basis) · `test/guidance.test.ts`
- **A supervisor may answer from its own judgement, but must say so**, and it is shown as not written down. → [§](#the-basis) · `test/guidance.test.ts`
- **The operator's own answer is never recorded as a supervisor's.** → [§](#the-record) · `test/guidance.test.ts`
- **A correction reaches the agent that asked, every later agent on the goal and the supervisor that said it.** → [§](#putting-it-right) · `test/guidance.test.ts`

## An agent's question

An agent that calls `escalate` ([tool-channel](tool-channel.md#escalate)) parks as before. `takeAsk`
(`src/supervisor/guidance/workerQuestions.ts`) then puts its question to the feature supervisor its goal
is under, or, where the goal is under none, to the goal's own supervisor. It goes straight to the
operator where:

- its `kind` is `approve` or `review`;
- the agent stopped without the tool, so there is only its last line to go on;
- its work belongs to no goal, or no supervisor above it is live.

The question is a `feature_questions` row carrying the agent and the card it would have raised
(`worker`), and a `goal_question` event wakes the supervisor. For a goal's own supervisor the row names
the goal as its own feature. It is not one of the goal's three open questions, since the goal's
supervisor did not ask it.

`answer_question` types the answer to the agent, naming who said it and what it rests on, and telling
the agent to ask again if the ticket or the code contradicts it. The goal's supervisor hears its
feature's answer with its next wake. An agent down for a restart is given it when it resumes.

A feature that cannot answer passes it to its module, then to the operator, as it does a goal's own
question ([feature-supervisor](feature-supervisor.md#questions)). What reaches the operator is the card
the agent would have raised, with its options, plus what each supervisor on the way knew. The answer is
typed to the agent. The gap is recorded ([insights](insights.md#gaps)).

A question whose agent has ended is `withdrawn` at the end of the next cycle (`withdrawSettled`), one the
operator answers by typing to the agent at once, and one its agent replaces by asking something new. An
agent that a usage limit stopped keeps its question when it resumes: nobody has answered it.

While a supervisor has it, the goal and its pull request read as waiting on the supervisor, not on the
operator, and the question is listed with the other waiting ones, where the operator can answer it first
([module-supervisor](module-supervisor.md#waiting-questions)).

## A block

An agent that concludes `blocked` ([issue-pickup](issue-pickup.md#blocked-parks-the-goal-for-you)) puts
its reason to the same supervisor (`takeBlock`). The goal is parked while it waits:
`blocksWithSupervisor` is read beside the open cards everywhere a block is. An answer releases the goal
with an instruction to the next agent, in the supervisor's name; passing it on raises the operator's
card. That instruction is shown to the agent apart from the operator's: it
does not win over the ticket, and the ticket is not edited to match it. A second block joins one that
waits, and whoever has the question is woken to read both reasons; one whose card already stands joins
the card, which keeps what the supervisors said.

Supervisors release one goal at most twice (`RELEASES_MAX`). A goal that blocks a third time is hitting
something their answers do not reach.

## The basis

`basis` is required on `answer_question`, `notify_goal`, a brief, and a plan sent back
([feature-supervisor](feature-supervisor.md#tools), [module-supervisor](module-supervisor.md#tools),
[supervisor](supervisor.md#tools)). It is one to six entries of `from`, `where` and `quote`:

| `from`             | Is                                                    | Looked up                      |
| ------------------ | ----------------------------------------------------- | ------------------------------ |
| `feature`, `story` | A ticket, by number                                   | Its title and description      |
| `plan`             | A goal's plan, by the goal's number                   | The plan and its parts         |
| `docs`, `code`     | A file, by its path in the repository                 | The file, never outside it     |
| `source`           | Something read from a project source                  | No                             |
| `operator`         | Something the operator decided                        | No                             |
| `judgement`        | The supervisor's own, because nothing written says it | Nothing to look up; no `where` |

`checkBasis` (`src/supervisor/guidance/basis.ts`) compares the words: a tracker's HTML,
markdown, quote marks, case and spacing are ignored, and `…` may stand for words left out. A quote
needs one run of at least ten letters or marks, so a single common word is no evidence. The check says
the words are there. It cannot say they support the answer: that is what the operator reads it for.

## The record

`supervisor_guidance` holds one row per answer, release, brief, send-back and note: who said it, to
which goal, what was asked, what was said, the basis and any correction. An answer the operator gives,
even to a question still waiting on a supervisor, is not one.

## Putting it right

`correctGuidance` (`src/supervisor/guidance/guidance.ts`) keeps the correction on the row and:

- writes an instruction on the goal saying what was said, that it was wrong and what is right, which
  every later agent reads ([store](store.md#operator-instructions-on-a-goal)). A delivered goal stays
  delivered: a correction asks for no new work;
- tells the agent that asked, at once, or with its next answer where it is parked;
- records a [step-in](step-ins.md), so the supervisor has to say what was missing and what it did;
- wakes the supervisor that said it, naming what it had rested on, to suggest a change to that ticket or
  document or to mend its notes. Without this the next goal is told the same wrong thing.

## In the cockpit

**Decisions** on the Sources tab ([inbox](inbox.md#the-sources-tab)) lists the last fifty across the
fleet, newest first. A goal's Supervisor pane lists its own above its wakes. Each row is the question,
the answer, and each thing it rests on with a link where it is a ticket. One resting on judgement is
tagged **not written down**. **That's wrong** opens a box for what it should have said.

`GET /api/guidance` (optionally `?goal=`) and `POST /api/guidance/:id/correct` serve it
([http-api](http-api.md)).
