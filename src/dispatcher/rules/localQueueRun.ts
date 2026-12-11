import { join } from 'node:path';
import { issueOriginRef } from '../../issueOrigins.js';
import { localQueueOrigin } from '../../localQueue/desk.js';
import { checkoutBasis } from '../../localQueue/goalPrs.js';
import { validationGoalDir } from '../../validation/resources.js';
import type { LocalQueueEntry, ProofItem } from '../../types.js';
import type { RawAction, StageContext } from './context.js';
import { readOnlyDispatch } from './readOnlyDispatch.js';

// → docs/spec/37-the-local-queue.md#running-the-head, docs/spec/42-previews.md#running-it

export function localQueueRun(s: StageContext): void {
  const run = s.localQueueRun;
  if (run === null) return;
  const { entry, items, title, show, skill } = run;
  const basis = checkoutBasis({ entry, prs: run.prs, landings: run.landings, integrationBranch: s.defaultBranch });
  const origin = localQueueOrigin(entry);
  if (s.activeOrigins.has(origin) || entry.commit === null) return;
  const branch = `local/issue/${entry.goal}/${entry.runId ?? entry.id}`;
  const preview = entry.kind === 'preview';
  const name = preview ? `Preview #${entry.goal} locally` : `Test #${entry.goal} locally`;
  const captures = validationGoalDir(s.validationRoot, issueOriginRef('root', entry.goal));
  const reason = `#${entry.goal} is at the head of the local queue: ${entry.why}`;
  s.candidates.push({
    origin,
    rule: 'local-queue-run',
    title: name,
    kind: 'code',
    branch,
    reason,
    action: {
      type: 'dispatch_code_agent',
      ...readOnlyDispatch(branch, entry.commit),
      title: name,
      prompt: `${preview ? previewBrief(entry, show, skill, captures) : localQueueBrief(entry, items, skill, captures)}\n\n## What the checkout holds\n\n${basis}`,
      originRef: origin,
      originTitle: title,
      rule: 'local-queue-run',
      reason,
    } satisfies RawAction,
  });
}

function checkoutLine(entry: LocalQueueEntry): string {
  const merged = entry.commit !== entry.head && entry.integration !== null;
  return `Your checkout is detached at \`${entry.commit ?? ''}\`: \`${entry.ref}\`${merged ? ` with the integration branch (\`${entry.integration ?? ''}\`) merged in` : ''}. Do not commit or push.`;
}

const ONE_ENVIRONMENT =
  '- There is only one environment and you hold it. Start the product on the port the project uses, never a second copy.';
const REPORT_STEPS =
  '- Report each step as you reach it with `local_queue_step` (check out, start, sign in, driving the plan, report). ' +
  'The harness kills a run that goes quiet, so a long wait is a step worth reporting.';

function previewBrief(entry: LocalQueueEntry, show: string | null, skill: string, captures: string): string {
  const id = entry.runId ?? entry.id;
  return [
    `You are previewing goal #${entry.goal} on this machine's one local environment, for LubbDubb's local queue.`,
    'A preview is for people: screenshots and a video of the change, for whoever reviews and describes the pull ' +
      'request. It proves nothing and is not a test of the proof plan.',
    '',
    checkoutLine(entry),
    '',
    `Use the project's \`${skill}\` skill to start and drive the product, and show this:`,
    '',
    show === null || show.trim() === '' ? '- What the diff changes that a person can see.' : `- ${show.trim()}`,
    '',
    '## The rules of the run',
    '',
    ONE_ENVIRONMENT,
    REPORT_STEPS,
    `- Save the video and screenshots under \`${join(captures, id, 'preview')}\` (the \`${skill}\` script's \`--out\`; create it). ` +
      'Record one video of the flow, and take a screenshot at each point worth seeing: each page, each state, the end.',
    '- Do not call `evidence_record`: a preview records no evidence.',
    '- Finish with `local_queue_report`: `passed` when you showed what was asked, `failed` when the product would not ' +
      'show it (an error, a broken flow: say where), `skipped` when there was nothing to see. Then stop what you started and end your turn.',
  ].join('\n');
}

function localQueueBrief(entry: LocalQueueEntry, items: readonly ProofItem[], skill: string, captures: string): string {
  const id = entry.runId ?? entry.id;
  const list =
    items.length === 0
      ? ['- The goal has no `local` proof items named. Drive the change the way its diff suggests, and report.']
      : items.map((i) => `- \`${i.id}\`: ${i.what}. How: ${i.how}. Passes when: ${i.passWhen}.`);
  return [
    `You are testing goal #${entry.goal} on this machine's one local environment, for LubbDubb's local queue.`,
    '',
    checkoutLine(entry),
    '',
    `Run the project's \`${skill}\` skill against these items:`,
    '',
    ...list,
    '',
    '## The rules of the run',
    '',
    ONE_ENVIRONMENT,
    REPORT_STEPS,
    '- Record each item with `evidence_record`, one call per item, whether it passed or not.',
    `- Save each item's video and screenshots under \`${join(captures, id, '<item id>')}\` (the \`${skill}\` script's \`--out\`; create it). ` +
      'The Local tab shows everything saved there, so take a screenshot at each point worth seeing, not only the end.',
    `- Pass the item's video, named relative to \`${captures}\` (\`${id}/<item id>/<file>\`), as \`capture\`.`,
    '- Finish with `local_queue_report`: `passed`, `failed`, or `skipped` when nothing a user can see changed. Then stop what you started and end your turn.',
  ].join('\n');
}
