import { useMemo, useState, type JSX, type ReactNode } from 'react';
import type { CockpitView } from '../view/viewModel.js';
import type { CockpitActions } from '../cockpit/actions.js';
import type { Agent, ListenItem } from '../types.js';
import type { NeedRow } from '../view/needsYou.js';
import { goalLine } from '../view/goalLine.js';
import { AskRail, railRows } from './askRail.js';
import { askContext, type AskContext } from '../view/askContext.js';
import { useSupervisorFeed } from '../cockpit/supervisorFeed.js';
import { FAMILY_LABEL } from '../view/askFamilies.js';
import { KIND_LABEL } from '../view/askKinds.js';
import { GoalLineStrip } from './GoalLine.js';
import { plural } from '../view/plural.js';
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
import { SupervisorLinks } from '../components/segmented.js';
import { Page } from '../components/Page.js';

// → docs/spec/needs-you.md

export function NeedsYouPage({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const listener = view.state.listener;
  const folder = view.state.config.desktopFolder;
  return (
    <Page
      title="Needs you"
      width="full"
      className="cn-ny"
      count={plural(view.needsYou.length, 'ask')}
      actions={<ListenerStatus asks={view.needsYou} listener={listener} folder={folder} />}
    >
      <OrchestratorStrip view={view} actions={actions} />
      {view.state.config.appErrors ? (
        <SignalsWithErrors view={view} actions={actions} />
      ) : (
        <Signals view={view} actions={actions} problems={NO_PROBLEMS} onPressed={() => undefined} />
      )}
      <div className="cn-ny-below">
        <FleetPanel view={view} actions={actions} />
        <ComingUp view={view} actions={actions} />
      </div>
    </Page>
  );
}

const agentName = (agent: Agent, view: CockpitView): string => view.taskFor(agent)?.title ?? agent.id;

function agentState(agent: Agent, view: CockpitView): { word: string; tone: 'red' | 'amber' } | null {
  if (view.escalationByAgent.has(agent.id)) return { word: 'question', tone: 'red' };
  if (view.limitParked.has(agent.id)) return { word: 'limit', tone: 'amber' };
  if (agent.status === 'waiting') return { word: 'waiting', tone: 'amber' };
  return null;
}

// → docs/spec/needs-you.md#the-fleet-panel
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

// → docs/spec/needs-you.md#the-callout
interface CalloutState {
  closed: boolean;
  enlarged: boolean;
  open: () => void;
  close: () => void;
  setEnlarged: (enlarged: boolean) => void;
}

function useCallout(): CalloutState {
  const [closed, setClosed] = useState(true);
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

function WhyFirst({ row }: { row: NeedRow | undefined }): JSX.Element | null {
  if (row?.priority === undefined) return null;
  return <p className="cn-gl-callout-why">Why first: {row.priority.reason}</p>;
}

const indexOfAsk = (asks: readonly NeedRow[], id: string | null): number => asks.findIndex((row) => row.id === id);

function AskModal({
  number,
  total,
  step,
  onClose,
  why,
  children,
}: {
  number: number;
  total: number;
  step: (by: number) => void;
  onClose: () => void;
  why: ReactNode;
  children: ReactNode;
}): JSX.Element {
  return (
    <div
      className="cn-gl-callout-shade"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="cn-gl-callout cn-gl-callout-big"
        role="dialog"
        aria-label={`Ask ${String(number)} of ${String(total)}`}
      >
        <h3 className="cn-gl-callout-head">
          <i className="cn-gl-num">{number}</i>
          <span className="cn-ny-modal-count">of {total}</span>
          <Stepper count={total} step={step} />
          <span className="cn-ny-step cn-gl-callout-frame">
            <Button size="small" usage="escalation.expand" onClick={onClose} title="Close (Esc)" aria-label="Close">
              <Icon name="close" />
            </Button>
          </span>
        </h3>
        {why}
        {children}
      </div>
    </div>
  );
}

// → docs/spec/needs-you.md
function Signals({
  view,
  actions,
  problems,
  onPressed,
}: SignalsProps & { problems: readonly ErrorProblem[]; onPressed: () => void }): JSX.Element {
  const line = goalLine(view);
  const asks = view.needsYou;
  const [shut, setShut] = useState(false);
  const order = new Map(asks.map((row, i) => [row.id, i + 1]));
  const [hovered, setHovered] = useState<string | null>(null);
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
  useNeedsKeys(step, fold, callout.close);
  const selected = callout.closed ? null : (row?.id ?? null);
  return (
    <>
      <div className={shut ? 'cn-ny-split cn-ny-split-shut' : 'cn-ny-split'}>
        <GoalLineStrip
          line={line}
          selected={selected}
          pressed={linePressed(view.needsOpen, view.needsShut)}
          onPick={pick}
          onToggle={(goal, open) => actions.setNeeds(lineToggle(view, goal.ref, open))}
          onAgent={(id) => actions.select(id)}
          onFeature={(n) => actions.openFeature(n)}
          onGoal={(ref) => actions.selectGoal(ref)}
          control={{ enlarged: false, onClose: callout.close, onShrink: callout.close }}
          callout={null}
          hover={{ order, hovered, onHover: setHovered }}
        />
        <AskRail
          rows={railRows(line, asks)}
          shut={shut}
          onShut={setShut}
          order={order}
          selected={selected}
          hovered={hovered}
          onHover={setHovered}
          onPick={pick}
        />
      </div>
      {row !== undefined && !callout.closed && (
        <AskModal
          number={order.get(row.id) ?? 0}
          total={asks.length}
          step={step}
          onClose={callout.close}
          why={<WhyFirst row={row} />}
        >
          <FocusedAsk
            row={row}
            context={askContext(view, line, row, feed)}
            folded={folded}
            onFold={fold}
            view={view}
            actions={actions}
          />
        </AskModal>
      )}
      <Wrong problems={problems} onPressed={onPressed} onPick={pick} actions={actions} />
    </>
  );
}

function Wrong(props: {
  problems: readonly ErrorProblem[];
  onPressed: () => void;
  onPick: (row: NeedRow) => void;
  actions: CockpitActions;
}): JSX.Element | null {
  if (props.problems.length === 0) return null;
  return (
    <section className="cn-card cn-ny-focus">
      <LooseAndWrong loose={[]} selected={null} {...props} />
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
        <section>
          <h4>If you {ifYes.words}</h4>
          <ul>
            {ifYes.outcomes.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
      )}
      {waiting !== null && (
        <section>
          <h4>Waiting on this</h4>
          <p>{waiting}</p>
        </section>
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
      {!folded && <IfYes context={context} />}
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
    </div>
  );
}
