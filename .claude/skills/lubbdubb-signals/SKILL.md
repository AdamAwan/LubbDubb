---
name: lubbdubb-signals
description: This project's signals — company goals, customer usage, live bugs — with where each is, how long it stays fresh and what to keep of it. Use whenever you are acting as LubbDubb's signals turn, or as a feature supervisor reading this project's sources, in this repository.
---

# Signals for LubbDubb

You are refreshing the summaries LubbDubb keeps of this project's signals. The ranking turn and the
standup turn read those summaries instead of looking anything up, so what you keep is all they know.
Follow this where it speaks; where it is silent, use the built-in prompt's rules.

## The signals

One row per signal. The name is how the other skills (`lubbdubb-priorities`, `lubbdubb-standup`)
refer to it: lowercase words joined by hyphens, and never renamed lightly — a signal no refresh
returns for `signals.dropAfterDays` days is removed. The tools come from the MCP config the
operator named in `sources.mcpConfig`; nothing else is loaded.

| Name            | Where                                           | Query                                           | Fresh for | What to keep                                                   |
| --------------- | ----------------------------------------------- | ----------------------------------------------- | --------- | -------------------------------------------------------------- |
| `company-goals` | `docs/mission.md` and `docs/roadmap.md`         | The mission's aims; each roadmap stage's status | 7 days    | Each unbuilt stage in one sentence, and which stage is started |
| `finish-list`   | `docs/finish-list.md`                           | The first unticked item, then the rest in order | 1 day     | The item in progress, and what its "Done means" still lacks    |
| `tool-usage`    | The `tool-usage` script (`lubbdubb-sources`)    | `tool` empty, the last 7 days                   | 1 day     | The most-called tools, and any with more than 10% refused      |
| `live-bugs`     | The `recent-errors` script (`lubbdubb-sources`) | `match` empty, the last 7 days                  | 1 hour    | Each kind of error with how many times it came                 |

`live-bugs` is kept by its script, not by you: `sources.json` declares it on `recent-errors`, so
LubbDubb runs the script on the pulse with no model turn, and your wake message lists it under
**Kept by a script**. Leave it out of your answer. Run by hand, read it as the row above says.

LubbDubb has no customers' accounts and no release calendar: it is merged to `v2` when ready, and
its one user is its operator. So there is no `customer-value` or `release-dates` signal.

Answer `freshForMinutes` from the "Fresh for" column: a day is 1440, a week 10080.

## Splitting a signal by feature or module

A signal that concerns parts of the product separately is answered as **entries**, one per feature
(by the Feature's number) or module (by the name your extension's `moduleOf` gives it), and one with
neither for what concerns everyone. The signal's `summary` is then a one-line headline. An entry whose
text changes wakes the supervisor that owns that feature or module, so keep an entry word for word
while nothing in it has changed.

Entries also reach review: a pull request's reviewers and its description check are handed the
entries on its goal's feature and module, and the unscoped ones, as evidence of how far the change
reaches and what it leaves out. So split by feature or module what a reviewer of that work would want
to know — who uses it, the live bugs and customer asks that sit on it — and keep a customer's or a
person's name out of an entry: a review finding is posted on the pull request.

| Signal          | Split by | How to tell which feature or module a record concerns            |
| --------------- | -------- | ---------------------------------------------------------------- |
| `live-bugs`     | module   | The error's `source`, which names the subsystem that recorded it |
| `tool-usage`    | —        | Unscoped: one entry for everyone                                 |
| `company-goals` | —        | Unscoped: one entry for everyone                                 |
| `finish-list`   | —        | Unscoped: one entry for everyone                                 |

## Narrowing to one feature

A feature supervisor reads the same sources, in full, for the feature it owns, through the tools the
operator listed in `sources.tools`. Say how to narrow each query to one feature:

| Source          | How to narrow it to one feature                          |
| --------------- | -------------------------------------------------------- |
| `tool-usage`    | `tool`: text the feature's tool names share              |
| `recent-errors` | `match`: text in the messages the feature's code records |
| The specs       | The spec that owns the feature, by `docs/README.md`      |

A record a feature supervisor cites is named by the script, its arguments and its period, or by a
spec's file and section, so the overseer can run or open it.

## What never goes in a summary

A summary is stored in LubbDubb's database and shown in its cockpit.

- No secret, token or connection string. The MCP config holds what its servers need.
- No person's or customer's personal details: no names, emails or account numbers of individuals.
  Name an account by <the label your team uses, e.g. its tier or its anonymised id>.
- No text from an error's detail beyond its message: a detail can carry a path, an issue's text or code.
