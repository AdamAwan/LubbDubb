---
name: setup-lubbdubb
description: Set up LubbDubb for a person from scratch — pick or create the repository it works on, learn how their team works, write a starting config, and scout their repository to write the project skills and any extension it needs. Use for "/setup-lubbdubb", "set up LubbDubb", "help me get started", "point LubbDubb at my repo", "configure the harness for my project", or when someone in a fresh clone asks what to do first. Safe to run again: it fills gaps in an existing setup rather than starting over.
argument-hint: '[path or URL of the repository to work on]'
---

# Set up LubbDubb

You are helping one person get LubbDubb working on **their** product. Run from the LubbDubb clone.
At the end they have:

| File                                 | Where                  | Holds                                                         |
| ------------------------------------ | ---------------------- | ------------------------------------------------------------- |
| `lubbdubb.config.json`               | this LubbDubb clone    | **Personal**: who they are, `repoRoot`, models, fleet size    |
| `lubbdubb.project.json`              | the target repo's root | **Team**: branch, tracker states, CI policy, environments     |
| `.claude/skills/<name>/`             | the target repo        | The project skills: how to test, watch and judge this product |
| an extension module (only if needed) | the target repo        | Project code LubbDubb calls at named slots                    |

Work through the steps in order. Keep each message short: the person is setting up a tool, not
reading a manual. Ask a few questions at a time with `AskUserQuestion`, each with your best guess
from scouting as the first, recommended option.

## Rules that hold the whole way

- **No secret is ever written to a file.** `GITHUB_TOKEN`, `AZURE_DEVOPS_PAT` and `LUBBDUBB_TOKEN`
  come from the environment. **Never set `ANTHROPIC_API_KEY`** anywhere to fix a login: it moves the
  whole fleet onto API billing. Fix the `claude` login instead.
- **Show before you write.** Print the JSON or the file and get a yes. Nothing is written to the
  target repo, and no repo is created, without the person agreeing.
- **Every key you write is a real key.** Check it against `lubbdubb.config.example.json` or
  `src/config/configFields*.ts`. A misspelled key is refused at boot or, worse, ignored.
- **Personal keys go in `lubbdubb.config.json`, team keys in `lubbdubb.project.json`.** `repoRoot`
  and `remoteValidation.tenants` may never be in the project file. Don't copy a key the project file
  already sets into the personal one: it freezes the team's value. → `docs/v1/02-configuration.md#the-project-layer`
- **Editing an existing file:** change only the keys you mean to, and keep its comments and order.
- **Lists replace, they don't merge.** A personal `environments` or `extensions` wipes the project's.
- **Prefer the lightest option**: a default over a key, a shell command over an extension, no skill
  over a skill that says nothing the built-in prompt doesn't.

## Step 0 — Check the machine

Run these and fix what fails before going on:

- `node --version` is at least 22.12; `git --version` works.
- `claude --version` works and the person is logged in. If not, they run `claude` once and log in.
- `node_modules` exists. If not, `npm ci` (slow: `better-sqlite3` is native).
- Read any existing `lubbdubb.config.json` here. If it exists, this is a re-run: say what is already
  set and only ask about what is missing.

## Step 1 — The target

The target is the repository and tracker LubbDubb works on. Ask which of these fits:

1. **"I have a repo checked out"** → get its path. Run `git -C <path> remote get-url origin`.
2. **"I have a repo but not here"** → get the URL, ask where to clone it, clone it.
3. **"I don't have one yet"** → offer, in this order:
   - **Try it on the mock first.** No target at all: copy `lubbdubb.config.example.json` to
     `lubbdubb.config.json` and stop after Step 7. The loop runs against an invented world with only
     their Claude login. Good for a first look; come back to this skill when they have a repo.
   - **Create one.** GitHub: `gh repo create <name> --private --clone` (or `gh api user/repos -f
name=<name> -F private=true`, then clone). Azure DevOps: `az repos create`. Ask for the name;
     never create a public repo unless they say so.
   - **Point it at LubbDubb itself** (dogfooding). `repoRoot` stays this clone.
4. **"Another tracker"** (GitLab, Jira, Linear…) → say plainly LubbDubb speaks GitHub and Azure DevOps
   only. Don't fall back to `fake` for a real repo: it would show an invented backlog as theirs.

From the remote URL work out the provider and the target:

| Remote                                               | `integrations`                                | Target keys                                                                 |
| ---------------------------------------------------- | --------------------------------------------- | --------------------------------------------------------------------------- |
| `github.com[:/]<owner>/<repo>`                       | `sourceControl: "github"`, `issues: "github"` | `github.owner`, `github.repo`                                               |
| `dev.azure.com/<org>/<project>/_git/<repo>` (or SSH) | `sourceControl: "azure"`, `issues: "azure"`   | `azureDevOps.organization`, `azureDevOps.project`, `azureDevOps.repository` |

