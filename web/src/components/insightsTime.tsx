import type { JSX } from 'react';
import type { InsightsPagePayload } from '../types.js';
import { agentTime, dayMonth } from './insightsText.js';
import { HowToRead } from './insightsGroup.js';

// → docs/spec/insights.md#where-the-time-goes

type Time = InsightsPagePayload['page']['time'];
type Stage = Time['stages'][number];
type Holder = Stage['holder'];

const STAGE_NAMES: Record<Stage['stage'], string> = {
  queued: 'Waiting for an agent',
  building: 'Building, before a pull request',
  asks: 'Your answers to its asks',
  checks: 'Checks running',
  fixing: 'Fixing on the pull request',
  description: 'You writing the description',
  review: 'Waiting for review and merge',
  deploy: 'Merged, reaching an environment',
  after_merge: 'Agents after the merge',
};

const SHORT_NAMES: Record<Stage['stage'], string> = {
  queued: 'Queued',
  building: 'Build',
  asks: 'Asks',
  checks: 'Checks',
  fixing: 'Fixes',
  description: 'Description',
  review: 'Review',
  deploy: 'To environment',
  after_merge: 'After merge',
};

const HOLDER_NAMES: Record<Holder, string> = {
  you: 'Waiting on you',
  machines: 'Machines',
  queued: 'Queued',
  agent: 'Agents working',
};

const HOLDER_LINES: Record<Holder, string> = {
  you: 'asks, the description, review',
  machines: 'checks, reaching an environment',
  queued: 'nobody has it',
  agent: 'building, fixing, after the merge',
};

const LABEL_FROM = 0.08;

function change(ms: Stage['ms']): { text: string; worse: boolean } | null {
  if (ms.now === null || ms.before === null || ms.before === 0) return null;
  const by = Math.round(((ms.now - ms.before) / ms.before) * 100);
  return { text: `${by > 0 ? '+' : by < 0 ? '−' : ''}${Math.abs(by)}%`, worse: ms.worse };
}

function Timeline({ time }: { time: Time }): JSX.Element {
  const total = time.stages.reduce((n, s) => n + (s.ms.now ?? 0), 0);
  const longest = longestStage(time);
  return (
    <div className="cn-ins-tl" role="img" aria-label="A shipped goal's time, stage by stage">
      {time.stages
        .filter((s) => (s.ms.now ?? 0) > 0)
        .map((s) => {
          const part = (s.ms.now ?? 0) / total;
          return (
            <div
              key={s.stage}
              className={`cn-ins-tl-part cn-ins-hd-${s.holder}${s === longest ? ' cn-ins-tl-long' : ''}`}
              style={{ width: `${part * 100}%` }}
              title={`${STAGE_NAMES[s.stage]}: ${agentTime(s.ms.now ?? 0)}`}
            >
              {part >= LABEL_FROM && `${SHORT_NAMES[s.stage]} ${agentTime(s.ms.now ?? 0)}`}
            </div>
          );
        })}
    </div>
  );
}

function longestStage(time: Time): Stage | null {
  return time.stages.reduce<Stage | null>((top, s) => ((s.ms.now ?? 0) > (top?.ms.now ?? 0) ? s : top), null);
}

function Holders({ time }: { time: Time }): JSX.Element {
  const total = time.totalMs.now ?? 0;
  return (
    <div className="cn-ins-holders">
      {time.holders.map(({ holder, ms }) => (
        <div key={holder} className={`cn-ins-holder cn-ins-hb-${holder}`}>
          <div className="cn-ins-lb">
            {HOLDER_NAMES[holder]}
            {ms.worse && <span className="cn-ins-worse">worse</span>}
          </div>
          <div className="cn-ins-hv">
            {agentTime(ms.now ?? 0)}
            {total > 0 && <small>{Math.round(((ms.now ?? 0) / total) * 100)}%</small>}
          </div>
          <div className="cn-ins-was">{HOLDER_LINES[holder]}</div>
        </div>
      ))}
    </div>
  );
}

