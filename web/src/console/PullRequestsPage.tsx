import { useMemo, type JSX } from 'react';
import { Paper, Text, Title } from '@mantine/core';
import type { CockpitView } from '../view/viewModel.js';
import type { CockpitActions } from '../cockpit/actions.js';
import type { ListenItem, OpenPullRequest } from '../types.js';
import {
  buildPrsPage,
  PR_SECTION,
  rungLabel,
  type PrRow,
  type PrsPage,
  type PrStackBlock,
  type RestRow,
} from '../view/prsPage.js';
import { goalIssue } from '../view/goalRefs.js';
import { Track } from '../components/track.js';
import { prHeadline } from '../view/prHeadline.js';
import { plural } from '../view/plural.js';
import { BareButton } from '../components/button.js';
import { Kit, KitButton, Pill } from '../components/kit.js';
import { classes } from '../components/classes.js';
import { Ref, refLabel } from '../components/refs.js';
import { waitedFor } from '../components/util.js';
import { AgentOnIt } from '../components/AgentOnIt.js';
import { CiMark } from '../components/CiMark.js';
import { CommentsMark } from '../components/CommentsMark.js';
import { ReviewMark } from '../components/ReviewMark.js';
import { Page } from '../components/Page.js';
import { ClaudeButton, ListenerStatus, SentLine } from './listenControls.js';
import { StepModal, stepIndex } from './stepModal.js';
import { useNeedsKeys } from './needsKeys.js';
import { GoalRef, PrStop } from './prStop.js';

// → docs/spec/pull-requests.md#the-prs-tab

