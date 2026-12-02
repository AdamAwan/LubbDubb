# 07 — Project knowledge

How to test and watch a product belongs to that product. It lives in the project's repository as
skills and scripts that plain Claude Code can run, so an engineer who does not use LubbDubb uses the
same ones a supervisor does.

> **Not yet built:** the copyable skill set under _docs/project-skills/_, and everything under
> [Without LubbDubb](#without-lubbdubb). Paths in italics do not exist yet.

## Invariants

- **LubbDubb ships no product-specific test or watch logic**; a supervisor names a project skill and a worker runs it. → [§](#what-the-project-supplies) · _no test_
- **A reading script reports that the changed path was not seen, as a field of its output**, so the guard against a silent pass holds for an engineer running it by hand. → [§](#the-script-contract) · _no test_
- **A project that supplies nothing still works**: the supervisor falls back to the built-in prompt and says in its proof plan what it could not check. → [§](#what-the-project-supplies) · _no test_

## What the project supplies

All optional, all in the project repository:

| Path                                       | What it is                                                              |
| ------------------------------------------ | ----------------------------------------------------------------------- |
| `.claude/skills/lubbdubb-supervisor/`      | [The judgement skill](#the-judgement-skill)                             |
| `.claude/skills/proof-plan/`               | How to write a proof plan for this product                              |
| `.claude/skills/test-release/`             | How to test a release: environments, sign-in, steps                     |
| `.claude/skills/watch-release/`            | What to read after a release and what normal looks like                 |
| Scripts beside those skills                | The checks themselves ([the script contract](#the-script-contract))     |

A supervisor's turn runs in the project's root, so Claude Code loads these itself. Workers run in a
checkout of the same repository and get them the same way.

A copyable starting set is kept in _docs/project-skills/_.

## The judgement skill

`.claude/skills/lubbdubb-supervisor/SKILL.md` is the project's policy for its supervisors: what it
wants decided without asking, what must always be asked, when a conversation beats a card, how
cautious to be after a release. The supervisor prompt tells every supervisor to follow it when it is
present ([02](02-supervisor.md#the-prompt)).

`supervisor.skill` names a different skill ([09](09-configuration.md#supervisor)).

It is advice: nothing in it can widen what the harness allows ([01](01-overview.md#the-fence)).

## The script contract

Checks are scripts so that they return facts and can run with no agent at all, from a pipeline or by
hand. A reading script prints one JSON object and exits zero:

```json
{ "verdict": "pass", "seen": 4, "summary": "0 export errors, export ran 4 times", "rows": [] }
```

| Field     | Meaning                                                                    |
| --------- | -------------------------------------------------------------------------- |
| `verdict` | `pass`, `fail` or `unknown`. `unknown` when the script could not tell.     |
| `seen`    | How many times the changed path was observed running. `0` when it was not. |
| `summary` | One line a person can read.                                                |
| `rows`    | The raw rows the verdict rests on.                                         |

A non-zero exit means the script itself failed, and is recorded as `unknown` with its output.

A worker that runs one records it with `evidence_record` ([04](04-post-merge.md#evidence)), passing
the object through as the detail.

## Without LubbDubb

An engineer working hands-on in Claude Code runs the same skills:

- `/test-release` after a deploy, and `/watch-release` for a reading.
- A local scheduled task in the Claude Code desktop app repeats the watch. It runs hourly at most,
  and only while the app is open.
- A pane beside the chat shows what is being watched and the last reading.
- Results are posted where the supervisor's are, so the team has one record.

What they do not get is what the harness adds: waking on the release itself, watching while the app
is closed, and the guards enforced in code.