Issues may live somewhere else from code (code on GitHub, work items on Azure Boards). Ask.

Then the **credential and identity**, checked live, not assumed:

- GitHub: `GITHUB_TOKEN` set in their shell (or `gh auth token` works). `gh api user --jq .login`
  gives the login → `userId`.
- Azure DevOps: `AZURE_DEVOPS_PAT` set, or `az account show` works. `userId` is their UPN (email).
- If the credential is missing, tell them how to set it in their shell profile. Don't paste it here.

Never guess `userId`. With `ownWorkOnly` on, pickup reads who added each watch tag, so a wrong login is
a fleet that picks nothing up and says nothing.

## Step 2 — Scout the repository

Read before asking, so every question comes with a guess. Spend a few minutes, not an hour. Look for:

| Look at                                                                                  | To learn                                                 |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `git symbolic-ref refs/remotes/origin/HEAD`, branch list                                 | the integration branch (`defaultBranch`)                 |
| `.github/workflows/*`, `azure-pipelines*.yml`, other CI files                            | check names (`ci.checks`), deploy jobs and their targets |
| `package.json` scripts, `Makefile`, `pyproject.toml`, `Cargo.toml`                       | how to build, test and start it; the toolchain           |
| how the app takes its port (`PORT`, `--port`, a config file)                             | `test-local`'s `record.mjs --port-env`, `localRun`       |
| Playwright / Cypress config                                                              | whether `test-local` can record a browser                |
| deploy scripts, Helm/Bicep/Terraform, environment names                                  | `environments`, `test-release`                           |
| telemetry: App Insights, Datadog, Sentry, Grafana, log queries                           | `watch-release`'s query, `appErrors`                     |
| existing `.claude/skills/`, `CLAUDE.md`, `lubbdubb.project.json`                         | what is already decided; never overwrite it silently     |
| `CODEOWNERS`, recent commit authors (`git shortlog -sn -50`)                             | solo or team (`ownWorkOnly`)                             |
| top-level folders, `docs/`, ADRs                                                         | modules, conventions, where requirements live            |
| tracker: GitHub labels (`gh api repos/<o>/<r>/labels`); Azure work item types and states | priority labels, states, item types                      |

Write down what you found as a short list. You'll show it in Step 3.

## Step 3 — Ask about their process

Show the scout list in a few lines, then ask. Each question maps to config; `config-map.md` beside
this file has the full table. Ask only what scouting couldn't answer, in rounds of up to four:

1. **Who works this repo?** Just them, or a team who may also run LubbDubb → `ownWorkOnly`.
2. **How does work start?** Tracker issues they tag, or prompts in the cockpit → `labelPrefix`, the
   watch tag. On Azure: which states mean ready / doing / in review / done / not planned.
3. **How do they rank work?** Priority labels, a board order, customer impact → `issuePriorityLabels`,
   `lubbdubb-priorities`.
4. **What must pass before merge?** Which CI checks matter, which are flaky, which aren't theirs to fix
   → `ci.checks`.
5. **Review:** should the fleet review its own PRs first? May drafted replies to reviewers go out
   unattended? Do people post Claude's review comments under their own accounts? Then have that
   Claude add a hidden marker such as `<!-- bot -->` to everything it posts (on Azure, a thread
   property works too), so Insights counts those comments as a bot's → `review.enabled`,
   `sendPrRepliesWithoutApproval`, `review.machineMarkers`, `review.machineThreadProperties`.
6. **After merge:** where does code go (environments, in order), how do they tell which commit is
   deployed, and what would they look at to know a change works? → `environments`, `test-release`,
   `watch-release`.
7. **How much to trust it at first?** → `maxConcurrentAgents` (start at 1), `supervisor.model`.
8. **What else do they read to decide what to build?** Customer calls, usage, goals docs →
   `lubbdubb-signals`, `lubbdubb-sources`, `sources.mcpConfig`. Fine to skip on day one.

## Step 4 — Decide and write the config

Pick defaults from the answers using `config-map.md`. Leave a key out when the default is right.
Show both files side by side, one line per key on why. Get a yes, then write.

A typical first `lubbdubb.config.json`:

```json
{
  "repoRoot": "/path/to/their/repo",
  "userId": "their-login",
  "maxConcurrentAgents": 1,
  "startPaused": true
}
```

A typical first `lubbdubb.project.json` (in the target repo):

