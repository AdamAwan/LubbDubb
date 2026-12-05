import { useEffect, useMemo, type JSX } from 'react';
import type { CockpitActions } from '../cockpit/actions.js';
import type {
  SupervisorGoalPayload,
  SupervisorTranscriptPayload,
  SupervisorWake,
  TranscriptEntry,
  TranscriptRole,
} from '../types.js';
import type { CockpitView } from '../view/viewModel.js';
import { cacheHitRate, transcriptTurns, type TranscriptTurn } from '../view/orchestrator.js';
import { plural } from '../view/plural.js';
import { api } from '../api.js';
import { usePolled } from '../hooks.js';
import { Collapsible } from './collapsible.js';
import { Segmented } from './segmented.js';
import { fmtPct } from './spendTrendFormat.js';
import { Tag, type TagTone } from './tag.js';
import { fmtTokens, fmtUsd, relTime } from './util.js';

// → docs/spec/06-feed.md#the-transcript

/** A fallback: the transcript is read again whenever the goal's newest wake changes. */
const REFRESH_MS = 300_000;

const transcriptLoaders = new Map<string, () => Promise<SupervisorTranscriptPayload>>();

function transcriptLoaderFor(goal: number, session: string | null): () => Promise<SupervisorTranscriptPayload> {
  const key = `${goal}|${session ?? ''}`;
  let load = transcriptLoaders.get(key);
  if (load === undefined) {
    load = () => api.getSupervisorTranscript(goal, session);
    transcriptLoaders.set(key, load);
  }
  return load;
}

const ROLE_MARK: Record<TranscriptRole, { label: string; tone: TagTone; dashed?: boolean; fill?: boolean }> = {
  wake: { label: 'wake message', tone: 'blue' },
  assistant: { label: 'supervisor', tone: 'grey' },
  thinking: { label: 'thinking', tone: 'grey', dashed: true },
  tool_call: { label: 'tool', tone: 'accent', fill: true },
  tool_result: { label: 'result', tone: 'grey', dashed: true },
  compaction: { label: 'compacted', tone: 'violet', fill: true },
};

function shortTool(name: string): string {
  return name.split('__').pop() ?? name;
}

function Entry({ entry }: { entry: TranscriptEntry }): JSX.Element {
  const mark = ROLE_MARK[entry.role];
  const long = entry.role === 'wake' || entry.role === 'tool_result' || entry.text.length > 600;
  const body = <pre className="sf-raw orc-entry-text">{entry.text + (entry.truncated === true ? '\n…' : '')}</pre>;
  return (
    <li className={`orc-entry orc-entry-${entry.role}`}>
      <div className="orc-entry-head">
        <Tag tone={mark.tone} dashed={mark.dashed} fill={mark.fill}>
          {mark.label}
        </Tag>
        {entry.tool !== undefined && <span className="sf-mono">{shortTool(entry.tool)}</span>}
        {entry.usage !== undefined && (
          <span className="sf-faint">
            {fmtTokens(entry.usage.input)} in · {fmtTokens(entry.usage.cacheRead)} from cache ·{' '}
            {fmtTokens(entry.usage.output)} out
          </span>
        )}
      </div>
      {long ? (
        <Collapsible subject="feed" title={entry.role === 'wake' ? 'the wake message' : 'the text'}>
          {body}
        </Collapsible>
      ) : (
        body
      )}
    </li>
  );
}

function TurnCard({ turn, now }: { turn: TranscriptTurn; now: number }): JSX.Element {
  return (
    <li className="orc-wake">
      <div className="orc-wake-head">
        <b>Turn {turn.index}</b>
        {turn.at !== null && <span className="sf-faint">{relTime(turn.at, now)}</span>}
        <span className="sf-faint">
          {fmtTokens(turn.input)} in · {turn.input === 0 ? '—' : fmtPct(turn.cacheRead / turn.input)} from cache ·{' '}
          {fmtTokens(turn.output)} out
        </span>
      </div>
      <ol className="orc-entries">
        {turn.entries.map((entry, i) => (
          <Entry key={i} entry={entry} />
        ))}
      </ol>
    </li>
  );
}

