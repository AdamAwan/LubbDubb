import { useEffect, useRef, type JSX } from 'react';
import type { CockpitActions } from '../cockpit/actions.js';
import type { SupervisorView } from '../cockpit/orchPlace.js';
import type {
  EvidenceVerdict,
  GoalEvidence,
  ProofPlan,
  SupervisorGoalPayload,
  SupervisorPick,
  SupervisorTimer,
  SupervisorWake,
} from '../types.js';
import type { CockpitView } from '../view/viewModel.js';
import { cacheShare, kTokens, percent, wakeGroups, type WakeGroup } from '../view/orchestrator.js';
import { api } from '../api.js';
import { usePolled } from '../hooks.js';
import { feedFor, supervisorFeed, useSupervisorFeed } from '../cockpit/supervisorFeed.js';
import { Collapsible } from './collapsible.js';
import { Transcript } from './SupervisorTranscript.js';
import { HeadRow } from './panel.js';
import { aheadOf, FeedKindMark, SupervisorLineView } from './FeedRows.js';
import { BareButton } from './button.js';
import { Tag, type TagTone } from './tag.js';
import { relTime } from './util.js';

// → docs/spec/06-feed.md#in-the-cockpit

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

const VIEW_LABEL: Record<SupervisorView, string> = { wakes: 'Wakes', transcript: 'Transcript', notes: 'Notes' };

const VERDICT_TONE: Record<EvidenceVerdict, TagTone> = { pass: 'green', fail: 'red', unknown: 'amber' };

const PLAN_TONE: Record<ProofPlan['status'], TagTone> = { proposed: 'amber', accepted: 'green', sent_back: 'red' };

function Plan({ plan }: { plan: ProofPlan | null }): JSX.Element {
  if (plan === null) return <p className="muted">No proof plan written yet.</p>;
  return (
    <>
      <p className="sf-planhead">
        <Tag tone={PLAN_TONE[plan.status]}>{plan.status.replace('_', ' ')}</Tag> version {plan.version} · done when{' '}
        {plan.doneWhen}
      </p>
      {plan.note !== null && <p className="sf-note">Operator’s note: {plan.note}</p>}
      <table className="sf-table">
        <thead>
          <tr>
            <th>Item</th>
            <th>Kind</th>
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
              <td>
                {item.what}
                <div className="sf-faint">{item.how}</div>
              </td>
              <td>{item.passWhen}</td>
              <td>{item.seenWhen ?? '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function Evidence({ rows, now }: { rows: readonly GoalEvidence[]; now: number }): JSX.Element {
  if (rows.length === 0) return <p className="muted">No evidence recorded yet.</p>;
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
          <Collapsible subject="feed" title="raw output">
            <pre className="sf-raw">{e.detail}</pre>
          </Collapsible>
        </li>
      ))}
    </ul>
  );
}