export function PullRequestsPage({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const page = useMemo(() => buildPrsPage(view.state, view.needsYou), [view.state, view.needsYou]);
  const { stops } = page;
  const index = view.prsOpen === null || stops.length === 0 ? -1 : Math.max(0, stops.indexOf(view.prsOpen));
  const open = index < 0 ? undefined : page.rows.get(stops[index] ?? -1);
  const step = (by: number): void => {
    const next = stepIndex(index, by, stops.length);
    if (next !== null) actions.openPrStop(stops[next] ?? null);
  };
  const close = (): void => actions.openPrStop(null);
  useNeedsKeys(step, null, close);
  const box = { view, actions };
  return (
    <Kit>
      <Page
        title="Pull requests"
        width="reading"
        className="cn-prs cn-plainrefs"
        count={<Text span fz="md" c="dimmed" ff="text">{`${String(stops.length)} waiting on you`}</Text>}
        actions={
          <ListenerStatus
            asks={view.needsYou}
            listener={view.state.listener}
            folder={view.state.config.desktopFolder}
          />
        }
      >
        {stops.length === 0 && <p className="cn-empty">Nothing is waiting on you.</p>}
        {page.stacks.length > 0 && (
          <Paper component="section" withBorder radius="lg" className="cn-prs-sec">
            <SectionHead
              title="Stacks waiting on you"
              note="asks on more than one pull request of a stack, worked together"
              count={page.stacks.length}
            />
            {page.stacks.map((block) => (
              <StackBlockRows key={block.stack.ref} block={block} primary={block.stops[0] === stops[0]} {...box} />
            ))}
          </Paper>
        )}
        {page.sections.map((section) => (
          <Paper component="section" key={section.verb} withBorder radius="lg" className="cn-prs-sec">
            <SectionHead
              title={PR_SECTION[section.verb].title}
              note={PR_SECTION[section.verb].note}
              count={section.rows.length}
            />
            {section.rows.map((row) => (
              <PrLine key={row.pr.number} row={row} first={row.pr.number === stops[0]} {...box} />
            ))}
          </Paper>
        ))}
        <Rest rows={page.rest} {...box} />
        {open !== undefined && (
          <StepModal
            number={index + 1}
            total={stops.length}
            noun="pull request"
            step={step}
            onClose={close}
            head={<StopNext page={page} index={index} />}
          >
            <PrStop row={open} page={page} {...box} />
          </StepModal>
        )}
      </Page>
    </Kit>
  );
}

function SectionHead({ title, note, count }: { title: string; note: string; count: number }): JSX.Element {
  return (
    <div className="cn-prs-head">
      <Title order={3} fz="md">
        {title}
      </Title>
      <Pill>{count}</Pill>
      <Text span fz="sm" c="dimmed">
        {note}
      </Text>
    </div>
  );
}

/** What › opens next, said in the header so stepping is never a surprise. */
function StopNext({ page, index }: { page: PrsPage; index: number }): JSX.Element | null {
  if (page.stops.length < 2) return null;
  const next = page.rows.get(page.stops[(index + 1) % page.stops.length] ?? -1);
  if (next === undefined) return null;
  return (
    <span className="cn-prs-next">
      next: <Ref to={`pr:${next.pr.number}`} /> {prHeadline(next.pr.title)}
    </span>
  );
}

function Marks({
  pr,
  view,
  actions,
}: {
  pr: OpenPullRequest;
  view: CockpitView;
  actions: CockpitActions;
}): JSX.Element {
  const onIt = view.agentOnBranch.get(pr.branch);
  const open = (): void => actions.selectPr(pr.number);
  return (
    <span className="cn-prs-marks cn-slot-read">
      {onIt === undefined ? (
        <CiMark pr={pr} reserve onOpen={open} />
      ) : (
        <AgentOnIt agentId={onIt.id} note={onIt.note} actions={actions} />
      )}
      <ReviewMark review={pr.review} now={view.now} reserve onOpen={open} />
      <CommentsMark comments={pr.unresolvedComments} reserve onOpen={open} />
    </span>
  );
}

function PrLine({
  row,
  view,
  actions,
  rung,
  first = false,
}: {
  row: PrRow;
  view: CockpitView;
  actions: CockpitActions;
  /** Drawn inside a stack block: the rung's label leads and the goal is the block's. */
  rung?: string;
  /** The page's first stop, whose button is the filled one. */
  first?: boolean;
}): JSX.Element {
  const { pr, verb } = row;
  const item: ListenItem = { kind: 'pr', number: pr.number };
  const since = pr.attention.reviewWaitingSince;
  const openStop = (): void => actions.openPrStop(pr.number);
  return (
    <>
      <div className={classes('cn-prs-row', verb === null && 'cn-prs-row-quiet')}>
        {rung !== undefined && <span className="cn-prs-rung">{rung}</span>}
        <span className="cn-refs">
          <Ref to={`pr:${pr.number}`} />
          {rung === undefined && row.goal !== null && <GoalRef goal={row.goal} />}
        </span>
        <span className="cn-prs-row-body">
          <Text
            component={BareButton}
            fz="md"
            fw={verb === null ? 400 : 600}
            usage={{ counted: 'pr.view' }}
            className="cn-prs-row-title"
            onClick={verb === null ? () => actions.selectPr(pr.number) : openStop}
            title={
              verb === null
                ? `${pr.title} — open pull request #${String(pr.number)}`
                : `${pr.title} — open it here, with what it waits on you for`
            }
          >
            {prHeadline(pr.title)}
          </Text>
          <Text span fz="sm" c="dimmed" truncate>
            {row.why}
          </Text>
        </span>
        <Marks pr={pr} view={view} actions={actions} />
        <span className="cn-prs-age">{since === undefined ? '' : waitedFor(since, view.now)}</span>
        <span className="cn-prs-acts">
          {verb !== null && (
            <>
              <ClaudeButton item={item} view={view} actions={actions} compact />
              <KitButton primary={first} usage={{ counted: 'pr.view' }} className="cn-prs-verb" onClick={openStop}>
                {PR_SECTION[verb].verb}
              </KitButton>
            </>
          )}
        </span>
      </div>
      <SentLine item={item} view={view} showHeld={verb !== null} />
    </>
  );
}

function StackBlockRows({
  block,
  primary,
  view,
  actions,
}: {
  block: PrStackBlock;
  primary: boolean;
  view: CockpitView;
  actions: CockpitActions;
}): JSX.Element {
  const { stack } = block;
  return (
    <div className="cn-prs-stack">
      <StackHead block={block} primary={primary} view={view} actions={actions} />
      <ol className="cn-prs-rungs">
        {[...block.rungs].reverse().map(({ rung, row }) => (
          <li key={rung.prNumber} className={classes(block.landing?.blockedPr === rung.prNumber && 'cn-prs-blocking')}>
            {row === null ? (
              <div className="cn-prs-row cn-prs-row-quiet">
                <span className="cn-prs-rung">{rungLabel(stack, rung)}</span>
                <span className="cn-refs">
                  <Ref to={`pr:${rung.prNumber}`} />
                </span>
                <span className="cn-prs-row-body">
                  <Text span fz="md" truncate>
                    {prHeadline(rung.title)}
                  </Text>
                </span>
              </div>
            ) : (
              <PrLine row={row} view={view} actions={actions} rung={rungLabel(stack, rung)} />
            )}
          </li>
        ))}
      </ol>
      <p className="cn-prs-foot">
        {stack.mergedBelow.length > 0 && `✓ ${plural(stack.mergedBelow.length, 'part')} merged below · `}↓{' '}
        <code>{stack.base}</code>
      </p>
    </div>
  );
}

function StackHead({
  block,
  primary,
  view,
  actions,
}: {
  block: PrStackBlock;
  primary: boolean;
  view: CockpitView;
  actions: CockpitActions;
}): JSX.Element {
  const { stack, goal, landing, track } = block;
  const title = goal === null ? null : (goalIssue(view.state, goal)?.title ?? refLabel(goal));
  const first = block.stops[0];
  return (
    <div className="cn-prs-stack-head">
      <span className="cn-refs">{goal !== null && <Ref to={goal} />}</span>
      <Text span fz="md" fw={600}>
        {title ?? `Stack on ${stack.base}`}
      </Text>
      {track !== null && (
        <span className="cn-prs-note">
          <Track track={track} /> {track.merged} of {track.total} merged
        </span>
      )}
      <span className="cn-prs-note">
        {block.stops.length} of {block.rungs.length} waiting on you
      </span>
      {landing?.blockedBy != null && <Pill tone="red">Held: {landing.blockedBy}</Pill>}
      {landing?.offer === true && <Pill tone="green">Ready to land</Pill>}
      {first !== undefined && (
        <KitButton
          primary={primary}
          usage={{ counted: 'pr.view' }}
          className="cn-prs-verb"
          onClick={() => actions.openPrStop(first)}
        >
          Open stack
        </KitButton>
      )}
    </div>
  );
}

function Rest({
  rows,
  view,
  actions,
}: {
  rows: readonly RestRow[];
  view: CockpitView;
  actions: CockpitActions;
}): JSX.Element {
  const count = rows.reduce((n, row) => n + (row.kind === 'pr' ? 1 : row.prs.length), 0);
  return (
    <Paper component="section" withBorder radius="lg" className="cn-prs-sec">
      <SectionHead title="Moving without you" note="each says what it waits on; a stack is one row" count={count} />
      {rows.length === 0 ? (
        <p className="cn-empty">Nothing else is open.</p>
      ) : (
        rows.map((row) =>
          row.kind === 'pr' ? (
            <PrLine key={row.row.pr.number} row={row.row} view={view} actions={actions} />
          ) : (
            <RestStack key={row.stack.ref} row={row} actions={actions} />
          ),
        )
      )}
    </Paper>
  );
}

function RestStack({
  row,
  actions,
}: {
  row: Extract<RestRow, { kind: 'stack' }>;
  actions: CockpitActions;
}): JSX.Element {
  const bottom = row.prs[0];
  return (
    <div className="cn-prs-row cn-prs-row-quiet">
      <span className="cn-refs">{row.goal !== null && <Ref to={row.goal} />}</span>
      <span className="cn-prs-row-body">
        {bottom !== undefined && (
          <Text
            component={BareButton}
            fz="md"
            usage={{ counted: 'pr.view' }}
            className="cn-prs-row-title"
            onClick={() => actions.selectPr(bottom.number)}
            title={`Open pull request #${String(bottom.number)}, the bottom of this stack`}
          >
            Stack of {row.prs.length}: {prHeadline(bottom.title)}
          </Text>
        )}
        <Text span fz="sm" c="dimmed" truncate className="cn-prs-row-why">
          <span className="cn-refs">
            {row.prs.map((pr) => (
              <Ref key={pr.number} to={`pr:${pr.number}`} />
            ))}
          </span>{' '}
          {row.why}
        </Text>
      </span>
    </div>
  );
}
