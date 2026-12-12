import { join } from 'node:path';
import { recordingInstructions } from '../recording.js';
import type {
  LocalRun,
  LocalValidation,
  LocalValidationFinding,
  Plan,
  PlanPart,
  ValidationCheck,
} from '../../types.js';

// → docs/spec/validation.md#local-validation

interface ValidationBrief {
  issue: { number: number; title: string; body: string | null };
  plan: Plan | null;
  parts: PlanPart[];
  checks: ValidationCheck[];
  run: LocalRun;
  base: string | null;
  instruction: string;
  setup: string;
  outputDir: string;
  browserKey: string | null;
  auto: boolean;
  merges: string[];
}

function said(value: string | null | undefined): string | null {
  const text = (value ?? '').trim();
  return text === '' ? null : text;
}

function goalSection(issue: ValidationBrief['issue']): string {
  const body = said(issue.body);
  return `## The goal — #${issue.number} ${issue.title}\n\n${body ?? '_The ticket carries no description._'}\n`;
}

function planSection(plan: Plan | null, parts: PlanPart[]): string {
  if (plan === null) return `## The plan\n\nThere is no delivery plan for this goal. Read the diff instead.\n`;
  const lines = [`## The plan — ${plan.title}\n`];
  const approach = said(plan.approach);
  const verification = said(plan.verification);
  if (approach !== null) lines.push(`${approach}\n`);
  if (parts.length > 0)
    lines.push(
      `Its parts, in order:\n\n${parts
        .map((part) => `${String(part.seq)}. **${part.title}** — ${said(part.acceptance) ?? 'no acceptance stated'}`)
        .join('\n')}\n`,
    );
  if (verification !== null)
    lines.push(`The planner said the whole thing is verified like this:\n\n> ${quote(verification)}\n`);
  return lines.join('\n');
}

function quote(text: string): string {
  return text.replace(/\n/g, '\n> ');
}

function checksSection(checks: ValidationCheck[]): string {
  if (checks.length === 0) return '';
  const rows = checks
    .map(
      (check) =>
        `### ${check.letter} — ${check.title}\n\n${check.do}\n\n**A pass looks like:** ${check.expect}` +
        (check.proof === null ? '' : `\n\n**And it has to hand back:** ${check.proof}`),
    )
    .join('\n\n');
  return (
    `## What the operator already says this goal has to satisfy\n\n` +
    `These are the goal's validation checks. They are the sharpest statement of intent anybody has written, so ` +
    `read them and let them shape your plan — a check that can be run against what is up now is worth running.\n\n` +
    `**You are not recording readings against them.** They are checked against the delivered goal by whoever ` +
    `runs them, and this goal is not delivered. You have no tool that could write one, which is deliberate.\n\n${rows}\n`
  );
}

function environmentSection(brief: ValidationBrief): string {
  const url = said(brief.run.url);
  const lines = [
    `## The environment\n`,
    `The harness is bringing this goal's code up in the machine's one dev environment. Its **session** is not ` +
      `yours to start, stop, restart or message — the operator is very likely watching it. Its **state** is ` +
      `yours to set up for your plan.\n`,
    `| | |\n| --- | --- |\n` +
      `| Application | ${url ?? '_no URL is configured — ask `local_run_read` what ports came up_'} |\n` +
      `| Checkout | \`${brief.run.dir}\` |\n` +
      `| Branch | \`${brief.run.ref}\`${brief.base === null ? '' : ` (cut from \`${brief.base}\`)`} |\n` +
      `| Commit | \`${brief.run.commit ?? 'unrecorded'}\` |\n` +
      `| When you were dispatched it was | ${brief.run.status} |\n`,
  ];
  const instruction = said(brief.instruction);
  if (instruction !== null) lines.push(`### What the operator says about reaching it\n\n${instruction}\n`);
  const setup = said(brief.setup);
  if (setup !== null) lines.push(`### What the operator says about setting it up\n\n${setup}\n`);
  return lines.join('\n');
}