function Waiting({
  picks,
  timers,
  now,
}: {
  picks: readonly SupervisorPick[];
  timers: readonly SupervisorTimer[];
  now: number;
}): JSX.Element {
  if (picks.length === 0 && timers.length === 0) return <p className="muted">Nothing picked and no timer set.</p>;
  return (
    <ul className="sf-waiting">
      {picks.map((p) => (
        <li key={`p${p.id}`}>
          <Tag tone="accent">picked</Tag> <span className="sf-mono">{p.key ?? 'a move of its own'}</span> — {p.reason}
          {p.note !== null && <span className="sf-faint"> · note: {p.note}</span>}
          <span className="sf-faint"> · {relTime(p.createdAt, now)}</span>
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

function took(wake: SupervisorWake): string {
  if (wake.endedAt === null) return 'running';
  const secs = Math.max(0, Math.round((new Date(wake.endedAt).getTime() - new Date(wake.startedAt).getTime()) / 1000));
  return secs < 120 ? `${secs}s` : `${Math.round(secs / 60)}m`;
}

function WakeFacts({ wake }: { wake: SupervisorWake }): JSX.Element {
  const share = cacheShare(wake);
  return (
    <span className="sf-faint">
      {took(wake)}
      {wake.inputTokens !== null && ` · ${kTokens(wake.inputTokens)} in`}
      {share !== null && ` · ${percent(share)} from cache`}
      {wake.outputTokens !== null && ` · ${kTokens(wake.outputTokens)} out`}
      {wake.costUsd !== null && ` · $${wake.costUsd.toFixed(2)}`}
    </span>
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
        {wake?.outcome === 'failed' && (
          <Tag tone="red" fill>
            failed
          </Tag>
        )}
        {wake?.outcome === 'limited' && <Tag tone="amber">usage limit</Tag>}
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
}: {
  reading: SupervisorGoalPayload;
  rows: SupervisorGoalPayload['feed'];
  now: number;
}) {
  const groups = wakeGroups(rows, reading.wakes);
  return (
    <div className="orc-split">
      <section>
        <h3>Wakes</h3>
        {groups.length === 0 ? (
          <p className="muted">Nothing written for this goal yet.</p>
        ) : (
          <ol className="orc-wakes">
            {groups.map((g, i) => (
              <WakeCard key={g.wakeId ?? `row-${g.rows[0]?.id ?? i}`} group={g} now={now} />
            ))}
          </ol>
        )}
      </section>
      <div className="orc-col">
        <section>
          <h3>Waiting</h3>
          <Waiting picks={reading.picks} timers={reading.timers} now={now} />
        </section>
        <section>
          <h3>Proof plan</h3>
          <Plan plan={reading.proofPlan} />
        </section>
        <section>
          <h3>Evidence</h3>
          <Evidence rows={reading.evidence} now={now} />
        </section>
      </div>
    </div>
  );
}

function Notes({ reading, now }: { reading: SupervisorGoalPayload; now: number }): JSX.Element {
  const sessions = new Map<string, SupervisorWake[]>();
  for (const w of reading.wakes) {
    if (w.sessionId === null) continue;
    sessions.set(w.sessionId, [...(sessions.get(w.sessionId) ?? []), w]);
  }
  return (
    <div className="orc-split">
      <section>
        <h3>Notes</h3>
        <p className="sf-faint">
          The supervisor’s own memory of the goal, replaced whole when it writes them. A renewed session starts from
          these.
        </p>
        {reading.notes === '' ? (
          <p className="muted">It has written no notes yet.</p>
        ) : (
          <pre className="sf-raw orc-notes">{reading.notes}</pre>
        )}
      </section>
      <section className="cn-card orc-card">
        <header className="orc-card-head">
          <h3>Sessions</h3>
          <span className="sf-faint">Newest first</span>
        </header>
        <ul className="orc-list">
          {[...sessions].map(([id, ws], i) => (
            <li key={id}>
              <span className="orc-grow">{i === 0 ? 'In use' : 'Renewed from its notes after this one'}</span>
              <span className="sf-faint">
                {ws.length} wake{ws.length === 1 ? '' : 's'} · last {relTime(ws[0]!.startedAt, now)}
              </span>
            </li>
          ))}
          {sessions.size === 0 && <li className="sf-faint">No session yet.</li>}
        </ul>
      </section>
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
        <span className="orc-seg" role="group" aria-label="Supervisor view">
          {(Object.keys(VIEW_LABEL) as SupervisorView[]).map((v) => (
            <BareButton
              key={v}
              usage="feed.filter"
              className={v === view.supervisorView ? 'cn-on' : undefined}
              aria-pressed={v === view.supervisorView}
              onClick={() => actions.setSupervisorView(v)}
            >
              {VIEW_LABEL[v]}
            </BareButton>
          ))}
        </span>
      </section>
      {view.supervisorView === 'wakes' && <Wakes reading={reading} rows={rows} now={now} />}
      {view.supervisorView === 'transcript' && (
        <Transcript goal={goal} reading={reading} view={view} actions={actions} />
      )}
      {view.supervisorView === 'notes' && <Notes reading={reading} now={now} />}
    </div>
  );
}
