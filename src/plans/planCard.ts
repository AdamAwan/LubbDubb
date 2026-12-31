import { z } from 'zod';
import type { PlanDocument } from './planDocument.js';
import type { PartChange, PlanCard, PlanCaveat, PlanPart, PlanPicture } from '../types.js';

// → docs/spec/planning.md#what-the-operator-is-shown

export const PART_CHANGES = ['new', 'reuses', 'changes', 'removes'] as const satisfies readonly PartChange[];

const MAX_CHOICES = 3;

const MAX_CRITERIA = 20;

const MAX_PICTURE_CHARS = 60_000;

export const ADD_TO_PLAN = 'Add it to the plan';
export const LEAVE_OUT = 'Leave it out';

const Sentence = z.string().trim().min(1);

const OptionSchema = z.object({ label: Sentence, detail: Sentence.nullable().default(null) });

const ChoiceSchema = z
  .object({
    slug: z.string().regex(/^[a-z0-9][a-z0-9-]*$/, 'must be lowercase kebab-case'),
    question: Sentence,
    why: Sentence,
    options: z.array(OptionSchema).min(2, 'a choice needs at least two options').max(4),
    recommended: Sentence,
  })
  .superRefine((choice, ctx) => {
    const labels = choice.options.map((o) => o.label);
    if (new Set(labels).size !== labels.length)
      ctx.addIssue({ code: 'custom', message: `choice "${choice.slug}" offers the same option twice` });
    if (!labels.includes(choice.recommended))
      ctx.addIssue({
        code: 'custom',
        message: `choice "${choice.slug}" recommends "${choice.recommended}", which is not one of its options`,
      });
  });

const CriterionSchema = z.object({
  text: Sentence,
  source: z.enum(['ticket', 'feature']).default('ticket'),
  parts: z.array(z.string().min(1)).default([]),
});

const PictureSchema = z.object({
  kind: z.enum(['html', 'text']),
  before: z.string().min(1).max(MAX_PICTURE_CHARS).nullable().default(null),
  after: z.string().min(1).max(MAX_PICTURE_CHARS),
});

export const CARD_FIELDS = {
  purpose: Sentence.optional(),
  choices: z
    .array(ChoiceSchema)
    .max(MAX_CHOICES, `at most ${MAX_CHOICES} choices — keep the ones that would mean starting again`)
    .optional(),
  criteria: z.array(CriterionSchema).max(MAX_CRITERIA).optional(),
  picture: PictureSchema.nullable().optional(),
};

interface DeclaredCard {
  purpose?: string;
  choices?: PlanCard['choices'];
  criteria?: PlanCard['criteria'];
  picture?: PlanPicture | null;
}

export function refineCard(doc: DeclaredCard, parts: ReadonlySet<string>, refuse: (message: string) => void): void {
  const { choices = [], criteria = [] } = doc;
  if (doc.purpose === undefined && (choices.length > 0 || criteria.length > 0 || doc.picture))
    refuse('"choices", "criteria" and "picture" are drawn under "purpose" — send it too');
  const seen = new Set<string>();
  for (const choice of choices) {
    if (seen.has(choice.slug)) refuse(`duplicate choice "${choice.slug}"`);
    seen.add(choice.slug);
  }
  for (const criterion of criteria)
    for (const slug of criterion.parts)
      if (!parts.has(slug)) refuse(`criterion "${criterion.text}" names unknown part "${slug}"`);
}

/**
 * The card a plan has once a document is applied to it. A planner writes the whole of it (`whole`), so what
 * it leaves out is not there; anybody amending a plan leaves out what they are not changing.
 */
export function cardAfter(doc: PlanDocument, stored: PlanCard | null, whole: boolean): PlanCard | null {
  const purpose = doc.purpose ?? stored?.purpose;
  if (purpose === undefined) return null;
  const kept = (whole && doc.purpose !== undefined ? null : stored) ?? NO_CARD;
  const card: PlanCard = {
    purpose,
    choices: doc.choices ?? kept.choices,
    criteria: doc.criteria ?? kept.criteria,
    picture: doc.picture === undefined ? kept.picture : (doc.picture?.kind ?? null),
  };
  return cardForParts(card, new Set(doc.parts.map((p) => p.slug)));
}

