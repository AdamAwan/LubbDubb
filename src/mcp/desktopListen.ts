import { z } from 'zod';
import { goalIssue, goalOfPr, issueAddress, prAddress } from '../asks/lines.js';
import type { PrReadInputs } from '../asks/queue.js';
import { prOnYouReasons } from '../listen/prsOnYou.js';
import { listenSession, type ListenSession } from '../listen/featureSession.js';
import { prSkillOf, type ListenPolicy } from '../listen/policy.js';
import { prState } from '../pr/prHealth.js';
import { knownPrs, prView, replyView } from './worldRead.js';
import type { OpenPullRequest } from '../wire.js';
import type { AutoSendWhy, ListenItem } from '../types.js';
import type { DesktopToolFactory } from './desktopContext.js';
import { toolSchema } from './schema.js';
import { toolError, toolJson } from './protocol.js';

// → docs/spec/needs-you.md

const GOAL_CLOSING =
  'The session decides nothing on its own and ends by ' +
  'leaving a note on the goal with goal_instruct saying what was decided — that note is how the supervisor ' +
  'hears the outcome. When the operator corrected something the supervisor should have known, the note ' +
  'passes `gap` saying what was missing.';

const WAIT_NEXT = {
  item: 'Start a session or fork for it running `skill`, titled `title`, then call ask_wait again at once.',
  goal:
    'Start a session or fork for it running `skill`, titled `title`, and give it `why` as its opening context: ' +
    `the goal’s supervisor wants this talked through. ${GOAL_CLOSING} Then call ask_wait again at once.`,
  none: 'Nothing was sent. Call ask_wait again, saying nothing.',
};

function featureNext(session: ListenSession, item: ListenItem): string {
  const prefix = `Feature #${session.feature} ·`;
  const what =
    item.kind === 'goal'
      ? `the \`skill\` line, with \`why\` as its opening context and this closing: ${GOAL_CLOSING}`
      : 'the `skill` line';
  return (
    `This item is on Feature #${session.feature}’s work, so it goes to that feature’s one chat. Call ListAgents ` +
    `and look for a session whose title starts \`${prefix}\`. One: SendMessage it ${what} — and say in one ` +
    'line which chat took it. None: start a linked session titled `session.title` whose prompt is ' +
    `\`/lubbdubb:feature ${session.feature} chat\` followed by the item as above. Two: send to neither, start ` +
    'none, and say in one line that there are two, so the operator closes one. Where only a fork can be ' +
    'started, fork for this item alone, running `skill`, titled `title`, as for any item. Then call ask_wait ' +
    'again at once.'
  );
}

const PR_TITLE: Record<AutoSendWhy | 'sent', string> = {
  review: 'Review',
  ready: 'Ready',
  sent: 'Talk through',
};

function itemSkill(item: ListenItem, policy: ListenPolicy): { skill: string; title: string; why?: string } {
  if (item.kind === 'ask') return { skill: `/lubbdubb:next ${item.id} only`, title: `Talk through ask ${item.id}` };
  if (item.kind === 'goal') return { skill: item.skill, title: item.title, why: item.why };
  if (item.kind === 'prompt') return { skill: item.prompt.trim(), title: item.title };
  return { skill: `${prSkillOf(policy)} ${item.number}`, title: `${PR_TITLE[item.why ?? 'sent']} #${item.number}` };
}

