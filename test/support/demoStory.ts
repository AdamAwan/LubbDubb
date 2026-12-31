import { buildAskQueue } from '../../src/wire.js';
import type { InboxDrop, PageFinding } from '../../src/types.js';
import type { InboxPayload, InsightsPagePayload, LocalQueuePayload, SupervisorGoalPayload } from '../../src/wire.js';
import { demoLocalQueue, GUEST_SAVE_CAPTURES } from './demoLocal.js';
import type { AppState, StandupsPage } from '../../web/src/types.js';

// → docs/spec/development.md#the-story

const GOAL = { number: 333, title: 'Let customers save books for later' };
const ORIGIN = `issue:${GOAL.number}`;
const MIN = 60_000;
const HOUR = 60 * MIN;

type Step = (url: URL, body: unknown, now: number) => unknown;
type PullRequest = AppState['world']['pullRequests'][number];
type Escalation = AppState['escalations'][number];

const ago = (now: number, mins: number) => new Date(now - mins * MIN).toISOString();

/** Each step's changes to `/api/state`, and the ask it puts first. */
type StateStep = { change: (state: AppState, now: number) => void; first?: { id: string; why: string } };

/** Rebuilds the asks over the changed state, keeping the showcase's cut and putting the step's ask first. */
function withAsks(state: AppState, step: StateStep, now: number): AppState {
  step.change(state, now);
  const shown = new Map(state.asks.map((ask) => [ask.id, ask]));
  const first = step.first;
  if (first !== undefined) shown.set(first.id, shown.get(first.id) ?? state.asks[0]!);
  const priorities = new Map(first === undefined ? [] : [[first.id, first.why]]);
  const asks = buildAskQueue(state, null, new Date(now).toISOString(), priorities)
    .filter((ask) => shown.has(ask.id))
    .map((ask) => ({ ...ask, prNumber: shown.get(ask.id)?.prNumber ?? ask.prNumber }));
  return { ...state, asks };
}

function stateStep(step: StateStep): Step {
  return (url, body, now) => {
    if (url.pathname !== '/api/state') return body;
    return withAsks(structuredClone(body as AppState), step, now);
  };
}

function issue(state: AppState) {
  return state.world.issues.find((i) => i.number === GOAL.number)!;
}

/** #333 before anyone has planned it: no plan, no plan ask, nothing in Up next. */
function unplanned(state: AppState): void {
  state.plans = state.plans.filter((p) => p.originRef !== ORIGIN);
  state.planParts = state.planParts.filter((p) => p.planId !== 'plan-333');
  state.escalations = state.escalations.filter((e) => e.context.originRef !== ORIGIN);
  state.proposals = state.proposals.filter((p) => !p.ref.startsWith(ORIGIN));
  if (state.upcoming !== null)
    state.upcoming.items = state.upcoming.items.filter((i) => !i.origin.startsWith(`${ORIGIN}:`));
  issue(state).pickup = { eligible: true, status: 'eligible', reasons: [] };
}

/** #333 with its plan accepted and `merged` of its three parts merged, the next one out with an agent. */
function building(state: AppState, now: number, merged: number): void {
  state.escalations = state.escalations.filter((e) => e.context.originRef !== ORIGIN);
  state.proposals = state.proposals.filter((p) => !p.ref.startsWith(ORIGIN));
  if (state.upcoming !== null)
    state.upcoming.items = state.upcoming.items.filter((i) => !i.origin.startsWith(`${ORIGIN}:`));
  for (const plan of state.plans) if (plan.id === 'plan-333') plan.status = merged === 3 ? 'complete' : 'active';
  issue(state).pickup = { eligible: false, status: 'planning', reasons: ['its plan is in flight'] };
  state.planParts
    .filter((p) => p.planId === 'plan-333')
    .forEach((part) => {
      const n = part.seq - 1;
      part.branch = `issue/333/${part.slug}`;
      if (n < merged) {
        part.status = 'merged';
        part.prNumber = 440 + n;
      } else if (n === merged) {
        part.status = 'dispatched';
        part.taskId = 'task-story-333';
      }
    });
  if (merged >= 3) return;
  const part = state.planParts.find((p) => p.planId === 'plan-333' && p.seq === merged + 1)!;
  const agent = state.agents[0]!;
  const task = state.tasks.find((t) => t.agentId === agent.id)!;
  state.agents = [...state.agents, { ...agent, id: 'agent-story', taskId: 'task-story-333', note: part.title }];
  state.tasks = [
    ...state.tasks,
    {
      ...task,
      id: 'task-story-333',
      agentId: 'agent-story',
      title: `${part.title} (#333 · ${part.slug})`,
      originRef: `${ORIGIN}:part:${part.slug}`,
      branch: part.branch,
      createdAt: ago(now, 6),
    },
  ];
}

