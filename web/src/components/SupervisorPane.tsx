import { useEffect, useRef, type JSX } from 'react';
import type { CockpitActions } from '../cockpit/actions.js';
import { SUPERVISOR_VIEW_LABEL, SUPERVISOR_VIEWS } from '../cockpit/orchPlace.js';
import type {
  EvidenceVerdict,
  GoalEvidenceView,
  PreviewView,
  ProofPlan,
  SupervisorGoalPayload,
  SupervisorPick,
  SupervisorTimer,
  SupervisorWake,
} from '../types.js';
import type { CockpitView } from '../view/viewModel.js';
import { cacheShare, wakeGroups, type WakeGroup } from '../view/orchestrator.js';
import { plural } from '../view/plural.js';
import { fmtPct } from './spendTrendFormat.js';
import { api } from '../api.js';
import { WaitingQuestions } from './waitingQuestions.js';
import { GuidanceList } from './guidanceList.js';
import { usePolled } from '../hooks.js';
import { feedFor, supervisorFeed, useSupervisorFeed } from '../cockpit/supervisorFeed.js';
import { Collapsible } from './collapsible.js';
import { Transcript } from './SupervisorTranscript.js';
import { HeadRow } from './panel.js';
import { HistoryView } from './HistoryView.js';
import { Ref } from './refs.js';
import { aheadOf, FeedKindMark, SupervisorLineView } from './FeedRows.js';
import { Button } from './button.js';
import { Card, CardHead } from './kit.js';
import { Segmented } from './segmented.js';
import { Tag, type TagTone } from './tag.js';
import { elapsed, fmtTokens, fmtUsd, relTime } from './util.js';

// → docs/spec/feed.md#in-the-cockpit

const REFRESH_MS = 30_000;

const loaders = new Map<number, () => Promise<SupervisorGoalPayload>>();

function loaderFor(goal: number): () => Promise<SupervisorGoalPayload> {
  let load = loaders.get(goal);
  if (load === undefined) {
    load = () => api.getSupervisorGoal(goal);
    loaders.set(goal, load);
  }
  return load;
}

const VERDICT_TONE: Record<EvidenceVerdict, TagTone> = { pass: 'green', fail: 'red', unknown: 'amber' };

const PLAN_TONE: Record<ProofPlan['status'], TagTone> = { proposed: 'amber', accepted: 'green', sent_back: 'red' };

