---
name: lubbdubb-priorities
description: This project's policy for ordering the work LubbDubb's agents pick up next — which signals to weigh, where to find them, and how much each counts. Use whenever you are acting as LubbDubb's priorities turn in this repository.
---

# Ordering work in <YOUR PRODUCT>

You are ordering the work waiting for a free agent. This is your team's policy for it. Follow it
where it speaks; where it is silent, use the built-in prompt's rules.

It is advice only. It changes the order and nothing else: caps, holds and approvals apply unchanged.

Replace every `<...>` and every example below with your team's own. Delete an example you do not
agree with rather than leaving it.

## Where the signals are

Name each source and the tool that reaches it. The tools come from the MCP config the operator named
in `priorities.mcpConfig`; nothing else is loaded.

| Signal                       | Where                                    | How to read it                           |
| ---------------------------- | ---------------------------------------- | ---------------------------------------- |
| Customers hitting a bug      | <application logs MCP, e.g. `logs`>      | <query: distinct customers, last 7 days> |
| Feature usage on live        | <customer insights MCP, e.g. `insights`> | <query: weekly active accounts>          |
| Customer value and size      | <customer insights MCP>                  | <field: ARR, seats>                      |
| Company goals and objectives | <where they live, e.g. a shared doc>     | <how to find the current quarter's>      |
| Release dates                | <release calendar>                       | <how to tell what ships next>            |

Write no secret here. The MCP config holds what its servers need.

## How much each counts

- <The operator's priority flag wins unless a live regression affects more than N customers.>
- <Finishing a goal beats starting one.>
- <Merged but unverified work goes first in the two days before a release.>
- <A bug hit by a top-20 account beats a feature for an objective.>

## Never

- <Put work for a paused customer ahead of anything.>
