import { useState, type JSX } from 'react';
import { api } from '../api.js';
import type { CockpitActions } from '../cockpit/actions.js';
import { usePolled, useNow } from '../hooks.js';
import type { WatchFilter } from '../cockpit/place.js';
import type { GoalEvidence, ProofItem, WatchFeature, WatchFeatureRead, WatchGoal, WatchPayload } from '../types.js';
import type { CockpitView } from '../view/viewModel.js';
import { Button } from './button.js';
import { Page } from './Page.js';
import { Ref } from './refs.js';
import { copyText, relTime } from './util.js';

// → docs/spec/post-merge.md

const REFRESH_MS = 60_000;
const DAY = 86_400_000;
const DEFAULT_WATCH_MS = 14 * DAY;

type Mark = 'pass' | 'fail' | 'unseen' | 'none';
type Tone = 'green' | 'red' | 'amber' | 'blue' | 'grey';

interface Dot {
  key: string;
  at: number;
  mark: Mark | 'timer';
  title: string;
}

interface ItemRow {
  item: ProofItem;
  mark: Mark;
  said: string;
  seen: string;
  dots: Dot[];
}

export interface Row {
  goal: WatchGoal;
  title: string;
  group: 'wants' | 'watching' | 'waiting';
  state: string;
  tone: Tone;
  where: string;
  next: string;
  elapsed: number;
  day: number;
  days: number;
  items: ItemRow[];
  cta: 'sign' | 'open' | null;
}

const FILTERS: { id: WatchFilter; name: string }[] = [
  { id: 'all', name: 'All' },
  { id: 'wants', name: 'Wants you' },
  { id: 'watching', name: 'Watching' },
  { id: 'waiting', name: 'Not arrived' },
];

const GROUP_ORDER: Record<Row['group'], number> = { wants: 0, watching: 1, waiting: 2 };

const loadWatch = (): Promise<WatchPayload> => api.getWatch();

