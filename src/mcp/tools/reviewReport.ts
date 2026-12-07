import { z } from 'zod';
import { reviewTargetPr } from '../../review/prReview.js';
import { toolSchema } from '../schema.js';
import { toolError } from '../protocol.js';
import type { McpToolDeps, ToolFactory } from './context.js';
import type { PrReview, PrReviewVerdict } from '../../types.js';

// → docs/spec/11-mcp-tools.md

export const reviewReport: ToolFactory = ({ deps, agent, task, ok }) => ({
  description:
    'Record what you found reviewing the PULL REQUEST you were dispatched for. This is the review — the ' +
    'harness keeps what you say here, and a person reads it before they approve the merge. Say "clear" ' +
    "if you found nothing a reviewer would want to raise; the bar is *worth a colleague's attention*, " +
    'not *perfect*. Say "findings" and list them if you did. You are reading, not fixing: do not commit, ' +
    'do not push, and do not open anything. You are reviewed once, so a finding you leave out is a ' +
    'finding nobody hears — and a list of nits padded around one real defect is how the real one gets ' +
    'skimmed past.',
  inputSchema: toolSchema(
    z.object({
      verdict: z
        .enum(['clear', 'findings'])
        .describe('clear: nothing here needs raising before this merges. findings: something does, and it is listed.'),
      summary: z
        .string()
        .describe(
          'One sentence saying what this change does, as you understood it from the diff. It is what makes ' +
            'a wrong reading visible: a summary that does not match the ticket is itself the finding.',
        ),
      findings: z
        .array(z.string())
        .describe(
          'What you found, one entry each, most serious first. Each says where it is and what breaks — a ' +
            'file and a concrete failure, not "consider refactoring". Omit on a "clear" verdict.',
        )
        .optional(),
      departures: z
        .array(z.string())
        .describe(
          'Where the diff departs from the approved plan, its feature supervisor’s ruling or the module’s ' +
            'conventions, as your prompt lists them, without saying why: one entry each. Each is also a finding, ' +
            'and the feature’s supervisor is told of it. Omit when there is nothing above the work to depart from.',
        )
        .optional(),
    }),
  ),
  handler: (args) => {
    const prNumber = reviewTargetPr(task.originRef, 'review');
    if (prNumber === null) {
      return toolError(
        'review_report is for an agent dispatched to review a pull request, and this run was dispatched for ' +
          `${task.originRef ?? 'no origin'}. Nothing was recorded.`,
      );
    }
    const read = readReport(args);
    if (typeof read === 'string') return toolError(`Review rejected: ${read}`);
    const { verdict, summary, findings, departures } = read;
    const headSha =
      deps.store.world.getWorldBaseline()?.pullRequests.find((pr) => pr.number === prNumber)?.headSha ?? null;
    const review = deps.store.prReviews.recordPrReview({
      prNumber,
      headSha,
      verdict,
      summary,
      findings,
      departures,
      agentId: agent.id,
    });
    publishRecorded(deps, review);
    return ok({
      recorded: review.verdict,
      pullRequest: prNumber,
      findings: findings.length,
      means:
        verdict === 'clear'
          ? 'the pull request is no longer held out of the merge gate for want of a review. It still needs ' +
            'its human approval — your verdict informs that decision, it does not stand in for it.'
          : "your findings are on the pull request's row for whoever approves the merge, and the merge gate " +
            'no longer holds it for want of a review. Nothing re-reviews this pull request, so what you have ' +
            "written is the whole of the fleet's reading of it.",
    });
  },
});

interface Report {
  verdict: PrReviewVerdict;
  summary: string;
  findings: string[];
  departures: string[];
}

/** The report as given, or why it is refused. */
function readReport(args: Record<string, unknown>): Report | string {
  const verdict: PrReviewVerdict | null =
    args.verdict === 'clear' ? 'clear' : args.verdict === 'findings' ? 'findings' : null;
  if (verdict === null) return 'verdict must be "clear" or "findings".';
  const summary = typeof args.summary === 'string' ? args.summary.trim() : '';
  if (summary === '') return 'summary is what a person reads instead of the diff.';
  const departures = texts(args.departures);
  const findings = [...texts(args.findings), ...departures.map((d) => `Departs from the plan: ${d}`)];
  if (verdict === 'clear' && departures.length > 0) return 'a departure is a finding, so the verdict is "findings".';
  if (verdict === 'findings' && findings.length === 0) return 'a "findings" verdict has to list at least one finding.';
  return { verdict, summary, findings, departures };
}

function texts(raw: unknown): string[] {
  return Array.isArray(raw)
    ? raw.filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '')
    : [];
}

function publishRecorded(deps: McpToolDeps, review: PrReview): void {
  if (deps.reviewPublisher !== undefined) void deps.reviewPublisher.publish(review);
}
