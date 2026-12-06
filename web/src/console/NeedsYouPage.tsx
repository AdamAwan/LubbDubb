import { useMemo, useState, type JSX, type ReactNode } from 'react';
import type { CockpitView } from '../view/viewModel.js';
import type { CockpitActions } from '../cockpit/actions.js';
import type { Agent, ListenItem } from '../types.js';
import type { NeedRow } from '../view/needsYou.js';
import { goalLine } from '../view/goalLine.js';
import { askContext, type AskContext } from '../view/askContext.js';
import { useSupervisorFeed } from '../cockpit/supervisorFeed.js';
import { FAMILY_LABEL } from '../view/askFamilies.js';
import { KIND_LABEL } from '../view/askKinds.js';
import { GoalLineStrip } from './GoalLine.js';
import { plural } from '../view/plural.js';
import { tabUsage } from '../cockpit/usage.js';
import { BareButton, Button } from '../components/button.js';
import { Tag } from '../components/tag.js';
import { Icon } from '../components/icons.js';
import { Elapsed } from '../components/Elapsed.js';
import { relTime } from '../components/util.js';
import { agentLamp } from './fleetRows.js';
import { AskCard } from './askCard.js';
import { useNeedsKeys } from './needsKeys.js';
import { ClaudeButton, ListenerStatus, SentLine } from './listenControls.js';
import { ErrorProblemItem } from '../components/ErrorProblem.js';
import { useAppErrors } from '../components/useAppErrors.js';
import { needsYouProblems, type ErrorProblem } from '../view/appErrors.js';
import { ComingUp, OrchestratorStrip } from './orchestratorStrip.js';
import { StandupView } from '../components/StandupView.js';
import { Collapsible } from '../components/collapsible.js';
import { SupervisorLinks } from '../components/segmented.js';

// → docs/spec/11-needs-you.md

/** Off to the Work tab, out of any goal opened over it. */
function openWork(actions: CockpitActions): void {
  actions.selectGoal(null);
  actions.openTab('inflight');
}

