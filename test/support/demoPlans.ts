import type { AppState } from '../../web/src/types.js';
import { planCaveats } from '../../src/plans/planCaveats.js';
import type { Plan, PlanCard, PlanPart, PlanPicture } from '../../src/types.js';
import type { DemoRoutes } from './demoRoutes.js';

// → docs/spec/development.md#the-demo-cockpit

const SAVED_CARD: PlanCard = {
  purpose: 'A customer who isn’t ready to buy can keep a book somewhere that isn’t the basket, and find it again.',
  choices: [
    {
      slug: 'signed-out',
      question: 'What happens when somebody who isn’t signed in saves a book?',
      why: 'It decides where the list lives. Keeping it in the browser later means a second store and a way to merge the two.',
      options: [
        { label: 'Ask them to sign in', detail: 'One list per customer, on every device. Some won’t bother.' },
        { label: 'Keep it in the browser', detail: 'No sign-in, but the list is lost on another device.' },
      ],
      recommended: 'Ask them to sign in',
    },
  ],
  criteria: [
    { text: 'Give them a list of their own', source: 'ticket', parts: ['list'] },
    { text: 'add from the book page and from search results', source: 'ticket', parts: ['add'] },
    { text: 'see it from the account menu', source: 'ticket', parts: ['account'] },
    { text: 'a way to keep a book they are not ready to buy', source: 'feature', parts: ['list', 'add'] },
    { text: 'results a customer can narrow without losing their place', source: 'feature', parts: [] },
  ],
  picture: 'html',
};

const SENT_BACK = [
  {
    feature: 300,
    note:
      'The first plan added books to the basket as “not buying yet”, the way gift wrap does. This feature is moving ' +
      'things people aren’t buying out of the basket, so give the list a place of its own.',
    at: '2026-07-25T00:00:00.000Z',
  },
];

const BOOK =
  '<div style="display:flex;gap:14px"><div style="width:84px;height:124px;background:#cbd5e1;flex:none"></div>' +
  '<div><b style="font-size:17px">The Lighthouse Keeper</b><p style="margin:4px 0">Paperback · £8.99</p>';
const BASKET = '<button style="padding:8px 14px">Add to basket</button>';

const SAVED_PICTURE: PlanPicture = {
  kind: 'html',
  before: `<p style="text-align:right">Account ▾</p>${BOOK}${BASKET}</div></div>`,
  after:
    `<p style="text-align:right"><span data-criterion="3" style="padding:2px 6px">Account ▾ · Saved (2)</span></p>` +
    `${BOOK}${BASKET} <span data-criterion="2"><button style="padding:8px 14px">♡ Save for later</button></span></div></div>`,
};

interface SmallDemo {
  goal: number;
  slug: string;
  title: string;
  scope: string;
  change: NonNullable<PlanPart['change']>;
  changeNote: string;
  purpose: string;
  criterion: string;
}

const SMALL: SmallDemo[] = [
  {
    goal: 341,
    slug: 'edition-cover',
    title: 'Show the cover of the edition being viewed',
    scope: 'The cover lookup on the book page.',
    change: 'reuses',
    changeNote: 'the edition lookup search already uses',
    purpose: 'A customer sees the cover of the book they would be sent.',
    criterion: 'The cover is the one for the edition on the page',
  },
  {
    goal: 332,
    slug: 'format-filter',
    title: 'Add format and price to the search filters',
    scope: 'The filter bar on the search results.',
    change: 'reuses',
    changeNote: 'the filter bar the shelves already use',
    purpose: 'A customer narrows a search the same way they narrow a shelf.',
    criterion: 'Filter by format and price',
  },
];

function reparted(state: AppState): AppState['planParts'] {
  const tags: Record<string, Pick<PlanPart, 'change' | 'changeNote'>> = {
    'plan-333:list': { change: 'new', changeNote: 'the basket was looked at, but it expires overnight' },
    'plan-333:add': { change: 'changes', changeNote: 'the book page and the search result' },
    'plan-333:account': { change: 'reuses', changeNote: 'the order history page’s layout' },
  };
  return state.planParts.map((part) => ({ ...part, ...tags[part.id] }));
}

