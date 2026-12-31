import { useId, type JSX } from 'react';
import type { Plan, PlanCard as Card, PlanCaveat, PlanPart } from '../types.js';
import { isPick, picksAgainst } from '../planCaveats.js';
import { liveParts } from '../view/partGroups.js';
import { plural } from '../view/plural.js';
import type { useAcknowledgements } from './CaveatChecklist.js';
import { Collapsible } from './collapsible.js';
import { PlanPicture } from './PlanPicture.js';
import { Tag, type TagTone } from './tag.js';

// → docs/spec/cockpit.md#the-plan-card

/** A plan with a card, and the parts it draws. */
export interface CardedPlan {
  plan: Plan & { card: Card };
  parts: PlanPart[];
}

export function cardedPlan(plan: Plan | undefined, parts: readonly PlanPart[]): CardedPlan | null {
  const card = plan?.card;
  if (!plan || !card) return null;
  return {
    plan: { ...plan, card },
    parts: liveParts(parts)
      .filter((p) => p.planId === plan.id)
      .sort((a, b) => a.seq - b.seq),
  };
}

export function PlanCard({
  carded,
  caveats,
  ack,
}: {
  carded: CardedPlan;
  caveats: PlanCaveat[];
  ack: ReturnType<typeof useAcknowledgements>;
}): JSX.Element {
  const { plan, parts } = carded;
  const { card } = plan;
  const picks = caveats.filter(isPick);
  return (
    <div className="plan-card">
      <div>
        <span className="pc-label">What it’s for</span>
        <p className="pc-purpose">{card.purpose}</p>
      </div>
      {card.picture !== null && <PlanPicture planId={plan.id} updatedAt={plan.updatedAt} />}
      <Picks title="Your call" picks={picks.filter((c) => c.kind === 'choice')} ack={ack} />
      <Parts parts={parts} />
      <Criteria card={card} parts={parts} />
      <Picks title="Not covered by this plan" picks={picks.filter((c) => c.kind === 'gap')} ack={ack} />
    </div>
  );
}

function Picks({
  title,
  picks,
  ack,
}: {
  title: string;
  picks: PlanCaveat[];
  ack: ReturnType<typeof useAcknowledgements>;
}): JSX.Element | null {
  const group = useId();
  if (picks.length === 0) return null;
  return (
    <div className="pc-picks">
      <span className="pc-label">{title}</span>
      {picks.map((c) => (
        <fieldset key={c.id} className="pc-pick">
          <legend className="pc-question">{c.label}</legend>
          {c.detail !== null && <p className="muted small pc-why">{c.detail}</p>}
          <div className="pc-options">
            {(c.options ?? []).map((o) => (
              <label key={o.label} className={ack.written[c.id] === o.label ? 'pc-option on' : 'pc-option'}>
                <input
                  type="radio"
                  name={`${group}:${c.id}`}
                  checked={ack.written[c.id] === o.label}
                  onChange={() => ack.answer(c.id, o.label)}
                />
                <span>
                  <b>{o.label}</b>
                  {c.kind === 'choice' && o.label === c.recommended && (
                    <span className="muted small"> planner’s pick</span>
                  )}
                  {o.detail !== null && <span className="muted small pc-option-detail">{o.detail}</span>}
                </span>
              </label>
            ))}
          </div>
          {picksAgainst(c, ack.written[c.id]) && (
            <p className="small pc-again">This plan isn’t built that way, so it will be replanned with your answer.</p>
          )}
        </fieldset>
      ))}
    </div>
  );
}

const CHANGE: Record<NonNullable<PlanPart['change']>, { label: string; tone: TagTone }> = {
  new: { label: 'New', tone: 'amber' },
  reuses: { label: 'Reuses', tone: 'green' },
  changes: { label: 'Changes', tone: 'blue' },
  removes: { label: 'Removes', tone: 'grey' },
};

/** What a part does to what is already there: the tag, and what it is about. */
export function PartChange({ part }: { part: PlanPart }): JSX.Element | null {
  if (!part.change) return null;
  const { label, tone } = CHANGE[part.change];
  return (
    <>
      <Tag tone={tone}>{label}</Tag>
      {part.changeNote && <span className="muted small">{part.changeNote}</span>}
    </>
  );
}

function Parts({ parts }: { parts: PlanPart[] }): JSX.Element | null {
  if (parts.length === 0) return null;
  return (
    <div>
      <span className="pc-label">How it gets built · {plural(parts.length, 'part')}</span>
      <ul className="pc-parts">
        {parts.map((part) => (
          <li key={part.id}>
            <PartChange part={part} />
            <span className="pc-part">{part.title}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Criteria({ card, parts }: { card: Card; parts: PlanPart[] }): JSX.Element {
  const { criteria } = card;
  if (criteria.length === 0)
    return <p className="muted small">The planner found no acceptance criteria on the ticket to check this against.</p>;
  const covered = criteria.filter((c) => c.parts.length > 0).length;
  const titles = new Map(parts.map((p) => [p.slug, p.title]));
  return (
    <Collapsible
      subject="plan"
      className={covered === criteria.length ? 'pc-criteria' : 'pc-criteria pc-criteria-short'}
      logClose={false}
      title={
        covered === criteria.length
          ? `✓ All ${criteria.length} acceptance criteria covered`
          : `${covered} of ${criteria.length} acceptance criteria covered`
      }
    >
      <ol>
        {criteria.map((c, i) => (
          <li key={i}>
            {c.text}
            <span className="muted small pc-met">
              {c.parts.length === 0 ? 'Not covered' : c.parts.map((slug) => titles.get(slug) ?? slug).join(', ')}
              {c.source === 'feature' && ' · from the feature'}
            </span>
          </li>
        ))}
      </ol>
    </Collapsible>
  );
}
