import { Text } from '@mantine/core';
import type { OrphanedWork, RecoveryVerdict } from '../types.js';
import { AsyncButton } from './AsyncButton.js';
import { refLink, relTime } from './util.js';
import { Ref } from './refs.js';
import { Card, CardHead } from './kit.js';
import { Tag, type TagTone } from './tag.js';

// → docs/spec/cockpit.md

const VERDICT_HELP: Record<RecoveryVerdict, string> = {
  restore: 'Re-attach to the same Claude conversation in the same worktree; it picks up where it left off',
  requeue: 'Drop that conversation and queue the same work again for a fresh agent, starting from the branch as it is',
  remove: 'Abandon this work. The branch and worktree are left as they are, so nothing is lost from disk',
};

const DIED_LABEL: Record<OrphanedWork['died'], string> = {
  crashed: 'crashed',
  interrupted: 'shut down',
  never_started: 'never started',
};

const DIED_TONE: Record<OrphanedWork['died'], TagTone | undefined> = {
  crashed: 'red',
  interrupted: undefined,
  never_started: 'amber',
};

export function RecoveryPanel({
  crashed,
  now,
  refUrls,
  onDecide,
}: {
  crashed: OrphanedWork[];
  now: number;
  refUrls: Record<string, string>;
  onDecide: (taskId: string, verdict: RecoveryVerdict) => Promise<unknown> | unknown;
}) {
  return (
    <Card className="recovery-banner">
      <CardHead
        title={`${crashed.length} task${crashed.length === 1 ? '' : 's'} did not survive the last run`}
        note={
          <>
            The heartbeat is <strong>held</strong> until each of these is decided — nothing new is dispatched, merged or
            reconciled in front of work that was already in flight.
          </>
        }
      />
      {crashed.map((c, i) => (
        <CrashedCard key={c.taskId} lead={i === 0} crashed={c} now={now} refUrls={refUrls} onDecide={onDecide} />
      ))}
    </Card>
  );
}

function CrashedCard({
  lead,
  crashed,
  now,
  refUrls,
  onDecide,
}: {
  lead: boolean;
  crashed: OrphanedWork;
  now: number;
  refUrls: Record<string, string>;
  onDecide: (taskId: string, verdict: RecoveryVerdict) => Promise<unknown> | unknown;
}) {
  return (
    <div className="pn-row">
      <div className="pn-body">
        <span className="crashed-head">
          <Text span fz="md" fw={600}>
            {crashed.title}
          </Text>
          <Tag
            tone={DIED_TONE[crashed.died]}
            fill={DIED_TONE[crashed.died] !== undefined}
            title={VERDICT_CAUSE[crashed.died]}
          >
            {DIED_LABEL[crashed.died]}
          </Tag>
          {crashed.originRef && <Ref to={crashed.originRef} />}
        </span>

        <Text span fz="sm" c="dimmed">
          {crashed.died === 'never_started' ? 'queued' : 'started'} {relTime(crashed.startedAt, now)}
          {crashed.detectedAt && ` · found ${relTime(crashed.detectedAt, now)}`}
          {crashed.branch && (
            <>
              {' '}
              · <code>{refLink(crashed.branch, refUrls)}</code>
            </>
          )}
        </Text>

        {/* The one thing an agentless orphan needs said outright: this is not a lost
            conversation, it is a claim on an origin and a branch that nothing was ever
            doing anything about — which is why the fleet has been idle. */}
        {crashed.died === 'never_started' && (
          <Text span fz="sm">
            No agent was ever started for this task, so no work was done — but while it stands, nothing else can be
            dispatched for its origin{crashed.branch ? ' or its branch' : ''}.
          </Text>
        )}

        {/* The two things that say how far it got: its own last account of itself,
            and the question it was parked on. A restore returns to both. */}
        {crashed.note && (
          <Text span fz="sm" c="dimmed">
            “{crashed.note}”
          </Text>
        )}
        {crashed.waitingReason && (
          <Text span fz="sm">
            Was waiting on you: <em>{crashed.waitingReason}</em>
          </Text>
        )}
        {!crashed.restorable && (
          <Text span fz="sm" c="dimmed" title={crashed.restoreBlocked ?? undefined}>
            Can’t restore — {crashed.restoreBlocked}
          </Text>
        )}
      </div>

      <CrashedActions lead={lead} crashed={crashed} onDecide={onDecide} />
    </div>
  );
}

const VERDICT_CAUSE: Record<OrphanedWork['died'], string> = {
  crashed: 'The process disappeared without an ending — a crash, an OOM kill, or a machine that went away',
  interrupted: 'The harness was shut down cleanly and interrupted this agent mid-task',
  never_started:
    'The harness recorded this task and restarted before it could start an agent for it, so nothing ever ran',
};

function CrashedActions({
  lead,
  crashed,
  onDecide,
}: {
  lead: boolean;
  crashed: OrphanedWork;
  onDecide: (taskId: string, verdict: RecoveryVerdict) => Promise<unknown> | unknown;
}) {
  return (
    <div className="pn-acts">
      {crashed.restorable && (
        <AsyncButton
          size="small"
          usage="agent.accept"
          tone={lead ? 'primary' : undefined}
          title={VERDICT_HELP.restore}
          onClick={() => onDecide(crashed.taskId, 'restore')}
        >
          Restore
        </AsyncButton>
      )}
      <AsyncButton
        size="small"
        usage="agent.reject"
        title={VERDICT_HELP.requeue}
        onClick={() => onDecide(crashed.taskId, 'requeue')}
      >
        Requeue
      </AsyncButton>
      <AsyncButton
        size="small"
        usage="agent.abandon"
        tone="danger"
        title={VERDICT_HELP.remove}
        onClick={() => onDecide(crashed.taskId, 'remove')}
      >
        Remove
      </AsyncButton>
    </div>
  );
}
