import type { JSX } from 'react';
import type { InsightsPagePayload } from '../types.js';
import { share } from './insightsText.js';
import { HowToRead } from './insightsGroup.js';

// → docs/spec/insights.md#people-and-bots

type Split = InsightsPagePayload['page']['reviewSplit'];
type Count = Split['people']['labels'][number];

const SOURCE_LINES: Record<string, string> = {
  'module-doc': 'was in a spec',
  test: 'was covered by a test',
  plan: 'was in the plan',
  ticket: 'was on the ticket',
  'project-skill': 'was in a project skill',
  code: 'was in the code',
};

const sourceLine = (label: string): string => SOURCE_LINES[label] ?? `was in ${label}`;

function Change({
  now,
  before,
  unit,
  lowerIsBetter,
}: {
  now: number;
  before: number | null;
  unit: (v: number) => string;
  lowerIsBetter: boolean;
}): JSX.Element {
  if (before === null) return <div className="cn-ins-rs-delta">nothing to compare with the 14 days before</div>;
  if (now === before) return <div className="cn-ins-rs-delta">same as the 14 days before</div>;
  const better = now < before === lowerIsBetter;
  return (
    <div className={`cn-ins-rs-delta ${better ? 'cn-ins-rs-good' : 'cn-ins-rs-bad'}`}>
      {now < before ? '↓' : '↑'} from {unit(before)} the 14 days before
    </div>
  );
}

function Top({ rows }: { rows: readonly { label: string; count: number }[] }): JSX.Element | null {
  if (rows.length === 0) return null;
  return (
    <ul className="cn-ins-rs-top">
      {rows.slice(0, 3).map((r) => (
        <li key={r.label}>
          <span>{r.label}</span>
          <span>{r.count}</span>
        </li>
      ))}
    </ul>
  );
}

function PeopleCard({ split }: { split: Split }): JSX.Element {
  const { people } = split;
  const ratio = (picky: number, total: number): number | null => (total === 0 ? null : picky / total);
  const now = ratio(people.picky, people.total);
  const before = ratio(people.before.picky, people.before.total);
  const top = people.labels[0];
  return (
    <div className="cn-ins-card cn-ins-rs-card">
      <div className="cn-ins-th">
        <span>People · {people.total} comments</span>
      </div>
      {now === null ? (
        <p className="cn-ins-quiet">No labelled comments from people in the last 14 days.</p>
      ) : (
        <>
          <div className="cn-ins-rs-big cn-ins-rs-picky">{share(now)} picky</div>
          <Change now={now} before={before} unit={share} lowerIsBetter />
          <Top rows={people.labels} />
          {top !== undefined && split.pickyKinds.includes(top.label) && (
            <p className="cn-ins-rs-note">
              {top.label} is still the top ask: worth a lint rule or a line in a project skill.
            </p>
          )}
        </>
      )}
    </div>
  );
}

function BotsCard({ split }: { split: Split }): JSX.Element {
  const { bots } = split;
  const top = bots.sources[0];
  return (
    <div className="cn-ins-card cn-ins-rs-card">
      <div className="cn-ins-th">
        <span>Bots · {bots.total} comments</span>
      </div>
      {bots.total === 0 ? (
        <p className="cn-ins-quiet">No labelled comments from bots in the last 14 days.</p>
      ) : (
        <>
          <div className="cn-ins-rs-big cn-ins-rs-known">{bots.known} should have been known</div>
          <Change
            now={bots.known}
            before={bots.before.total === 0 ? null : bots.before.known}
            unit={String}
            lowerIsBetter
          />
          <Top rows={bots.sources.map((s) => ({ label: sourceLine(s.label), count: s.count }))} />
          {top !== undefined && (
            <p className="cn-ins-rs-note">Most often it {sourceLine(top.label)}: that is a gap to close.</p>
          )}
        </>
      )}
    </div>
  );
}

function Mirror({ split }: { split: Split }): JSX.Element | null {
  const people = new Map(split.people.labels.map((c: Count) => [c.label, c.count]));
  const bots = new Map(split.bots.labels.map((c: Count) => [c.label, c.count]));
  const labels = [...new Set([...people.keys(), ...bots.keys()])].sort(
    (a, b) =>
      (people.get(b) ?? 0) + (bots.get(b) ?? 0) - ((people.get(a) ?? 0) + (bots.get(a) ?? 0)) || a.localeCompare(b),
  );
  if (labels.length === 0) return null;
  const max = Math.max(...labels.map((l) => Math.max(people.get(l) ?? 0, bots.get(l) ?? 0)));
  const width = (n: number): string => `${(n / max) * 100}%`;
  return (
    <div className="cn-ins-card cn-ins-rs-mirror">
      <div className="cn-ins-rs-row cn-ins-rs-head">
        <span>People</span>
        <span />
        <span>Bots</span>
      </div>
      {labels.map((label) => {
        const picky = split.pickyKinds.includes(label);
        const p = people.get(label) ?? 0;
        const b = bots.get(label) ?? 0;
        return (
          <div key={label} className={`cn-ins-rs-row${picky ? ' cn-ins-rs-is-picky' : ''}`}>
            <span className="cn-ins-rs-l">
              {p}
              <i className="cn-ins-rs-bar cn-ins-rs-person" style={{ width: width(p) }} />
            </span>
            <span className="cn-ins-rs-m">{label}</span>
            <span className="cn-ins-rs-r">
              <i className="cn-ins-rs-bar cn-ins-rs-bot" style={{ width: width(b) }} />
              {b}
            </span>
          </div>
        );
      })}
      <div className="cn-ins-tn">Picky kinds ({split.pickyKinds.join(', ')}) in amber.</div>
    </div>
  );
}

export function ReviewSplitSection({ split }: { split: Split }): JSX.Element {
  return (
    <section>
      <h3 className="cn-ins-h">
        Review comments <small>last 14 days · people and bots apart</small>
      </h3>
      <HowToRead>
        Review comments by kind, from people and from bots. Many picky comments from people means a bot or a lint rule
        should be catching them instead.
      </HowToRead>
      <div className="cn-ins-grid2">
        <PeopleCard split={split} />
        <BotsCard split={split} />
      </div>
      <Mirror split={split} />
    </section>
  );
}
