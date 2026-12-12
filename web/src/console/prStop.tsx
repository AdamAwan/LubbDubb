import type { JSX } from 'react';
import type { CockpitView } from '../view/viewModel.js';
import type { CockpitActions } from '../cockpit/actions.js';
import type { ListenItem } from '../types.js';
import { PR_SECTION, rungLabel, type PrRow, type PrsPage } from '../view/prsPage.js';
import { asksByPr } from '../view/goalLine.js';
import { buildPrPage } from '../view/prPage.js';
import { prHeadline } from '../view/prHeadline.js';
import { AsyncButton } from '../components/AsyncButton.js';
import { BareButton } from '../components/button.js';
import { classes } from '../components/classes.js';
import { CONTROL_CLASS } from '../components/controls.js';
import { PrDescription } from '../components/PrDescription.js';
import { PrLink, Ref, refLabel } from '../components/refs.js';
import { waitedFor } from '../components/util.js';
import { AskCard } from './askCard.js';
import { ClaudeButton, SentLine } from './listenControls.js';
import { Merge, Review, Threads } from './PrPage.js';

// → docs/spec/needs-you.md#the-pull-request-modal

type Stack = NonNullable<PrRow['stack']>;

function rowFor(page: PrsPage, prNumber: number): PrRow | null {
  for (const block of page.stacks) for (const r of block.rungs) if (r.row?.pr.number === prNumber) return r.row;
  for (const section of page.sections) for (const row of section.rows) if (row.pr.number === prNumber) return row;
  return null;
}

export function PrStop({
  prNumber,
  page,
  view,
  actions,
}: {
  prNumber: number;
  page: PrsPage;
  view: CockpitView;
  actions: CockpitActions;
}): JSX.Element | null {
  const row = rowFor(page, prNumber);
  const detail = buildPrPage(view.state, prNumber);
  if (row === null || detail === null) return null;
  const { pr } = row;
  const ask = asksByPr(view.needsYou).get(pr.number);
  const item: ListenItem = { kind: 'pr', number: pr.number };
  return (
    <div className={classes('cn-prstop', row.stack !== null && 'cn-prstop-stacked')}>
      {row.stack !== null && (
        <StackRail stack={row.stack} current={pr.number} page={page} view={view} actions={actions} />
      )}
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
        <div className="cn-prstop-acts">
          {ask === undefined && <ClaudeButton item={item} view={view} actions={actions} />}
          <PrLink number={pr.number} className={CONTROL_CLASS}>
            Open pull request ↗
          </PrLink>
        </div>
        <SentLine item={item} view={view} />
      </div>
    </div>
  );
}

function StopHead({ row, view, actions }: { row: PrRow; view: CockpitView; actions: CockpitActions }): JSX.Element {
  const { pr } = row;
  const since = pr.attention.reviewWaitingSince;
  const section = PR_SECTION[row.verb];
  return (
    <>
      <div className="cn-prstop-top">
        <b className={`cn-ink-${section.tone}`}>{section.title}</b>
        <span className="cn-refs">
          <Ref to={`pr:${pr.number}`} />
          {row.goal !== null && (
            <Ref to={row.goal} title={`Open the goal this pull request is delivering — ${refLabel(row.goal)}`} />
          )}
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
  stack,
  current,
  page,
  view,
  actions,
}: {
  stack: Stack;
  current: number;
  page: PrsPage;
  view: CockpitView;
  actions: CockpitActions;
}): JSX.Element {
  const landing = view.state.stackLandings.find((l) => l.ref === stack.ref);
  const topFirst = [...stack.rungs].sort((a, b) => b.position - a.position);
  return (
    <aside className="cn-prstop-rail" aria-label="The stack">
      <h4>
        The stack · {stack.rungs.length} open · lands on <code>{stack.base}</code>
      </h4>
      <ol>
        {topFirst.map((rung) => {
          const row = rowFor(page, rung.prNumber);
          const stop = page.stops.includes(rung.prNumber);
          return (
            <li
              key={rung.prNumber}
              className={classes(
                'cn-prstop-rung',
                rung.prNumber === current && 'cn-prstop-here',
                landing?.blockedPr === rung.prNumber && 'cn-prstop-blocking',
              )}
            >
              <span className="cn-prs-rung">{rungLabel(stack, rung)}</span>
              <span className="cn-prstop-rung-body">
                <BareButton
                  usage={{ counted: 'pr.view' }}
                  className="cn-prstop-rung-title"
                  onClick={() => (stop ? actions.openPrStop(rung.prNumber) : actions.selectPr(rung.prNumber))}
                  title={stop ? `${rung.title} — open it here` : `${rung.title} — open its page`}
                >
                  {prHeadline(rung.title)}
                </BareButton>
                <span className="cn-prstop-rung-what">
                  {row === null ? 'nothing from you' : PR_SECTION[row.verb].title}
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
  landing: CockpitView['state']['stackLandings'][number] | undefined;
  actions: CockpitActions;
}): JSX.Element | null {
  if (landing === undefined) return null;
  if (landing.landing !== null) {
    return <p className="cn-prstop-land">Landing · {landing.landed} merged so far</p>;
  }
  if (landing.offer) {
    return (
      <AsyncButton
        className={CONTROL_CLASS}
        usage={{ counted: 'pr.accept' }}
        onClick={() => actions.setStackLanding(stack.ref, true)}
        title="Merge every rung, bottom first, each once the one beneath has landed — it stops and asks if a rung goes wrong"
      >
        Land all {stack.rungs.length}
      </AsyncButton>
    );
  }
  return landing.blockedBy === null ? null : <p className="cn-prstop-land cn-alarm">Held: {landing.blockedBy}</p>;
}