const NO_CARD: Omit<PlanCard, 'purpose'> = { choices: [], criteria: [], picture: null };

/** What an amendment does to a card the operator has already answered, which applying it asks nothing about. */
export function cardChanges(before: PlanCard | null, after: PlanCard | null): string[] {
  if (after === null) return [];
  const asked = new Map((before?.choices ?? []).map((c) => [c.slug, c.recommended]));
  const uncovered = new Set((before?.criteria ?? []).filter((c) => c.parts.length === 0).map((c) => c.text));
  return [
    ...(before !== null && before.purpose !== after.purpose
      ? [`This changes what the goal is for, to: ${after.purpose}`]
      : []),
    ...after.choices
      .filter((c) => asked.get(c.slug) !== c.recommended)
      .map((c) => `This builds on a different answer than the plan you approved. ${c.question} ${c.recommended}.`),
    ...after.criteria
      .filter((c) => c.parts.length === 0 && !uncovered.has(c.text))
      .map((c) => `No part covers this any more: "${c.text}"`),
  ];
}

const StoredCard = z.object({
  purpose: Sentence,
  choices: z.array(ChoiceSchema),
  criteria: z.array(CriterionSchema),
  picture: z.enum(['html', 'text']).nullable().default(null),
});

export function storedCard(raw: string | null | undefined): PlanCard | null {
  return readStored(raw, StoredCard);
}

export function storedPicture(raw: string | null): PlanPicture | null {
  return readStored(raw, PictureSchema);
}

