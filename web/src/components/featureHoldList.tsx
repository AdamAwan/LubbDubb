import type { JSX } from 'react';
import type { CockpitActions } from '../cockpit/actions.js';
import type { FeatureHold, FeatureHolds } from '../view/featureHolds.js';
import { Ref } from './refs.js';
import { Button } from './button.js';
import { Tag } from './tag.js';
import type { Destination } from './button.js';
import { relAge } from './util.js';

export function Courts({ holds, yoursOnly }: { holds: FeatureHolds; yoursOnly?: boolean }): JSX.Element | null {
  const you = holds.you.length;
  // A row has one line to say what a Feature is, and the fleet's and the world's
  // counts are the two things on the brief that ask nothing of anybody. They are the
  // first to go where the space they take is the headline's.
  const fleet = yoursOnly === true ? 0 : holds.fleet.length;
  const world = yoursOnly === true ? 0 : holds.world.length;
  if (you + fleet + world === 0) return null;
  return (
    <span className="cn-fb-courts">
      {you > 0 && (
        <Tag tone={holds.you.some(isRed) ? 'red' : 'amber'} fill>
          you {you}
        </Tag>
      )}
      {fleet > 0 && <span className="cn-fb-court-quiet">fleet {fleet}</span>}
      {world > 0 && <span className="cn-fb-court-quiet">world {world}</span>}
    </span>
  );
}

const RED_KINDS: ReadonlySet<string> = new Set(['escalation', 'permission', 'recovery']);

function isRed(hold: FeatureHold): boolean {
  return hold.tone === 'red' || RED_KINDS.has(hold.kind);
}

function withoutStory(title: string, story: { title: string } | null): string {
  const suffix = story === null ? '' : ` · ${story.title}`;
  return suffix !== '' && title.endsWith(suffix) ? title.slice(0, -suffix.length) : title;
}

export function HoldRow({
  hold,
  story,
  now,
  actions,
  mark,
}: {
  hold: FeatureHold;
  story: { number: number; title: string } | null;
  now: number;
  actions: CockpitActions;
  /** The number the feature page's route map wears for this ask. */
  mark?: number;
}): JSX.Element {
  const open = openHold(hold, actions);
  const said = withoutStory(hold.title, story);
  return (
    <div className={`cn-fb-hold cn-fb-hold-${hold.court}${isRed(hold) ? ' cn-fb-hold-red' : ''}`}>
      {mark !== undefined && <span className="cn-fr-mark">{mark}</span>}
      <div className="cn-fb-hold-body">
        {(story !== null || hold.ref !== null) && <HoldAbout holdRef={hold.ref} story={story} />}
        <div className="cn-fb-hold-title">{said}</div>
        {(hold.detail !== null || hold.since !== null) && (
          <div className="cn-fb-quiet">
            {hold.detail !== null && <span className="cn-fb-said-inline">{hold.detail}</span>}
            {hold.detail !== null && hold.since !== null && ' · '}
            {hold.since !== null && relAge(hold.since, now)}
          </div>
        )}
      </div>
      {open !== null && (
        <Button size="small" usage={open.usage} onClick={open.go}>
          {hold.needId !== null ? 'Answer' : 'Open'}
        </Button>
      )}
    </div>
  );
}

function HoldAbout({
  holdRef,
  story,
}: {
  holdRef: string | null;
  story: { number: number; title: string } | null;
}): JSX.Element {
  const storyRef = story === null ? null : `issue:${story.number}`;
  return (
    <div className="cn-fb-hold-about">
      <span className="cn-refs">
        {storyRef !== null && <Ref to={storyRef} />}
        {holdRef !== null && holdRef !== storyRef && <Ref to={holdRef} />}
      </span>
      {story !== null && <span className="cn-fb-hold-story">{story.title}</span>}
    </div>
  );
}

function openHold(hold: FeatureHold, actions: CockpitActions): Destination | null {
  if (hold.needId !== null) {
    const id = hold.needId;
    return { go: () => actions.openPanel({ ask: id }), usage: { counted: 'escalation.view' } };
  }
  const pr = /^pr:(\d+)$/.exec(hold.ref ?? '');
  if (pr) {
    const n = Number(pr[1]);
    return { go: () => actions.selectPr(n), usage: { counted: 'pr.view' } };
  }
  if (hold.ref !== null && /^issue:\d+$/.test(hold.ref)) {
    const ref = hold.ref;
    return { go: () => actions.selectGoal(ref), usage: { counted: 'goal.view' } };
  }
  return null;
}
