---
summary: '`/setup-lubbdubb`, and where the harness points a new operator at it'
owns:
  - src/setup/skill.ts
  - .claude/skills/setup-lubbdubb/**
---

# 33 — The setup skill

`/setup-lubbdubb` (`.claude/skills/setup-lubbdubb/SKILL.md`) is the guided way to set LubbDubb up,
run with Claude Code in a LubbDubb clone. What it does is in the skill and in
[07](07-project-knowledge.md#setting-a-project-up). This document owns the two places the harness
itself points a new operator at it. Both add to v1's setup surface ([v1 26](../v1/26-setup.md)) and
change nothing in its checks.

## Invariants

- **The skill is offered only from an install that carries it.** `setupSkillIn` (`src/setup/skill.ts`) answers null unless `.claude/skills/setup-lubbdubb/SKILL.md` is under the install root, so no surface names a skill that is not there to run. → [§](#where-it-runs) · `test/setupSkill.test.ts`
- **Boot names the skill only while there is no config file.** Once a file exists the line is gone; it is a first-run nudge, not a standing reminder. → [§](#at-boot) · `test/setupSkill.test.ts`
- **The `pointed` row opens the setup panel, the one place the link is drawn.** Its `sheet` fix routes the row to `openPanel('setup')`; every other setup check opens Config values. → [§](#in-the-cockpit) · `test/setupSkill.test.ts`
- **The offer is a link, never a gate.** Neither surface blocks a start, a pulse or the two-question setup beside it. → [§](#in-the-cockpit) · `test/setupSkill.test.ts`

## Where it runs

The skill runs in LubbDubb's own install, not in the project: it writes the operator's
`lubbdubb.config.json` there and reads the starting set from `docs/project-skills/`. So the folder
both surfaces name is `installRoot()` (`src/selfUpdate/buildStanding.ts`), never `repoRoot`. A
build that has no install root, or was installed without the skill, offers nothing.

## At boot

With no config file, `npm start` prints one line after the cockpit's address
(`setupBootLine`, `src/setup/skill.ts`):

```
[lubbdubb] no config file yet — for a guided setup, open Claude Code in <install> and run /setup-lubbdubb
```

## In the cockpit

The setup reading carries `setupSkill`, `{ folder, prompt }` or null, beside `prefill`. The
**Point it at a project** panel (`SetupPanel`, the console panel `setup`), which the `pointed` row
opens ([v1 26](../v1/26-setup.md)) — `configDestination` (`web/src/console/askRows.ts`) sends a
check whose fix is a `sheet` there rather than to Config values — draws it
above its two questions as a **Set it up with Claude Code** link: a deep link into the operator's
own Claude Code at that folder, with the prompt ready to send. The two questions stay; the link is
for an operator who would rather be walked through it.
