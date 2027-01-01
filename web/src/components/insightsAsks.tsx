import type { JSX } from 'react';
import type { InsightsPagePayload } from '../types.js';
import { agentTime, dayAndTime, share } from './insightsText.js';
import { InsightsSection } from './insightsGroup.js';
import { Ref } from './refs.js';
import { Tag } from './tag.js';

// → docs/spec/insights.md#are-your-asks-worth-your-time

type Asks = InsightsPagePayload['page']['asks'];
type Kind = Asks['kinds'][number];
type Clue = Asks['slowest'][number]['clues'][number];

const READING = {
  maybe_skip: { text: 'Maybe stop asking', tone: 'amber' },
  mostly_taken: { text: 'Mostly as suggested', tone: 'grey' },
  worth_asking: { text: 'Worth asking', tone: 'green' },
} as const;

function clueText(clue: Clue): string {
  switch (clue.kind) {
    case 'others_open':
      return `${clue.count} other asks open`;
    case 'no_recommendation':
      return 'No recommendation';
    case 'long':
      return `${clue.words} words to read`;
  }
}

function time(ms: number | null): string {
  return ms === null ? '—' : agentTime(ms);
}

function TakenCell({ kind }: { kind: Kind }): JSX.Element {
  if (kind.suggested === 0) return <span className="cn-ins-quiet">suggests nothing</span>;
  const fraction = kind.taken / kind.suggested;
  return (
    <span className="cn-ins-ask-bar">
      <span className="cn-ins-track" title={`${kind.taken} of ${kind.suggested} as suggested`}>
        <span className="cn-ins-fill cn-ins-s0" style={{ width: `${fraction * 100}%` }} />
      </span>
      <span>
        {share(fraction)} <small className="cn-ins-quiet">of {kind.suggested}</small>
      </span>
    </span>
  );
}

function KindsTable({ kinds, longestMedianMs }: { kinds: readonly Kind[]; longestMedianMs: number }): JSX.Element {
  return (
    <div className="cn-ins-scroll">
      <table className="cn-ins-table">
        <thead>
          <tr>
            <th>Kind of ask</th>
            <th className="num">Settled</th>
            <th>As suggested</th>
            <th>Reading</th>
            <th className="num">Typical wait</th>
            <th className="num">Slowest 10%</th>
            <th className="num">Open now</th>
            <th className="num">Oldest open</th>
          </tr>
        </thead>
        <tbody>
          {kinds.map((k) => (
            <tr key={k.key}>
              <td>{k.label}</td>
              <td className="num">{k.settled}</td>
              <td>
                <TakenCell kind={k} />
              </td>
              <td>
                {k.reading === null ? (
                  <span className="cn-ins-quiet">{k.suggested === 0 ? '' : 'too few to say'}</span>
                ) : (
                  <Tag tone={READING[k.reading].tone}>{READING[k.reading].text}</Tag>
                )}
              </td>
              <td className="num">
                <span className="cn-ins-ask-bar">
                  <span className="cn-ins-track">
                    <span
                      className="cn-ins-fill cn-ins-s2"
                      style={{ width: `${((k.medianMs ?? 0) / Math.max(1, longestMedianMs)) * 100}%` }}
                    />
                  </span>
                  {time(k.medianMs)}
                </span>
              </td>
              <td className="num">{time(k.slowMs)}</td>
              <td className="num">{k.open}</td>
              <td className="num">{time(k.oldestOpenMs)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SlowestTable({ slowest }: { slowest: Asks['slowest'] }): JSX.Element {
  return (
    <div className="cn-ins-scroll">
      <table className="cn-ins-table">
        <thead>
          <tr>
            <th>Ask</th>
            <th>Kind</th>
            <th className="num">Waited</th>
            <th>Clues</th>
          </tr>
        </thead>
        <tbody>
          {slowest.map((s, i) => (
            <tr key={i}>
              <td>
                {s.title} {s.goal !== null && <Ref to={`issue:${s.goal}`} />}
              </td>
              <td>{s.label}</td>
              <td className="num">
                {agentTime(s.waitedMs)}
                {s.open && <small className="cn-ins-quiet"> still open</small>}
              </td>
              <td className="cn-ins-quiet">
                {[`Raised ${dayAndTime(s.raisedAt)}`, ...s.clues.map(clueText)].join(' · ')}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AsksSection({ asks }: { asks: Asks }): JSX.Element | null {
  if (asks.kinds.length === 0) return null;
  const longestMedianMs = Math.max(0, ...asks.kinds.map((k) => k.medianMs ?? 0));
  return (
    <>
      <InsightsSection
        title="By kind of ask"
        note="settled this week, and open now"
        read="As suggested is how often you settled an ask the way it suggested. Nearly always means it may not need asking; often not means it is worth your time. The waits say which kinds sit longest on you."
        flush
      >
        <KindsTable kinds={asks.kinds} longestMedianMs={longestMedianMs} />
      </InsightsSection>
      {asks.slowest.length > 0 && (
        <InsightsSection
          title="Longest waits"
          note="and what may explain them"
          read={
            <>
              The week&apos;s slowest asks, open ones included. The clues are what each looked like when it was raised:
              when, how many others were waiting, whether it recommended an answer and how much there was to read.
            </>
          }
          flush
        >
          <SlowestTable slowest={asks.slowest} />
        </InsightsSection>
      )}
    </>
  );
}
