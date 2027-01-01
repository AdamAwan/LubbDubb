import { useMemo, type JSX } from 'react';
import type { CockpitView } from '../view/viewModel.js';
import type { CockpitActions } from '../cockpit/actions.js';
import type { ListenItem } from '../types.js';
import { PR_SECTION, rungLabel, topFirst, type PrRow, type PrsPage } from '../view/prsPage.js';
import { asksByPr } from '../view/goalLine.js';
import { buildPrPage } from '../view/prPage.js';
import { prHeadline } from '../view/prHeadline.js';
import { AsyncButton } from '../components/AsyncButton.js';
import { BareButton } from '../components/button.js';
import { classes } from '../components/classes.js';
import { CONTROL_CLASS } from '../components/controls.js';
import { PrDescription } from '../components/PrDescription.js';
import { HeadRow } from '../components/panel.js';
import { PrLink, Ref, refLabel } from '../components/refs.js';
import { waitedFor } from '../components/util.js';
import { AskCard } from './askCard.js';
import { ClaudeButton, SentLine } from './listenControls.js';
import { Merge, Review, Threads } from './PrPage.js';

// → docs/spec/pull-requests.md#the-pull-request-modal

type Stack = NonNullable<PrRow['stack']>;

export function GoalRef({ goal }: { goal: string }): JSX.Element {
  return <Ref to={goal} title={`Open the goal this pull request is delivering — ${refLabel(goal)}`} />;
}

export function PrStop({
  row,
  page,
  view,
  actions,
}: {
  row: PrRow;
  page: PrsPage;
  view: CockpitView;
  actions: CockpitActions;
}): JSX.Element | null {
  const { pr } = row;
  const detail = useMemo(() => buildPrPage(view.state, pr.number), [view.state, pr.number]);
  const ask = useMemo(() => asksByPr(view.needsYou).get(pr.number), [view.needsYou, pr.number]);
  if (detail === null) return null;
  const item: ListenItem = { kind: 'pr', number: pr.number };
  return (
    <div className="cn-prstop">
      {row.stack !== null && <StackRail row={row} stack={row.stack} page={page} actions={actions} />}
      <div className="cn-prstop-main">
        <StopHead row={row} view={view} actions={actions} />
        {pr.attention.reasons.length > 0 && (
          <ul className="cn-prstop-said">
            {pr.attention.reasons.map((said) => (
              <li key={said}>{said}</li>
            ))}
          </ul>
        )}
        {ask !== undefined && (
          <AskCard
            row={ask}
            view={view}
            expanded
            inGoal
            onExpand={() => undefined}
            actions={actions}
            claude={<ClaudeButton item={{ kind: 'ask', id: ask.id }} view={view} actions={actions} />}
          />
        )}
        {row.reasons.includes('describe') && (
          <PrDescription
            prNumber={pr.number}
            open={detail.open}
            desktopFolder={view.state.config.desktopFolder}
            now={view.now}
          />
        )}
        {row.reasons.includes('comments') && <Threads page={detail} view={view} actions={actions} />}
        <Review page={detail} view={view} />
        <Merge page={detail} />
        <HeadRow>
          {ask === undefined && <ClaudeButton item={item} view={view} actions={actions} />}
          <PrLink number={pr.number} className={CONTROL_CLASS}>
            Open pull request ↗
          </PrLink>
        </HeadRow>
        <SentLine item={item} view={view} />
      </div>
    </div>
  );
}

function StopHead({ row, view, actions }: { row: PrRow; view: CockpitView; actions: CockpitActions }): JSX.Element {
  const { pr } = row;
  const since = pr.attention.reviewWaitingSince;
  const section = row.verb === null ? null : PR_SECTION[row.verb];
  return (
    <>
      <div className="cn-prstop-top">
        {section !== null && <b className={`cn-ink-${section.tone}`}>{section.title}</b>}
        <span className="cn-refs">
          <Ref to={`pr:${pr.number}`} />
          {row.goal !== null && <GoalRef goal={row.goal} />}
        </span>
        {since !== undefined && <span>waiting {waitedFor(since, view.now)}</span>}
      </div>
      <h2 className="cn-prstop-title">
        <BareButton
          usage={{ counted: 'pr.view' }}
          onClick={() => actions.selectPr(pr.number)}
          title={`Open the page of pull request #${String(pr.number)}: every thread, its checks and the work on its branch`}
        >
          {prHeadline(pr.title)}
        </BareButton>
      </h2>
    </>
  );
}