function Plan({ plan }: { plan: ProofPlan | null }): JSX.Element {
  if (plan === null) return <p className="cn-empty">No proof plan written yet.</p>;
  return (
    <div className="sf-plan">
      <p className="sf-planhead">
        <Tag tone={PLAN_TONE[plan.status]}>{plan.status.replace('_', ' ')}</Tag> version {plan.version} · done when{' '}
        {plan.doneWhen}
      </p>
      {plan.cannotCheck !== null && <p className="sf-note">Cannot check: {plan.cannotCheck}</p>}
      {plan.note !== null && <p className="sf-note">Operator’s note: {plan.note}</p>}
      <table className="sf-table">
        <thead>
          <tr>
            <th>Item</th>
            <th>Kind</th>
            <th>Looks for</th>
            <th>What</th>
            <th>Passes when</th>
            <th>Seen when</th>
          </tr>
        </thead>
        <tbody>
          {plan.items.map((item) => (
            <tr key={item.id}>
              <td className="sf-mono">{item.id}</td>
              <td>{item.kind}</td>
              <td>{item.looksFor ?? 'harm'}</td>
              <td>
                {item.what}
                <div className="sf-faint">{howText(item.how)}</div>
              </td>
              <td>{item.passWhen}</td>
              <td>{item.seenWhen ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A watch item that stands on its feature's read names it as `read:#<id>`. → docs/spec/source-reads.md#proof-plans */
function howText(how: string): string {
  const read = /^read:#?(\d+)$/.exec(how.trim());
  return read === null ? how : `its feature’s standing read #${read[1] ?? ''}`;
}

function Capture({ e }: { e: GoalEvidenceView & { captureUrl: string } }): JSX.Element {
  if (e.captureKind === 'video')
    return <video className="cn-recording" src={e.captureUrl} controls preload="metadata" />;
  return (
    <a href={e.captureUrl} target="_blank" rel="noreferrer" title="Open the capture">
      {e.captureKind === 'image' ? <img src={e.captureUrl} alt={`The capture for ${e.item}`} /> : e.capture}
    </a>
  );
}

function Evidence({ rows, now }: { rows: readonly GoalEvidenceView[]; now: number }): JSX.Element {
  if (rows.length === 0) return <p className="cn-empty">No evidence recorded yet.</p>;
  return (
    <ul className="sf-evidence">
      {[...rows].reverse().map((e) => (
        <li key={e.id}>
          <HeadRow align="baseline">
            <span className="sf-mono">{e.item}</span>
            <Tag tone={VERDICT_TONE[e.verdict]} fill={e.verdict === 'fail'}>
              {e.verdict}
            </Tag>
            <span className="sf-fact" title="How many times the changed path was seen running">
              seen {e.seen}×
            </span>
            <span className="sf-text">{e.summary}</span>
            <span className="sf-faint">
              {e.environment ?? ''} {relTime(e.createdAt, now)}
            </span>
          </HeadRow>
          {e.captureUrl !== null && <Capture e={{ ...e, captureUrl: e.captureUrl }} />}
          <Collapsible subject="feed" title="Raw output">
            <pre className="sf-raw">{e.detail}</pre>
          </Collapsible>
        </li>
      ))}
    </ul>
  );
}

const RUN_TONE: Record<string, TagTone> = {
  queued: 'amber',
  running: 'amber',
  passed: 'green',
  failed: 'red',
  killed: 'red',
  blocked: 'red',
};

function PreviewRow({ row: { pr, decision, run }, now }: { row: PreviewView; now: number }): JSX.Element {
  return (
    <li>
      <HeadRow align="baseline">
        <Ref to={`pr:${pr}`} />
        {decision === null ? (
          <Tag tone="amber">not decided</Tag>
        ) : (
          <>
            <Tag tone={decision.worth ? 'green' : 'grey'}>{decision.worth ? 'preview' : 'no preview'}</Tag>
            <span className="sf-text">{decision.why}</span>
            {decision.skipped !== null && <span className="sf-faint">not run: {decision.skipped}</span>}
          </>
        )}
        {run !== null && (
          <Tag tone={RUN_TONE[run.status] ?? 'grey'}>
            {run.status === 'queued' ? `queued at ${run.position}` : run.status}
          </Tag>
        )}
        {decision !== null && <span className="sf-faint">{relTime(decision.decidedAt, now)}</span>}
      </HeadRow>
      {decision?.show != null && <p className="sf-faint">Show: {decision.show}</p>}
      {run !== null && <PreviewRun run={run} />}
    </li>
  );
}

function PreviewRun({ run }: { run: NonNullable<PreviewView['run']> }): JSX.Element {
  return (
    <>
      {run.endReason !== null && <p className="sf-faint">{run.endReason}</p>}
      {run.captures.length > 0 && (
        <p className="sf-faint">
          {run.captures.map((c) => (
            <a key={c.name} href={c.url} target="_blank" rel="noreferrer">
              {c.kind === 'video' ? 'video' : 'screenshot'} {c.name}{' '}
            </a>
          ))}
        </p>
      )}
    </>
  );
}

/** Whether each pull request is worth previewing locally, and what its preview saved. → docs/spec/previews.md#in-the-cockpit */
function Previews({ rows, now }: { rows: readonly PreviewView[]; now: number }): JSX.Element {
  if (rows.length === 0) return <p className="cn-empty">No pull request to preview yet.</p>;
  return (
    <ul className="sf-evidence">
      {rows.map((row) => (
        <PreviewRow key={row.pr} row={row} now={now} />
      ))}
    </ul>
  );
}

function Waiting({
  picks,
  timers,
  now,
  onTrace,
}: {
  picks: readonly SupervisorPick[];
  timers: readonly SupervisorTimer[];
  now: number;
  onTrace: (of: string) => void;
}): JSX.Element {
  if (picks.length === 0 && timers.length === 0) return <p className="cn-empty">Nothing picked and no timer set.</p>;
  return (
    <ul className="sf-waiting">
      {picks.map((p) => (
        <li key={`p${p.id}`}>
          <Tag tone="accent">picked</Tag> <span className="sf-mono">{p.key ?? 'a move of its own'}</span> — {p.reason}
          {p.note !== null && <span className="sf-faint"> · note: {p.note}</span>}
          <span className="sf-faint"> · {relTime(p.createdAt, now)}</span>{' '}
          <Button ghost size="small" usage="orchestrator.open" onClick={() => onTrace(`pick:${p.id}`)}>
            Trace
          </Button>
        </li>
      ))}
      {timers.map((t) => (
        <li key={`t${t.id}`}>
          <Tag tone="blue">timer</Tag> {aheadOf(t.dueAt, now)} — {t.note}
        </li>
      ))}
    </ul>
  );
}

/** Polls the goal's supervisor, and reads again as soon as a new feed row for it streams in. */
function useGoalSupervisor(goal: number) {
  const polled = usePolled(loaderFor(goal), REFRESH_MS);
  const rows = feedFor(useSupervisorFeed(), goal);
  const newest = rows[0]?.id ?? null;
  const seen = useRef(newest);
  const { reload, reading } = polled;
  useEffect(() => {
    if (newest === seen.current) return;
    seen.current = newest;
    reload();
  }, [newest, reload]);
  useEffect(() => {
    if (reading !== null) supervisorFeed.absorb(reading.feed);
  }, [reading]);
  return { ...polled, rows };
}

function WakeFacts({ wake }: { wake: SupervisorWake }): JSX.Element {
  const share = cacheShare(wake);
  return (
    <span className="sf-faint">
      {wake.endedAt === null ? 'running' : elapsed(wake.startedAt, wake.endedAt)}
      {wake.inputTokens !== null && ` · ${fmtTokens(wake.inputTokens)} in`}
      {share !== null && ` · ${fmtPct(share)} from cache`}
      {wake.outputTokens !== null && ` · ${fmtTokens(wake.outputTokens)} out`}
      {wake.costUsd !== null && ` · ${fmtUsd(wake.costUsd)}`}
    </span>
  );
}

function WakeOutcomeTag({ outcome }: { outcome: SupervisorWake['outcome'] }): JSX.Element | null {
  if (outcome === 'limited') return <Tag tone="amber">usage limit</Tag>;
  if (outcome === 'unauthenticated') return <Tag tone="amber">login refused</Tag>;
  if (outcome !== 'failed' && outcome !== 'unlaunched') return null;
  return (
    <Tag tone="red" fill>
      {outcome === 'failed' ? 'failed' : 'not launched'}
    </Tag>
  );
}

function WakeCard({ group, now }: { group: WakeGroup; now: number }): JSX.Element {
  const { wake } = group;
  const first = group.rows[0];
  const at = wake?.startedAt ?? first?.at ?? null;
  return (
    <li className={wake?.endedAt === null ? 'orc-wake orc-wake-live' : 'orc-wake'}>
      <div className="orc-wake-head">
        <b>{wake === null ? 'A row with no wake' : 'Wake'}</b>
        {at !== null && <span className="sf-faint">{relTime(at, now)}</span>}
        {wake !== null && <WakeFacts wake={wake} />}
        {wake !== null && <WakeOutcomeTag outcome={wake.outcome} />}
      </div>
      <ul className="orc-wake-rows">
        {group.rows.map((row) => (
          <li key={row.id} className={`sf-k-${row.kind}`}>
            <FeedKindMark kind={row.kind} />
            <span className="sf-text">{row.text}</span>
          </li>
        ))}
      </ul>
    </li>
  );
}

function Wakes({
  reading,
  rows,
  now,
  onTrace,
}: {
  reading: SupervisorGoalPayload;
  rows: SupervisorGoalPayload['feed'];
  now: number;
  onTrace: (of: string) => void;
}) {
  const groups = wakeGroups(rows, reading.wakes);
  return (
    <div className="orc-split">
      <Card className="cn-gcard">
        <CardHead title="Wakes" count={groups.length > 0 ? groups.length : undefined} />
        {groups.length === 0 ? (
          <p className="cn-empty">Nothing written for this goal yet.</p>
        ) : (
          <ol className="orc-wakes">
            {groups.map((g, i) => (
              <WakeCard key={g.wakeId ?? `row-${g.rows[0]?.id ?? i}`} group={g} now={now} />
            ))}
          </ol>
        )}
      </Card>
      <div className="orc-col">
        <Card className="cn-gcard">
          <CardHead title="Waiting" />
          <Waiting picks={reading.picks} timers={reading.timers} now={now} onTrace={onTrace} />
        </Card>
        <Card className="cn-gcard">
          <CardHead title="Proof plan" />
          <Plan plan={reading.proofPlan} />
        </Card>
        <Card className="cn-gcard">
          <CardHead title="Evidence" />
          <Evidence rows={reading.evidence} now={now} />
        </Card>
        <Card className="cn-gcard">
          <CardHead title="Previews" />
          <Previews rows={reading.previews} now={now} />
        </Card>
      </div>
    </div>
  );
}

function Notes({ reading, now }: { reading: SupervisorGoalPayload; now: number }): JSX.Element {
  return (
    <div className="orc-split">
      <Card className="cn-gcard">
        <CardHead title="Notes" />
        <div className="sf-plan">
          <p className="sf-note">
            The supervisor’s own memory of the goal, replaced whole when it writes them. A renewed session starts from
            these.
          </p>
          {reading.notes === '' ? (
            <p className="sf-note">It has written no notes yet.</p>
          ) : (
            <pre className="sf-raw orc-notes">{reading.notes}</pre>
          )}
        </div>
      </Card>
      <Card className="cn-gcard">
        <CardHead title="Sessions" note="Newest first" />
        <ul className="orc-list">
          {reading.sessions.map((s, i) => (
            <li key={s.sessionId}>
              <span className="orc-grow">{i === 0 ? 'In use' : 'Renewed from its notes after this one'}</span>
              <span className="sf-faint">
                {plural(s.wakes, 'wake')} · last {relTime(s.lastAt, now)}
              </span>
            </li>
          ))}
          {reading.sessions.length === 0 && <li className="sf-faint">No session yet.</li>}
        </ul>
      </Card>
    </div>
  );
}

export function SupervisorPane({
  goal,
  view,
  actions,
}: {
  goal: number;
  view: CockpitView;
  actions: CockpitActions;
}): JSX.Element {
  const { reading, failed, rows } = useGoalSupervisor(goal);
  const now = view.now;
  if (failed && reading === null) return <p className="empty">This goal’s supervisor could not be read.</p>;
  if (reading === null) return <p className="empty">Reading the supervisor…</p>;
  return (
    <div className="sf sf-pane orc-pane">
      <section className="orc-top">
        {reading.line === null ? (
          <p className="muted">No supervisor has woken for this goal yet. One is born with the goal’s first event.</p>
        ) : (
          <SupervisorLineView line={reading.line} now={now} goal={false} />
        )}
        <Segmented
          label="Supervisor view"
          segments={SUPERVISOR_VIEWS.map((v) => ({ value: v, label: SUPERVISOR_VIEW_LABEL[v] }))}
          value={view.supervisorView}
          onPick={(v) => actions.setSupervisorView(v)}
        />
      </section>
      <WaitingQuestions
        bossKey={goal}
        questions={view.state.supervisor.supervisors.find((s) => s.goal === goal)?.questions ?? []}
        now={now}
      />
      {view.supervisorView === 'wakes' && <GuidanceList goal={goal} now={now} />}
      {view.supervisorView === 'wakes' && <Wakes reading={reading} rows={rows} now={now} onTrace={actions.openTrace} />}
      {view.supervisorView === 'transcript' && (
        <Transcript goal={goal} reading={reading} view={view} actions={actions} />
      )}
      {view.supervisorView === 'notes' && <Notes reading={reading} now={now} />}
      {view.supervisorView === 'history' && <HistoryView now={now} owner={goal} />}
    </div>
  );
}