function storyPr(template: PullRequest, n: number, now: number, fields: Partial<PullRequest>): PullRequest {
  const titles = [
    'Add the saved-books list, which nothing writes to yet',
    'Save a book from the book page and from a search result',
    'Show the list from the account menu',
  ];
  const slugs = ['list', 'add', 'account'];
  return {
    ...template,
    id: `pr-${440 + n}`,
    number: 440 + n,
    title: titles[n]!,
    branch: `issue/333/${slugs[n]!}`,
    baseBranch: n === 0 ? 'main' : `issue/333/${slugs[n - 1]!}`,
    unresolvedComments: [],
    reviewThreads: [],
    ciStatus: 'passing',
    ...fields,
  };
}

const STEPS_STATE: Record<number, StateStep> = {
  /** 2 · Ranked: #333 first in Up next, with the case for it. */
  2: {
    change: (state) => {
      unplanned(state);
      if (state.upcoming === null) return;
      state.upcoming.items = [
        {
          origin: ORIGIN,
          rule: 'issue-pickup',
          title: GOAL.title,
          kind: 'code',
          branch: 'issue/333',
          status: 'dispatching',
          reason: 'Open issue #333 has no linked PR and no agent is on it.',
          profile: 'standard',
          profileSource: 'rule',
          ranked: {
            rank: 1,
            reason: 'Q4 goal: repeat visits · 3 customers asked this morning · most browsing is signed out',
          },
        },
        ...state.upcoming.items.filter((i) => i.origin !== 'issue:341'),
      ];
    },
  },
  /** 3 · Owner: Finding a book's supervisor suggests that #333 covers guests. */
  3: {
    first: { id: 'esc-story', why: 'three customers asked this morning' },
    change: (state, now) => {
      unplanned(state);
      const before = issue(state).body;
      const description = `${before} A guest can save books too, and keeps them when they sign up.`;
      const escalation: Escalation = {
        id: 'esc-story',
        type: 'answer_question',
        status: 'open',
        prompt: [
          `Change the description of #333 (${GOAL.title})?`,
          '',
          'Why: three customers lost the books they had saved when they logged out; the story only covers signed-in customers.',
          'Source: Priya (support), inbox drop this morning',
          '',
          'Proposed description:',
          '',
          description,
        ].join('\n'),
        context: {
          originRef: ORIGIN,
          supervisor: { goal: 300, kind: 'story_change' },
          options: ['Accept', 'Decline'],
          change: {
            story: GOAL.number,
            type: 'User Story',
            before,
            beforeTitle: GOAL.title,
            description,
            source: 'Priya (support), inbox drop this morning',
            reason: 'three customers lost the books they had saved when they logged out',
          },
        },
        agentId: null,
        taskId: null,
        response: null,
        createdAt: ago(now, 3),
        answeredAt: null,
      } as Escalation;
      state.escalations.push(escalation);
    },
  },
  /** 4 · Ready?: the appraisal cannot say how long a guest's list lasts, and holds #333 at intake. */
  4: {
    first: { id: `intake:${ORIGIN}`, why: 'nothing starts until it is answered' },
    change: (state, now) => {
      unplanned(state);
      const goal = issue(state);
      goal.pickup = {
        eligible: false,
        status: 'appraisal',
        reasons: ['the goal appraisal could not act on this goal'],
      };
      goal.appraisal = {
        verdict: 'unclear',
        summary:
          'Guests can now save books, but nothing says what happens to a guest’s list. It lives in a cookie ' +
          'until they sign up — for how long, and does it join their account when they do?',
        missing: [
          'How long a guest’s saved list should last before it is cleared.',
          'Whether a guest’s list moves into their account when they sign up.',
        ],
        by: 'appraiser',
        proposedProfile: null,
        awaitingProfileAnswer: false,
        placement: [],
        parentSettledAt: null,
        areaPathUnset: false,
        decidedAt: ago(now, 4),
        commentRef: 'issue:333:comment:8466',
      };
    },
  },
  /** 5 · Plan: the plan ask, first. */
  5: { first: { id: 'esc-3', why: 'nothing is scheduled until you approve it' }, change: () => {} },
  /** 6 · Build: the plan accepted, its first part out with an agent. */
  6: { change: (state, now) => building(state, now, 0) },
  /** 7 · Review: the first part's pull request, reviewed with the places to look. */
  7: {
    change: (state, now) => {
      building(state, now, 1);
      const part = state.planParts.find((p) => p.id === 'plan-333:list')!;
      part.status = 'in_review';
      const template = state.world.pullRequests.find((p) => p.number === 412)!;
      state.world.pullRequests.push(
        storyPr(template, 0, now, {
          health: { blocked: false, reasons: [] },
          attention: { status: 'you', reasons: ['a merge is waiting on your verdict'] },
          review: {
            ...template.review!,
            status: 'findings',
            addressed: false,
            mode: 'deep',
            routeReason: 'A new table that a customer’s session writes to, and a sign-up path that reads it.',
            summary: 'Gives saved books their own table, keyed to a customer or to a guest’s cookie.',
            findings: [
              'A guest’s list has no expiry, so the table grows with every visitor who never signs up.',
              'When a guest signs up, their list is copied into the account and the guest rows are kept — saving a book twice.',
            ],
            reviewedAt: ago(now, 8),
            routedAt: ago(now, 20),
          },
        }),
      );
    },
  },
  /** 8 · Local: the first part's branch run on this machine, with the integration branch merged in. */
  8: {
    change: (state, now) => {
      STEPS_STATE[7]!.change(state, now);
      state.localQueue = { running: GOAL.number, waiting: 2, paused: false };
    },
  },
  /** 9 · Release: all three parts merged. */
  9: {
    change: (state, now) => {
      building(state, now, 3);
      const template = state.world.pullRequests.find((p) => p.number === 412)!;
      for (const n of [0, 1, 2])
        state.world.pullRequests.push(
          storyPr(template, n, now, {
            merged: true,
            state: 'merged',
            closedAt: ago(now, 50 - n * 15),
            review: { ...template.review!, status: 'clear', findings: [] },
          }),
        );
    },
  },
  /** 10 · Proof: the verdict waiting on a person's sign-off. */
  10: {
    first: { id: 'hum-story', why: 'the watch has read clean for a day' },
    change: (state, now) => {
      building(state, now, 3);
      state.humanTasks.push({
        id: 'hum-story',
        title: `Sign off the verdict on #333 “${GOAL.title}”: proven, used`,
        whyYou: null,
        blocking: null,
        detail:
          'The supervisor proposes that #333 is proven; it is being used.\n\n' +
          'Tests green on the branch. Logs clean for 24 hours after release. 212 books saved by guests.',
        originRef: ORIGIN,
        partId: null,
        kind: 'outcome',
        agentId: null,
        taskId: null,
        status: 'open',
        resolution: null,
        createdAt: ago(now, 5),
        updatedAt: ago(now, 5),
        resolvedAt: null,
        dismissedAt: null,
      });
    },
  },
};

