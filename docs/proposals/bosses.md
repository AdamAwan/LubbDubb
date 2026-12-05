# Proposal — bosses: ownership at every level

**Status: mostly built.** The FeatureBoss is built as the
[feature supervisor](../spec/22-feature-supervisor.md), the ModuleBoss as the
[module supervisor](../spec/24-module-supervisor.md), and the GoalBoss is the
[supervisor](../spec/02-supervisor.md). Both levels above a goal query the project's sources, the
signals turn wakes them when a source changes ([20](../spec/20-signals.md#who-it-wakes)), and a
question passed on to the overseer is recorded as a gap ([25](../spec/25-insights.md#gaps)). What is
left to build is in each spec's _Not built yet_. What follows is still open.

## Open questions

- **Sources for the fleet supervisor.** It owns news no module owns. Whether it queries sources too,
  or stays on the signals' summaries; today `sourcesFor` gives it none.
- **One allowlist or one per level.** A module supervisor may need sources a feature does not, such
  as company-wide error rates; today both read `sources.tools`.
- **Overriding a boss.** The overseer should be able to correct any boss's notes directly, and a
  correction there is also a gap. Today a feature's and a module's notes are shown read only.
- **Names and personas.** ModuleBoss, FeatureBoss and GoalBoss are placeholders; the levels may get
  personas, little characters.
