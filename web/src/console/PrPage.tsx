import type { JSX } from 'react';
import { Text } from '@mantine/core';
import type { CockpitActions } from '../cockpit/actions.js';
import type { CockpitView } from '../view/viewModel.js';
import type { PrPageView } from '../view/prPage.js';
import type { OpenPullRequest, PrReviewThread, PrThreadMessage, PrThreadState, PullRequest } from '../types.js';
import { AsyncButton } from '../components/AsyncButton.js';
import { CONTROL_CLASS } from '../components/controls.js';
import { Button } from '../components/button.js';
import { CI_TONE, CiMark } from '../components/CiMark.js';
import { Card, CardHead } from '../components/kit.js';
import { ReviewDetail, ReviewMark } from '../components/ReviewMark.js';
import { PrDescription } from '../components/PrDescription.js';
import { PrLink, Ref } from '../components/refs.js';
import { renderMarkdown } from '../components/markdown.js';
import { relTime } from '../components/util.js';
import { CourtChip } from './goalChips.js';
import { HeadRow } from '../components/panel.js';
import { Tag, type TagTone } from '../components/tag.js';

// → docs/spec/cockpit.md

export function PrPage({
  page,
  view,
  actions,
}: {
  page: PrPageView;
  view: CockpitView;
  actions: CockpitActions;
}): JSX.Element {
  return (
    <div className="cn-goal cn-prpage">
      <Masthead page={page} view={view} />
      <div className="cn-prcols">
        <Threads page={page} view={view} actions={actions} />
        <div className="cn-prcol">
          {/* Directly under the masthead, because a description is written after the
              change is read and this is the page it is read on — and above the review,
              because what a reviewer meets first is what the operator is writing.
              → docs/spec/pull-request-descriptions.md#the-pull-requests-own-page-is-where-it-is-written */}
          <PrDescription
            prNumber={page.pr.number}
            open={page.open}
            desktopFolder={view.state.config.desktopFolder}
            now={view.now}
          />
          <Review page={page} view={view} />
          <Checks pr={page.pr} />
          <Merge page={page} />
          <Work page={page} view={view} actions={actions} />
        </div>
      </div>
    </div>
  );
}

const STATE_TONE: Record<string, TagTone | undefined> = { merged: 'green', closed: undefined, open: 'blue' };

function Masthead({ page, view }: { page: PrPageView; view: CockpitView }): JSX.Element {
  const { pr } = page;
  const state = pr.state ?? (pr.merged ? 'merged' : 'open');
  return (
    <Card className="cn-prhead">
      <HeadRow align="baseline" className="cn-prtitle">
        <span className="cn-prnum">#{pr.number}</span>
        <h2>{pr.title}</h2>
        <PrLink number={pr.number} className={CONTROL_CLASS}>
          Open pull request ↗
        </PrLink>
      </HeadRow>
      <BranchLine pr={pr} />
      <HeadRow>
        <Tag tone={STATE_TONE[state]} fill={STATE_TONE[state] !== undefined}>
          {state}
        </Tag>
        <CiMark pr={pr} />
        {/* The same mark the row carries, from the same record — the card in the
            rail is where its findings are read. */}
        <ReviewMark review={pr.review} now={view.now} />
        {pr.approved === true && (
          <Tag tone="green" fill>
            Approved
          </Tag>
        )}
        {pr.mergeableState !== undefined && pr.mergeableState !== 'unknown' && (
          <Tag tone={pr.mergeableState === 'clean' ? 'green' : 'amber'} fill>
            {pr.mergeableState}
          </Tag>
        )}
        {page.waiting > 0 && (
          <Tag tone="amber" fill>
            {page.waiting} thread{page.waiting === 1 ? '' : 's'} on us
          </Tag>
        )}
        {/* Whose court, quoted from the server — only an open pull request has one,
            because nothing is waiting on anybody once it has left the open set. */}
        {page.open && isOpenPr(pr) && <CourtChip pr={pr} now={view.now} />}
        {/* The goal alone: a ref onto *this* pull request now opens this very
            page, and the provider's own is the control above. */}
        {page.goalRef !== null && (
          <span className="cn-refs">
            <Ref to={page.goalRef} />
          </span>
        )}
      </HeadRow>
    </Card>
  );
}