const PRIYA = 'a1f3';

/** 1 · Inbox: Priya's note sorted onto #333. */
function inbox(url: URL, body: unknown): unknown {
  if (url.pathname !== '/api/inbox') return body;
  const page = body as InboxPayload;
  const drops = page.drops.map((drop): InboxDrop => {
    if (!drop.id.endsWith(PRIYA)) return drop;
    return {
      ...drop,
      status: 'sorted',
      items: [
        {
          id: 'i1',
          kind: 'work',
          title: 'Let a guest save books without an account',
          quote: 'Three customers this morning asked why the Save button vanished after they logged out.',
          home: GOAL.number,
          why: `${GOAL.title} covers signed-in customers only; these three were guests.`,
          state: 'open',
          outcome: null,
          laterId: null,
        },
      ],
    };
  });
  return { ...page, drops };
}

/** 8 · Local: #333's first part running on this machine, its screenshots saved as it goes. */
function local(url: URL, body: unknown, now: number): unknown {
  if (url.pathname !== '/api/local-queue') return body;
  const at = (mins: number) => ago(now, mins);
  const page: LocalQueuePayload = demoLocalQueue(now, {
    id: 'lq-333',
    goal: GOAL.number,
    title: GOAL.title,
    kind: 'test',
    items: ['guest-save-local'],
    ref: 'issue/333/list',
    askedBy: 'supervisor',
    why: 'Try a guest saving a book, then signing up, before the first part merges',
    position: 0,
    orderReason: 'Its pull request is waiting on a review',
    status: 'running',
    commit: 'e3b0c44298',
    head: '9f86d08188',
    integration: '2c26b46b68',
    kills: 0,
    steps: [
      { name: 'Check out', at: at(6), detail: null },
      { name: 'App answering', at: at(5), detail: null },
      { name: 'Signed in', at: at(4), detail: null },
      { name: 'Driving the plan', at: at(3), detail: null },
      { name: 'Report', at: at(0), detail: 'guest-save-local passed: the book is on the new account’s list, once' },
    ],
    requestedAt: at(20),
    startedAt: at(6),
    dispatchedAt: at(6),
    endedAt: null,
    endReason: null,
    limit: null,
    runId: 'run-333',
    show: null,
    captures: [...GUEST_SAVE_CAPTURES],
    answering: true,
    freeAtStart: true,
    costUsd: 0.48,
    turns: 11,
  });
  return page;
}