export function WatchPage({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const { reading, failed } = usePolled(loadWatch, REFRESH_MS);
  const now = useNow(60_000);
  if (reading === null)
    return (
      <Page title="Watch">
        <p className="empty">{failed ? 'The watch could not be read.' : 'Reading the watch…'}</p>
      </Page>
    );
  const titles = new Map<number, string>();
  for (const i of view.state.world.issues) {
    if (i.parent != null) titles.set(i.parent.number, i.parent.title);
    titles.set(i.number, i.title);
  }
  const titleOf = (n: number): string => titles.get(n) ?? `#${n}`;
  const rows = reading.goals
    .map((g) => toRow(g, titleOf(g.goal), now))
    .sort((a, b) => GROUP_ORDER[a.group] - GROUP_ORDER[b.group]);
  const filter = view.watchFilter;
  const shown = rows.filter((r) => filter === 'all' || r.group === filter);
  const blocks = featureBlocks(reading, shown, filter);
  const loose = shown.filter(
    (r) => r.goal.feature === null || !reading.features.some((f) => f.feature === r.goal.feature),
  );
  return (
    <Page
      title="Watch"
      count={`${rows.length} after merge`}
      blurb="Released work, and whether it is shown to work. Silence is not a pass."
      className="wt-page"
      actions={
        <>
          <WatchFilters rows={rows} filter={filter} actions={actions} />
          <ShareButton summary={() => watchSummary(rows, view.state.refUrls, now)} />
        </>
      }
    >
      <WatchKey />
      {shown.length === 0 && blocks.length === 0 && <p className="empty">Nothing here.</p>}
      {blocks.map(({ feature, goals }) => (
        <section key={feature.feature} className="wt-feature">
          <FeatureHead feature={feature} title={titleOf(feature.feature)} window={reading.featureWindowMs} now={now} />
          {goals.map((row) => (
            <WatchCard key={row.goal.goal} row={row} actions={actions} />
          ))}
        </section>
      ))}
      {loose.length > 0 && (
        <section className="wt-feature">
          <h2 className="wt-loose">In no feature · {loose.length}</h2>
          {loose.map((row) => (
            <WatchCard key={row.goal.goal} row={row} actions={actions} />
          ))}
        </section>
      )}
    </Page>
  );
}

function featureBlocks(
  reading: WatchPayload,
  shown: readonly Row[],
  filter: WatchFilter,
): { feature: WatchFeature; goals: Row[] }[] {
  return reading.features
    .map((feature) => ({ feature, goals: shown.filter((r) => r.goal.feature === feature.feature) }))
    .filter((b) => b.goals.length > 0 || (filter === 'all' && b.feature.reads.length > 0))
    .sort((a, b) => rank(a.goals) - rank(b.goals));
}

function rank(goals: readonly Row[]): number {
  return Math.min(3, ...goals.map((g) => GROUP_ORDER[g.group]));
}

function WatchFilters({
  rows,
  filter,
  actions,
}: {
  rows: readonly Row[];
  filter: WatchFilter;
  actions: CockpitActions;
}): JSX.Element {
  return (
    <div className="wt-filters" role="group" aria-label="Show">
      {FILTERS.map((f) => {
        const n = f.id === 'all' ? rows.length : rows.filter((r) => r.group === f.id).length;
        return (
          <Button
            key={f.id}
            size="small"
            ghost={filter !== f.id}
            aria-pressed={filter === f.id}
            usage="watch-tab.filter"
            onClick={() => actions.setWatchFilter(f.id)}
          >
            {f.name} {n}
          </Button>
        );
      })}
    </div>
  );
}

function ShareButton({ summary }: { summary: () => WatchSummary }): JSX.Element {
  const [said, setSaid] = useState<string | null>(null);
  return (
    <Button
      size="small"
      ghost
      usage="watch-tab.share"
      title="Copy an overview of the watch to paste into Teams or Slack"
      onClick={() => {
        void copySummary(summary()).then(
          () => setSaid('Copied'),
          () => setSaid('Could not copy'),
        );
      }}
    >
      {said ?? 'Copy for Teams / Slack'}
    </Button>
  );
}

async function copySummary({ text, html }: WatchSummary): Promise<void> {
  if (typeof ClipboardItem === 'undefined' || navigator.clipboard?.write === undefined) return copyText(text);
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/plain': new Blob([text], { type: 'text/plain' }),
        'text/html': new Blob([html], { type: 'text/html' }),
      }),
    ]);
  } catch {
    await copyText(text);
  }
}

interface WatchSummary {
  text: string;
  html: string;
}

const SHARE_GROUPS: { group: Row['group']; heading: string }[] = [
  { group: 'wants', heading: 'Needs a decision' },
  { group: 'watching', heading: 'Watching' },
  { group: 'waiting', heading: 'Not arrived yet' },
];

const ICON: Record<Tone, string> = { green: '✅', red: '❌', amber: '⚠️', blue: '👀', grey: '⏳' };

export function watchSummary(
  rows: readonly Row[],
  refUrls: Readonly<Record<string, string>>,
  now: number,
): WatchSummary {
  const date = new Date(now).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const count = (g: Row['group']): number => rows.filter((r) => r.group === g).length;
  const tally = `${count('wants')} need a decision · ${count('watching')} watching · ${count('waiting')} not arrived`;
  const text: string[] = [`Released work — ${date}`, tally];
  const html: string[] = [`<p><b>Released work — ${esc(date)}</b><br>${esc(tally)}</p>`];
  if (rows.length === 0) {
    text.push('', 'Nothing released is being watched.');
    html.push('<p>Nothing released is being watched.</p>');
  }
  for (const { group, heading } of SHARE_GROUPS) {
    const these = rows.filter((r) => r.group === group);
    if (these.length === 0) continue;
    text.push('', heading.toUpperCase());
    html.push(`<p><b>${esc(heading)}</b></p><ul>`);
    for (const row of these) {
      const name = `#${row.goal.goal} ${row.title}`;
      const detail = shareDetail(row, now);
      const failing = row.items.filter((i) => i.mark === 'fail').map((i) => `${i.item.what}: ${i.seen}`);
      text.push(`${ICON[row.tone]} ${name} — ${detail}`, ...failing.map((f) => `    ✗ ${f}`));
      const url = refUrls[`issue:${row.goal.goal}`];
      const link = url === undefined ? esc(name) : `<a href="${esc(url)}">${esc(name)}</a>`;
      const sub = failing.length === 0 ? '' : `<ul>${failing.map((f) => `<li>✗ ${esc(f)}</li>`).join('')}</ul>`;
      html.push(`<li>${ICON[row.tone]} <b>${link}</b> — ${esc(detail)}${sub}</li>`);
    }
    html.push('</ul>');
  }
  return { text: text.join('\n'), html: html.join('') };
}

