import type { OpenPullRequest } from '../types.js';

// → docs/spec/needs-you.md#gate-icons

/** pass: done · fail: broken, the fleet fixes it · yours: waits on a person · fleet: the fleet's turn · none: nothing read. */
type GateTone = 'pass' | 'fail' | 'yours' | 'fleet' | 'none';

interface Gate {
  name: 'CI' | 'Review' | 'Comments';
  tone: GateTone;
  said: string;
}

export interface PrGates {
  gates: [Gate, Gate, Gate];
  /** The first gate not passed, named; `ready` once all three pass; null while nothing is known. */
  word: string | null;
  tone: GateTone;
}

const s = (n: number): string => (n === 1 ? '' : 's');

function ciGate(pr: OpenPullRequest): Gate {
  const fix = pr.ciVerdict.dispatch.length;
  const yours = pr.ciVerdict.escalate.length;
  if (fix > 0) return { name: 'CI', tone: 'fail', said: `CI failing · ${String(fix)} check${s(fix)}` };
  if (yours > 0) return { name: 'CI', tone: 'yours', said: `CI failing · yours to fix` };
  switch (pr.ciStatus) {
    case 'passing':
      return { name: 'CI', tone: 'pass', said: 'CI passed' };
    case 'failing':
      return { name: 'CI', tone: pr.ciVerdict.ignored.length > 0 ? 'pass' : 'fail', said: 'CI failing' };
    case 'pending':
      return { name: 'CI', tone: 'fleet', said: 'CI running' };
    case 'unknown':
      return { name: 'CI', tone: 'none', said: 'CI not read' };
  }
}

function reviewGate(pr: OpenPullRequest): Gate {
  const review = pr.review;
  if (review === undefined) return { name: 'Review', tone: 'none', said: 'not reviewed' };
  if (review.addressed) return { name: 'Review', tone: 'pass', said: 'review addressed' };
  switch (review.status) {
    case 'clear':
      return { name: 'Review', tone: 'pass', said: 'review clear' };
    case 'findings':
      return {
        name: 'Review',
        tone: 'fail',
        said: `${String(review.findings.length)} review finding${s(review.findings.length)}`,
      };
    case 'routed':
      return { name: 'Review', tone: 'fleet', said: 'review not run' };
    case 'deciding':
      return { name: 'Review', tone: 'fleet', said: 'review being routed' };
    case 'skipped':
      return { name: 'Review', tone: 'pass', said: 'review skipped' };
    case 'elsewhere':
      return { name: 'Review', tone: 'pass', said: 'reviewed elsewhere' };
  }
}

function commentsGate(pr: OpenPullRequest): Gate {
  const open = pr.unresolvedComments.filter((c) => !c.handled).length;
  if (open === 0) return { name: 'Comments', tone: 'pass', said: 'no open comments' };
  return { name: 'Comments', tone: 'yours', said: `${String(open)} comment${s(open)} to resolve` };
}

export function prGates(pr: OpenPullRequest): PrGates {
  const gates: PrGates['gates'] = [ciGate(pr), reviewGate(pr), commentsGate(pr)];
  const stuck = gates.find((g) => g.tone !== 'pass' && g.tone !== 'none');
  if (stuck !== undefined) return { gates, word: stuck.said, tone: stuck.tone };
  if (gates.every((g) => g.tone === 'pass')) return { gates, word: 'ready', tone: 'pass' };
  return { gates, word: null, tone: 'none' };
}