/** The plans waiting on the operator, with the cards a planner writes now, and two with nothing in them to decide. */
export function demoPlans(state: AppState): AppState {
  const ask = state.asks.find((a) => a.id === 'esc-3');
  const escalation = state.escalations.find((e) => e.id === 'esc-3');
  const proposal = state.proposals.find((p) => p.escalationId === 'esc-3');
  const plan = state.plans.find((p) => p.id === 'plan-333');
  const template = state.planParts.find((p) => p.id === 'plan-333:list');
  if (!ask || !escalation || !proposal || !plan || !template) return state;

  const caveatsOf = (carded: Plan) =>
    planCaveats(
      carded,
      state.world.issues.find((i) => `issue:${i.number}` === carded.originRef)!,
      [],
      [],
    );
  const saved = { ...plan, card: SAVED_CARD, featureSentBack: SENT_BACK };
  const next: AppState = {
    ...state,
    planParts: reparted(state),
    plans: state.plans.map((p) => (p.id === plan.id ? saved : p)),
    proposals: state.proposals.map((p) =>
      p.id === proposal.id ? { ...p, action: { ...p.action, caveats: caveatsOf(saved) } as typeof p.action } : p,
    ),
  };
  for (const small of SMALL) {
    const originRef = `issue:${small.goal}`;
    const id = `plan-${small.goal}`;
    const title = state.world.issues.find((i) => i.number === small.goal)?.title ?? small.title;
    const drawn = {
      ...saved,
      id,
      originRef,
      title,
      diagnosis: null,
      approach: `- ${small.title}.`,
      reason: 'One change, one pull request.',
      risks: null,
      outOfScope: null,
      alternatives: null,
      openQuestions: null,
      evidence: [],
      document: null,
      watchHint: null,
      statusCommentRef: null,
      featureSentBack: [],
      card: {
        purpose: small.purpose,
        choices: [],
        criteria: [{ text: small.criterion, source: 'ticket' as const, parts: [small.slug] }],
        picture: null,
      },
    };
    const escalationId = `esc-plan-${small.goal}`;
    next.plans = [...next.plans, drawn];
    next.planParts = [
      ...next.planParts,
      {
        ...template,
        id: `${id}:${small.slug}`,
        planId: id,
        slug: small.slug,
        title: small.title,
        scope: small.scope,
        size: 's',
        change: small.change,
        changeNote: small.changeNote,
        touches: [],
        rationale: null,
        acceptance: null,
        acceptanceCriteria: [],
      },
    ];
    next.proposals = [
      ...next.proposals,
      {
        ...proposal,
        id: `prop-plan-${small.goal}`,
        ref: `${originRef}:plan`,
        escalationId,
        action: { ...proposal.action, planId: id, originRef, caveats: [] } as typeof proposal.action,
      },
    ];
    next.escalations = [
      ...next.escalations,
      {
        ...escalation,
        id: escalationId,
        prompt: `There is a plan for issue #${small.goal} ("${title}") and nothing is scheduled until you approve it.`,
        context: { originRef, planId: id },
      },
    ];
    next.asks = [
      ...next.asks,
      {
        ...ask,
        id: escalationId,
        subject: { type: 'escalation', escalationId, proposalId: `prop-plan-${small.goal}` },
        title: `Plan ready for #${small.goal} · ${title}`,
        summary: 'Plan ready',
        goalRef: originRef,
        originRef,
        frame: {
          ...ask.frame,
          why: 'It is one small part; nothing is scheduled until you approve or change it',
          waiting: `#${small.goal} can’t start building until the plan is approved`,
        },
      },
    ];
  }
  return next;
}

export const demoPlansRoutes: DemoRoutes = { '/api/plans/plan-333/picture': () => SAVED_PICTURE };