function shareDetail(row: Row, now: number): string {
  if (row.group === 'waiting')
    return row.goal.mergedAt === null
      ? 'merged, not arrived'
      : `merged ${relTime(row.goal.mergedAt, now)}, not arrived`;
  const passing = row.items.filter((i) => i.mark === 'pass').length;
  const checks = row.items.length === 0 ? 'no proof plan' : `${passing} of ${row.items.length} checks passing`;
  return [row.state, `day ${row.day} of ${row.days}`, checks, row.next].join(' · ');
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function FeatureHead({
  feature,
  title,
  window,
  now,
}: {
  feature: WatchFeature;
  title: string;
  window: number;
  now: number;
}): JSX.Element {
  return (
    <div className="wt-fhead">
      <div className="wt-fname">
        <span className="wt-flabel">Feature</span>
        <span className="cn-refs">
          <Ref to={`issue:${feature.feature}`} />
        </span>
        <strong>{title}</strong>
        <span className="wt-fnote">
          {feature.reads.length === 0
            ? 'no ongoing checks'
            : `${feature.reads.length} ongoing ${feature.reads.length === 1 ? 'check' : 'checks'} · last ${Math.round(window / DAY)} days`}
        </span>
      </div>
      {feature.reads.map((read) => (
        <FeatureReadRow key={read.id} read={read} window={window} now={now} />
      ))}
    </div>
  );
}

function FeatureReadRow({ read, window, now }: { read: WatchFeatureRead; window: number; now: number }): JSX.Element {
  const newest = read.readings[read.readings.length - 1];
  const mark: Mark =
    newest === undefined ? 'none' : newest.verdict === 'fail' ? 'fail' : newest.verdict === 'pass' ? 'pass' : 'unseen';
  const from = now - window;
  return (
    <div className="wt-fread">
      <div className="wt-fread-name">
        <i className={`wt-dot m-${mark}`} />
        <code>{read.label}</code>
        <span className="wt-fread-from">
          {read.handedFrom === null ? (
            'the feature’s own'
          ) : (
            <>
              handed up from <Ref to={`issue:${read.handedFrom}`} />
            </>
          )}
        </span>
      </div>
      <div className="wt-lane" aria-label={`${read.label} readings, last ${Math.round(window / DAY)} days`}>
        <div className="wt-lane-line" />
        {read.readings.map((r) => (
          <i
            key={r.id}
            title={`${relTime(r.at, now)}: ${r.summary}`}
            className={`wt-dot wt-lane-dot m-${r.verdict === 'fail' ? 'fail' : r.verdict === 'pass' ? 'pass' : 'unseen'}`}
            style={{ left: `${(Math.min(1, Math.max(0, (Date.parse(r.at) - from) / window)) * 100).toFixed(1)}%` }}
          />
        ))}
      </div>
      <div className="wt-fread-last">{newest === undefined ? 'no reading yet' : newest.summary}</div>
    </div>
  );
}

function WatchKey(): JSX.Element {
  return (
    <div className="wt-key">
      <span>Each item: its readings across the watch, start to limit</span>
      <span>
        <i className="wt-dot m-pass" />
        pass
      </span>
      <span>
        <i className="wt-dot m-fail" />
        fail
      </span>
      <span>
        <i className="wt-dot m-unseen" />
        ran, path not seen
      </span>
      <span>
        <i className="wt-dot m-timer" />
        next reading
      </span>
      <span>
        <i className="wt-now-key" />
        now
      </span>
    </div>
  );
}

function WatchCard({ row, actions }: { row: Row; actions: CockpitActions }): JSX.Element {
  const ref = `issue:${row.goal.goal}`;
  const pct = `${(row.elapsed * 100).toFixed(1)}%`;
  return (
    <article className={`wt-card t-${row.tone}`}>
      <div className="wt-head">
        <span className="cn-refs">
          <Ref to={ref} />
        </span>
        <strong>{row.title}</strong>
        <span className="wt-state">{row.state}</span>
        <span className="wt-where">{row.where}</span>
        {row.cta !== null && (
          <Button
            tone={row.cta === 'sign' ? 'primary' : undefined}
            usage={{ counted: 'goal.view' }}
            onClick={() => actions.selectGoal(ref)}
          >
            {row.cta === 'sign' ? 'Sign off' : 'Open goal'}
          </Button>
        )}
      </div>
      <div className="wt-bar">
        <span>{row.day > 0 ? `Day ${row.day} of ${row.days}` : 'Not started'}</span>
        <div className="wt-track">
          <div className="wt-fill" style={{ width: pct }} />
        </div>
        <span className="wt-next">{row.next}</span>
      </div>
      {row.items.length === 0 ? (
        <p className="wt-noplan">No proof plan yet.</p>
      ) : (
        <div className="wt-items">
          {row.items.map((it) => (
            <div key={it.item.id} className="wt-item">
              <div className="wt-item-head">
                <i className={`wt-dot m-${it.mark}`} />
                <span className="wt-kind">
                  {it.item.looksFor ?? 'harm'} · {it.item.kind}
                </span>
                <span className={`wt-said m-${it.mark}`}>{it.said}</span>
              </div>
              <div className="wt-what">{it.item.what}</div>
              {featureRead(it.item) !== null && (
                <div className="wt-uses">uses its feature’s standing read #{featureRead(it.item)}</div>
              )}
              <div className="wt-lane" aria-label={`${it.item.id} readings over the watch`}>
                <div className="wt-lane-line" />
                <div className="wt-lane-past" style={{ width: pct }} />
                <div className="wt-lane-now" style={{ left: pct }} />
                {it.dots.map((d) => (
                  <i
                    key={d.key}
                    title={d.title}
                    className={`wt-dot wt-lane-dot m-${d.mark}`}
                    style={{ left: `${(d.at * 100).toFixed(1)}%` }}
                  />
                ))}
              </div>
              <div className="wt-seen">{it.seen}</div>
            </div>
          ))}
        </div>
      )}
    </article>
  );
}

export function toRow(goal: WatchGoal, title: string, now: number): Row {
  const { start, limit, span, at, elapsed } = windowOf(goal, now);
  const items = (goal.proofPlan?.items ?? []).filter((i) => i.kind !== 'local').map((i) => toItem(i, goal, start, at));
  const verdict = goal.verdict?.open === true ? goal.verdict : null;
  const failing = items.some((i) => i.mark === 'fail');
  const group: Row['group'] = verdict !== null || failing ? 'wants' : start !== null ? 'watching' : 'waiting';
  const [state, tone] = stateOf(verdict?.outcome ?? null, failing, start !== null);
  return {
    goal,
    title,
    group,
    state,
    tone,
    where: whereOf(goal, now),
    next: nextOf(goal, verdict !== null, start, limit, now),
    elapsed,
    day: start === null ? 0 : Math.max(1, Math.ceil((now - start) / DAY)),
    days: Math.round(span / DAY),
    items,
    cta: ctaOf(verdict?.outcome ?? null, failing),
  };
}

function windowOf(goal: WatchGoal, now: number) {
  const start = goal.watchStartedAt === null ? null : Date.parse(goal.watchStartedAt);
  const from = start ?? now;
  const limit = goal.watchLimitAt === null ? from + DEFAULT_WATCH_MS : Date.parse(goal.watchLimitAt);
  const span = Math.max(limit - from, DAY);
  const at = (iso: string): number => Math.min(1, Math.max(0, (Date.parse(iso) - from) / span));
  const elapsed = start === null ? 0 : Math.min(1, (now - start) / span);
  return { start, limit, span, at, elapsed };
}

function whereOf(goal: WatchGoal, now: number): string {
  if (goal.watchStartedAt === null)
    return `merged ${goal.mergedAt === null ? '' : relTime(goal.mergedAt, now)} · not arrived`;
  const arrived = goal.arrivals.map((a) => a.environment).join(', ');
  const when = relTime(goal.watchStartedAt, now);
  return arrived === '' ? `merged ${when}` : `${arrived} · arrived ${when}`;
}

function nextOf(goal: WatchGoal, proposed: boolean, start: number | null, limit: number, now: number): string {
  if (proposed) return 'Verdict proposed';
  if (start === null) return 'Watch starts on arrival';
  const timer = goal.timers.map((t) => t.dueAt).sort()[0];
  if (timer !== undefined) return `Next reading ${inTime(timer, now)}`;
  return now >= limit ? 'Watch limit reached' : 'No reading scheduled';
}

function ctaOf(outcome: string | null, failing: boolean): Row['cta'] {
  if (outcome === 'proven') return 'sign';
  return outcome !== null || failing ? 'open' : null;
}

function stateOf(outcome: string | null, failing: boolean, started: boolean): [string, Tone] {
  if (outcome === 'proven') return ['Proven — sign off', 'green'];
  if (outcome === 'regressed') return ['Regressed', 'red'];
  if (outcome === 'not_proven') return ['Not proven', 'amber'];
  if (failing) return ['Failing a reading', 'red'];
  return started ? ['Watching', 'blue'] : ['Waiting to arrive', 'grey'];
}

function toItem(item: ProofItem, goal: WatchGoal, start: number | null, at: (iso: string) => number): ItemRow {
  const readings = goal.evidence
    .filter((e) => e.item === item.id)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const newest = readings[readings.length - 1];
  const sinceStart = readings.filter((e) => start !== null && Date.parse(e.createdAt) >= start);
  const seen = sinceStart.reduce((n, e) => n + e.seen, 0);
  const isWatch = item.kind === 'watch';
  const markOf = (e: GoalEvidence): Mark =>
    e.verdict === 'fail' ? 'fail' : e.verdict === 'pass' && !(isWatch && e.seen === 0) ? 'pass' : 'unseen';
  const mark: Mark =
    newest === undefined ? 'none' : isWatch && seen === 0 && newest.verdict !== 'fail' ? 'unseen' : markOf(newest);
  const dots: Dot[] = readings.map((e) => ({
    key: `e${e.id}`,
    at: at(e.createdAt),
    mark: markOf(e),
    title: `${e.verdict}, seen ${e.seen} — ${e.summary}`,
  }));
  if (isWatch || newest === undefined)
    for (const t of goal.timers) dots.push({ key: `t${t.id}`, at: at(t.dueAt), mark: 'timer', title: t.note });
  return {
    item,
    mark,
    said: mark === 'none' ? 'no reading' : mark === 'unseen' ? 'not seen' : mark,
    seen:
      newest === undefined
        ? start === null
          ? 'starts on arrival'
          : 'not read yet'
        : `${isWatch ? `seen ${seen} · ` : ''}${newest.summary}`,
    dots,
  };
}

function featureRead(item: ProofItem): string | null {
  return /^read:#(\d+)$/.exec(item.how)?.[1] ?? null;
}

function inTime(iso: string, now: number): string {
  const ms = Date.parse(iso) - now;
  if (ms <= 0) return 'due now';
  const h = Math.round(ms / 3_600_000);
  if (h < 1) return `in ${Math.max(1, Math.round(ms / 60_000))}m`;
  if (h < 36) return `in ${h}h`;
  return `in ${Math.round(h / 24)}d`;
}
