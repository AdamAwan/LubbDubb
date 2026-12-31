import type { Config } from './config/config.js';
import { workItemBodyField } from './integrations/azure/workItemBody.js';
import type { Store } from './store/store.js';
import type { IssueInstruction } from './types.js';

// → docs/spec/issue-pickup.md

export const MAX_INSTRUCTION = 4000;

export function ticketAmendCommands(config: Config, issueNumber: number): string | null {
  const provider = config.integrations.issues;
  if (provider === 'github' && config.github) {
    const slug = `${config.github.owner}/${config.github.repo}`;
    return (
      `Read what it says now, then write the amended body from a file — never from an inline ` +
      `string, which mangles the markdown:\n\n` +
      `  gh issue view ${issueNumber} -R ${slug} --json body -q .body > /tmp/issue-${issueNumber}.md\n` +
      `  # edit /tmp/issue-${issueNumber}.md\n` +
      `  gh issue edit ${issueNumber} -R ${slug} --body-file /tmp/issue-${issueNumber}.md`
    );
  }
  if (provider === 'azure' && config.azureDevOps) {
    const { organization, project } = config.azureDevOps;
    const org = `https://dev.azure.com/${organization}`;
    return (
      `Read what it says now, then write the amended body back to the field that holds it — in project ` +
      `"${project}", organization "${organization}":\n\n` +
      `  az boards work-item show --org ${org} --id ${issueNumber} --query fields\n` +
      `  az boards work-item update --org ${org} --id ${issueNumber} --fields "<field>=<the amended body>"\n\n` +
      `The field is \`${workItemBodyField('Bug')}\` when \`System.WorkItemType\` is Bug, and ` +
      `\`${workItemBodyField('')}\` for any other type. Read every field, not only that one — prose can ` +
      `sit in acceptance criteria or a custom field too. The body is HTML, so keep the markup that is ` +
      `already in it.`
    );
  }
  return null;
}

function quoted(instructions: readonly IssueInstruction[]): string {
  return instructions
    .map((i) => `> ${i.text.replace(/\n/g, '\n> ')}\n>\n> — ${i.by ?? 'the operator'}, ${i.createdAt}`)
    .join('\n\n');
}

function supervisorNote(instructions: readonly IssueInstruction[]): string {
  return [
    '---',
    '',
    '## What a supervisor above this goal has settled',
    '',
    'An agent before you was stopped, and this is the answer it was given, oldest first:',
    '',
    quoted(instructions),
    '',
    'Work to it. It is not the operator’s word: it changes nothing the ticket asks for, so never edit the ticket to ' +
      'match it. Where the ticket or the code contradicts it, `escalate` and say so.',
  ].join('\n');
}

/** What stands on a goal for its next agent: the operator's word, which wins, apart from a supervisor's, which does not. */
export function operatorInstructionsNote(instructions: IssueInstruction[], amend: string | null): string {
  const supervisors = instructions.filter((i) => (i.by ?? null) !== null);
  const operators = instructions.filter((i) => (i.by ?? null) === null);
  return [
    ...(operators.length === 0 ? [] : [operatorNote(operators, amend)]),
    ...(supervisors.length === 0 ? [] : [supervisorNote(supervisors)]),
  ].join('\n\n');
}

function operatorNote(instructions: readonly IssueInstruction[], amend: string | null): string {
  const ticket = amend
    ? `**Update the ticket when an instruction changes what the goal asks for**, so the ticket stays ` +
      `the record of it: the next agent, the assessor and every human after the run read the ticket ` +
      `and cannot see this prompt. Add to it or correct it — do not rewrite what is still true — and ` +
      `leave it alone for an instruction that only says *how* to do work it already asks for. ` +
      `${amend}`
    : `This deployment has no issue tracker to update, so say what the goal now asks for in your ` +
      `conclude_work note instead — that note is the only record anything after you will read.`;
  return [
    '---',
    '',
    '## What the operator has asked for on this goal',
    '',
    `The operator has${instructions.length === 1 ? '' : `, ${instructions.length} times,`} ` +
      'written on this goal since the last agent concluded it. In their words, oldest first:',
    '',
    quoted(instructions),
    '',
    'These are **instructions**, not a report to be weighed: they are what the goal asks for now, and ' +
      'where they disagree with the ticket, the plan or an earlier agent’s note, they win. Do them as ' +
      'part of this dispatch — they are not a separate task and nothing else is scheduled for them.',
    '',
    ticket,
    '',
    'They stand until an agent concludes this goal, and calling conclude_work settles all of them at ' +
      'once. So say in that note what you did with each one: one you decided against, or could not do, ' +
      'is one nobody will ever be told about otherwise.',
  ].join('\n');
}

type InstructionListener = (instruction: IssueInstruction) => void;

const instructionListeners = new WeakMap<object, InstructionListener[]>();

/** Hears every instruction `writeGoalInstruction` writes on this store. → docs/spec/reaching-the-operator.md#the-answer */
export function onGoalInstruction(store: GoalInstructionStore, listener: InstructionListener): void {
  instructionListeners.set(store, [...(instructionListeners.get(store) ?? []), listener]);
}

export function writeGoalInstruction(
  store: GoalInstructionStore,
  originRef: string,
  text: string,
): { instruction: IssueInstruction } {
  const instruction = store.instructions.addIssueInstruction({ originRef, text });
  store.verdicts.clearDelivery(originRef);
  for (const listener of instructionListeners.get(store) ?? []) listener(instruction);
  return { instruction };
}

export function withdrawGoalInstruction(
  store: GoalInstructionStore,
  originRef: string,
  id: string,
): { ok: false } | { ok: true; standing: number } {
  if (!store.instructions.withdrawInstruction(id)) return { ok: false };
  const standing = store.instructions.listStandingInstructions(originRef);
  const conclusion = store.verdicts.getIssueConclusion(originRef);
  if (standing.length === 0 && conclusion?.by === 'operator' && conclusion.verdict === 'more_work')
    store.verdicts.clearIssueConclusion(originRef);
  return { ok: true, standing: standing.length };
}

type GoalInstructionStore = Pick<Store, 'instructions' | 'verdicts'>;
