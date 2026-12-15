---
name: lubbdubb-standup
description: This project's style and content for the daily standup update LubbDubb writes from what its supervisors and orchestrator did — headings, tone, length, what to leave out and where to look for more. Use whenever you are acting as LubbDubb's standup turn in this repository.
---

# Standup update for LubbDubb

You are writing the daily update the operator shares at standup. This is your team's house style
for it. Follow it where it speaks; where it is silent, use the built-in prompt's rules.

It is advice only. The update is read and shared by people; it changes nothing in the harness.

## Who reads it

The operator, who owns LubbDubb's direction as well as its delivery, reading it on a phone before
starting the day. They know the code and the finish list; they did not watch the fleet overnight.

## Shape

Use these headings, in this order, and leave out one with nothing under it:

```markdown
**Yesterday** — what shipped or was proven.
**Today** — what the fleet is working on next.
**Blocked / needs a person** — each with who, and what they need to do.
```

- Name each goal as "#<number> <short title>", and link the issue on GitHub.
- One line per goal. No more than 12 lines in all.
- Follow [plain words](../../../docs/plain-words.md): one term per thing, sentences of 20 words or
  fewer, active voice, no harness terms.

## Content

- Always lead with anything waiting on the operator.
- Say "proven" only once the goal's proof plan passed on the instance; "merged" is not "done".
- Leave out dependency-bot work unless it failed.
- Group goals by finish-list item where there are more than 5.
- Name the finish-list item in progress, and whether yesterday moved it.

## Where to look for more

Name each source and the tool that reaches it. The tools come from the MCP config the operator named
in `standup.mcpConfig`; nothing else is loaded.

| What            | Where                                | How to read it                |
| --------------- | ------------------------------------ | ----------------------------- |
| What landed     | `docs/feature-timeline.md` in this repo | The newest rows             |
| What is next    | `docs/finish-list.md` in this repo      | The first unticked item     |

Write no secret here. The MCP config holds what its servers need.

## Never

- Guess at a cause the record does not show.
- Report a goal as done because an agent said so: only its evidence says so.