```json
{
  "integrations": { "sourceControl": "github", "issues": "github" },
  "github": { "owner": "acme", "repo": "app" },
  "defaultBranch": "main",
  "ownWorkOnly": true,
  "ci": {
    "checks": [{ "match": "e2e*", "onFailure": "dispatch", "guidance": "Flaky: reproduce before editing tests." }]
  }
}
```

If they're the only person who will ever run it on this repo, putting everything in
`lubbdubb.config.json` is fine; say the project file is how a team would share it later.

`startPaused: true` is on purpose: the first boot shows what it would do before it does anything.
Step 7 removes it.

## Step 5 — Project skills in the target repo

These tell LubbDubb how **this product** is tested, watched and judged. The guide is
`docs/project-skills/README.md`; read it now. Each skill has a starting version in
`docs/project-skills/<name>/` with placeholders written `<LIKE THIS>`.

For each skill, in the README's suggested order (`lubbdubb-supervisor`, `proof-plan`, `test-local`,
`test-release`, `watch-release`, then `lubbdubb-signals`, `lubbdubb-priorities`, `lubbdubb-standup`,
`lubbdubb-sources`):

1. Decide if it's worth it. Skip it if scouting and answers give it nothing project-specific to say.
   Every skill is optional, and the built-in prompt covers the rest.
2. Copy the folder into `<target>/.claude/skills/<name>/`. If one already exists, show a diff and ask.
3. Replace every placeholder with what you scouted or were told. Where you truly don't know, ask. If
   they don't know either, delete that line rather than leave a placeholder.
4. For the scripts, fill in the real commands:
   - `test-local/scripts/record.mjs` — the start command, `--port-env`, a `--ready` URL, pages to visit.
   - `test-release/scripts/smoke.mjs` — the release URL and what a healthy answer looks like.
   - `watch-release/scripts/reading.mjs` — replace `runQuery()` with a real query against their
     telemetry. Until then every reading is `unknown`, which is honest; say so.
5. Run each script once by hand where you can, and show its JSON. It must keep the contract:
   `pass` / `fail` / `unknown`, and never `pass` with `seen` at 0. → `docs/spec/07-project-knowledge.md#the-script-contract`

LubbDubb's own filled-in copies in this clone's `.claude/skills/` are worked examples.

## Step 6 — Extensions, only if needed

An extension is project code LubbDubb calls at named slots. Most projects need none on day one.
Read `plugin/skills/extension/SKILL.md` for the slot table, and suggest one only when scouting found
a real need:

| Need found                                                        | Slot                           | Key that turns it on                               |
| ----------------------------------------------------------------- | ------------------------------ | -------------------------------------------------- |
| "which commit is deployed" needs their API, not one shell command | `deployedCommits`              | the environment's `"atExtension": true`            |
| telemetry needs code, not one query                               | `watchReading`, `appErrors`    | the environment's `watch` / `errors` blocks        |
| features aren't simply parent tickets                             | `featureOf`                    | `supervisor.featureExtension: true`                |
| code splits into modules with their own conventions docs          | `moduleOf`                     | `supervisor.moduleExtension: true`                 |
| validation needs a provisioned tenant                             | `ensureTenant`, `reseedTenant` | the environment's `validate.tenantExtension`       |
| reviews should be routed or posted their way                      | `routeReview`, `publishReview` | `review.routeExtension`, `review.publishExtension` |

If one fits: copy `plugin/skills/extension/starter.ts` to the target (e.g.
`tools/lubbdubb.extension.ts`), keep only the slots needed, write them, add the path to `extensions`
in `lubbdubb.project.json`, and set the key that turns it on. A bad extension refuses boot, which
Step 7 will show.

## Step 7 — Start it and check

1. `npm start` in this clone. Open the link it prints (it has the cockpit token).
2. Open **Needs you**. Each configuration check row is a real test against their world (credential,
   identity, provider). Fix every red row before going on.
3. Install the Claude Code plugin from the cockpit's **MCP** tab (the banner offers it).
4. Read the **Orchestrator** tab's Feed: supervisors decide while paused, nothing is dispatched.
5. Have them tag one small, clear issue with `<labelPrefix>-watch` (default `lubbdubb-watch`), press
   **Resume**, and watch it get appraised and planned.
6. Remove `startPaused` from `lubbdubb.config.json`.

## Step 8 — Hand over

Finish with a short summary:

- the files written, and where;
- the target repo files still to commit — offer to open a PR there, don't push without a yes;
- what was skipped and why (a skill with nothing to say, telemetry not wired yet);
- the next thing worth adding, one line. Usually: raise `maxConcurrentAgents` once they trust it.

Point to `docs/operating.md` for how to run the harness day to day.
