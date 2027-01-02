import { useMemo, useState, type JSX } from 'react';
import { Progress } from '@mantine/core';
import type { CockpitView } from '../view/viewModel.js';
import type { CockpitActions } from '../cockpit/actions.js';
import type { Agent, GoalSupervisorLine, ListenItem } from '../types.js';
import type { NeedRow } from '../view/needsYou.js';
import { goalLine, type GoalLine } from '../view/goalLine.js';
import { AskRail, Waited, railRows, useRailShut, type RailRow } from './askRail.js';
import { askContext, type AskContext } from '../view/askContext.js';
import { useSupervisorFeed } from '../cockpit/supervisorFeed.js';
import { FAMILY_LABEL } from '../view/askFamilies.js';
import { GoalLineStrip } from './GoalLine.js';
import { isOwnerFold } from './goalLineOwners.js';
import { PetPlatform } from './goalLinePlaces.js';
import { plural } from '../view/plural.js';
import { BareButton } from '../components/button.js';
import { Card, CardHead } from '../components/kit.js';
import { Tag } from '../components/tag.js';
import { Elapsed } from '../components/Elapsed.js';
import { relTime } from '../components/util.js';
import { agentLamp } from './fleetRows.js';
import { AskCard } from './askCard.js';
import { SmallPlans } from './smallPlans.js';
import { StepModal, stepIndex } from './stepModal.js';
import { useNeedsKeys } from './needsKeys.js';
import { ClaudeButton, ListenerStatus, SentLine } from './listenControls.js';
import { ErrorProblemItem } from '../components/ErrorProblem.js';
import { useAppErrors } from '../components/useAppErrors.js';
import { needsYouProblems, type ErrorProblem } from '../view/appErrors.js';
import { ComingUp, OrchestratorStrip } from './orchestratorStrip.js';
import { SupervisorLinks } from '../components/segmented.js';
import { Page } from '../components/Page.js';
import { Celebrations } from './celebrations.js';
import { LineNewsProvider } from './lineNewsContext.js';
import { CrewProvider } from './goalLineCrew.js';
import { Bench } from './bench.js';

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
      <SmallPlans view={view} actions={actions} />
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
  if (view.escalationByAgent.has(agent.id)) return { word: 'Question', tone: 'red' };
  if (view.limitParked.has(agent.id)) return { word: 'Limit', tone: 'amber' };
  if (agent.status === 'waiting') return { word: 'Waiting', tone: 'amber' };
  return null;
}

/** The open ask a tile stands over: an agent's question, when the queue holds it. */
export function tileAsk(agent: Agent, view: CockpitView): string | null {
  const escalation = view.escalationByAgent.get(agent.id);
  if (escalation === undefined) return null;
  return view.needsYou.some((row) => row.id === escalation.id) ? escalation.id : null;
}

