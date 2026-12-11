import { z } from 'zod';
import { issueOriginId, issueSubtreeNumber } from '../../issueOrigins.js';
import { issueOrigin } from '../../plans/planning.js';
import { toolSchema } from '../schema.js';
import { prTitleFields, renderPrTitle } from '../../pr/prTitle.js';
import { PR_BODY, prBodyRefusal } from '../../pr/prBody.js';
import { renderPrFooter } from '../../pr/prFooter.js';
import { renderPlanBlock } from '../../pr/prPlanBlock.js';
import { openPrFailure, resolveOpenPr } from '../openPr.js';
import { linkPrWorkItem } from '../../pr/prWorkItemDesk.js';
import { seedPrWatch } from '../../pr/prWatchDesk.js';
import { toolError, type McpTool } from '../protocol.js';
import type { PrRefStyle } from '../../pr/prRef.js';
import type { McpToolDeps, ToolFactory } from './context.js';

// → docs/spec/tool-channel.md

function prRefGuidance(style: PrRefStyle): string {
  return style === '!'
    ? 'If you name another pull request in it — the one your work stacks on, say — write it as `!12`, ' +
        'not `#12`: this provider reads `#12` as work item 12, so the wrong sigil links to an unrelated ticket.'
    : 'If you name another pull request in it — the one your work stacks on, say — write it as `#12`.';
}

function openPrInput(prRefStyle: PrRefStyle): McpTool['inputSchema'] {
  return toolSchema(
    z.object({
      summary: z
        .string()
        .describe(
          'What the change does, in a few words — it becomes the title. Not a sentence and not a ' +
            'restatement of the issue: "sync cursor table", not "This PR adds a table for sync cursors".',
        ),
      type: z
        .string()
        .describe('Optional conventional-commit type: feat, fix, refactor, docs, test, chore. Omit it if none fits.')
        .optional(),
      scope: z
        .string()
        .describe('Optional module the change lands in, e.g. "store". Omit it if the change is broad.')
        .optional(),
      body: z
        .string()
        .describe(
          'Optional PR body. The operator writes the description, so what you send is kept as a draft ' +
            'they can read and choose to use rather than put on the pull request at the open. ' +
            'The harness adds the issue reference itself, so describe the change, not ' +
            `which ticket it belongs to. Write it as a bullet list: at most ${PR_BODY.bullets} bullets, why ` +
            'the change is needed first and what it does after, one line each. No headings, no prose ' +
            'paragraphs — a reviewer reads this before the diff, not instead of it. These are checked and ' +
            `a body that breaks them is refused: every line starts with \`- \`, no bullet runs past ` +
            `${PR_BODY.bulletChars} characters, no semicolons, no clauses hung off a dash, and the plainest ` +
            'word that is still true. ' +
            prRefGuidance(prRefStyle),
        )
        .optional(),
    }),
  );
}

export const openPr: ToolFactory = ({ deps, task, ok }) => ({
  description:
    'Open the pull request for the work you were dispatched to do. The harness supplies the branch, ' +
    'the base — which is the rung beneath you when your work is stacked on another part — and the ' +
    'title convention; you supply what the change does. Run the /simplify skill over your changes, ' +
    'then commit and push your branch before you call ' +
    'this — the harness never pushes, and the provider refuses a pull request whose head it cannot ' +
    'see. You cannot open a pull request for another ' +
    "agent's work: the branch and base come from your own origin, never from an argument. If this " +
    'tool reports it is unavailable, open the pull request yourself against the branch and base named ' +
    'in your prompt.',
  inputSchema: openPrInput(deps.openPr?.prRefStyle ?? '#'),
  handler: async (args) => {
    const wiring = deps.openPr;
    if (!wiring) {
      return toolError(
        'Pull-request authoring is not wired on this harness. Open the pull request yourself against ' +
          'the branch and base named in your prompt.',
      );
    }
    const summary = typeof args.summary === 'string' ? args.summary.trim() : '';
    if (!summary) return toolError('open_pr rejected: summary is required and must not be empty.');
    const given = typeof args.body === 'string' ? args.body.trim() : '';
    const bodyRefusal = prBodyRefusal(given);
    if (bodyRefusal !== null) return toolError(`open_pr rejected: ${bodyRefusal}`);

    const target = targetFor(deps, wiring, task.originRef);
    if ('error' in target) return toolError(target.error);

    const title = prTitleFor(wiring, target, args, summary);

    const footer = renderPrFooter({
      issueNumber: target.issueNumber,
      issueTitle: target.issueTitle,
      position: target.position,
      total: target.total,
      expandsIssueRefs: (deps.openPr?.prRefStyle ?? '#') === '!',
    });
    const planBlock = planBlockFor(deps, target);
    const body = planBlock === null ? footer : [planBlock, footer].join('\n\n');

    try {
      const result = await wiring.sink.createPullRequest({
        branch: target.branch,
        base: target.base,
        title,
        body,
      });
      const prNumber = result.ref ? Number(result.ref) : null;
      if (prNumber !== null && Number.isFinite(prNumber))
        await recordOpenedPr(deps, wiring, target, { prNumber, footer, draft: given });
      return ok({
        opened: result.ok,
        pullRequest: prNumber,
        title,
        branch: target.branch,
        base: target.base,
        note:
          target.base === wiring.defaultBranch
            ? 'Opened against the default branch.'
            : `Opened against ${target.base} — your work is stacked on it, so do not retarget this at the default branch.`,
      });
    } catch (err) {
      return toolError(openPrFailure((err as Error).message, target.branch, target.base));
    }
  },
});

