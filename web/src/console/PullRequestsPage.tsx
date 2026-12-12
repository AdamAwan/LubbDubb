import { useMemo, type JSX } from 'react';
import type { CockpitView } from '../view/viewModel.js';
import type { CockpitActions } from '../cockpit/actions.js';
import type { ListenItem, OpenPullRequest } from '../types.js';
import { buildPrsPage, PR_SECTION, rungLabel, type PrRow, type PrStackBlock, type RestRow } from '../view/prsPage.js';
import { goalIssue } from '../view/goalRefs.js';
import { buildGoalPage } from '../view/goalPage.js';
import { buildGoalTrack } from '../view/goalStages.js';
import { Track } from '../components/track.js';
import { prHeadline } from '../view/prHeadline.js';
import { plural } from '../view/plural.js';
import { BareButton, Button } from '../components/button.js';
import { classes } from '../components/classes.js';
import { Ref, refLabel } from '../components/refs.js';
import { waitedFor } from '../components/util.js';
import { AgentOnIt } from '../components/AgentOnIt.js';
import { CiMark } from '../components/CiMark.js';
import { CommentsMark } from '../components/CommentsMark.js';
import { ReviewMark } from '../components/ReviewMark.js';
import { Page } from '../components/Page.js';
import { ClaudeButton, ListenerStatus, SentLine } from './listenControls.js';
import { StepModal } from './stepModal.js';
import { useNeedsKeys } from './needsKeys.js';
import { PrStop } from './prStop.js';

// → docs/spec/needs-you.md#pull-requests

