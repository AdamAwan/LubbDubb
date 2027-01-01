import type { JSX } from 'react';
import { api } from '../api.js';
import { getOutcomes } from '../apiOutcomes.js';
import { usePolled } from '../hooks.js';
import { featureSignals, featureWatch, featureWhy, type FeatureWatch, type FeatureWhy } from '../view/featurePage.js';
import { Card, CardHead } from './kit.js';
import { Ref } from './refs.js';
import { Tag } from './tag.js';
import { relAge } from './util.js';
import { capitalise } from '../view/capitalise.js';

// → docs/spec/cockpit.md#the-feature-page

const READ_EVERY_MS = 60_000;
const loadWatch = (): ReturnType<typeof api.getWatch> => api.getWatch();
const loadSignals = (): ReturnType<typeof api.getSignals> => api.getSignals();

const VERDICT_WORD = { pass: 'Normal', fail: 'Outside normal', unknown: 'Not judged' } as const;
const GOAL_VERDICT_WORD = { proven: 'Proven', not_proven: 'Not proven', regressed: 'Regressed' } as const;

export function Working({ feature }: { feature: number }): JSX.Element {
  const { reading, failed } = usePolled(loadWatch, READ_EVERY_MS);
  const watch: FeatureWatch | null = reading === null ? null : featureWatch(reading, feature);
  return (
    <Card>
      <CardHead title="Is what shipped working?" />
      <div className="cn-fpg-body">
        {watch === null ? (
          <p className="cn-fb-quiet">{failed ? 'The watch could not be read.' : 'Reading the watch…'}</p>
        ) : watch.reads.length === 0 && watch.goals.length === 0 ? (
          <p className="cn-fb-quiet">Nothing under this Feature has shipped to watch yet.</p>
        ) : (
          <>
            {watch.reads.map(({ read, latest, trail }) => (
              <div key={read.id} className="cn-fw-row">
                <div className="cn-fw-what">
                  <div className="cn-fw-label">{read.label}</div>
                  <div className="cn-fb-quiet">
                    {read.reason}
                    {read.handedFrom !== null && (
                      <>
                        {' '}
                        · handed up by <Ref to={`issue:${read.handedFrom}`} />
                      </>
                    )}
                  </div>
                </div>
                <span className="cn-fw-trail" role="img" aria-label={`${trail.length} newest readings`}>
                  {trail.map((r) => (
                    <i key={r.id} className={`cn-fw-tick cn-fw-${r.verdict ?? 'unknown'}`} title={r.summary} />
                  ))}
                </span>
                <div className="cn-fw-now">
                  {latest === null ? (
                    <span className="cn-fb-quiet">No reading yet</span>
                  ) : (
                    <>
                      <div className={`cn-fw-said cn-fw-${latest.verdict ?? 'unknown'}`}>{latest.summary}</div>
                      <div className="cn-fb-quiet">
                        {VERDICT_WORD[latest.verdict ?? 'unknown']} · every {everyWords(read.everyMinutes)}
                      </div>
                    </>
                  )}
                </div>
              </div>
            ))}
            {watch.goals.length > 0 && (
              <p className="cn-fw-goals">
                {watch.goals.map((g) => (
                  <span key={g.goal} className="cn-fw-goal">
                    <span className="cn-refs">
                      <Ref to={`issue:${g.goal}`} />
                    </span>
                    {g.verdict === null ? (
                      <Tag tone="blue">On watch</Tag>
                    ) : (
                      <Tag tone={g.verdict === 'proven' ? 'green' : 'red'}>{GOAL_VERDICT_WORD[g.verdict]}</Tag>
                    )}
                  </span>
                ))}
              </p>
            )}
          </>
        )}
      </div>
    </Card>
  );
}

function everyWords(minutes: number): string {
  return minutes % 60 === 0 ? `${minutes / 60}h` : `${minutes}m`;
}

export function Why({
  feature,
  stories,
  on,
}: {
  feature: number;
  stories: readonly number[];
  on: boolean;
}): JSX.Element {
  return (
    <Card>
      <CardHead title="Why we’re building it" />
      <div className="cn-fpg-body">
        {on ? (
          <WhyRead feature={feature} stories={stories} />
        ) : (
          <p className="cn-fb-quiet">
            Turn on <code>outcomesPage</code> to see the outcome this Feature serves.
          </p>
        )}
      </div>
    </Card>
  );
}

function WhyRead({ feature, stories }: { feature: number; stories: readonly number[] }): JSX.Element {
  const { reading, failed } = usePolled(getOutcomes, READ_EVERY_MS);
  if (reading === null)
    return <p className="cn-fb-quiet">{failed ? 'The outcomes could not be read.' : 'Reading the outcomes…'}</p>;
  if (reading.status !== 'answered')
    return <p className="cn-fb-quiet">{reading.detail ?? 'The research vault has not been read.'}</p>;
  const whys = featureWhy(reading, feature, stories);
  if (whys.length === 0) return <p className="cn-fb-quiet">No note in the research vault links this Feature.</p>;
  return (
    <>
      {whys.map((why, i) => (
        <WhyChain key={why.path.at(-1)?.id ?? why.outcome?.id ?? i} why={why} />
      ))}
    </>
  );
}

function WhyChain({ why }: { why: FeatureWhy }): JSX.Element {
  return (
    <div className="cn-fpg-chain">
      {why.outcome === null ? (
        <p className="cn-fb-quiet">Under no outcome yet.</p>
      ) : (
        <>
          <div className="cn-fb-quiet">Outcome</div>
          <NodeTitle title={why.outcome.title} link={why.outcome.link} />
          {why.outcome.metric !== null && <p className="cn-fb-quiet">{why.outcome.metric.text}</p>}
        </>
      )}
      {why.path.length > 0 && (
        <ol className="cn-fpg-path">
          {why.path.map((node) => (
            <li key={node.id}>
              <div className="cn-fb-quiet">{capitalise(node.label ?? node.kind)}</div>
              <NodeTitle title={node.title} link={node.link} />
              {node.status !== null && <span className="cn-fb-quiet"> · {node.status}</span>}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function NodeTitle({ title, link }: { title: string; link: string | null }): JSX.Element {
  return link === null ? (
    <span>{title}</span>
  ) : (
    <a href={link} target="_blank" rel="noreferrer">
      {title}
    </a>
  );
}

export function Signals({ feature, now }: { feature: number; now: number }): JSX.Element {
  const { reading, failed } = usePolled(loadSignals, READ_EVERY_MS);
  const rows = reading === null ? null : featureSignals(reading, feature);
  return (
    <Card>
      <CardHead title="Signals about it" />
      <div className="cn-fpg-body">
        {rows === null ? (
          <p className="cn-fb-quiet">{failed ? 'The signals could not be read.' : 'Reading the signals…'}</p>
        ) : rows.length === 0 ? (
          <p className="cn-fb-quiet">No signal says anything about this Feature.</p>
        ) : (
          rows.map((row) => (
            <div key={`${row.name}:${row.summary}`} className="cn-fpg-signal">
              <div className="cn-fb-quiet">{row.name}</div>
              <div>{row.summary}</div>
              <div className="cn-fb-quiet">
                Read {relAge(row.fetchedAt, now)}
                {row.stale && ' · stale'}
              </div>
            </div>
          ))
        )}
      </div>
    </Card>
  );
}
