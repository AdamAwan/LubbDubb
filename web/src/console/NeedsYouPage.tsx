import { useMemo, type JSX, type ReactNode } from 'react';
import type { CockpitView } from '../view/viewModel.js';
import type { CockpitActions } from '../cockpit/actions.js';
import type { Agent, ListenItem } from '../types.js';
import { assignedToYou, prsOnYou, type PrOnYou } from '../view/prsOnYou.js';
import type { NeedRow } from '../view/needsYou.js';
import { asksByPr, goalLine } from '../view/goalLine.js';
import { askContext, type AskContext } from '../view/askContext.js';
import { useSupervisorFeed } from '../cockpit/supervisorFeed.js';
import { FAMILY_LABEL } from '../view/askFamilies.js';
import { KIND_LABEL } from '../view/askKinds.js';
import { GoalLineStrip } from './GoalLine.js';
import { plural } from '../view/plural.js';
import { tabUsage } from '../cockpit/usage.js';
import { BareButton, Button } from '../components/button.js';
import { Tag } from '../components/tag.js';
import { Elapsed } from '../components/Elapsed.js';
import { relTime } from '../components/util.js';
import { goalPrCards, PrCards } from './PrCards.js';
import { agentLamp } from './fleetRows.js';
import { AskCard } from './askCard.js';
import { useNeedsKeys } from './needsKeys.js';
import { ClaudeButton, ListenerStatus, SentLine } from './listenControls.js';
import { ErrorProblemItem } from '../components/ErrorProblem.js';
import { useAppErrors } from '../components/useAppErrors.js';
import { needsYouProblems, type ErrorProblem } from '../view/appErrors.js';

// → docs/spec/11-needs-you.md

/** Off to the Work tab, out of any goal opened over it. */
function openWork(actions: CockpitActions): void {
  actions.selectGoal(null);
  actions.openTab('inflight');
}

