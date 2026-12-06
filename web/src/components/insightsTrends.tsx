import type { JSX, ReactNode } from 'react';
import type { InsightsPagePayload } from '../types.js';
import { agentTime, dayMonth, money, share } from './insightsText.js';

// → docs/spec/25-insights.md#trends

type Trends = InsightsPagePayload['page']['trends'];
type Verdict = Trends['mergedClean']['verdict'];
type Spread = Trends['agentMsPerShippedGoal']['spread'];
type Point = Trends['mergedClean']['points'][number];
type Stack = Trends['effortByKind']['stacks'][number];

const W = 300;
const TOP = 10;
const BOTTOM = 100;
const PAD = 8;

type LineTone = 'blue' | 'amber';

function xAt(i: number, n: number): number {
  return n <= 1 ? W / 2 : PAD + (i * (W - 2 * PAD)) / (n - 1);
}

function runs<T>(items: readonly T[], present: (item: T) => boolean): number[][] {
  const out: number[][] = [];
  let run: number[] = [];
  items.forEach((item, i) => {
    if (present(item)) run.push(i);
    else if (run.length > 0) {
      out.push(run);
      run = [];
    }
  });
  if (run.length > 0) out.push(run);
  return out;
}

interface Band {
  lo: number | null;
  hi: number | null;
}

function LineChart({
  values,
  band,
  tone,
  ceiling,
}: {
  values: readonly (number | null)[];
  band?: readonly Band[];
  tone: LineTone;
  ceiling?: number;
}): JSX.Element {
  const n = values.length;
  const highs = [...values, ...(band ?? []).map((b) => b.hi)].filter((v): v is number => v !== null);
  const max = ceiling ?? Math.max(1, ...highs) * 1.1;
  const y = (v: number) => BOTTOM - (v / max) * (BOTTOM - TOP);
  const at = (i: number, v: number) => `${xAt(i, n).toFixed(1)},${y(v).toFixed(1)}`;
  const banded = band ?? [];
  return (
    <svg className="cn-ins-chart" viewBox={`0 0 ${W} 110`} preserveAspectRatio="none" aria-hidden="true">
      {runs(banded, (b) => b.lo !== null && b.hi !== null).map((run) => (
        <polygon
          key={`b${run[0]}`}
          className="cn-ins-band"
          points={[
            ...run.map((i) => at(i, banded[i]!.hi!)),
            ...[...run].reverse().map((i) => at(i, banded[i]!.lo!)),
          ].join(' ')}
        />
      ))}
      {runs(values, (v) => v !== null).map((run) => (
        <polyline
          key={`l${run[0]}`}
          className={`cn-ins-line cn-ins-${tone}`}
          points={run.map((i) => at(i, values[i]!)).join(' ')}
        />
      ))}
      {values.map((v, i) =>
        v === null ? null : <path key={`d${i}`} className={`cn-ins-dot cn-ins-${tone}`} d={`M${at(i, v)}h0`} />,
      )}
    </svg>
  );
}

function StackChart({
  stacks,
  keys,
  shares,
}: {
  stacks: readonly Stack[];
  keys: readonly string[];
  shares: boolean;
}): JSX.Element {
  const n = stacks.length;
  const totals = stacks.map((s) => keys.reduce((sum, k) => sum + (s.parts[k] ?? 0), 0));
  const max = Math.max(1, ...totals);
  const slot = W / Math.max(1, n);
  const width = slot * 0.6;
  return (
    <svg className="cn-ins-chart" viewBox={`0 0 ${W} 110`} preserveAspectRatio="none" aria-hidden="true">
      {stacks.map((stack, i) => {
        const total = totals[i]!;
        if (total === 0) return null;
        const scale = (BOTTOM - TOP) / (shares ? total : max);
        let base = BOTTOM;
        return keys.map((key, k) => {
          const height = (stack.parts[key] ?? 0) * scale;
          base -= height;
          return (
            <rect
              key={`${stack.weekStart}-${key}`}
              className={`cn-ins-s${k % 4}`}
              x={(slot * (i + 0.5) - width / 2).toFixed(1)}
              y={base.toFixed(1)}
              width={width.toFixed(1)}
              height={height.toFixed(1)}
            />
          );
        });
      })}
    </svg>
  );
}

function stackKeys(stacks: readonly Stack[], first: readonly string[] = []): string[] {
  const keys = [...first];
  for (const stack of stacks) for (const key of Object.keys(stack.parts)) if (!keys.includes(key)) keys.push(key);
  return keys;
}

function Legend({ keys, names }: { keys: readonly string[]; names?: Readonly<Record<string, string>> }): JSX.Element {
  return (
    <span className="cn-ins-legend">
      {keys.map((key, k) => (
        <span key={key} className={`cn-ins-key cn-ins-k${k % 4}`}>
          {names?.[key] ?? key}
        </span>
      ))}
    </span>
  );
}

function verdictWord(verdict: Verdict, spread?: Spread): string {
  if (verdict === 'too_early') return 'too early to say';
  if (spread === undefined || spread === 'too_early') return verdict;
  return `${verdict} · ${spread}`;
}

function TrendCard({
  title,
  verdict,
  spread,
  chart,
  children,
}: {
  title: string;
  verdict: Verdict;
  spread?: Spread;
  chart: JSX.Element;
  children: ReactNode;
}): JSX.Element {
  return (
    <div className="cn-ins-card cn-ins-trend">
      <div className="cn-ins-th">
        <span>{title}</span>
        <span className={`cn-ins-verdict cn-ins-v-${verdict}`}>{verdictWord(verdict, spread)}</span>
      </div>
      {chart}
      <div className="cn-ins-tn">{children}</div>
    </div>
  );
}