export function NeedsYouPage({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const listener = view.state.listener;
  const folder = view.state.config.desktopFolder;
  return (
    <div className="cn-ny">
      <header className="cn-ny-head">
        <h2>Needs you</h2>
        <span className="cn-ny-counts">{plural(view.needsYou.length, 'ask')}</span>
        <ListenerStatus asks={view.needsYou} listener={listener} folder={folder} />
      </header>
      <OrchestratorStrip view={view} actions={actions} />
      <Collapsible subject="standup" look="panel" className="cn-ny-standup" title="Standup · the daily update to share">
        <StandupView now={view.now} />
      </Collapsible>
      {view.state.config.appErrors ? (
        <SignalsWithErrors view={view} actions={actions} />
      ) : (
        <Signals view={view} actions={actions} problems={NO_PROBLEMS} onPressed={() => undefined} />
      )}
      <div className="cn-ny-below">
        <FleetPanel view={view} actions={actions} />
        <ComingUp view={view} actions={actions} />
      </div>
    </div>
  );
}

const agentName = (agent: Agent, view: CockpitView): string => view.taskFor(agent)?.title ?? agent.id;

function agentState(agent: Agent, view: CockpitView): { word: string; tone: 'red' | 'amber' } | null {
  if (view.escalationByAgent.has(agent.id)) return { word: 'question', tone: 'red' };
  if (view.limitParked.has(agent.id)) return { word: 'limit', tone: 'amber' };
  if (agent.status === 'waiting') return { word: 'waiting', tone: 'amber' };
  return null;
}

// → docs/spec/44-needs-you.md#the-fleet-panel
function FleetPanel({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const rank = (agent: Agent): number =>
    view.escalationByAgent.has(agent.id) ? 0 : view.limitParked.has(agent.id) || agent.status === 'waiting' ? 1 : 2;
  const sorted = [...view.live].sort((a, b) => rank(a) - rank(b));
  const cap = view.state.control.cap;
  const fill = cap > 0 ? Math.min(100, Math.round((view.live.length / cap) * 100)) : 0;
  return (
    <section className="cn-card cn-ny-fleet">
      <div className="cn-ny-fleet-sum">
        <span>
          <b>{view.live.length}</b> of {cap} out
        </span>
        <span>{view.upNext.length} queued</span>
        <div className="cn-ny-fleet-cap" aria-hidden="true">
          <i style={{ width: `${String(fill)}%` }} />
        </div>
        <BareButton
          usage={tabUsage('inflight')}
          className="cn-ny-fleet-open"
          onClick={() => openWork(actions)}
          title="Open Work — every goal, its parts and its pull requests"
        >
          Work ›
        </BareButton>
      </div>
      {sorted.length === 0 ? (
        <p className="cn-empty">No agents out.</p>
      ) : (
        <div className="cn-ny-tiles">
          {sorted.map((agent) => {
            const title = agentName(agent, view);
            const state = agentState(agent, view);
            const note = agent.note ?? (state === null ? 'running' : null);
            return (
              <BareButton
                key={agent.id}
                usage={{ counted: 'agent.view' }}
                className={state?.tone === 'red' ? 'cn-ny-agent cn-ny-agent-ask' : 'cn-ny-agent'}
                onClick={() => actions.select(agent.id)}
                title={`${title} — open the agent`}
              >
                <i className={`cn-lamp ${agentLamp(agent, view)}`} />
                <span className="cn-ny-agent-name">{title}</span>
                <em>
                  <Elapsed from={agent.startedAt} to={null} />
                </em>
                <span className="cn-ny-agent-doing">
                  {state !== null && <Tag tone={state.tone}>{state.word}</Tag>}
                  {note !== null && <span>{note}</span>}
                </span>
              </BareButton>
            );
          })}
        </div>
      )}
    </section>
  );
}

const NO_PROBLEMS: readonly ErrorProblem[] = [];

interface SignalsProps {
  view: CockpitView;
  actions: CockpitActions;
}

/** The app errors that stand under the focused ask, read off the Errors page's one poll. */
function SignalsWithErrors(props: SignalsProps): JSX.Element {
  const { reading, reload } = useAppErrors();
  const problems = useMemo(() => (reading === null ? NO_PROBLEMS : needsYouProblems(reading)), [reading]);
  return <Signals {...props} problems={problems} onPressed={reload} />;
}

/** The operator's own opens and folds on the line, read off the address. */
function linePressed(open: readonly string[], shut: readonly string[]): ReadonlyMap<string, boolean> {
  return new Map([...shut.map((ref) => [ref, false] as const), ...open.map((ref) => [ref, true] as const)]);
}

function lineToggle(view: CockpitView, ref: string, open: boolean): { needsOpen: string[]; needsShut: string[] } {
  const others = (refs: readonly string[]): string[] => refs.filter((r) => r !== ref);
  return open
    ? { needsOpen: [...others(view.needsOpen), ref], needsShut: others(view.needsShut) }
    : { needsOpen: others(view.needsOpen), needsShut: [...others(view.needsShut), ref] };
}

function Stepper({ count, step }: { count: number; step: (by: number) => void }): JSX.Element | null {
  if (count < 2) return null;
  return (
    <span className="cn-ny-step">
      <Button size="small" usage="escalation.expand" onClick={() => step(-1)} title="Previous ask (← or K)">
        <Icon name="prev" />
        <kbd className="cn-kbd">←</kbd>
      </Button>
      <Button size="small" usage="escalation.expand" onClick={() => step(1)} title="Next ask (→ or J)">
        <Icon name="next" />
        <kbd className="cn-kbd">→</kbd>
      </Button>
    </span>
  );
}

// → docs/spec/11-needs-you.md#the-callout
interface CalloutState {
  closed: boolean;
  enlarged: boolean;
  open: () => void;
  close: () => void;
  setEnlarged: (enlarged: boolean) => void;
}

function useCallout(): CalloutState {
  const [closed, setClosed] = useState(false);
  const [enlarged, setEnlarged] = useState(false);
  return {
    closed,
    enlarged,
    open: () => setClosed(false),
    close: () => {
      setClosed(true);
      setEnlarged(false);
    },
    setEnlarged,
  };
}

function CalloutFrame({ callout }: { callout: CalloutState }): JSX.Element {
  const { enlarged } = callout;
  return (
    <span className="cn-ny-step cn-gl-callout-frame">
      <Button
        size="small"
        usage="escalation.expand"
        onClick={() => callout.setEnlarged(!enlarged)}
        title={enlarged ? 'Back onto the line (Esc)' : 'Enlarge — centre the ask and dim the rest'}
        aria-label={enlarged ? 'Shrink' : 'Enlarge'}
      >
        <Icon name={enlarged ? 'shrink' : 'enlarge'} />
      </Button>
      <Button size="small" usage="escalation.expand" onClick={callout.close} title="Close" aria-label="Close">
        <Icon name="close" />
      </Button>
    </span>
  );
}

function WhyFirst({ row }: { row: NeedRow | undefined }): JSX.Element | null {
  if (row?.priority === undefined) return null;
  return <p className="cn-gl-callout-why">Why first: {row.priority.reason}</p>;
}

const indexOfAsk = (asks: readonly NeedRow[], id: string | null): number => asks.findIndex((row) => row.id === id);

// → docs/spec/11-needs-you.md
function Signals({
  view,
  actions,
  problems,
  onPressed,
}: SignalsProps & { problems: readonly ErrorProblem[]; onPressed: () => void }): JSX.Element {
  const asks = view.needsYou;
  const line = goalLine(view);
  const index = Math.max(0, indexOfAsk(asks, view.needsAsk));
  const row = asks[index];
  const callout = useCallout();
  const pick = (next: NeedRow | undefined): void => {
    if (next === undefined) return;
    callout.open();
    actions.setNeeds({ needsAsk: next.id, needsFolded: false });
  };
  const step = (by: number): void => pick(asks[(index + by + asks.length) % asks.length]);
  const folded = view.needsFolded && row !== undefined && view.needsAsk === row.id;
  const fold = (): void => {
    if (row !== undefined) actions.setNeeds({ needsAsk: row.id, needsFolded: !folded });
  };
  const feed = useSupervisorFeed();
  useNeedsKeys(step, fold, () => (callout.enlarged ? callout.setEnlarged(false) : callout.close()));
  const onLine = row !== undefined && !line.loose.some((r) => r.id === row.id);
  const count = `${String(index + 1)} of ${String(asks.length)}`;
  const focused = row !== undefined && (
    <FocusedAsk
      row={row}
      context={askContext(view, line, row, feed)}
      folded={folded}
      onFold={fold}
      view={view}
      actions={actions}
    />
  );
  return (
    <>
      <GoalLineStrip
        line={line}
        selected={row?.id ?? null}
        pressed={linePressed(view.needsOpen, view.needsShut)}
        onPick={pick}
        onToggle={(goal, open) => actions.setNeeds(lineToggle(view, goal.ref, open))}
        onAgent={(id) => actions.select(id)}
        control={{ enlarged: callout.enlarged, onClose: callout.close, onShrink: () => callout.setEnlarged(false) }}
        callout={
          onLine && !callout.closed ? (
            <>
              <h3 className="cn-gl-callout-head">
                Ask {count}
                <Stepper count={asks.length} step={step} />
                <CalloutFrame callout={callout} />
              </h3>
              <WhyFirst row={row} />
              {focused}
            </>
          ) : null
        }
      />
      <BelowLine
        ask={onLine ? null : (row ?? null)}
        heading={
          <h3>
            Signal {count}
            <Stepper count={asks.length} step={step} />
          </h3>
        }
        focused={focused}
        loose={line.loose}
        selected={row?.id ?? null}
        onPick={pick}
        problems={problems}
        onPressed={onPressed}
        actions={actions}
      />
    </>
  );
}

/** The card below the line: the ask in front where the line holds no train for it, the asks on no goal, and app errors. */
function BelowLine({
  ask,
  heading,
  focused,
  ...rest
}: {
  ask: NeedRow | null;
  heading: ReactNode;
  focused: ReactNode;
} & Parameters<typeof LooseAndWrong>[0]): JSX.Element | null {
  const empty = rest.selected === null;
  if (!empty && ask === null && rest.loose.length === 0 && rest.problems.length === 0) return null;
  return (
    <section className="cn-card cn-ny-focus">
      {empty && <p className="cn-empty">Nothing is waiting on you.</p>}
      {ask !== null && (
        <>
          {heading}
          {focused}
        </>
      )}
      <LooseAndWrong {...rest} />
    </section>
  );
}

function LooseAndWrong({
  loose,
  selected,
  onPick,
  problems,
  onPressed,
  actions,
}: {
  loose: readonly NeedRow[];
  selected: string | null;
  onPick: (row: NeedRow) => void;
  problems: readonly ErrorProblem[];
  onPressed: () => void;
  actions: CockpitActions;
}): JSX.Element {
  return (
    <>
      {loose.length > 0 && (
        <nav className="cn-ny-chiprow" aria-label="Asks about no goal">
          <span className="cn-ny-loose">Not on the line</span>
          {loose.map((row) => (
            <BareButton
              key={row.id}
              usage="escalation.expand"
              className={row.id === selected ? 'cn-ny-chip cn-on' : 'cn-ny-chip'}
              aria-pressed={row.id === selected}
              title={row.summary ?? row.title}
              onClick={() => onPick(row)}
            >
              <span>{KIND_LABEL[row.kind]}</span>
              {row.urgency === 'now' && <i className="cn-ny-nowdot" aria-label="Answer now" />}
            </BareButton>
          ))}
        </nav>
      )}
      {problems.length > 0 && (
        <div className="cn-ny-list">
          <h4 className="cn-ny-wrong">{FAMILY_LABEL.wrong}</h4>
          {problems.map((p) => (
            <div key={`${p.environment}/${p.key}`} className="cn-ny-item">
              <ErrorProblemItem problem={p} compact={false} onPressed={onPressed} actions={actions} />
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function Thinks({
  said,
  now,
  actions,
}: {
  said: NonNullable<AskContext['thinks']>;
  now: number;
  actions: CockpitActions;
}): JSX.Element {
  return (
    <div className="cn-ny-thinks">
      <span className="cn-ny-thinks-who">The supervisor · {relTime(said.at, now)}</span>
      <p>{said.text}</p>
      <span className="cn-ny-thinks-links">
        <SupervisorLinks goal={said.goal} actions={actions} />
      </span>
    </div>
  );
}

function IfYes({ context }: { context: AskContext }): JSX.Element | null {
  const { ifYes, waiting } = context;
  if (ifYes === null && waiting === null) return null;
  return (
    <aside className="cn-ny-ifyes" aria-label="What answering moves">
      {ifYes !== null && (
        <>
          <h4>If you {ifYes.words}</h4>
          <ul>
            {ifYes.outcomes.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </>
      )}
      {waiting !== null && (
        <>
          <h4>Waiting on this</h4>
          <p>{waiting}</p>
        </>
      )}
    </aside>
  );
}

function FocusedAsk({
  row,
  context,
  folded,
  onFold,
  view,
  actions,
}: {
  row: NeedRow;
  context: AskContext;
  folded: boolean;
  onFold: () => void;
  view: CockpitView;
  actions: CockpitActions;
}): JSX.Element {
  const item: ListenItem = { kind: 'ask', id: row.id };
  return (
    <div className="cn-ny-item cn-ny-front">
      <div className="cn-ny-front-card">
        <AskCard
          row={row}
          view={view}
          expanded={!folded}
          onExpand={onFold}
          actions={actions}
          claude={<ClaudeButton item={item} view={view} actions={actions} />}
          lead={context.thinks !== null && <Thinks said={context.thinks} now={view.now} actions={actions} />}
        />
        <SentLine item={item} view={view} />
      </div>
      {!folded && <IfYes context={context} />}
    </div>
  );
}