export function NeedsYouPage({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const listener = view.state.listener;
  const folder = view.state.config.desktopFolder;
  const pullRequests = view.state.world.pullRequests;
  const prs = useMemo(() => prsOnYou(pullRequests), [pullRequests]);
  return (
    <div className="cn-ny">
      <header className="cn-ny-head">
        <h2>Needs you</h2>
        <span className="cn-ny-counts">
          {plural(view.needsYou.length, 'ask')} · {plural(prs.length, 'pull request')}
        </span>
        <ListenerStatus asks={view.needsYou} listener={listener} folder={folder} />
      </header>
      {view.state.config.appErrors ? (
        <SignalsWithErrors view={view} actions={actions} prs={prs} />
      ) : (
        <Signals view={view} actions={actions} prs={prs} problems={NO_PROBLEMS} onPressed={() => undefined} />
      )}
      <FleetPanel view={view} actions={actions} />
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
  prs: readonly PrOnYou[];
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

// → docs/spec/11-needs-you.md
function Signals({
  view,
  actions,
  prs,
  problems,
  onPressed,
}: SignalsProps & { problems: readonly ErrorProblem[]; onPressed: () => void }): JSX.Element {
  const asks = view.needsYou;
  const line = goalLine(view);
  const pressed = linePressed(view.needsOpen, view.needsShut);
  const index = Math.max(
    0,
    asks.findIndex((row) => row.id === view.needsAsk),
  );
  const row = asks[index];
  const pick = (next: NeedRow | undefined): void => {
    if (next === undefined) return;
    actions.setNeeds({ needsAsk: next.id, needsFolded: false });
  };
  const step = (by: number): void => pick(asks[(index + by + asks.length) % asks.length]);
  const folded = view.needsFolded && row !== undefined && view.needsAsk === row.id;
  const fold = (): void => {
    if (row !== undefined) actions.setNeeds({ needsAsk: row.id, needsFolded: !folded });
  };
  const feed = useSupervisorFeed();
  useNeedsKeys(step, fold);
  return (
    <>
      <GoalLineStrip
        line={line}
        selected={row?.id ?? null}
        pressed={pressed}
        onPick={pick}
        onToggle={(goal, open) => actions.setNeeds(lineToggle(view, goal.ref, open))}
      />
      <div className="cn-ny-cols">
        <section className="cn-card cn-ny-col cn-ny-focus">
          <h3>
            {row === undefined ? 'Signals' : `Signal ${String(index + 1)} of ${String(asks.length)}`}
            {asks.length > 1 && (
              <span className="cn-ny-step">
                <Button size="small" usage="escalation.expand" onClick={() => step(-1)} title="Previous ask (← or K)">
                  ‹ Previous<kbd className="cn-kbd">←</kbd>
                </Button>
                <Button size="small" usage="escalation.expand" onClick={() => step(1)} title="Next ask (→ or J)">
                  Next ›<kbd className="cn-kbd">→</kbd>
                </Button>
              </span>
            )}
          </h3>
          <div className="cn-ny-scroll">
            {row === undefined ? (
              <p className="cn-empty">Nothing is waiting on you.</p>
            ) : (
              <FocusedAsk
                row={row}
                context={askContext(view, line, row, feed)}
                folded={folded}
                onFold={fold}
                view={view}
                actions={actions}
              />
            )}
            <LooseAndWrong
              loose={line.loose}
              selected={row?.id ?? null}
              onPick={pick}
              problems={problems}
              onPressed={onPressed}
              actions={actions}
            />
          </div>
        </section>
        <PrsColumn view={view} actions={actions} prs={prs} onPick={pick} />
      </div>
    </>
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

function Thinks({ said, now }: { said: NonNullable<AskContext['thinks']>; now: number }): JSX.Element {
  return (
    <div className="cn-ny-thinks">
      <span className="cn-ny-thinks-who">The supervisor · {relTime(said.at, now)}</span>
      <p>{said.text}</p>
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
          lead={context.thinks !== null && <Thinks said={context.thinks} now={view.now} />}
        />
        <SentLine item={item} view={view} />
      </div>
      {!folded && <IfYes context={context} />}
    </div>
  );
}

// → docs/spec/44-needs-you.md#pull-requests-waiting-on-you
function PrsColumn({
  view,
  actions,
  prs,
  onPick,
}: {
  view: CockpitView;
  actions: CockpitActions;
  prs: readonly PrOnYou[];
  onPick: (row: NeedRow) => void;
}): JSX.Element {
  const open = view.state.world.pullRequests.length;
  const byPr = asksByPr(view.needsYou);
  const assigned: PrOnYou[] = [];
  const own: PrOnYou[] = [];
  for (const row of prs) (assignedToYou(row.pr) ? assigned : own).push(row);
  return (
    <div className="cn-ny-prcol">
      <PrBox
        title="Assigned to you"
        empty="Nobody has asked you to review anything."
        prs={assigned}
        view={view}
        actions={actions}
        byPr={byPr}
        onPick={onPick}
      />
      <PrBox
        title="Your pull requests"
        empty="None of yours or the fleet’s is waiting on you."
        prs={own}
        view={view}
        actions={actions}
        byPr={byPr}
        onPick={onPick}
        tail={
          open > 0 && (
            <BareButton usage={tabUsage('inflight')} className="cn-ny-all" onClick={() => openWork(actions)}>
              All {open} open →
            </BareButton>
          )
        }
      />
    </div>
  );
}

function PrBox({
  title,
  empty,
  prs,
  view,
  actions,
  byPr,
  onPick,
  tail,
}: {
  title: string;
  empty: string;
  prs: readonly PrOnYou[];
  view: CockpitView;
  actions: CockpitActions;
  byPr: ReadonlyMap<number, NeedRow>;
  onPick: (row: NeedRow) => void;
  tail?: ReactNode;
}): JSX.Element {
  const cards = goalPrCards(
    prs.map(({ pr }) => pr),
    view,
  ).map((card) => {
    const item: ListenItem = { kind: 'pr', number: card.pr.number };
    const ask = byPr.get(card.pr.number);
    return {
      ...card,
      ...(ask === undefined
        ? {}
        : { open: { go: () => onPick(ask), title: `${card.pr.title} — put its ask in front` } }),
      action: <ClaudeButton item={item} view={view} actions={actions} compact />,
      below: <SentLine item={item} view={view} />,
    };
  });
  return (
    <section
      className={prs.length === 0 ? 'cn-card cn-ny-col cn-ny-prbox cn-ny-prbox-empty' : 'cn-card cn-ny-col cn-ny-prbox'}
    >
      <h3>
        {title} <i className="cn-n">{prs.length}</i>
        {tail}
      </h3>
      <div className="cn-ny-scroll">
        {prs.length === 0 ? (
          <p className="cn-empty">{empty}</p>
        ) : (
          <PrCards cards={cards} view={view} actions={actions} ghosts />
        )}
      </div>
    </section>
  );
}