// → docs/spec/needs-you.md#the-fleet-panel
function FleetPanel({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const rank = (agent: Agent): number =>
    view.escalationByAgent.has(agent.id) ? 0 : view.limitParked.has(agent.id) || agent.status === 'waiting' ? 1 : 2;
  const sorted = [...view.live].sort((a, b) => rank(a) - rank(b));
  const cap = view.state.control.cap;
  const fill = cap > 0 ? Math.min(100, Math.round((view.live.length / cap) * 100)) : 0;
  return (
    <Card className="cn-ny-fleet">
      <CardHead
        title={`${String(view.live.length)} of ${String(cap)} out`}
        note={`${String(view.upNext.length)} queued`}
      >
        <Progress value={fill} size={4} color="blue" className="cn-ny-fleet-cap" aria-hidden="true" />
      </CardHead>
      <Bench out={view.live.length} cap={cap} paused={view.state.control.paused} />
      {sorted.length === 0 ? (
        <p className="cn-empty">No agents out.</p>
      ) : (
        <div className="cn-ny-tiles">
          {sorted.map((agent) => {
            const title = agentName(agent, view);
            const state = agentState(agent, view);
            const note = agent.note ?? (state === null ? 'running' : null);
            const ask = tileAsk(agent, view);
            return (
              <BareButton
                key={agent.id}
                usage={ask === null ? { counted: 'agent.view' } : 'escalation.expand'}
                className="cn-ny-agent"
                onClick={() => (ask === null ? actions.select(agent.id) : actions.openAsk(ask))}
                title={ask === null ? `${title} — open the agent` : `${title} — answer its question`}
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
    </Card>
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
  const ownerOpensByDefault = isOwnerFold(ref);
  return open
    ? {
        needsOpen: ownerOpensByDefault ? others(view.needsOpen) : [...others(view.needsOpen), ref],
        needsShut: others(view.needsShut),
      }
    : { needsOpen: others(view.needsOpen), needsShut: [...others(view.needsShut), ref] };
}

function WaitingHead({ at, now }: { at: string; now: number }): JSX.Element | null {
  if (at === '') return null;
  return (
    <span className="cn-ny-modal-age">
      waiting <Waited at={at} now={now} />
    </span>
  );
}

function WhyFirst({ row }: { row: NeedRow | undefined }): JSX.Element | null {
  if (row?.priority === undefined) return null;
  return <p className="cn-gl-callout-why">Why first: {row.priority.reason}</p>;
}

const supervisorsByGoal = (view: CockpitView): Map<string, GoalSupervisorLine> =>
  new Map(view.state.supervisor.supervisors.map((s) => [`issue:${String(s.goal)}`, s]));

const indexOfAsk = (asks: readonly NeedRow[], id: string | null): number => asks.findIndex((row) => row.id === id);

/** The rail's rows, and each ask's number on it. */
function useRail(line: GoalLine, asks: readonly NeedRow[]): { rail: RailRow[]; order: ReadonlyMap<string, number> } {
  return useMemo(() => {
    const rail = railRows(line, asks);
    return { rail, order: new Map(rail.map((r, i) => [r.row.id, i + 1])) };
  }, [line, asks]);
}

/** The ask in front, read off the address, and the ways to move it. */
function pickedAsk(view: CockpitView, actions: CockpitActions, asks: readonly NeedRow[]): Picked {
  const index = Math.max(0, indexOfAsk(asks, view.needsAsk));
  const row = view.needsAsk === null ? undefined : asks[index];
  const pick = (next: NeedRow | undefined): void => {
    if (next !== undefined) actions.setNeeds({ needsAsk: next.id, needsFolded: false });
  };
  const close = (): void => actions.setNeeds({ needsAsk: null, needsFolded: false });
  const step = (by: number): void => pick(asks[stepIndex(row === undefined ? -1 : index, by, asks.length) ?? -1]);
  const folded = view.needsFolded && row !== undefined && view.needsAsk === row.id;
  const fold = (): void => void (row && actions.setNeeds({ needsAsk: row.id, needsFolded: !folded }));
  return { row, pick, close, step, folded, fold };
}

interface Picked {
  row: NeedRow | undefined;
  pick: (next: NeedRow | undefined) => void;
  close: () => void;
  step: (by: number) => void;
  folded: boolean;
  fold: () => void;
}

// → docs/spec/needs-you.md
function Signals({
  view,
  actions,
  problems,
  onPressed,
}: SignalsProps & { problems: readonly ErrorProblem[]; onPressed: () => void }): JSX.Element {
  const line = useMemo(() => goalLine(view), [view]);
  const { rail, order } = useRail(line, view.needsYou);
  const asks = rail.map((r) => r.row);
  const [shut, shutRail] = useRailShut();
  const pressed = useMemo(() => linePressed(view.needsOpen, view.needsShut), [view.needsOpen, view.needsShut]);
  const [hovered, setHovered] = useState<string | null>(null);
  const { row, pick, close, step, folded, fold } = pickedAsk(view, actions, asks);
  const feed = useSupervisorFeed();
  useNeedsKeys(step, fold, close);
  const selected = row?.id ?? null;
  return (
    <>
      <div className={shut ? 'cn-ny-split cn-ny-split-shut' : 'cn-ny-split'}>
        <CrewProvider state={view.state}>
          <LineNewsProvider view={view} line={line} open={selected}>
            <GoalLineStrip
              line={line}
              selected={selected}
              pressed={pressed}
              onPick={pick}
              onFold={(key, open) => actions.setNeeds(lineToggle(view, key, open))}
              onAgent={(id) => actions.select(id)}
              onFeature={(n) => actions.openFeature(n)}
              onGoal={(ref) => actions.selectGoal(ref)}
              onSupervisor={(goal) => actions.filterFeed(goal)}
              supervisors={supervisorsByGoal(view)}
              hover={{ order, hovered, onHover: setHovered, now: view.now }}
              corner={<PetPlatform view={view} actions={actions} />}
            />
          </LineNewsProvider>
        </CrewProvider>
        <AskRail
          rows={rail}
          shut={shut}
          onShut={shutRail}
          order={order}
          selected={selected}
          hovered={hovered}
          onHover={setHovered}
          onPick={pick}
          now={view.now}
        />
        <Celebrations
          view={view}
          actions={actions}
          waiting={view.needsYou.length + problems.length}
          covered={row !== undefined}
        />
      </div>
      {row !== undefined && (
        <StepModal
          number={order.get(row.id) ?? 0}
          total={asks.length}
          noun="ask"
          step={step}
          onClose={close}
          head={<WaitingHead at={row.raisedAt} now={view.now} />}
        >
          <WhyFirst row={row} />
          <FocusedAsk
            row={row}
            context={askContext(view, line, row, feed)}
            folded={folded}
            onFold={fold}
            view={view}
            actions={actions}
          />
        </StepModal>
      )}
      <Wrong problems={problems} onPressed={onPressed} actions={actions} />
    </>
  );
}

function Wrong({
  problems,
  onPressed,
  actions,
}: {
  problems: readonly ErrorProblem[];
  onPressed: () => void;
  actions: CockpitActions;
}): JSX.Element | null {
  if (problems.length === 0) return null;
  return (
    <Card className="cn-ny-wrong">
      <CardHead title={FAMILY_LABEL.wrong} count={problems.length} />
      {problems.map((p) => (
        <ErrorProblemItem
          key={`${p.environment}/${p.key}`}
          problem={p}
          compact={false}
          onPressed={onPressed}
          actions={actions}
        />
      ))}
    </Card>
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
    <div className="cn-ny-front">
      {!folded && <IfYes context={context} />}
      <div>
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