function StackRail({
  row,
  stack,
  page,
  actions,
}: {
  row: PrRow;
  stack: Stack;
  page: PrsPage;
  actions: CockpitActions;
}): JSX.Element {
  const { landing } = row;
  return (
    <aside className="cn-prstop-rail" aria-label="The stack">
      <h4>
        The stack · {stack.rungs.length} open · lands on <code>{stack.base}</code>
      </h4>
      <ol>
        {topFirst(stack).map((rung) => {
          const verb = page.rows.get(rung.prNumber)?.verb ?? null;
          return (
            <li
              key={rung.prNumber}
              className={classes(
                'cn-prstop-rung',
                rung.prNumber === row.pr.number && 'cn-prstop-here',
                landing?.blockedPr === rung.prNumber && 'cn-prs-blocking',
              )}
            >
              <span className="cn-prs-rung">{rungLabel(stack, rung)}</span>
              <span className="cn-prstop-rung-body">
                <BareButton
                  usage={{ counted: 'pr.view' }}
                  className="cn-prstop-rung-title"
                  onClick={() => (verb === null ? actions.selectPr(rung.prNumber) : actions.openPrStop(rung.prNumber))}
                  title={verb === null ? `${rung.title} — open its page` : `${rung.title} — open it here`}
                >
                  {prHeadline(rung.title)}
                </BareButton>
                <span className="cn-prstop-rung-what">
                  {verb === null ? 'nothing from you' : PR_SECTION[verb].title}
                  {rung.position === 1 && ' · next to land'}
                </span>
              </span>
            </li>
          );
        })}
        {stack.mergedBelow.map((part) => (
          <li key={`merged-${String(part.seq)}`} className="cn-prstop-rung cn-prstop-merged">
            <span className="cn-prs-rung">✓</span>
            <span className="cn-prstop-rung-body">
              <span className="cn-prstop-rung-title">{part.title}</span>
              <span className="cn-prstop-rung-what">merged</span>
            </span>
          </li>
        ))}
        <li className="cn-prstop-rung cn-prstop-merged">
          <span className="cn-prs-rung">↓</span>
          <code>{stack.base}</code>
        </li>
      </ol>
      <Landing stack={stack} landing={landing} actions={actions} />
    </aside>
  );
}

function Landing({
  stack,
  landing,
  actions,
}: {
  stack: Stack;
  landing: PrRow['landing'];
  actions: CockpitActions;
}): JSX.Element | null {
  if (landing === null) return null;
  const record = landing.landing;
  if (record?.status === 'standing') {
    return <p className="cn-prstop-land">Landing · {landing.landed} merged so far</p>;
  }
  const stopped =
    record?.status === 'stopped' ? (
      <p className="cn-prstop-land cn-alarm">Landing stopped{record.reason === null ? '' : `: ${record.reason}`}</p>
    ) : null;
  if (landing.offer) {
    return (
      <>
        {stopped}
        <AsyncButton
          size="small"
          usage={{ counted: 'pr.accept' }}
          onClick={() => actions.setStackLanding(stack.ref, true)}
          title="Merge every rung, bottom first, each once the one beneath has landed — it stops and asks if a rung goes wrong"
        >
          Land all {stack.rungs.length}
        </AsyncButton>
      </>
    );
  }
  return (
    <>
      {stopped}
      {landing.blockedBy !== null && <p className="cn-prstop-land cn-alarm">Held: {landing.blockedBy}</p>}
    </>
  );
}