export function PullRequestsPage({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const page = useMemo(() => buildPrsPage(view.state), [view.state]);
  const { stops } = page;
  const index = view.prsOpen === null ? -1 : stops.indexOf(view.prsOpen);
  const open = index < 0 ? null : (stops[index] ?? null);
  const step = (by: number): void => {
    if (stops.length === 0) return;
    const next = index < 0 ? (by > 0 ? 0 : stops.length - 1) : (index + by + stops.length) % stops.length;
    actions.openPrStop(stops[next] ?? null);
  };
  const close = (): void => actions.openPrStop(null);
  useNeedsKeys(step, () => undefined, close);
  const box = { view, actions };
  return (
    <Page
      title="Pull requests"
      width="reading"
      className="cn-prs cn-plainrefs"
      count={`${String(page.onYou)} waiting on you`}
      actions={
        <ListenerStatus asks={view.needsYou} listener={view.state.listener} folder={view.state.config.desktopFolder} />
      }
    >
      {page.onYou === 0 && <p className="cn-empty">Nothing is waiting on you.</p>}
      {page.stacks.length > 0 && (
        <section className="cn-card cn-prs-sec">
          <SectionHead
            title="Stacks waiting on you"
            note="asks on more than one pull request of a stack, worked together"
            count={page.stacks.length}
          />
          {page.stacks.map((block) => (
            <StackBlockRows key={block.stack.ref} block={block} {...box} />
          ))}
        </section>
      )}
      {page.sections.map((section) => (
        <section key={section.verb} className="cn-card cn-prs-sec">
          <SectionHead
            title={PR_SECTION[section.verb].title}
            note={PR_SECTION[section.verb].note}
            count={section.rows.length}
          />
          {section.rows.map((row) => (
            <PrLine key={row.pr.number} row={row} {...box} />
          ))}
        </section>
      ))}
      <Rest rows={page.rest} {...box} />
      {open !== null && (
        <StepModal
          number={index + 1}
          total={stops.length}
          noun="pull request"
          step={step}
          onClose={close}
          head={<StopNext page={page} index={index} view={view} />}
        >
          <PrStop prNumber={open} page={page} {...box} />
        </StepModal>
      )}
    </Page>
  );
}

function SectionHead({ title, note, count }: { title: string; note: string; count: number }): JSX.Element {
  return (
    <h3 className="cn-prs-head">
      {title} <i className="cn-n">{count}</i>
      <span className="cn-prs-note">{note}</span>
    </h3>
  );
}

/** What › opens next, said in the header so stepping is never a surprise. */
function StopNext({
  page,
  index,
  view,
}: {
  page: ReturnType<typeof buildPrsPage>;
  index: number;
  view: CockpitView;
}): JSX.Element | null {
  if (page.stops.length < 2) return null;
  const next = page.stops[(index + 1) % page.stops.length];
  const pr = view.state.world.pullRequests.find((p) => p.number === next);
  if (pr === undefined) return null;
  return <span className="cn-prs-next">next: {prHeadline(pr.title)}</span>;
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
  const open = (): void => actions.openPrStop(pr.number);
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
}: {
  row: PrRow;
  view: CockpitView;
  actions: CockpitActions;
  /** Drawn inside a stack block: the rung's label leads and the goal is the block's. */
  rung?: string;
}): JSX.Element {
  const { pr } = row;
  const item: ListenItem = { kind: 'pr', number: pr.number };
  const since = pr.attention.reviewWaitingSince;
  const waiting = row.reasons.length > 0;
  const openStop = (): void => actions.openPrStop(pr.number);
  return (
    <>
      <div className={classes('cn-prs-row', !waiting && 'cn-prs-row-quiet')}>
        {rung !== undefined && <span className="cn-prs-rung">{rung}</span>}
        <span className="cn-refs">
          <Ref to={`pr:${pr.number}`} />
          {rung === undefined && row.goal !== null && (
            <Ref to={row.goal} title={`Open the goal this pull request is delivering — ${refLabel(row.goal)}`} />
          )}
        </span>
        <span className="cn-prs-row-body">
          {waiting ? (
            <BareButton
              usage={{ counted: 'pr.view' }}
              className="cn-prs-row-title"
              onClick={openStop}
              title={`${pr.title} — open it here, with what it waits on you for`}
            >
              {prHeadline(pr.title)}
            </BareButton>
          ) : (
            <BareButton
              usage={{ counted: 'pr.view' }}
              className="cn-prs-row-title"
              onClick={() => actions.selectPr(pr.number)}
              title={`${pr.title} — open pull request #${String(pr.number)}`}
            >
              {prHeadline(pr.title)}
            </BareButton>
          )}
          <span className="cn-prs-row-why">{rowWhy(row, view)}</span>
        </span>
        <Marks pr={pr} view={view} actions={actions} />
        <span className="cn-prs-age">{since === undefined ? '' : waitedFor(since, view.now)}</span>
        {waiting && (
          <>
            <ClaudeButton item={item} view={view} actions={actions} compact />
            <Button size="small" usage={{ counted: 'pr.view' }} className="cn-prs-verb" onClick={openStop}>
              {PR_SECTION[row.verb].verb}
            </Button>
          </>
        )}
      </div>
      <SentLine item={item} view={view} />
    </>
  );
}

/** One line under the title: where it sits in its stack, else the court's first sentence. */
function rowWhy(row: PrRow, view: CockpitView): string {
  const said = row.pr.attention.reasons[0] ?? '';
  if (row.stack === null) return said;
  const rung = row.stack.rungs.find((r) => r.prNumber === row.pr.number);
  if (rung === undefined) return said;
  const landing = view.state.stackLandings.find((l) => l.ref === row.stack?.ref);
  const where = `${rungLabel(row.stack, rung)} of a stack of ${String(row.stack.rungs.length)}`;
  const next = rung.position === 1 ? ' · next to land' : '';
  const held = landing?.blockedBy == null ? '' : ` · held: ${landing.blockedBy}`;
  return `${where}${next}${held}`;
}

