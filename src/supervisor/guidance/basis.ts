import { closeSync, constants, existsSync, fstatSync, openSync, readFileSync, realpathSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { z } from 'zod';
import { issueOriginRef } from '../../issueOrigins.js';
import type { Basis, BasisFrom } from '../../types.js';
import type { SupervisorDeps } from '../deps.js';

// → docs/spec/guidance.md#the-basis

const BASIS_MAX = 6;
const QUOTE_MAX = 500;
const PIECE_MIN = 10;
const FILE_MAX = 2_000_000;

export const basisField = z
  .array(
    z.object({
      from: z
        .enum(['feature', 'story', 'plan', 'docs', 'code', 'source', 'operator', 'judgement'])
        .describe(
          'feature or story: its ticket. plan: a goal’s plan. docs or code: a file in the repository. source: a ' +
            'project source you read, such as a call or a log. operator: something the operator decided. judgement: ' +
            'yours alone, because nothing written says it. Say judgement when it is: it is allowed, and it shows ' +
            'the operator what is not written down.',
        ),
      where: z
        .string()
        .trim()
        .min(1)
        .max(300)
        .optional()
        .describe(
          'Where to find it: the ticket number, the goal number for a plan, the file’s path from the repository ' +
            'root, the source and record, or the decision. Left out only for judgement.',
        ),
      quote: z
        .string()
        .trim()
        .min(1)
        .max(QUOTE_MAX)
        .describe(
          'The words you relied on, copied exactly; “…” may stand for words left out. Tickets, plans and files are ' +
            'checked, and a quote that is not there is refused. For judgement, your reasoning.',
        ),
    }),
  )
  .min(1)
  .max(BASIS_MAX)
  .describe(
    'Required. Everything this rests on, so the operator can see why you said it and put right what is wrong. ' +
      'Never leave out that part of it is your own judgement.',
  );

export type BasisInput = z.output<typeof basisField>;

type Reads = Pick<SupervisorDeps, 'store' | 'config'>;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

/** A tracker's HTML as its reader sees it. */
function unmarked(text: string): string {
  return text
    .replace(/<\/?[a-z][^>]*>/gi, ' ')
    .replace(/&([a-z]+|#39);/gi, (whole, name: string) => ENTITIES[name.toLowerCase()] ?? whole);
}

/** The words and punctuation alone: one kind of quote mark, one case, no spacing, markdown or tags. */
function plain(text: string): string {
  return unmarked(text)
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[*_`#>|\s]/g, '')
    .toLowerCase();
}

function holds(text: string, quote: string): boolean {
  const body = plain(text);
  const pieces = quote
    .split(/…|\.\.\./)
    .map(plain)
    .filter((piece) => piece !== '');
  return pieces.some((piece) => piece.length >= PIECE_MIN || piece === body) && pieces.every((p) => body.includes(p));
}

function numberIn(where: string): number | null {
  const found = /\d+/.exec(where);
  return found === null ? null : Number(found[0]);
}

function ticketText(deps: Reads, where: string): string | null {
  const number = numberIn(where);
  const issue = deps.store.world.getWorldBaseline()?.issues.find((i) => i.number === number);
  return issue === undefined ? null : `${issue.title}\n${issue.body}`;
}

function wordsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  return typeof value === 'object' && value !== null ? Object.values(value).flatMap(wordsIn) : [];
}

/** Everything the planner wrote; what a supervisor said about the plan is no basis for what it says next. */
function planText(deps: Reads, where: string): string | null {
  const goal = numberIn(where);
  const plan = goal === null ? null : deps.store.plans.getPlanByOrigin(issueOriginRef('root', goal));
  if (plan === null) return null;
  const written = { ...plan, featureReview: null, featureSentBack: null, featureCheck: null, freshReplan: null };
  return wordsIn([written, deps.store.plans.listPlanParts(plan.id)]).join('\n');
}

function fileText(deps: Reads, where: string): string | null {
  const root = realpathSync(deps.config.repoRoot);
  const path = resolve(root, where.replace(/:\d+(-\d+)?$/, ''));
  if (!existsSync(path)) return null;
  const real = realpathSync(path);
  if (!real.startsWith(root + sep)) return null;
  const file = openSync(real, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(file);
    return stat.isFile() && stat.size <= FILE_MAX ? readFileSync(file, 'utf8') : null;
  } finally {
    closeSync(file);
  }
}

const READERS: Partial<Record<BasisFrom, (deps: Reads, where: string) => string | null>> = {
  feature: ticketText,
  story: ticketText,
  plan: planText,
  docs: fileText,
  code: fileText,
};

/** Looks up every quote the harness can read for itself, and refuses the first that is not where it is said to be. */
export function checkBasis(
  deps: Reads,
  input: BasisInput,
): { ok: true; basis: Basis[] } | { ok: false; error: string } {
  const basis: Basis[] = [];
  for (const { from, where, quote } of input) {
    if (from === 'judgement') {
      basis.push({ from, where: null, quote, checked: false });
      continue;
    }
    if (where === undefined) return { ok: false, error: `basis: say \`where\` the ${from} quote is` };
    const read = READERS[from];
    if (read === undefined) {
      basis.push({ from, where, quote, checked: false });
      continue;
    }
    const text = read(deps, where);
    if (text === null) return { ok: false, error: `basis: ${from} ${where} could not be found` };
    if (!holds(text, quote))
      return {
        ok: false,
        error:
          `basis: ${from} ${where} does not say "${quote}". Quote at least a few words of it exactly, or say it is ` +
          'your judgement',
      };
    basis.push({ from, where, quote, checked: true });
  }
  return { ok: true, basis };
}

function named({ from, where }: Basis): string {
  if (from === 'judgement') return 'its own judgement; nothing written says this';
  if (from === 'feature' || from === 'story') return `${from} #${String(numberIn(where ?? '') ?? where)}`;
  if (from === 'plan') return `the plan for #${String(numberIn(where ?? '') ?? where)}`;
  return from === 'operator' ? `the operator’s decision (${where ?? ''})` : (where ?? from);
}

/** What a supervisor's word rests on, for the agent that works to it. */
export function basisText(basis: readonly Basis[]): string {
  return ['What that rests on:', ...basis.map((b) => `- ${named(b)}: "${b.quote}"`)].join('\n');
}