function readStored<T>(raw: string | null | undefined, schema: z.ZodType<T>): T | null {
  if (raw === null || raw === undefined) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** A criterion whose every part is gone from the plan is a gap, whatever it said when it was written. */
function cardForParts(card: PlanCard, live: ReadonlySet<string>): PlanCard {
  return {
    ...card,
    criteria: card.criteria.map((c) => ({ ...c, parts: c.parts.filter((slug) => live.has(slug)) })),
  };
}

export function cardCaveats(card: PlanCard): PlanCaveat[] {
  const choices = card.choices.map((c): PlanCaveat => ({
    id: `choice:${c.slug}`,
    label: c.question,
    detail: c.why,
    kind: 'choice',
    options: c.options,
    recommended: c.recommended,
  }));
  const gaps = card.criteria.flatMap((c, i): PlanCaveat[] =>
    c.parts.length > 0
      ? []
      : [
          {
            id: `gap:${i}`,
            label: c.text,
            detail: `The ${c.source} asks for this and no part of the plan covers it.`,
            kind: 'gap',
            options: [
              { label: ADD_TO_PLAN, detail: null },
              { label: LEAVE_OUT, detail: null },
            ],
            recommended: LEAVE_OUT,
          },
        ],
  );
  return [...choices, ...gaps];
}

/** The card in lines, for an agent that has to judge the plan or write it again. */
export function cardLines(card: PlanCard | null | undefined): string[] {
  if (!card) return [];
  const choices = card.choices.map(
    (c) =>
      `  - ${c.question} Built on: ${c.recommended}. Offered: ${c.options.map((o) => o.label).join(' | ')}. ${c.why}`,
  );
  const criteria = card.criteria.map(
    (c) => `  - (${c.source}) ${c.text} — ${c.parts.length > 0 ? `met by ${c.parts.join(', ')}` : 'no part covers it'}`,
  );
  return [
    `Purpose: ${card.purpose}`,
    `Choices put to the operator:${choices.length > 0 ? '' : ' none'}`,
    ...choices,
    `Criteria:${criteria.length > 0 ? '' : ' none found'}`,
    ...criteria,
  ];
}

export function partTag(part: Pick<PlanPart, 'change' | 'changeNote'>): string {
  if (!part.change) return '';
  return ` [${part.change}${part.changeNote ? `: ${part.changeNote}` : ''}]`;
}

/** What a supervisor checks a plan's card for. → docs/spec/planning.md#the-supervisors-check-the-card */
export const CARD_CHECK =
  'Check what the operator will be shown, because they decide from it and may read nothing else. Say so in your ' +
  'concerns where: a decision that would be expensive to reverse was made without being one of the choices; the ' +
  'purpose is not what the feature means by it, or the plan works against it; a part is marked new where ' +
  'something existing could be reused, or follows an existing way of doing it that the feature is moving away from; or a criterion is said to be met by a part that does not meet it. Leave ' +
  'out anything a reviewer could change in the pull request.';

const words = (text: string): string =>
  text
    .replace(/<\/?[a-z][^<>]*>/gi, ' ')
    .replace(/&#?\w+;/g, ' ')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** The criteria said to be the ticket's whose words are not on it. */
export function misquotedCriteria(criteria: PlanCard['criteria'], ticket: string): string[] {
  const body = ` ${words(ticket)} `;
  return criteria.filter((c) => c.source === 'ticket' && !body.includes(` ${words(c.text)} `)).map((c) => c.text);
}

export function planCardNote(): string {
  return [
    '',
    '',
    '## What the operator is shown',
    '',
    'The operator decides from a short card, not from the write-up. These fields are that card. Write them for ' +
      'somebody who knows the product and has not read the code: plain words, no file names.',
    '',
    '- **`purpose`** (required): one sentence on what this goal is for, as the feature means it. "One set of ' +
      'filters that works the same on every page", not "add a filter to the returns page". If the goal sits under ' +
      'a feature, read the feature first: a plan that does what the ticket says and works against the feature is ' +
      'the mistake this card is here to catch.',
    '- **`choices`**: the decisions you made that would mean starting again if they turned out wrong when the ' +
      'pull request is open: building something new where something existing could be reused, where data lives, ' +
      'which behaviour users get, replacing against adding. Give each a `question`, `why` it is expensive to ' +
      'change later, two to four `options`, and the one you `recommended`. Three at most. A naming, layout or ' +
      'shared-class question is settled at review: leave it out. No choices is a normal answer. Whatever is left ' +
      'over goes in `openQuestions`.',
    '- **`criteria`**: every acceptance criterion on the ticket, word for word, with the `parts` that meet it. ' +
      'The words are checked against the ticket. A criterion no part meets keeps an empty `parts`: say so rather ' +
      'than stretching a part to cover it. Add one from the feature with `"source": "feature"`. Leave the field ' +
      'out when the ticket lists none; do not write your own.',
    '- **`picture`**: when something a person looks at changes, a rough sketch of it `before` and `after`. ' +
      '`"kind": "html"` is a small self-contained page: inline styles, no scripts, no links to anything. Put ' +
      '`data-criterion="1"` on the element that meets the first criterion, and so on, wrapping a bare input or image. `"kind": "text"` suits ' +
      'command output or a file. Use the screen as it is today for `before`. Leave it out when nothing visible changes.',
    '- On **every part**, `change`: `new`, `reuses`, `changes` or `removes`, and `changeNote`: what it reuses, ' +
      'changes or removes, in a few words. For `new`, say what existing thing you looked at and why it will not do. ' +
      'Reuse is the default; if the feature is moving away from the way you are reusing, it is the wrong one.',
    '',
    '  "purpose": "...",',
    '  "choices": [{"slug": "filter-home", "question": "Where do the filters live?", "why": "...",',
    '               "options": [{"label": "In the shared filter bar", "detail": "..."}, {"label": "On this page", "detail": "..."}],',
    '               "recommended": "In the shared filter bar"}],',
    '  "criteria": [{"text": "<the ticket’s words>", "source": "ticket", "parts": ["wire-up"]}],',
    '  "picture": {"kind": "html", "before": "<div>...</div>", "after": "<div data-criterion=\\"1\\">...</div>"}',
    '',
    'What is written here is checked by the supervisors before or beside the operator: a decision that would be ' +
      'expensive to reverse and is not among your `choices`, a part marked `new` that could reuse something, or one that reuses what the feature is leaving behind, ' +
      'comes back as a concern.',
    '',
    'If this is a replan, the choices the operator has already made are in the note you were sent back with. ' +
      'They are settled: build the plan on them and do not ask them again.',
  ].join('\n');
}