function ContextCard({
  turns,
  wakes,
  turnsPerSession,
  sessionTurns,
}: {
  turns: readonly TranscriptTurn[];
  wakes: readonly SupervisorWake[];
  turnsPerSession: number;
  sessionTurns: number | null;
}): JSX.Element {
  const most = Math.max(1, ...turns.map((t) => t.context ?? 0));
  const last = [...turns].reverse().find((t) => t.context !== null)?.context ?? null;
  const compactions = turns.reduce((n, t) => n + t.entries.filter((e) => e.role === 'compaction').length, 0);
  const wakeChars = turns.reduce((n, t) => n + (t.entries[0]?.role === 'wake' ? t.entries[0].text.length : 0), 0);
  const rate = cacheHitRate(wakes);
  const cost = wakes.reduce((n, w) => n + (w.costUsd ?? 0), 0);
  return (
    <section className="cn-card orc-card">
      <header className="orc-card-head">
        <h3>Context and cache</h3>
      </header>
      <dl className="orc-dl">
        <dt>Context at the last call</dt>
        <dd>{last === null ? '—' : `${fmtTokens(last)} tokens`}</dd>
        <dt>Session</dt>
        <dd>
          {sessionTurns === null ? '—' : `turn ${sessionTurns} of ${turnsPerSession}, then renewed from its notes`}
        </dd>
        <dt>Cache hit rate</dt>
        <dd>{rate === null ? '—' : `${fmtPct(rate)} of input read from cache, over the last ${wakes.length} wakes`}</dd>
        <dt>Cost</dt>
        <dd>{fmtUsd(cost)} over those wakes</dd>
        <dt>Wake messages</dt>
        <dd>about {fmtTokens(Math.round(wakeChars / 4))} tokens sent in this session</dd>
        <dt>Compactions</dt>
        <dd>{compactions === 0 ? 'none' : compactions}</dd>
      </dl>
      {turns.length > 0 && (
        <div className="orc-bars orc-bars-small" aria-label="Context at the end of each turn">
          {turns.map((t) => (
            <span
              key={t.index}
              className="orc-bar"
              title={`Turn ${t.index}: ${t.context === null ? 'not known' : fmtTokens(t.context)}`}
            >
              <i style={{ height: `${Math.max(4, Math.round(((t.context ?? 0) / most) * 100))}%` }} />
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

export function Transcript({
  goal,
  reading,
  view,
  actions,
}: {
  goal: number;
  reading: SupervisorGoalPayload;
  view: CockpitView;
  actions: CockpitActions;
}): JSX.Element {
  const { reading: talk, failed, reload } = usePolled(transcriptLoaderFor(goal, view.supervisorSession), REFRESH_MS);
  const newest = reading.wakes[0];
  const newestKey = newest === undefined ? null : `${newest.wakeId}|${newest.endedAt ?? ''}`;
  const following = view.supervisorSession === null;
  useEffect(() => {
    if (following) reload();
  }, [newestKey, following, reload]);
  const turns = useMemo(() => transcriptTurns(talk?.entries ?? []), [talk]);
  if (talk === null)
    return <p className="empty">{failed ? 'The transcript could not be read.' : 'Reading the transcript…'}</p>;
  const { sessions } = reading;
  const inUse = sessions[0]?.sessionId ?? null;
  const wakes = reading.wakes.filter((w) => w.sessionId === talk.session);
  return (
    <div className="orc-split">
      <section>
        <div className="orc-card-head">
          <h3>Transcript</h3>
          {sessions.length > 1 && (
            <Segmented
              label="Session"
              segments={sessions.map((s, i) => ({
                value: s.sessionId,
                label: i === 0 ? 'Session in use' : `Session ${sessions.length - i}`,
                title: `${plural(s.wakes, 'wake')}, ${relTime(s.firstAt, view.now)} to ${relTime(s.lastAt, view.now)}`,
              }))}
              value={talk.session}
              onPick={(id) => actions.setSupervisorView('transcript', id === inUse ? null : id)}
            />
          )}
        </div>
        {talk.session === null ? (
          <p className="muted">This supervisor has not woken yet, so there is no conversation to show.</p>
        ) : talk.entries === null ? (
          <p className="muted">
            No transcript for this session is saved on this machine. Claude Code keeps it under its config folder, in
            the project’s folder, named <span className="sf-mono">{talk.session}.jsonl</span>.
          </p>
        ) : (
          <ol className="orc-wakes">
            {[...turns].reverse().map((t) => (
              <TurnCard key={t.index} turn={t} now={view.now} />
            ))}
          </ol>
        )}
      </section>
      <div className="orc-col">
        <ContextCard
          turns={turns}
          wakes={wakes}
          turnsPerSession={view.state.supervisor.budget.turnsPerSession}
          sessionTurns={talk.session === inUse ? (reading.line?.sessionTurns ?? null) : null}
        />
      </div>
    </div>
  );
}
