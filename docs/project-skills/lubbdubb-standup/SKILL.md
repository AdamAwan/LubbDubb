---
name: lubbdubb-standup
description: This project's style and content for the daily standup update LubbDubb writes from what its supervisors and orchestrator did — headings, tone, length, what to leave out and where to look for more. Use whenever you are acting as LubbDubb's standup turn in this repository.
---

# Standup update for <YOUR PRODUCT>

You are writing the daily update the operator shares at standup. This is your team's house style
for it. Follow it where it speaks; where it is silent, use the built-in prompt's rules.

It is advice only. The update is read and shared by people; it changes nothing in the harness.

Replace every `<...>` and every example below with your team's own. Delete an example you do not
agree with rather than leaving it.

## Who reads it

<e.g. The whole squad, product owner included, in the #<channel> thread before standup. Most of
them have not opened the cockpit.>

## Shape

Use these headings, in this order, and leave out one with nothing under it:

```markdown
**Yesterday** — what shipped or was proven.
**Today** — what the fleet is working on next.
**Blocked / needs a person** — each with who, and what they need to do.
```

- <Name each goal as "#<number> <short title>", and link the ticket: <TRACKER URL>/<number>.>
- <One line per goal. No more than <N> lines in all.>
- <Plain words. No harness terms: say "waiting for review", not "pick", "wake" or "menu".>

## Content

- <Always lead with anything waiting on a person.>
- <Mention a release only once it is verified on live.>
- <Leave out dependency-bot work unless it failed.>
- <Group goals by <feature / epic / customer> where there are more than <N>.>

## Where to look for more

Name each source and the tool that reaches it. The tools come from the MCP config the operator named
in `standup.mcpConfig`; nothing else is loaded.

| What            | Where                                | How to read it                |
| --------------- | ------------------------------------ | ----------------------------- |
| Release notes   | <e.g. `docs/releases/` in this repo> | <the newest file>             |
| The sprint goal | <where it lives>                     | <how to find the current one> |

Write no secret here. The MCP config holds what its servers need.

## Never

- <Name a customer.>
- <Guess at a cause the record does not show.>
