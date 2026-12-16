---
name: lubbdubb-signals
description: This project's signals — company goals, customer usage, live bugs — with where each is, how long it stays fresh and what to keep of it. Use whenever you are acting as LubbDubb's signals turn, or as a feature supervisor reading this project's sources, in this repository.
---

# Signals for <YOUR PRODUCT>

You are refreshing the summaries LubbDubb keeps of this project's signals. The ranking turn and the
standup turn read those summaries instead of looking anything up, so what you keep is all they know.
Follow this where it speaks; where it is silent, use the built-in prompt's rules.

Replace every `<...>` and every example below with your team's own. Delete an example you do not
agree with rather than leaving it.

## The signals

One row per signal. The name is how the other skills (`lubbdubb-priorities`, `lubbdubb-standup`)
refer to it: lowercase words joined by hyphens, and never renamed lightly — a signal no refresh
returns for `signals.dropAfterDays` days is removed. The tools come from the MCP config the
operator named in `sources.mcpConfig`; nothing else is loaded.

| Name             | Where                                    | Query                                    | Fresh for | What to keep                                   |
| ---------------- | ---------------------------------------- | ---------------------------------------- | --------- | ---------------------------------------------- |
| `company-goals`  | <where they live, e.g. a shared doc>     | <how to find the current quarter's>      | 7 days    | <each objective in one line, with its owner>   |
| `feature-usage`  | <customer insights MCP, e.g. `insights`> | <query: weekly active accounts>          | 1 day     | <top features by use, and which are falling>   |
| `live-bugs`      | <application logs MCP, e.g. `logs`>      | <query: distinct customers, last 7 days> | 1 hour    | <each error with how many customers it hit>    |
| `customer-value` | <customer insights MCP>                  | <field: ARR, seats>                      | 7 days    | <the accounts that matter most, by label>      |
| `release-dates`  | <release calendar>                       | <how to tell what ships next>            | 1 day     | <the next release, its date and what is in it> |

A signal one script reads in full needs no turn: declare it as the script's `signal` in
`lubbdubb-sources/sources.json` (`{ "name", "freshForMinutes", "sinceMinutes", "args", "entriesBy" }`)
and LubbDubb runs the script on the pulse instead, its `summary` the headline and its rows, split
by their `feature` or `module` field, the entries. The turn is told to leave it out.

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

| Signal          | Split by | How to tell which feature or module a record concerns           |
| --------------- | -------- | --------------------------------------------------------------- |
| `live-bugs`     | module   | <e.g. the service name in the log line, mapped to its module>   |
| `feature-usage` | feature  | <e.g. the area tag, matching a Feature's title, and its number> |
| `company-goals` | —        | <unscoped: one entry for everyone, or just the summary>         |

## Narrowing to one feature

A feature supervisor reads the same sources, in full, for the feature it owns, through the tools the
operator listed in `sources.tools`. Say how to narrow each query to one feature:

| Source              | How to narrow it to one feature                                        |
| ------------------- | ---------------------------------------------------------------------- |
| <customer insights> | <filter by the feature's area tag, e.g. the Feature's title as `area`> |
| <application logs>  | <filter by the service or path the feature owns>                       |

A record a feature supervisor cites is named by <how your team names one, e.g. the log query's link
or the insight's id>, so the overseer can open it.

## What never goes in a summary

A summary is stored in LubbDubb's database and shown in its cockpit.

- No secret, token or connection string. The MCP config holds what its servers need.
- No person's or customer's personal details: no names, emails or account numbers of individuals.
  Name an account by <the label your team uses, e.g. its tier or its anonymised id>.
- <Anything else your team keeps out, e.g. revenue figures for a single customer.>
