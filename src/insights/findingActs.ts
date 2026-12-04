import type { Config } from '../config/config.js';
import { goalPauseOrigin } from '../goalPause.js';
import { issueConclusionOrigin } from '../issueConclusion.js';
import type { Store } from '../store/store.js';
import type { TicketFiler } from '../tickets/filing.js';
import type { Finding, FindingAct, FindingAction } from '../types.js';
import { CHECK_MS } from './beforeAfter.js';
import { WINDOW_MS } from './insightsPage.js';
import { readCheckBefore } from './readInsights.js';

// → docs/spec/25-insights.md#acting-on-a-finding

export interface FindingActDeps {
  store: Store;
  filing: TicketFiler;
  watchLabel: string;
  config: Config;
  now: number;
}

export type FindingActOutcome =
  | { ok: true; act: FindingAct; ticketRef: string | null; steered: boolean }
  | { ok: false; status: 400 | 409 | 502; error: string };

/**
 * Acts on a finding as counted now: steers the goal, files the goal, or only records the act where the
 * cockpit itself does the rest (opening Needs you, setup, the goal's proof).
 */
export async function actOnFinding(
  deps: FindingActDeps,
  findings: readonly Finding[],
  subject: string,
  actionId: string,
): Promise<FindingActOutcome> {
  const finding = findings.find((f) => f.subject === subject);
  if (finding === undefined) return { ok: false, status: 409, error: 'that finding no longer holds' };
  const action = finding.actions.find((a) => a.id === actionId);
  if (action === undefined) return { ok: false, status: 400, error: `the finding offers no action "${actionId}"` };

  let ticketRef: string | null = null;
  const steered = steer(deps.store, action);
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
    sentence: finding.lines.map((l) => l.sentence).join(' '),
    action: action.id,
  });
  openCheck(deps, finding, action, act);
  return { ok: true, act, ticketRef, steered: steered || ticketRef !== null };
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

function steer(store: Store, action: FindingAction): boolean {
  if (action.goal === null) return false;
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
