import type {
  AutonomyPass,
  AutonomyReading,
  Earned,
  GoalKind,
  KindAutonomy,
  SignOff,
  SignOffSwitch,
  SwitchBy,
  SwitchChange,
} from '../../src/types.js';
import type { AutonomyPayload } from '../../src/wire.js';
import type { DemoRoutes } from './demoRoutes.js';

// → docs/spec/development.md#the-hosted-demo

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const iso = (ms: number): string => new Date(ms).toISOString();

const SIGN_OFFS: readonly SignOff[] = ['proof_plan', 'merge', 'verdict'];

/** The switch change log: tech debt's proof plan let go by the operator, bug fixes' verdict let go and taken back. */
function changes(now: number): SwitchChange[] {
  const change = (
    id: number,
    kind: GoalKind,
    signOff: SignOff,
    state: SwitchChange['state'],
    by: SwitchBy,
    reason: string | null,
    daysAgo: number,
  ): SwitchChange => ({ id, kind, signOff, state, by, reason, at: iso(now - daysAgo * DAY) });
  return [
    change(1, 'tech_debt', 'proof_plan', 'let_go', 'operator', null, 12),
    change(2, 'bug', 'verdict', 'let_go', 'operator', null, 9),
    change(3, 'bug', 'verdict', 'ask', 'harness', '#410 was sent back after it merged.', 4),
  ];
}

/** Each switch as the newest change of its kind and sign-off leaves it; one never turned asks. */
function switchesOf(kind: GoalKind, log: readonly SwitchChange[]): SignOffSwitch[] {
  return SIGN_OFFS.map((signOff) => {
    const last = log.filter((c) => c.kind === kind && c.signOff === signOff).at(-1);
    if (last === undefined) return { signOff, state: 'ask', since: null, by: null, reason: null };
    return { signOff, state: last.state, since: last.at, by: last.by, reason: last.reason };
  });
}

function earned(signOff: SignOff, counted: number, asSuggested: number, short: string | null): Earned {
  return { signOff, earned: short === null, counted, asSuggested, short };
}

function kinds(log: readonly SwitchChange[]): KindAutonomy[] {
  return [
    {
      kind: 'feature',
      switches: switchesOf('feature', log),
      earned: [
        earned('proof_plan', 7, 5, 'Taken as written 5 times in 7; it takes 10 at 90%.'),
        earned('merge', 9, 6, '3 of 9 were sent back.'),
        earned('verdict', 6, 6, 'Signed off 6 times; it takes 10.'),
      ],
    },
    {
      kind: 'bug',
      switches: switchesOf('bug', log),
      earned: [
        earned('proof_plan', 19, 18, null),
        earned('merge', 14, 13, 'Needs a release-gate script.'),
        earned('verdict', 12, 10, 'One was regressed in the fortnight.'),
      ],
    },
    {
      kind: 'tech_debt',
      switches: switchesOf('tech_debt', log),
      earned: [
        earned('proof_plan', 16, 16, null),
        earned('merge', 11, 11, 'Needs a release-gate script.'),
        earned('verdict', 4, 4, 'Signed off 4 times; it takes 10.'),
      ],
    },
  ];
}

function passes(now: number): AutonomyPass[] {
  const pass = (id: number, goal: number, hoursAgo: number): AutonomyPass => ({
    id,
    kind: 'tech_debt',
    signOff: 'proof_plan',
    goal,
    ref: `proof_plan:${goal}:1`,
    note: 'proof plan let go for tech debt by you',
    at: iso(now - hoursAgo * HOUR),
    sentBackAt: null,
  });
  return [pass(3, 421, 5), pass(2, 417, 20), pass(1, 414, 30)];
}

/** Tech debt has let its proof plans go; bug fixes have earned theirs but hold no release gate; features ask for everything. */
export function demoAutonomy(now: number): AutonomyReading {
  return {
    releaseGate: false,
    lastSpotCheckAt: iso(now - 2 * DAY),
    kinds: kinds(changes(now)),
    sinceSpotCheck: passes(now),
  };
}

export const demoAutonomyRoutes: DemoRoutes = {
  '/api/autonomy': (_url, now): AutonomyPayload => demoAutonomy(now),
};
