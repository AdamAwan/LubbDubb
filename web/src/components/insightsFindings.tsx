import { useState, type JSX } from 'react';
import { api } from '../api.js';
import { fleetLookApi } from '../apiFleetLook.js';
import type { CockpitActions } from '../cockpit/actions.js';
import type { InsightsPagePayload } from '../types.js';
import { Button } from './button.js';
import { agentTime, money } from './insightsText.js';
import { Ref } from './refs.js';
import { UpstreamSuggestionModal } from './UpstreamSuggestionModal.js';
import { relTime } from './util.js';

// → docs/spec/25-insights.md#findings

type Page = InsightsPagePayload['page'];
type Finding = Page['findings'][number];
type FindingAction = Finding['actions'][number];

/** What pressing a finding's action does in the cockpit, once the server has recorded it. */
export type FindingActHandler = (finding: Finding, action: FindingAction) => Promise<string | null>;

/** Records the act, reads the page again and goes where the action leads; `onLabels` is where a labels action goes. */
export function findingAct(actions: CockpitActions, reload: () => void, onLabels: () => void): FindingActHandler {
  return async (finding, action) => {
    const done = await api.actOnFinding(finding.subject, action.id);
    reload();
    if (action.kind === 'needs_you') actions.openTab('needs');
    if (action.kind === 'setup') actions.openConfig({ configTab: action.configTab ?? 'values' });
    if (action.kind === 'proof' && action.goal !== null) actions.openGoalPane(`issue:${action.goal}`, 'validate');
    if (action.kind === 'labels') onLabels();
    if (done.ticketRef !== null) return `Filed ${done.ticketRef}.`;
    if (action.kind === 'split') return 'Its supervisor is told to split it.';
    if (action.kind === 'module_doc') return 'Its supervisor will suggest the text, as a card.';
    return null;
  };
}

const COST_WORDS = { agent: 'agent time', parked: 'parked', at_risk: 'at risk' } as const;

function FindingCostView({ cost }: { cost: Finding['cost'] }): JSX.Element {
  const small = cost.costUsd !== null ? money(cost.costUsd) : cost.note;
  if (cost.agentMs === 0 && cost.note !== null)
    return (
      <div className="cn-ins-cost">
        <div className="cn-ins-cost-t">{cost.note}</div>
      </div>
    );
  return (
    <div className="cn-ins-cost">
      <div className="cn-ins-cost-t">
        {agentTime(cost.agentMs)} {COST_WORDS[cost.kind]}
      </div>
      {small !== null && small !== '' && <div className="cn-ins-cost-m">{small}</div>}
    </div>
  );
}

function FindingActionButton({
  finding,
  action,
  primary,
  onAct,
}: {
  finding: Finding;
  action: FindingAction;
  primary: boolean;
  onAct: FindingActHandler;
}): JSX.Element {
  const [state, setState] = useState<{ busy: boolean; said: string | null }>({ busy: false, said: null });
  const [upstream, setUpstream] = useState(false);
  const press = (): void => {
    setState({ busy: true, said: null });
    onAct(finding, action).then(
      (said) => {
        setState({ busy: false, said });
        if (action.kind === 'upstream') setUpstream(true);
      },
      (err: unknown) => setState({ busy: false, said: err instanceof Error ? err.message : String(err) }),
    );
  };
  return (
    <span className="cn-ins-act">
      <Button
        tone={primary ? 'primary' : undefined}
        size="small"
        usage={{ counted: 'insights.accept' }}
        disabled={state.busy}
        title={action.ticket === null ? undefined : `Files “${action.ticket.title}” for the fleet to pick up`}
        onClick={press}
      >
        {action.label}
      </Button>
      {action.goal !== null && (
        <span className="cn-refs">
          <Ref to={`issue:${action.goal}`} />
        </span>
      )}
      {state.said !== null && <span className="cn-ins-quiet">{state.said}</span>}
      {upstream && <UpstreamSuggestionModal subject={finding.subject} onClose={() => setUpstream(false)} />}
    </span>
  );
}

export function FindingView({
  finding,
  now,
  onAct,
}: {
  finding: Finding;
  now: number;
  onAct: FindingActHandler;
}): JSX.Element {
  return (
    <div className="cn-ins-finding">
      <div>
        {finding.lines.map((line, i) => (
          <div key={`${line.check}-${i}`} className="cn-ins-finding-line">
            <div className="cn-ins-what">
              {i === 0 && finding.goal !== null && (
                <>
                  <Ref to={`issue:${finding.goal}`} />{' '}
                </>
              )}
              {line.sentence}
            </div>
            {line.filer !== null && (
              <div className="cn-ins-why">
                filed by {line.filer.name}
                {line.filer.goal !== null && (
                  <span className="cn-refs">
                    <Ref to={`issue:${line.filer.goal}`} />
                  </span>
                )}
              </div>
            )}
            {(line.detail !== null || line.goals.length > 0) && (
              <div className="cn-ins-why">
                {line.detail}
                {line.goals.length > 0 && (
                  <span className="cn-refs">
                    {line.goals.map((goal) => (
                      <Ref key={goal} to={`issue:${goal}`} />
                    ))}
                  </span>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      <FindingCostView cost={finding.cost} />
      <div className="cn-ins-acts">
        {finding.actions.map((action, i) => (
          <FindingActionButton key={action.id} finding={finding} action={action} primary={i === 0} onAct={onAct} />
        ))}
        <span className="cn-ins-by">
          {finding.acted !== null && `acted ${relTime(finding.acted.at, now)} · `}filed by{' '}
          {[...new Set(['LubbDubb', ...finding.lines.flatMap((l) => (l.filer === null ? [] : [l.filer.name]))])].join(
            ' · ',
          )}
        </span>
      </div>
    </div>
  );
}

export function FindingsSection({
  findings,
  now,
  onAct,
}: {
  findings: Page['findings'];
  now: number;
  onAct: FindingActHandler;
}): JSX.Element {
  return (
    <section>
      <h3 className="cn-ins-h">
        Findings <small>ranked by the agent time they cost</small> <LookNow />
      </h3>
      <div className="cn-ins-card cn-ins-findings">
        {findings.length === 0 && <p className="cn-ins-none">Nothing to change this week.</p>}
        {findings.map((finding) => (
          <FindingView key={finding.subject} finding={finding} now={now} onAct={onAct} />
        ))}
      </div>
    </section>
  );
}

/** Asks the fleet supervisor for its daily look now; its suggestions are drawn here when the turn ends. */
function LookNow(): JSX.Element {
  const [said, setSaid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const press = (): void => {
    setBusy(true);
    fleetLookApi.lookNow().then(
      () => {
        setBusy(false);
        setSaid('Looking: suggestions appear here when it ends.');
      },
      (err: unknown) => {
        setBusy(false);
        setSaid(err instanceof Error ? err.message : String(err));
      },
    );
  };
  return (
    <span className="cn-ins-act">
      <Button size="small" ghost usage="insights.create" disabled={busy} onClick={press}>
        Run the fleet’s look now
      </Button>
      {said !== null && <span className="cn-ins-quiet">{said}</span>}
    </span>
  );
}