function StackBlockRows({
  block,
  view,
  actions,
}: {
  block: PrStackBlock;
  view: CockpitView;
  actions: CockpitActions;
}): JSX.Element {
  const { stack } = block;
  const landing = view.state.stackLandings.find((l) => l.ref === stack.ref);
  return (
    <div className="cn-prs-stack">
      <StackHead block={block} view={view} actions={actions} />
      <ol className="cn-prs-rungs">
        {[...block.rungs].reverse().map(({ rung, row }) =>
          row === null ? (
            <li key={rung.prNumber} className="cn-prs-row cn-prs-row-quiet">
              <span className="cn-prs-rung">{rungLabel(stack, rung)}</span>
              <span className="cn-refs">
                <Ref to={`pr:${rung.prNumber}`} />
              </span>
              <span className="cn-prs-row-body">
                <span className="cn-prs-row-title">{prHeadline(rung.title)}</span>
              </span>
            </li>
          ) : (
            <li key={rung.prNumber} className={classes(landing?.blockedPr === rung.prNumber && 'cn-prs-blocking')}>
              <PrLine row={row} view={view} actions={actions} rung={rungLabel(stack, rung)} />
            </li>
          ),
        )}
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
  view,
  actions,
}: {
  block: PrStackBlock;
  view: CockpitView;
  actions: CockpitActions;
}): JSX.Element {
  const { stack, goal } = block;
  const landing = view.state.stackLandings.find((l) => l.ref === stack.ref);
  const title = goal === null ? null : (goalIssue(view.state, goal)?.title ?? refLabel(goal));
  const goalPage = goal === null ? null : buildGoalPage(view.state, goal, view.needsYou, null);
  const track = goalPage === null ? null : buildGoalTrack(goalPage.parts);
  const first = block.rungs.find((r) => r.row !== null && r.row.reasons.length > 0);
  return (
    <div className="cn-prs-stack-head">
      <span className="cn-refs">{goal !== null && <Ref to={goal} />}</span>
      <b className="cn-prs-stack-title">{title ?? `Stack on ${stack.base}`}</b>
      {track !== null && track.total > 0 && (
        <span className="cn-prs-note">
          <Track track={track} /> {track.merged} of {track.total} merged
        </span>
      )}
      <span className="cn-prs-note">
        {plural(block.onYou, 'pull request')} of {block.rungs.length} waiting on you
        {landing?.blockedBy != null && ` · held: ${landing.blockedBy}`}
        {landing?.offer === true && ' · ready to land'}
      </span>
      {first !== undefined && (
        <Button
          size="small"
          usage={{ counted: 'pr.view' }}
          className="cn-prs-verb"
          onClick={() => actions.openPrStop(first.rung.prNumber)}
        >
          Open stack
        </Button>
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
    <section className="cn-card cn-prs-sec cn-prs-rest">
      <SectionHead title="Moving without you" note="each says what it waits on; a stack is one row" count={count} />
      {rows.length === 0 ? (
        <p className="cn-empty">Nothing else is open.</p>
      ) : (
        rows.map((row) =>
          row.kind === 'pr' ? (
            <PrLine
              key={row.pr.number}
              row={{ pr: row.pr, reasons: [], verb: 'call', goal: row.goal, stack: null }}
              view={view}
              actions={actions}
            />
          ) : (
            <RestStack key={row.stack.ref} row={row} view={view} actions={actions} />
          ),
        )
      )}
    </section>
  );
}

function RestStack({
  row,
  view,
  actions,
}: {
  row: Extract<RestRow, { kind: 'stack' }>;
  view: CockpitView;
  actions: CockpitActions;
}): JSX.Element {
  const landing = view.state.stackLandings.find((l) => l.ref === row.stack.ref);
  const bottom = row.prs[0];
  return (
    <div className="cn-prs-row cn-prs-row-quiet">
      <span className="cn-refs">{row.goal !== null && <Ref to={row.goal} />}</span>
      <span className="cn-prs-row-body">
        {bottom !== undefined && (
          <BareButton
            usage={{ counted: 'pr.view' }}
            className="cn-prs-row-title"
            onClick={() => actions.selectPr(bottom.number)}
            title={`Open pull request #${String(bottom.number)}, the bottom of this stack`}
          >
            Stack of {row.prs.length}: {prHeadline(bottom.title)}
          </BareButton>
        )}
        <span className="cn-prs-row-why">
          <span className="cn-refs">
            {row.prs.map((pr) => (
              <Ref key={pr.number} to={`pr:${pr.number}`} />
            ))}
          </span>{' '}
          {landing?.blockedBy ?? bottom?.attention.reasons[0] ?? ''}
        </span>
      </span>
    </div>
  );
}