function BranchLine({ pr }: { pr: PullRequest }): JSX.Element {
  return (
    <div className="cn-prbranch">
      {pr.branch}
      {pr.baseBranch !== undefined && <> → {pr.baseBranch}</>}
      {pr.headSha !== undefined && <> · head {pr.headSha.slice(0, 7)}</>}
      {pr.author !== undefined && <> · opened by {pr.author}</>}
    </div>
  );
}

function isOpenPr(pr: PullRequest): pr is OpenPullRequest {
  return pr.attention !== undefined && pr.health !== undefined && pr.ciVerdict !== undefined;
}

const THREAD_TONE: Record<PrThreadState, TagTone> = {
  reopened: 'amber',
  open: 'amber',
  answered: 'blue',
  resolved: 'green',
};

const THREAD_SAID: Record<PrThreadState, string> = {
  reopened: 'You put this back to the fleet — it reads as unanswered and will be picked up again',
  open: 'Nobody from the fleet has answered this yet',
  answered: 'The fleet replied last; this is with the reviewer',
  resolved: 'The reviewer closed this thread',
};

function CardText({ children }: { children: string }): JSX.Element {
  return (
    <Text fz="sm" c="dimmed" className="cn-prtext">
      {children}
    </Text>
  );
}

export function Threads({
  page,
  view,
  actions,
}: {
  page: PrPageView;
  view: CockpitView;
  actions: CockpitActions;
}): JSX.Element {
  const { threads, counts } = page;
  return (
    <Card>
      <CardHead
        title="Review threads"
        count={threads?.length}
        note={
          threads !== null && threads.length > 0
            ? `${counts.reopened > 0 ? `${counts.reopened} reopened · ` : ''}${counts.open} open · ${counts.answered} answered · ${counts.resolved} resolved`
            : undefined
        }
      />
      {/* Absent and empty are different answers and are said differently. A
          provider that does not report threads leaves the field unset, and drawing
          that as "no threads" would claim nobody has reviewed this — the opposite
          of what is known. → docs/spec/pull-requests.md#review-threads */}
      {threads === null ? (
        <CardText>This provider does not report review threads, so there is nothing to draw here.</CardText>
      ) : threads.length === 0 ? (
        <CardText>Nobody has left a review comment on this pull request.</CardText>
      ) : (
        threads.map((thread) => <Thread key={thread.id} thread={thread} page={page} view={view} actions={actions} />)
      )}
    </Card>
  );
}

function Thread({
  thread,
  page,
  view,
  actions,
}: {
  thread: PrReviewThread;
  page: PrPageView;
  view: CockpitView;
  actions: CockpitActions;
}): JSX.Element {
  const reopened = thread.state === 'reopened';
  const canReopen = page.open && (reopened || thread.state === 'answered' || thread.state === 'resolved');
  return (
    <article className={`cn-thread cn-th-${thread.state}`}>
      <div className="cn-throw">
        <Tag tone={THREAD_TONE[thread.state]} fill title={THREAD_SAID[thread.state]}>
          {thread.state}
        </Tag>
        {thread.path !== undefined && (
          <span className="cn-thwhere" title={thread.path}>
            {thread.path}
            {thread.line !== undefined && `:${thread.line}`}
          </span>
        )}
        {thread.reopenedAt !== undefined && (
          <span className="cn-thwhen">reopened {relTime(thread.reopenedAt, view.now)}</span>
        )}
        {canReopen && (
          <AsyncButton
            size="small"
            usage={reopened ? 'review-thread.undo' : 'review-thread.reject'}
            onClick={() => actions.reopenThread(page.pr.number, thread.id, !reopened)}
            title={
              reopened
                ? 'Take the ask back — the thread goes back to standing as the provider has it'
                : 'Put this back to the fleet: it reads as unanswered, and the next pulse dispatches for it'
            }
          >
            {reopened ? 'Never mind' : 'Reopen'}
          </AsyncButton>
        )}
      </div>
      <Message message={{ id: thread.id, author: thread.author, body: thread.body, ours: false }} view={view} />
      {/* The replies hang under the comment they answer rather than beside it: a
          flat run of messages made a thread of three read as three threads. */}
      {thread.replies.length > 0 && (
        <div className="cn-threplies">
          {thread.replies.map((reply) => (
            <Message key={reply.id} message={reply} view={view} />
          ))}
        </div>
      )}
    </article>
  );
}

