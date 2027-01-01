import { useEffect, useState, type JSX } from 'react';
import { api } from '../api.js';
import type {
  FeatureHoldCause,
  FeaturePartState,
  FeatureProgress,
  FeatureProgressHold,
  FeatureProgressStory,
  WorldSnapshot,
} from '../types.js';
import { REACH_TONE } from '../console/goalEnvironments.js';
import { Ref } from './refs.js';
import { Tag, type TagTone } from './tag.js';

// → docs/spec/cockpit.md#where-the-feature-has-got-to

const PART_TONE: Record<FeaturePartState, TagTone> = {
  merged: 'green',
  concluded: 'green',
  working: 'blue',
  ready: 'amber',
  pending: 'grey',
  blocked: 'red',
  retired: 'grey',
};

const CAUSE: { cause: FeatureHoldCause; heading: string }[] = [
  { cause: 'operator', heading: 'Waiting on you' },
  { cause: 'fleet', heading: 'Waiting on the fleet' },
  { cause: 'anotherGoal', heading: 'Waiting on another goal' },
  { cause: 'notQueued', heading: 'Ready but not dispatched' },
];

export function useFeatureProgress(
  number: number,
  world: WorldSnapshot,
): { progress: FeatureProgress | null; failed: boolean } {
  const [progress, setProgress] = useState<FeatureProgress | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    void api
      .getFeatureProgress(number)
      .then((answer) => {
        if (!live) return;
        setProgress(answer);
        setFailed(false);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [number, world]);
  return { progress: progress?.number === number ? progress : null, failed };
}

/** The order of work part by part, and the queue's holds by cause: the detail under the feature page's summary. */
export function ProgressDetail({ progress }: { progress: FeatureProgress }): JSX.Element {
  return (
    <div className="cn-fp-cols">
      <div>
        <h4>Order of work</h4>
        {progress.stories.length === 0 ? (
          <p className="cn-fb-quiet">No stories under this Feature.</p>
        ) : (
          <ol className="cn-fp-stories">
            {progress.stories.map((story) => (
              <StoryRow key={story.number} story={story} />
            ))}
          </ol>
        )}
      </div>
      <div>
        <h4>What the queue is holding</h4>
        <HoldGroups holds={progress.holds} />
      </div>
    </div>
  );
}

function StoryRow({ story }: { story: FeatureProgressStory }): JSX.Element {
  return (
    <li className="cn-fp-story">
      <div>
        <span className="cn-fb-quiet">Wave {story.wave + 1}</span> <Ref to={`issue:${story.number}`} /> {story.title}
      </div>
      {story.waitsOn.length > 0 && (
        <div className="cn-fb-quiet">
          Waits on{' '}
          <span className="cn-refs">
            {story.waitsOn.map((n) => (
              <Ref key={n} to={`issue:${n}`} />
            ))}
          </span>
        </div>
      )}
      {story.parts.length === 0 ? (
        <p className="cn-fb-quiet">
          {story.plan === null ? 'Not planned yet.' : `Plan ${story.plan.replace('_', ' ')}, no parts.`}
        </p>
      ) : (
        <ol className="cn-fp-parts">
          {story.parts.map((part) => (
            <li key={part.slug}>
              <Tag tone={PART_TONE[part.state]}>{part.state}</Tag> {part.title}
              {part.visible !== null && (
                <span className="cn-fb-quiet" title={part.visible}>
                  {' '}
                  · users see it{part.flag === null ? '' : ` behind ${part.flag}`}
                </span>
              )}
              {part.prNumber !== null && (
                <>
                  {' '}
                  <Ref to={`pr:${part.prNumber}`} />
                </>
              )}
              {part.dependsOn.length > 0 && <span className="cn-fb-quiet"> · after {part.dependsOn.join(', ')}</span>}
            </li>
          ))}
        </ol>
      )}
      {story.reach.length > 0 && (
        <div>
          {story.reach.map((r) => (
            <Tag key={r.environment} tone={REACH_TONE[r.status]}>
              {r.environment} {r.status}
            </Tag>
          ))}
        </div>
      )}
    </li>
  );
}

export function FleetLine({ fleet }: { fleet: FeatureProgress['fleet'] }): JSX.Element {
  const usage = [
    fleet.fiveHourUsed === null ? null : `5h ${Math.round(fleet.fiveHourUsed)}%`,
    fleet.sevenDayUsed === null ? null : `7d ${Math.round(fleet.sevenDayUsed)}%`,
  ].filter((u) => u !== null);
  return (
    <p className="cn-fpg-body cn-fb-quiet">
      Fleet {fleet.paused ? 'paused' : `${fleet.running} of ${fleet.cap} running`}
      {' · '}
      {usage.length === 0 ? 'no usage reported yet' : `usage ${usage.join(', ')}`}
    </p>
  );
}

function HoldGroups({ holds }: { holds: readonly FeatureProgressHold[] }): JSX.Element {
  if (holds.length === 0) return <p className="cn-fb-quiet">Nothing in the queue is held for it.</p>;
  return (
    <>
      {CAUSE.map(({ cause, heading }) => {
        const rows = holds.filter((h) => h.cause === cause);
        if (rows.length === 0) return null;
        return (
          <section key={cause} className="cn-fp-holds">
            <h5>
              {heading} <span className="cn-fb-quiet">{rows.length}</span>
            </h5>
            <ul>
              {rows.map((hold) => (
                <li key={`${hold.story}:${hold.part ?? ''}:${hold.says}`}>
                  <Ref to={`issue:${hold.story}`} />
                  {hold.part !== null && <span className="cn-fb-quiet"> {hold.part}</span>} {hold.says}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}