function last<T>(items: readonly T[]): T | undefined {
  return items[items.length - 1];
}

function caveats(points: readonly Point[], since: string | null): string {
  const first = points.findIndex((p) => p.value !== null);
  const gaps = first !== -1 && points.slice(first).some((p) => p.value === null);
  return [
    since === null ? '' : `Counted since ${dayMonth(since)}.`,
    gaps ? 'A gap is a week with too little to count.' : '',
  ]
    .filter((s) => s !== '')
    .join(' ');
}

type GoalPoint = Trends['agentMsPerShippedGoal']['points'][number] & { p25: number | null; p75: number | null };

function GoalTimeTrend({ trend }: { trend: Trends['agentMsPerShippedGoal'] }): JSX.Element {
  const points: readonly GoalPoint[] = trend.points;
  const now = last(points);
  return (
    <TrendCard
      title="Agent time per shipped goal"
      verdict={trend.verdict}
      spread={trend.spread}
      chart={
        <LineChart
          values={points.map((p) => p.value)}
          band={points.map((p) => ({ lo: p.p25, hi: p.p75 }))}
          tone="blue"
        />
      }
    >
      {now?.value != null
        ? `This week: median ${agentTime(now.value)}${
            now.p25 !== null && now.p75 !== null ? `, middle half ${agentTime(now.p25)}–${agentTime(now.p75)}` : ''
          }${now.costUsd !== null ? `, median cost ${money(now.costUsd)}` : ''}.`
        : 'Too few goals merged this week to count.'}{' '}
      {caveats(trend.points, trend.since)}
    </TrendCard>
  );
}

function MergedCleanTrend({ trend }: { trend: Trends['mergedClean'] }): JSX.Element {
  const now = last(trend.points);
  return (
    <TrendCard
      title="Merged without a send-back"
      verdict={trend.verdict}
      chart={<LineChart values={trend.points.map((p) => p.value)} tone="blue" ceiling={1} />}
    >
      {now?.value != null
        ? `${share(now.value)} of ${now.count} merged this week.`
        : 'Too few goals merged this week to count.'}{' '}
      {caveats(trend.points, trend.since)}
    </TrendCard>
  );
}

function AskWaitTrend({ trend }: { trend: Trends['askWaitMs'] }): JSX.Element {
  const now = last(trend.points);
  return (
    <TrendCard
      title="Asks wait on you"
      verdict={trend.verdict}
      chart={<LineChart values={trend.points.map((p) => p.value)} tone="amber" />}
    >
      {now?.value != null
        ? `Median ${agentTime(now.value)} this week, over ${now.count} answered.`
        : 'Too few asks answered this week to count.'}{' '}
      {caveats(trend.points, trend.since)}
    </TrendCard>
  );
}

function ReviewTrend({ trend }: { trend: Trends['reviewComments'] }): JSX.Element {
  const keys = stackKeys(trend.stacks);
  const threads = last(trend.threadsPerMerge);
  const spent = last(trend.stacks);
  const total = spent === undefined ? 0 : Object.values(spent.parts).reduce((sum, v) => sum + v, 0);
  return (
    <TrendCard
      title="Review comments"
      verdict={trend.verdict}
      chart={<StackChart stacks={trend.stacks} keys={keys} shares={false} />}
    >
      Agent time on review threads {agentTime(total)} this week.{' '}
      {threads?.value != null && `${threads.value.toFixed(1)} threads per merged pull request.`} <Legend keys={keys} />{' '}
      {caveats(trend.points, trend.since)}
    </TrendCard>
  );
}

const KINDS = ['feature', 'bug', 'tech_debt', 'rework'];
const KIND_NAMES: Record<string, string> = {
  feature: 'new features',
  bug: 'bug fixes',
  tech_debt: 'tech debt',
  rework: 'rework',
};

function KindTrend({ trend }: { trend: Trends['effortByKind'] }): JSX.Element {
  const keys = stackKeys(trend.stacks, KINDS);
  const now = last(trend.stacks);
  const total = now === undefined ? 0 : Object.values(now.parts).reduce((sum, v) => sum + v, 0);
  return (
    <TrendCard
      title="Effort by kind of work"
      verdict={trend.verdict}
      chart={<StackChart stacks={trend.stacks} keys={keys} shares />}
    >
      <Legend keys={keys} names={KIND_NAMES} />
      {now !== undefined && total > 0 && ` · rework ${share((now.parts.rework ?? 0) / total)} this week.`}
    </TrendCard>
  );
}

export function TrendsSection({ trends }: { trends: Trends }): JSX.Element {
  return (
    <section>
      <h3 className="cn-ins-h">
        Trends <small>12 weeks, a week a point · the last 4 weeks against the 4 before</small>
      </h3>
      <div className="cn-ins-grid3">
        <GoalTimeTrend trend={trends.agentMsPerShippedGoal} />
        <MergedCleanTrend trend={trends.mergedClean} />
        <AskWaitTrend trend={trends.askWaitMs} />
        <ReviewTrend trend={trends.reviewComments} />
        <KindTrend trend={trends.effortByKind} />
      </div>
    </section>
  );
}