export const askWait: DesktopToolFactory = (deps) => ({
  description:
    'Wait for what is sent to this chat — an ask (`id`) or a pull request (`number`) from the cockpit’s Needs ' +
    'you page, a pull request the harness sent by itself (`why`: review or ready), or a goal (`goal`) its ' +
    'supervisor wants talked through (`why`: the opening context), or a prompt (`prompt`) any other cockpit ' +
    'button sent. Returns at once when ' +
    'something is waiting; otherwise holds for up to ten minutes and returns `{ item: null }`, and the listen ' +
    'loop calls it again. An item comes with the `skill` line to run and the `title` to give its session; an ' +
    'item on a feature’s work also names `session`, the feature’s one chat it goes to. A ' +
    'newer ask_wait answers an older one with `superseded: true`. Each item is handed out once. Decides nothing.',
  inputSchema: toolSchema(z.object({})),
  handler: async () => {
    const result = await deps.listener.wait();
    if (result.superseded === true) return toolJson({ ...result, next: 'Another ask_wait took over. Stop here.' });
    if (result.item === null) return toolJson({ ...result, next: WAIT_NEXT.none });
    const item = result.item;
    const prs = deps.prInputs();
    const session = listenSession(item, {
      asks: item.kind === 'ask' ? deps.asks().queue : [],
      prs,
      issues: prs.world.issues,
      features: deps.store.features,
    });
    const skill = itemSkill(item, deps.listen());
    if (session !== null) return toolJson({ ...result, ...skill, session, next: featureNext(session, item) });
    return toolJson({ ...result, ...skill, next: item.kind === 'goal' ? WAIT_NEXT.goal : WAIT_NEXT.item });
  },
});

function deliversGoal(inputs: PrReadInputs, pr: OpenPullRequest): Record<string, unknown> | null {
  const ref = goalOfPr(inputs, pr.number);
  if (ref === null) return null;
  const issue = goalIssue(inputs, ref);
  const part = (inputs.planParts ?? []).find((p) => p.prNumber === pr.number);
  return {
    ref,
    title: issue?.title ?? null,
    url: issue === undefined ? null : (issueAddress(inputs, issue) ?? null),
    part: part === undefined ? null : { slug: part.slug, title: part.title },
  };
}

const PR_READ_NEXT =
  'Put this pull request in front of the operator: what it is, why it is on them (`onYou`), CI, and the ' +
  'review threads still open. Where the talk turns on the diff, read it in this checkout or hand the read ' +
  'to a subagent. Act only on their word, through pr_assign, description_read and description_check.';

function notOpen(inputs: PrReadInputs, n: number): string {
  const closed = (inputs.world.closedPullRequests ?? []).find((p) => p.number === n);
  return closed === undefined
    ? `The harness holds no open pull request #${n}. ${knownPrs(inputs.world)}`
    : `Pull request #${n} is ${prState(closed)}, not open — there is nothing on it to act on.`;
}

function describePr(inputs: PrReadInputs, pr: OpenPullRequest): Record<string, unknown> {
  return {
    ...prView(pr, inputs.world),
    url: pr.url ?? prAddress(inputs, pr.number) ?? null,
    body: pr.body ?? null,
    author: pr.author ?? null,
    observedAt: inputs.world.takenAt,
    ciVerdict: pr.ciVerdict,
    reviewThreads: (pr.reviewThreads ?? []).map((t) => ({
      id: t.id,
      author: t.author,
      state: t.state,
      path: t.path ?? null,
      line: t.line ?? null,
      body: t.body,
      replies: t.replies.map(replyView),
    })),
    attention: pr.attention,
    onYou: prOnYouReasons(pr),
    assignAsk: pr.assignAsk ?? null,
    goal: deliversGoal(inputs, pr),
  };
}

export const prRead: DesktopToolFactory = (deps) => ({
  description:
    'The harness’s record of one open pull request: title, body, branch, url, CI checks and the CI verdict, ' +
    'review threads with their replies, unresolved comments, `attention` with its reasons, why it is on the ' +
    'operator (`onYou`: review, call, comments, assign, describe), the reviewer ask (`assignAsk`), and the goal ' +
    'it delivers. Records nothing.',
  inputSchema: toolSchema(z.object({ number: z.number().describe('The pull request number, e.g. 212.') })),
  handler: (args) => {
    const n = args.number;
    if (typeof n !== 'number' || !Number.isInteger(n) || n <= 0)
      return toolError('number must be the pull request number, e.g. 212.');
    const inputs = deps.prInputs();
    const pr = inputs.world.pullRequests.find((p) => p.number === n);
    if (pr === undefined) return toolError(notOpen(inputs, n));
    return toolJson({ ...describePr(inputs, pr), next: PR_READ_NEXT });
  },
});
