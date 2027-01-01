import { useId, type JSX } from 'react';
import { Radio } from '@mantine/core';
import type { Plan, PlanCard as Card, PlanCaveat, PlanPart } from '../types.js';
import { isPick, picksAgainst, SENT_BACK } from '../planCaveats.js';
import { liveParts } from '../view/partGroups.js';
import type { useAcknowledgements } from './CaveatChecklist.js';
import { Collapsible } from './collapsible.js';
import { Kit } from './kit.js';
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
  titled = false,
}: {
  carded: CardedPlan;
  caveats: PlanCaveat[];
  ack: ReturnType<typeof useAcknowledgements>;
  /** Leads with the plan's own title, where nothing around the card has said it. */
  titled?: boolean;
}): JSX.Element {
  const { plan, parts } = carded;
  const { card } = plan;
  const picks = caveats.filter(isPick);
  const sentBack = caveats.find((c) => c.id === SENT_BACK);
  return (
    <div className="plan-card">
      <header className="pc-head">
        {titled && <h2 className="pc-title">{plan.title}</h2>}
        <p className="pc-purpose">{card.purpose}</p>
      </header>
      {card.picture !== null && <PlanPicture planId={plan.id} updatedAt={plan.updatedAt} />}
      <Picks lead="Your call: " picks={picks.filter((c) => c.kind === 'choice')} ack={ack} />
      <Parts parts={parts} />
      <Criteria card={card} parts={parts} />
      <Picks lead="Not in this plan: " picks={picks.filter((c) => c.kind === 'gap')} ack={ack} />
      {sentBack && (
        <section className="pc-section">
          <span className="pc-label">{sentBack.label}</span>
          <p className="pc-why pc-sent-back">{sentBack.detail}</p>
        </section>
      )}
    </div>
  );
}

function Picks({
  lead,
  picks,
  ack,
}: {
  lead: string;
  picks: PlanCaveat[];
  ack: ReturnType<typeof useAcknowledgements>;
}): JSX.Element | null {
  const group = useId();
  if (picks.length === 0) return null;
  return (
    <>
      {picks.map((c) => (
        <fieldset key={c.id} className="pc-section">
          <legend className="pc-heading">
            {lead}
            {c.label}
          </legend>
          {c.detail !== null && <p className="pc-why">{c.detail}</p>}
          <Kit>
            <div className="pc-options">
              {(c.options ?? []).map((o) => (
                <label key={o.label} className={ack.written[c.id] === o.label ? 'pc-option on' : 'pc-option'}>
                  <Radio
                    size="xs"
                    name={`${group}:${c.id}`}
                    checked={ack.written[c.id] === o.label}
                    onChange={() => ack.answer(c.id, o.label)}
                  />
                  <span>
                    <b>{o.label}</b>
                    <OptionDetail pick={c} option={o} />
                  </span>
                </label>
              ))}
            </div>
          </Kit>
          {picksAgainst(c, ack.written[c.id]) && (
            <p className="pc-again">This plan isn’t built that way, so it will be replanned with your answer.</p>
          )}
        </fieldset>
      ))}
    </>
  );
}

function OptionDetail({
  pick,
  option,
}: {
  pick: PlanCaveat;
  option: NonNullable<PlanCaveat['options']>[number];
}): JSX.Element | null {
  const said = [
    ...(pick.kind === 'choice' && option.label === pick.recommended ? ['Planner’s pick.'] : []),
    ...(option.detail === null ? [] : [option.detail]),
  ];
  return said.length === 0 ? null : <span className="pc-option-detail">{said.join(' ')}</span>;
}

const CHANGE: Record<NonNullable<PlanPart['change']>, { label: string; tone: TagTone }> = {
  new: { label: 'New', tone: 'amber' },
  reuses: { label: 'Reuses', tone: 'green' },
  changes: { label: 'Changes', tone: 'blue' },
  removes: { label: 'Removes', tone: 'grey' },
};

function ChangeTag({ change }: { change: NonNullable<PlanPart['change']> }): JSX.Element {
  const { label, tone } = CHANGE[change];
  return (
    <Tag quiet tone={tone}>
      {label}
    </Tag>
  );
}

/** What a part does to what is already there: the tag, and what it is about. */
export function PartChange({ part }: { part: PlanPart }): JSX.Element | null {
  if (!part.change) return null;
  return (
    <>
      <ChangeTag change={part.change} />
      {part.changeNote && <span className="muted small">{part.changeNote}</span>}
    </>
  );
}

function Parts({ parts }: { parts: PlanPart[] }): JSX.Element | null {
  if (parts.length === 0) return null;
  return (
    <section className="pc-section">
      <h3 className="pc-heading">How it gets built</h3>
      <ol className="pc-parts">
        {parts.map((part, i) => (
          <li key={part.id}>
            <span className="pc-n">{i + 1}</span>
            <span>
              {part.title}
              {part.change === 'new' && part.changeNote && <span className="pc-note">{part.changeNote}</span>}
            </span>
            {part.change && <ChangeTag change={part.change} />}
          </li>
        ))}
      </ol>
    </section>
  );
}

function Criteria({ card, parts }: { card: Card; parts: PlanPart[] }): JSX.Element {
  const { criteria } = card;
  if (criteria.length === 0)
    return (
      <p className="pc-section pc-why">The planner found no acceptance criteria on the ticket to check this against.</p>
    );
  const covered = criteria.filter((c) => c.parts.length > 0).length;
  const titles = new Map(parts.map((p) => [p.slug, p.title]));
  return (
    <Collapsible
      subject="plan"
      className={covered === criteria.length ? 'pc-section pc-criteria' : 'pc-section pc-criteria pc-criteria-short'}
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
