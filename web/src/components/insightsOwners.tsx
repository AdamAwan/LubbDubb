import type { JSX, ReactNode } from 'react';
import type { InsightsPagePayload } from '../types.js';
import { HowToRead } from './insightsGroup.js';

// → docs/spec/insights.md#what-the-feature-layer-adds

type Owners = InsightsPagePayload['page']['owners'];
type Counts = Owners['now'];

function Tile({
  title,
  big,
  line,
  before,
  read,
}: {
  title: string;
  big: string;
  line: ReactNode;
  before: string;
  read: string;
}): JSX.Element {
  return (
    <div className="cn-ins-card cn-ins-rs-card">
      <h4 className="cn-ins-own-t">{title}</h4>
      <div className="cn-ins-rs-big">{big}</div>
      <div className="cn-ins-rs-delta">{line}</div>
      <p className="cn-ins-quiet">Week before: {before}</p>
      <HowToRead>{read}</HowToRead>
    </div>
  );
}

const asked = (c: Counts): number => c.answered + c.passedUp + c.forwarded + c.open;
const reviewed = (c: Counts): number => c.endorsed + c.concerns + c.unreviewed;
const checked = (c: Counts): number => c.aligned + c.misaligned + c.unchecked;

function questions(c: Counts): string {
  return asked(c) === 0 ? 'none asked' : `${c.answered} of ${asked(c)} answered by the feature`;
}
function reviews(c: Counts): string {
  return reviewed(c) === 0 ? 'none reviewed' : `${c.concerns} of ${reviewed(c)} with concerns`;
}
function checks(c: Counts): string {
  return checked(c) === 0 ? 'none checked' : `${c.misaligned} of ${checked(c)} missed`;
}

export function OwnersSection({ owners }: { owners: Owners }): JSX.Element {
  const { now, before } = owners;
  return (
    <section>
      <h3 className="cn-ins-h">
        What the feature layer adds{' '}
        <small>
          {now.underFeature} of {now.goals} goals worked under a feature supervisor this week
        </small>
      </h3>
      <HowToRead>
        A goal supervisor runs one piece of work: it picks the next move, starts agents, follows the pull request and
        the release. A feature supervisor owns what the feature is for, and never starts work. Each number below is a
        time the feature knew something its goal did not, or found the goal had gone wrong.
      </HowToRead>
      {now.underFeature === 0 && before.underFeature === 0 ? (
        <p className="cn-ins-quiet">
          No goal worked under a feature supervisor in either week, so there is nothing to show.
        </p>
      ) : (
        <>
          <div className="cn-ins-grid2">
            <Tile
              title="Questions goals asked up"
              big={asked(now) === 0 ? '—' : `${now.answered} of ${asked(now)}`}
              line={
                asked(now) === 0
                  ? 'no goal asked its feature anything'
                  : `answered by the feature · ${now.forwarded} passed on to you · ${now.passedUp} to the module${now.open > 0 ? ` · ${now.open} open` : ''}`
              }
              before={questions(before)}
              read="Answered by the feature: it knew what the goal didn't, and you weren't asked. Passed on to you: the feature didn't know either, which points at a missing source."
            />
            <Tile
              title="Plans the feature reviewed"
              big={reviewed(now) === 0 ? '—' : `${now.concerns} of ${reviewed(now)}`}
              line={
                reviewed(now) === 0
                  ? 'no plan was put to a feature'
                  : `with concerns · ${now.endorsed} endorsed · ${now.undeclared} hidden doubt${now.undeclared === 1 ? '' : 's'} found${now.unreviewed > 0 ? ` · ${now.unreviewed} not reviewed in time` : ''}`
              }
              before={reviews(before)}
              read="Concerns and hidden doubts are where a goal planned on a guess. A hidden doubt is a clash with the ticket that the plan should have mentioned and didn't."
            />
            <Tile
              title="Goals checked once built"
              big={checked(now) === 0 ? '—' : `${now.misaligned} of ${checked(now)}`}
              line={
                checked(now) === 0
                  ? 'no goal finished under a feature'
                  : `missed what the feature meant · ${now.aligned} as meant${now.unchecked > 0 ? ` · ${now.unchecked} not checked in time` : ''}`
              }
              before={checks(before)}
              read="Each part passes review alone, so the whole can still miss. A miss here is something only the feature could see."
            />
            <Tile
              title="Built work drifting from the plan"
              big={String(now.departures)}
              line={`pull request review${now.departures === 1 ? '' : 's'} that found the code departing from the plan, the feature's ruling or the module`}
              before={String(before.departures)}
              read="A drift is the builder going its own way. Some is expected; a rising count means the ruling isn't reaching the builders."
            />
          </div>
          <WorthIt />
        </>
      )}
    </section>
  );
}

function WorthIt(): JSX.Element {
  return (
    <div className="cn-ins-card cn-ins-own-how">
      <h4>Is the feature layer worth it?</h4>
      <ul>
        <li>
          <b>High counts above</b> (answers, concerns, misses): goals are guessing, and the feature is catching it.
          Worth keeping, and the goals need more context up front.
        </li>
        <li>
          <b>All near zero</b> (no answers, every plan endorsed, nothing missed): this week the feature added little
          beyond what it cost. Compare with its row in <i>What the supervisors cost</i> below.
        </li>
        <li>
          <b>Most questions passed on to you</b>: the feature doesn&apos;t know either. Connect the source it was
          missing rather than adding another layer.
        </li>
      </ul>
    </div>
  );
}