/** 10 · Proof: #333's proof plan and what was read against it. */
function proof(url: URL, body: unknown, now: number): unknown {
  if (url.pathname !== `/api/supervisor/goal/${GOAL.number}`) return body;
  const page = body as SupervisorGoalPayload;
  const at = (mins: number) => ago(now, mins);
  return {
    ...page,
    proofPlan: {
      goal: GOAL.number,
      version: 1,
      status: 'accepted',
      cannotCheck: null,
      note: null,
      doneWhen: 'A guest saves a book, signs up and finds it; and guests are seen saving books in production.',
      createdAt: at(30 * 60),
      items: [
        {
          id: 'guest-save-local',
          kind: 'local',
          what: 'On this machine, a guest saves a book, signs up, and finds it',
          how: 'skill: test-local',
          passWhen: 'The book is on the new account’s list, once',
        },
        {
          id: 'guest-save',
          kind: 'test',
          what: 'A guest saves a book, signs up, and finds it on their list',
          how: 'skill: release-smoke',
          passWhen: 'The book is on the new account’s list, once',
        },
        {
          id: 'guest-saves-logged',
          kind: 'watch',
          what: 'Guests save books, and the save path logs no errors',
          how: 'script: scripts/read-logs.sh saved-books',
          passWhen: 'No error lines for 24 hours',
          seenWhen: 'A guest save is in the log after the release',
          environment: 'production',
        },
      ],
    },
    evidence: [
      {
        id: 90,
        goal: GOAL.number,
        item: 'guest-save-local',
        environment: 'local',
        verdict: 'pass',
        seen: 1,
        summary: 'Run before merge, with v2 merged in: saved as a guest, signed up, found once',
        detail: '$ test-local --item guest-save-local\n3 screenshots · passed in 5m 40s',
        capture: null,
        byAgent: 'agent_7f3e',
        createdAt: at(30 * 60 - 20),
        captureUrl: null,
        captureKind: null,
      },
      {
        id: 91,
        goal: GOAL.number,
        item: 'guest-save',
        environment: 'production',
        verdict: 'pass',
        seen: 1,
        summary: 'Saved as a guest, signed up, found once on the list',
        detail: '$ release-smoke --env production --check guest-save\n4/4 checks passed in 6.1s',
        capture: null,
        byAgent: 'agent_7f3e',
        createdAt: at(26 * 60),
        captureUrl: null,
        captureKind: null,
      },
      {
        id: 92,
        goal: GOAL.number,
        item: 'guest-saves-logged',
        environment: 'production',
        verdict: 'pass',
        seen: 212,
        summary: '212 books saved by guests; no errors in 24 hours',
        detail: '$ scripts/read-logs.sh saved-books --since release\n212 saves · 0 errors',
        capture: null,
        byAgent: 'agent_7f3e',
        createdAt: at(10),
        captureUrl: null,
        captureKind: null,
      },
    ],
  };
}