type OpenPrWiring = NonNullable<McpToolDeps['openPr']>;

type ResolvedTarget = Exclude<ReturnType<typeof resolveOpenPr>, { error: string }>;

function targetFor(
  deps: McpToolDeps,
  wiring: OpenPrWiring,
  originRef: string | null,
): ReturnType<typeof resolveOpenPr> {
  const issueNumber = issueSubtreeNumber(originRef);
  const plan = issueNumber === null ? null : deps.store.plans.getPlanByOrigin(issueOrigin(issueNumber));
  return resolveOpenPr(originRef, {
    issues: deps.store.world.getWorldBaseline()?.issues ?? [],
    plan,
    parts: plan ? deps.store.plans.listPlanParts(plan.id) : [],
    defaultBranch: wiring.defaultBranch,
  });
}

function prTitleFor(
  wiring: OpenPrWiring,
  target: ResolvedTarget,
  args: Record<string, unknown>,
  summary: string,
): string {
  return renderPrTitle(
    wiring.prompts.render('pr-title', {}),
    prTitleFields({
      number: target.issueNumber,
      title: target.issueTitle,
      position: target.position,
      total: target.total,
      type: typeof args.type === 'string' ? args.type : undefined,
      scope: typeof args.scope === 'string' ? args.scope : undefined,
      summary,
    }),
  );
}

function planBlockFor(deps: McpToolDeps, target: ResolvedTarget): string | null {
  const slug = issueOriginId('part', target.partRef)?.id;
  if (slug === undefined) return null;
  const plan = deps.store.plans.getPlanByOrigin(issueOrigin(target.issueNumber));
  const part = plan ? deps.store.plans.listPlanParts(plan.id).find((p) => p.slug === slug) : undefined;
  return part ? renderPlanBlock(plan, part) : null;
}

async function recordOpenedPr(
  deps: McpToolDeps,
  wiring: OpenPrWiring,
  target: ResolvedTarget,
  { prNumber, footer, draft }: { prNumber: number; footer: string; draft: string },
): Promise<void> {
  await seedPrWatch(
    { prNumber, branch: target.branch },
    { sink: wiring.sink, store: deps.store, watchLabel: wiring.watchLabel, errors: deps.errors },
  );
  await linkPrWorkItem(
    { prNumber, workItemNumber: target.issueNumber },
    { sink: wiring.sink, store: deps.store, errors: deps.errors },
  );
  // The footer this body carries, kept so the description written against the
  // open pull request goes in front of it without the body being read back off
  // the provider. → docs/spec/pull-request-descriptions.md#the-operator-writes-the-description
  if (target.partRef === null) return;
  deps.store.prDescriptions.recordPrBody({ originRef: target.partRef, prNumber, tail: footer });
  if (draft === '') return;
  deps.store.prDescriptions.recordDraft({ originRef: target.partRef, prNumber, text: draft });
  if (deps.autoUseAgentDescriptions)
    deps.store.prDescriptions.handOff({ originRef: target.partRef, prNumber, handedBy: null });
}