function Ranked({ time }: { time: Time }): JSX.Element {
  const stages = time.stages.filter((s) => (s.ms.now ?? 0) > 0).sort((a, b) => (b.ms.now ?? 0) - (a.ms.now ?? 0));
  const max = Math.max(1, ...stages.map((s) => Math.max(s.slowMs ?? 0, s.ms.now ?? 0)));
  return (
    <div className="cn-ins-card cn-ins-bars">
      <h4>Slowest stages · solid the average, faint the slowest tenth</h4>
      {stages.map((s) => {
        const moved = change(s.ms);
        return (
          <div key={s.stage} className="cn-ins-row cn-ins-stage">
            <span className="cn-ins-nm">{STAGE_NAMES[s.stage]}</span>
            <div className="cn-ins-track cn-ins-st">
              <div
                className={`cn-ins-st-slow cn-ins-hd-${s.holder}`}
                style={{ width: `${((s.slowMs ?? 0) / max) * 100}%` }}
              />
              <div
                className={`cn-ins-st-avg cn-ins-hd-${s.holder}`}
                style={{ width: `${((s.ms.now ?? 0) / max) * 100}%` }}
              />
            </div>
            <span className="cn-ins-n">
              {agentTime(s.ms.now ?? 0)}
              {moved !== null && <small className={moved.worse ? 'cn-ins-worse' : undefined}>{moved.text}</small>}
            </span>
          </div>
        );
      })}
    </div>
  );
}

const HOLDER_ORDER: readonly Holder[] = ['queued', 'agent', 'machines', 'you'];
const W = 300;
const H = 110;

function Weeks({ weeks }: { weeks: Time['weeks'] }): JSX.Element {
  const totals = weeks.map((w) => (w.parts === null ? 0 : HOLDER_ORDER.reduce((n, h) => n + w.parts![h], 0)));
  const max = Math.max(1, ...totals);
  const slot = W / Math.max(1, weeks.length);
  const first = weeks[0];
  const last = weeks[weeks.length - 1];
  return (
    <div className="cn-ins-card cn-ins-trend">
      <div className="cn-ins-th">
        <span>Twelve weeks, time per goal by who held it</span>
      </div>
      <svg className="cn-ins-chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        {weeks.map((w, i) => {
          if (w.parts === null) return null;
          let y = H;
          return HOLDER_ORDER.map((h) => {
            const height = (w.parts![h] / max) * (H - 6);
            y -= height;
            return (
              <rect
                key={`${w.weekStart}-${h}`}
                className={`cn-ins-hf-${h}`}
                x={i * slot + 2}
                y={y}
                width={slot - 4}
                height={height}
              />
            );
          });
        })}
      </svg>
      <div className="cn-ins-tn">
        {HOLDER_ORDER.map((h) => (
          <span key={h} className={`cn-ins-key cn-ins-hk-${h}`}>
            {HOLDER_NAMES[h]}
          </span>
        ))}
      </div>
      {first !== undefined && last !== undefined && (
        <div className="cn-ins-tn">
          {dayMonth(first.weekStart)} – {dayMonth(last.weekStart)} · a week with fewer than three goals shipped is left
          out
        </div>
      )}
    </div>
  );
}

export function TimeSection({ time }: { time: Time }): JSX.Element {
  const total = time.totalMs;
  const longest = longestStage(time);
  const moved = longest === null ? null : change(longest.ms);
  return (
    <section>
      <h3 className="cn-ins-h">
        Where the time goes{' '}
        <small>
          {time.goals === 0
            ? 'nothing shipped this week'
            : `average of ${time.goals} goal${time.goals === 1 ? '' : 's'} shipped, first task to an environment`}
        </small>
      </h3>
      <HowToRead>
        How long a shipped goal took, from its first task to its release, split by stage. The biggest stage is where
        goals spend longest, so it is the one to shorten.
      </HowToRead>
      {time.goals === 0 || total.now === null ? (
        <p className="cn-ins-quiet">No goal merged this week, so there is no clock to split.</p>
      ) : (
        <>
          <div className="cn-ins-card cn-ins-time">
            <div className="cn-ins-time-head">
              <span>
                A shipped goal takes <b className={total.worse ? 'cn-ins-attn' : undefined}>{agentTime(total.now)}</b>
                {total.before !== null && <span className="cn-ins-quiet"> · was {agentTime(total.before)}</span>}
              </span>
              {longest !== null && (
                <span>
                  Longest: <b>{STAGE_NAMES[longest.stage]}</b>, {agentTime(longest.ms.now ?? 0)}
                  {moved !== null && (
                    <span className={moved.worse ? 'cn-ins-worse' : 'cn-ins-quiet'}> {moved.text}</span>
                  )}
                </span>
              )}
            </div>
            <Timeline time={time} />
            <Holders time={time} />
          </div>
          <div className="cn-ins-grid-time">
            <Ranked time={time} />
            <Weeks weeks={time.weeks} />
          </div>
        </>
      )}
    </section>
  );
}