const STANDUP = `**Inkwell Books — standup**

**Shipped since yesterday**
- #${GOAL.number} guests can save books for later: all three parts merged and released. The watch read clean for a day; 212 books saved by guests.

**In flight**
- #390 checkout on the new provider: parts 2–4 are open as a stack (#413, #414, #431).

**Needs a person**
- Nothing on #${GOAL.number}: its verdict is signed off.`;

/** 11 · Standup: today's update leads with #333. */
function standup(url: URL, body: unknown): unknown {
  if (url.pathname !== '/api/standups') return body;
  const page = body as StandupsPage;
  return { ...page, standups: page.standups.map((s, i) => (i === 0 ? { ...s, text: STANDUP } : s)) };
}

const GAP: PageFinding = {
  subject: 'gap:requirement',
  goal: null,
  lines: [
    {
      check: 'gap_repeats',
      filedBy: 'lubbdubb',
      filer: null,
      sentence: 'You had to step in 2 times this week for want of the same thing: the support FAQ.',
      detail: 'How long a guest’s saved list lasts · Whether a guest’s list moves into a new account',
      goals: [GOAL.number],
    },
  ],
  cost: { agentMs: 2 * HOUR, costUsd: null, kind: 'parked', note: '2 questions' },
  actions: [
    { id: 'setup:mcp', kind: 'setup', label: 'Connect the support FAQ', goal: null, configTab: 'mcp', ticket: null },
  ],
  acted: null,
  question: 'time',
};

/** 12 · Insights: the questions #333 asked, traced to a source nobody had connected. */
function insights(url: URL, body: unknown): unknown {
  if (url.pathname !== '/api/insights') return body;
  const { page } = body as InsightsPagePayload;
  return { page: { ...page, findings: [GAP, ...page.findings] } };
}

const chain =
  (...steps: Step[]): Step =>
  (url, body, now) =>
    steps.reduce((b, step) => step(url, b, now), body);

const STEPS: Record<number, Step> = {
  1: inbox,
  ...Object.fromEntries(Object.entries(STEPS_STATE).map(([n, s]) => [n, stateStep(s)])),
  8: chain(stateStep(STEPS_STATE[8]!), local),
  10: chain(stateStep(STEPS_STATE[10]!), proof),
  11: chain(stateStep({ change: (state, now) => building(state, now, 3) }), standup),
  12: chain(stateStep({ change: (state, now) => building(state, now, 3) }), insights),
};

/** The demo world with #333 at story step `step` (1–12), for the demo video's tour. */
export function demoStory(step: number, url: URL, body: unknown, now: number): unknown {
  const at = STEPS[step];
  return at === undefined ? body : at(url, body, now);
}