function Message({ message, view }: { message: PrThreadMessage; view: CockpitView }): JSX.Element {
  return (
    <div className="cn-thmsg">
      <span className="cn-thwho">
        {message.author}
        {message.ours && (
          <Tag tone="violet" fill>
            Fleet
          </Tag>
        )}
      </span>
      <div className="cn-thtext">{renderMarkdown(message.body, view.state.refUrls)}</div>
    </div>
  );
}

const CHECK_TONE: Record<string, TagTone | undefined> = { dispatch: 'red', escalate: 'amber', ignored: undefined };

function Checks({ pr }: { pr: PullRequest }): JSX.Element {
  const verdict = pr.ciVerdict;
  const rows = [
    ...(verdict?.dispatch ?? []).map((c) => ({ name: c.name, kind: 'dispatch' })),
    ...(verdict?.escalate ?? []).map((c) => ({ name: c.name, kind: 'escalate' })),
    ...(verdict?.ignored ?? []).map((c) => ({ name: c.name, kind: 'ignored' })),
  ];
  return (
    <Card>
      <CardHead title="Checks">
        <Tag tone={CI_TONE[pr.ciStatus]} fill>
          {pr.ciStatus}
        </Tag>
      </CardHead>
      {rows.length === 0 ? (
        <CardText>
          {pr.ciChecksWithheld === true
            ? 'This deployment withholds the per-check detail; the aggregate above is the whole reading.'
            : 'The provider reported no per-check detail for this pull request.'}
        </CardText>
      ) : (
        rows.map((row) => (
          <div className="cn-prrow" key={`${row.kind}:${row.name}`}>
            <Text span fz="md" className="cn-prrow-body">
              {row.name}
            </Text>
            <Tag tone={CHECK_TONE[row.kind]} fill={CHECK_TONE[row.kind] !== undefined}>
              {row.kind}
            </Tag>
          </div>
        ))
      )}
    </Card>
  );
}

export function Review({ page, view }: { page: PrPageView; view: CockpitView }): JSX.Element | null {
  const review = page.pr.review;
  if (review === undefined) return null;
  return (
    <Card>
      <CardHead title="Fleet review" />
      <ReviewDetail review={review} now={view.now} />
    </Card>
  );
}

export function Merge({ page }: { page: PrPageView }): JSX.Element | null {
  const reasons = page.pr.health?.reasons ?? [];
  if (reasons.length === 0) return null;
  return (
    <Card>
      <CardHead title="Held up by" />
      {reasons.map((reason) => (
        <div className="cn-prrow" key={reason}>
          <i className="cn-lamp cn-wait" />
          <Text span fz="md" className="cn-prrow-body">
            {reason}
          </Text>
        </div>
      ))}
    </Card>
  );
}

function Work({ page, view, actions }: { page: PrPageView; view: CockpitView; actions: CockpitActions }): JSX.Element {
  return (
    <Card>
      <CardHead title="Work on this branch" count={page.work.length} />
      {page.work.length === 0 ? (
        <CardText>No agent has been dispatched onto this branch.</CardText>
      ) : (
        page.work.map((task) => (
          <div className="cn-prrow" key={task.id}>
            <span className="cn-prrow-body">
              <Text span fz="md" fw={600}>
                {task.title}
              </Text>
              <Text span fz="sm" c="dimmed">
                {task.status} · {relTime(task.updatedAt, view.now)}
                {task.rule ? ` · ${task.rule}` : ''}
              </Text>
            </span>
            {task.agentId !== null && (
              <Button size="small" usage={{ counted: 'agent.view' }} onClick={() => actions.select(task.agentId)}>
                Read
              </Button>
            )}
          </div>
        ))
      )}
    </Card>
  );
}