function browserSection(browserKey: string | null, outputDir: string): string {
  if (browserKey === null)
    return (
      `### There is no browser\n\n` +
      `This deployment has configured none, so you cannot open a page. Validate what you can through the API, ` +
      `the database and the logs, and report \`blocked\` for any step that genuinely needs a screen — do not ` +
      `describe a page you did not see.\n`
    );
  return (
    `### The browser\n\n` +
    `You **should** have one, on the \`${browserKey}\` MCP server. It opens in a window the operator can watch, ` +
    `and it keeps its profile between runs — so a login somebody completed last time is probably still good.\n\n` +
    `**Check that before you plan around it.** That sentence is read off this deployment's configuration and ` +
    `not off anything anybody looked at: the server is fetched and launched at the same moment you are, so it ` +
    `can be missing because the machine is offline, because the package is blocked, or because there is no ` +
    `browser installed for it to drive — and the last of those does not surface until the first page you try ` +
    `to open. If the \`${browserKey}\` tools are not there, or a navigation fails in a way that is about the ` +
    `browser rather than about the application, **that is not a finding about this goal**: report \`blocked\`, ` +
    `say the browser was unavailable and name it. Do not report \`failed\` — a failure dispatches an agent to ` +
    `fix a defect, and there is no defect here.\n\n` +
    `Save a screenshot of anything you report, into \`${outputDir}\`. They are drawn beside your findings on ` +
    `the goal's page, and a finding with a picture is one nobody has to reproduce to believe.\n\n` +
    recordingInstructions(browserKey, {
      where: 'the directory above',
      chapter: "the check's letter where it serves one",
    })
  );
}

function rulesSection(outputDir: string): string {
  return (
    `## How this run goes\n\n` +
    `1. **Write the plan first, before the environment is up.** A bring-up takes minutes and you are dispatched ` +
    `at the start of it, so the wait is free if you spend it reading the diff. Call \`local_validation_plan\` ` +
    `with a test plan for *these changes*: what behaviour to exercise, the exact steps, and what a pass looks ` +
    `like for each. It lands on the goal's page the moment you send it.\n` +
    `Pass \`setup\` with it: the flags, configuration and data the plan needs, and how you will create them — ` +
    `the environment will often come up without them.\n` +
    `2. **Then wait for the environment.** Poll \`local_run_read\` until it says \`running\`, then open the ` +
    `application yourself.\n` +
    `3. **Set up what the plan needs.** Turn the flag on, enable the module, create the records — by any means ` +
    `the project offers: the application's UI and APIs, reads and writes straight against the local store, ` +
    `the project's own scripts and skills, fixture files you upload. Keep a list of every change as you make ` +
    `it, and of any state the plan relies on that was already there when you arrived. A set-up step that ` +
    `fails because of the change under test is a finding — that is \`failed\`, not \`blocked\`.\n` +
    `4. **Run the plan, one step at a time.** Batching unverified steps produces output you cannot trust — each ` +
    `step's result is what tells you whether the next one means anything.\n` +
    `5. **Report once**, with \`local_validation_report\`, listing every state change you made under ` +
    `\`setup\` — a pass is judged against the setup that produced it.\n\n` +
    `### What is not evidence\n\n` +
    `\`running\` means the session that brought the environment up did not fail. A port answering means ` +
    `something accepted a connection. **Neither says the application works**, and reporting a pass on the ` +
    `strength of either is the one outcome this whole feature exists to prevent. Open the page and look.\n\n` +
    `### Where you would ask a person\n\n` +
    `This repository's own testing skills are written for somebody sitting at the keyboard, and they will tell ` +
    `you to ask when a step is ambiguous or a credential is missing. **Follow them otherwise, but there is ` +
    `nobody to ask.** Record that step as a blocked one in your report and carry on with the rest — a run that ` +
    `answers most of the plan and says plainly what it could not reach is worth far more than one that stops.\n\n` +
    `### And what you do not do\n\n` +
    `- **Change no code.** No commits, no pushes, no edits to the checkout. It is read-only, and it is the ` +
    `thing being validated. Set-up scripts and fixtures you write go in \`${join(outputDir, 'setup')}\` — ` +
    `never the repository, nor loose in the directory above, where they would be shown as evidence. If the ` +
    `fix is obvious, say so in the finding — an agent is dispatched to make it.\n` +
    `- **Do not start, stop or restart the environment's session.** State changes go through the running ` +
    `application or its store.\n` +
    `- **Do not work around a failure to make a step pass.** A workaround that skips the broken thing is the ` +
    `test not being run. If the block is the bug, that *is* the result.\n` +
    `- **Do not report \`passed\` for something you did not exercise.** \`blocked\` is a right answer.\n`
  );
}

