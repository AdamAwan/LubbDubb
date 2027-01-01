import { useState, type JSX } from 'react';
import { api } from '../api.js';
import { fleetLookApi } from '../apiFleetLook.js';
import type { CockpitActions } from '../cockpit/actions.js';
import type { InsightsPagePayload } from '../types.js';
import { Button } from './button.js';
import { agentTime, money } from './insightsText.js';
import { Label } from './label.js';
import { Ref } from './refs.js';
import { UpstreamSuggestionModal } from './UpstreamSuggestionModal.js';
import { relTime } from './util.js';
import { InsightsSection } from './insightsGroup.js';

// → docs/spec/insights.md#findings

type Page = InsightsPagePayload['page'];
type Finding = Page['findings'][number];
type FindingAction = Finding['actions'][number];

/** What pressing a finding's action does in the cockpit, once the server has recorded it. */
export type FindingActHandler = (finding: Finding, action: FindingAction | 'dismiss') => Promise<string | null>;

/** Records the act, reads the page again and goes where the action leads; `onLabels` is where a labels action goes. */
export function findingAct(actions: CockpitActions, reload: () => void, onLabels: () => void): FindingActHandler {
  return async (finding, action) => {
    const done = await api.actOnFinding(finding.subject, action === 'dismiss' ? 'dismiss' : action.id);
    reload();
    if (action === 'dismiss') return null;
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
    <>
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
    </>
  );
}

function DismissButton({ finding, onAct }: { finding: Finding; onAct: FindingActHandler }): JSX.Element {
  const [state, setState] = useState<{ busy: boolean; said: string | null }>({ busy: false, said: null });
  const press = (): void => {
    setState({ busy: true, said: null });
    onAct(finding, 'dismiss').then(
      () => setState({ busy: false, said: null }),
      (err: unknown) => setState({ busy: false, said: err instanceof Error ? err.message : String(err) }),
    );
  };
  return (
    <span className="cn-ins-act">
      <Button
        size="small"
        ghost
        usage={{ counted: 'insights.reject' }}
        disabled={state.busy}
        title="Hide it for four weeks; if it still holds then, it comes back"
        onClick={press}
      >
        Dismiss
      </Button>
      {state.said !== null && <span className="cn-ins-quiet">{state.said}</span>}
    </span>
  );
}

function FindingLineView({
  line,
  goal,
  part,
}: {
  line: Finding['lines'][number];
  goal: number | null;
  part: 'issue' | 'fix';
}): JSX.Element {
  return (
    <div className="cn-ins-finding-line">
      <div className={part === 'issue' ? 'cn-ins-what' : 'cn-ins-advice'}>
        {goal !== null && (
          <>
            <Ref to={`issue:${goal}`} />{' '}
          </>
        )}
        {line.sentence}
      </div>
      {line.filer !== null && (
        <div className="cn-ins-why">
          — {line.filer.name}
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
              {line.goals.map((g) => (
                <Ref key={g} to={`issue:${g}`} />
              ))}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export function FindingView({
  finding,
  now,
  onAct,
  tag = null,
  leads = false,
}: {
  finding: Finding;
  now: number;
  onAct: FindingActHandler;
  /** The question it answers, where findings of every question are drawn together. */
  tag?: string | null;
  /** The list's first, whose first action is the filled one. */
  leads?: boolean;
}): JSX.Element {
  const counted = finding.lines.filter((l) => l.filedBy === 'lubbdubb');
  const judged = finding.lines.filter((l) => l.filedBy !== 'lubbdubb');
  const bound = finding.actions.length > 1 && finding.actions.some((a) => a.goal !== null);
  const [issue, advice] = counted.length > 0 ? [counted, judged] : [judged, []];
  return (
    <div className="cn-ins-finding">
      <div className="cn-ins-part">
        <div className="cn-ins-part-h">
          <Label face="console" dense>
            The issue
          </Label>
          {tag !== null && <span className="cn-ins-qtag">{tag}</span>}
        </div>
        {issue.map((line, i) => (
          <FindingLineView key={`${line.check}-${i}`} line={line} goal={i === 0 ? finding.goal : null} part="issue" />
        ))}
      </div>
      <FindingCostView cost={finding.cost} />
      <div className="cn-ins-part cn-ins-fix">
        <div className="cn-ins-part-h">
          <Label face="console" dense>
            What we can do
          </Label>
        </div>
        {advice.map((line, i) => (
          <FindingLineView key={`${line.check}-${i}`} line={line} goal={null} part="fix" />
        ))}
        <div className="cn-ins-acts">
          <span className={bound ? 'cn-ins-act-lines' : 'hdr'}>
            {finding.actions.map((action, i) => (
              <span key={action.id} className="cn-ins-act">
                <FindingActionButton finding={finding} action={action} primary={leads && i === 0} onAct={onAct} />
              </span>
            ))}
          </span>
          <span className="cn-ins-by">
            {finding.acted !== null && `acted ${relTime(finding.acted.at, now)} · `}filed by{' '}
            {[...new Set(['LubbDubb', ...finding.lines.flatMap((l) => (l.filer === null ? [] : [l.filer.name]))])].join(
              ' · ',
            )}
          </span>
          <DismissButton finding={finding} onAct={onAct} />
        </div>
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
    <InsightsSection
      title="Findings"
      note="ranked by the agent time they cost"
      acts={<LookNow />}
      read="Each finding is a problem LubbDubb counted, then what you can do about it. The top one costs the most agent time, so fixing it saves the most."
      flush
    >
      <div className="cn-ins-findings">
        {findings.length === 0 && <p className="cn-ins-none">Nothing to change this week.</p>}
        {findings.map((finding, i) => (
          <FindingView key={finding.subject} finding={finding} leads={i === 0} now={now} onAct={onAct} />
        ))}
      </div>
    </InsightsSection>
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
