import { useEffect, useRef, type JSX } from 'react';
import type {
  EvidenceVerdict,
  GoalEvidence,
  ProofPlan,
  SupervisorGoalPayload,
  SupervisorPick,
  SupervisorTimer,
} from '../types.js';
import { api } from '../api.js';
import { usePolled } from '../hooks.js';
import { feedFor, supervisorFeed, useSupervisorFeed } from '../cockpit/supervisorFeed.js';
import { Collapsible } from './collapsible.js';
import { HeadRow } from './panel.js';
import { aheadOf, FeedList, SupervisorLineView } from './FeedRows.js';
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

export function SupervisorPane({ goal, now }: { goal: number; now: number }): JSX.Element {
  const { reading, failed, rows } = useGoalSupervisor(goal);
  if (failed && reading === null) return <p className="empty">This goal’s supervisor could not be read.</p>;
  if (reading === null) return <p className="empty">Reading the supervisor…</p>;
  return (
    <div className="sf sf-pane">
      <section>
        <h3>Supervisor</h3>
        {reading.line === null ? (
          <p className="muted">No supervisor has woken for this goal yet. One is born with the goal’s first event.</p>
        ) : (
          <SupervisorLineView line={reading.line} now={now} goal={false} />
        )}
      </section>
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
      <section>
        <h3>Feed</h3>
        {rows.length === 0 ? (
          <p className="muted">Nothing written for this goal yet.</p>
        ) : (
          <FeedList rows={rows} now={now} goal={false} />
        )}
      </section>
    </div>
  );
}