function toolsSection(): string {
  return (
    `## Your tools\n\n` +
    `- \`local_validation_plan\` — record the test plan and its set-up. Once, up front.\n` +
    `- \`local_run_read\` — what the environment is doing right now: status, URL, the ports it holds, and the ` +
    `tail of the session bringing it up. Read it rather than guessing, and read it again rather than ` +
    `remembering.\n` +
    `- \`local_validation_report\` — \`passed\`, \`failed\` or \`blocked\` (or \`skipped\`, only where told), with a summary, every state ` +
    `change you made, and, for a failure, the findings. This ends the run.\n`
  );
}

function autoSection(auto: boolean, merges: string[]): string {
  if (!auto) return '';
  const diff =
    merges.length === 0
      ? `Read the diff before anything else.`
      : `This goal has already merged, so the checkout is the integration branch and its own diff is in ` +
        `the merge commits: ${merges.map((sha) => `\`${sha}\``).join(', ')} — read them with \`git show\` ` +
        `before anything else. A failure here dispatches no fix, so say in the summary what to fix.`;
  return (
    `## Nobody asked for this one\n\n` +
    `The harness started this validation on its own, because the goal's work is finished. ${diff} ` +
    `If it changes nothing a user could see or do — a refactor, tests, build or internal tooling, a ` +
    `change only another service would notice — report \`skipped\` straight away with one sentence ` +
    `saying why, and do not drive the application. If any of it reaches a user, run the plan as usual.\n`
  );
}

export function localValidationBriefing(brief: ValidationBrief): string {
  return [
    '\n\n---\n',
    goalSection(brief.issue),
    planSection(brief.plan, brief.parts),
    checksSection(brief.checks),
    environmentSection(brief),
    browserSection(brief.browserKey, brief.outputDir),
    rulesSection(brief.outputDir),
    toolsSection(),
    autoSection(brief.auto, brief.merges),
  ]
    .filter((section) => section !== '')
    .join('\n');
}

const SEVERITY_WORD: Record<string, string> = {
  blocker: 'Blocker',
  defect: 'Defect',
  nit: 'Nit',
};

export function findingItem(finding: LocalValidationFinding, index: number): string {
  const where = finding.url === null ? '' : `\n\n  Found on: ${finding.url}`;
  const shot =
    finding.screenshot === null
      ? ''
      : `\n\n  Screenshot: \`${finding.screenshot}\` (in the goal's validation directory)`;
  return `${String(index + 1)}. **${SEVERITY_WORD[finding.severity] ?? finding.severity} — ${finding.title}**\n\n  ${finding.detail.replace(/\n/g, '\n  ')}${where}${shot}`;
}

export function localValidationFixBriefing(row: LocalValidation, run: LocalRun | null): string {
  const lines = [
    `\n\n---\n`,
    `## What was found\n`,
    `An agent brought this goal's code up on the operator's machine, ran a test plan against it and reported ` +
      `**failed**. Its account:\n`,
    `> ${quote(row.summary ?? '(no summary was recorded)')}\n`,
    `### The findings\n`,
  ];
  for (const [index, finding] of row.findings.entries()) lines.push(`${findingItem(finding, index)}\n`);
  if (row.plan !== null) lines.push(`### The plan it ran\n\n${row.plan}\n`);
  if (row.setup.length > 0)
    lines.push(
      `### What it set up first\n\nThe environment's state was changed before the plan ran — reproduce against ` +
        `the same:\n\n${row.setup.map((change) => `- ${change.replace(/\n/g, '\n  ')}`).join('\n')}\n`,
    );
  lines.push(
    `## What you are being asked to do\n\n` +
      `Fix these on \`${row.ref}\`, which is the branch that was validated. Commit and push there.\n\n` +
      `- **A finding may be wrong.** The agent could not ask anybody, and it was reading a running application ` +
      `rather than the intent. If one describes behaviour that is correct, say so and leave it — do not change ` +
      `working code to satisfy it.\n` +
      `- **The environment may still be up** at ${run?.url ?? 'the configured URL'}, but it is the operator's ` +
      `and not yours: do not start, stop or restart it, and do not expect your changes to be in it.\n` +
      `- **Do not open a pull request.** If this branch has one, your push reaches it; if it has not, opening ` +
      `one is the part's own job and not this dispatch's.\n`,
  );
  return lines.join('\n');
}
