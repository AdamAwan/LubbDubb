import type { Config } from '../config/config.js';
import { writeGoalInstruction } from '../goalInstructions.js';
import { goalPauseOrigin } from '../goalPause.js';
import { issueConclusionOrigin } from '../issueConclusion.js';
import type { Store } from '../store/store.js';
import type { SupervisorEvents } from '../supervisor/events.js';
import { moduleKey } from '../supervisor/module/moduleKey.js';
import type { TicketFiler } from '../tickets/filing.js';
import type { Finding, FindingAct, FindingAction } from '../types.js';
import { CHECK_MS } from './beforeAfter.js';
import { DISMISS_ACTION, WINDOW_MS } from './insightsPage.js';
import { readCheckBefore } from './readInsights.js';

// → docs/spec/insights.md#acting-on-a-finding

export interface FindingActDeps {
  store: Store;
  events: Pick<SupervisorEvents, 'enqueue'>;
  filing: TicketFiler;
  watchLabel: string;
  config: Config;
  now: number;
}

export type FindingActOutcome =
  | { ok: true; act: FindingAct; ticketRef: string | null; steered: boolean }
  | { ok: false; status: 400 | 409 | 502; error: string };

/**
 * Acts on a finding as counted now: steers the goal, files the goal, asks the module, or only records the act
 * where the cockpit itself does the rest (opening Needs you, setup, the goal's proof).
 */
export async function actOnFinding(
  deps: FindingActDeps,
  findings: readonly Finding[],
  subject: string,
  actionId: string,
): Promise<FindingActOutcome> {
  const finding = findings.find((f) => f.subject === subject);
  if (finding === undefined) return { ok: false, status: 409, error: 'that finding no longer holds' };
  if (actionId === DISMISS_ACTION) {
    const act = deps.store.findings.recordAct({
      subject,
      checks: finding.lines.map((l) => l.check),
      sentence: sentenceOf(finding),
      action: DISMISS_ACTION,
    });
    return { ok: true, act, ticketRef: null, steered: false };
  }
  const action = finding.actions.find((a) => a.id === actionId);
  if (action === undefined) return { ok: false, status: 400, error: `the finding offers no action "${actionId}"` };

  let ticketRef: string | null = null;
  if (action.kind === 'module_doc' && !askModuleForDoc(deps, finding))
    return { ok: false, status: 409, error: "the module's supervisor is not running" };
  const steered = steer(deps.store, finding, action);
  if (action.kind === 'open_goal') {
    if (action.ticket === null) return { ok: false, status: 400, error: 'the action names nothing to file' };
    try {
      ticketRef = await deps.filing({
        title: action.ticket.title,
        body: action.ticket.body,
        labels: deps.watchLabel === '' ? [] : [deps.watchLabel],
      });
    } catch (err) {
      return { ok: false, status: 502, error: `the tracker refused the goal: ${(err as Error).message}` };
    }
  }
  const act = deps.store.findings.recordAct({
    subject,
    checks: finding.lines.map((l) => l.check),
    sentence: sentenceOf(finding),
    action: action.id,
  });
  openCheck(deps, finding, action, act);
  return { ok: true, act, ticketRef, steered: steered || ticketRef !== null || action.kind === 'module_doc' };
}

/** Acting starts a fortnight's before and after, owned by the supervisor that filed the finding, else LubbDubb. */
function openCheck(deps: FindingActDeps, finding: Finding, action: FindingAction, act: FindingAct): void {
  const { store, config, now } = deps;
  const check = { subject: finding.subject, checks: act.checks, check: act.checks[0] ?? 'module_look' };
  const filer = store.findings
    .filingsSince(new Date(now - WINDOW_MS).toISOString())
    .filter((f) => f.subject === finding.subject)
    .at(-1);
  store.findings.openCheck({
    ...check,
    action: action.id,
    actionLabel: action.label,
    owner: filer?.filer ?? null,
    before: readCheckBefore(store, config, now, check).value,
    startedAt: new Date(now).toISOString(),
    endsAt: new Date(now + CHECK_MS).toISOString(),
  });
}

/** Wakes the module's supervisor to suggest the text its document should gain; nothing is written to it. */
function askModuleForDoc(deps: FindingActDeps, finding: Finding): boolean {
  const name = /^module:(.+)$/.exec(finding.subject)?.[1];
  const module = name === undefined ? null : deps.store.modules.byName(name);
  if (module === null) return false;
  return deps.events.enqueue({
    goal: moduleKey(module.id),
    kind: 'doc_change_asked',
    summary: `The operator asked, from Insights, that your document say what this finding shows: ${sentenceOf(finding)}`,
    payload: {
      subject: finding.subject,
      sentence: sentenceOf(finding),
      detail: finding.lines.map((l) => l.detail).filter((d) => d !== null),
    },
  });
}

function sentenceOf(finding: Finding): string {
  return finding.lines.map((l) => l.sentence).join(' ');
}

function steer(store: Store, finding: Finding, action: FindingAction): boolean {
  if (action.goal === null) return false;
  if (action.kind === 'split') {
    writeGoalInstruction(store, issueConclusionOrigin(action.goal), splitInstruction(finding));
    return true;
  }
  if (action.kind === 'put_first') {
    store.priority.setGoalPriority(issueConclusionOrigin(action.goal), true);
    return true;
  }
  if (action.kind === 'pause') {
    store.pauses.setGoalPause(goalPauseOrigin(action.goal), true);
    return true;
  }
  return false;
}

function splitInstruction(finding: Finding): string {
  return [
    `Split this goal. Insights found: ${sentenceOf(finding)}`,
    '',
    'It holds far more agent time than its rank deserves. Put the part that must ship now first, and file the ' +
      'rest as separate goals to be ranked on their own. If it cannot be split, say why.',
  ].join('\n');
}
