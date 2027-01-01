import type { CockpitView } from './viewModel.js';
import type { Agent, OpenPullRequest } from '../types.js';
import { goalOfOrigin } from './goalRefs.js';
import { prGates } from './prGates.js';
import { robotJob, type RobotJob } from './robots.js';

// → docs/spec/needs-you.md#trouble-on-the-line

/** An agent that died at its work, which nobody has taken up since. */
export interface Ghost {
  agent: string;
  job: RobotJob;
  /** What its work was on, in the words of the train it died on. */
  label: string;
  diedAt: string;
}

/** An agent and the origin it was out for, read through `standsFor`. */
export interface Run {
  agent: Agent;
  origin: string;
}

/** Where a train is, for telling whether an agent's work still stands undone there. */
export interface Scene {
  label: string;
  at: number;
  prs: readonly OpenPullRequest[];
  /** The origins an agent is being readied for right now. */
  readying: ReadonlySet<string>;
}

const INTAKE = 0;
const PLAN = 1;
const BUILD = 2;
const VALIDATE = 4;

/** The stations at which each job's work is still undone. A builder's goal with no plan falls back to Plan when it dies. */
const UNDONE_AT: Readonly<Record<RobotJob, readonly number[]>> = {
  investigate: [INTAKE, VALIDATE],
  plan: [PLAN],
  build: [PLAN, BUILD],
  test: [VALIDATE],
  fix: [VALIDATE],
  review: [],
};

const GATE_OF: Readonly<Record<string, number>> = { ci: 0, review: 1, comments: 2, comment: 2 };

const DIED: ReadonlySet<Agent['status']> = new Set(['failed', 'crashed']);

/** Whether what the agent was sent to do is still to be done. */
function stillUndone({ origin }: Run, job: RobotJob, { at, prs }: Scene): boolean {
  const [, number, concern = ''] = /^pr:(\d+):([^:]+)/.exec(origin) ?? [];
  if (number === undefined) return UNDONE_AT[job].includes(at);
  const pr = prs.find((p) => p.number === Number(number));
  if (pr === undefined) return false;
  if (concern === 'mergeable') return pr.mergeable === false;
  const gate = GATE_OF[concern];
  return gate !== undefined && prGates(pr).gates[gate]?.tone !== 'pass';
}

/** The ghost on a train: its newest agent, where that one died and its work is still undone. */
export function ghostOn(runs: readonly Run[], scene: Scene): Ghost | null {
  const last = runs.reduce<Run | null>(
    (newest, run) => (newest === null || run.agent.startedAt > newest.agent.startedAt ? run : newest),
    null,
  );
  if (last === null || last.agent.endedAt === null || !DIED.has(last.agent.status)) return null;
  const job = robotJob(last.origin);
  if (job === null || scene.readying.has(last.origin) || !stillUndone(last, job, scene)) return null;
  return { agent: last.agent.id, job, label: scene.label, diedAt: last.agent.endedAt };
}

/** Every agent the snapshot carries, live or ended, by the goal it was out on. */
export function runsByGoal(view: CockpitView, originOf: (agent: Agent) => string | null): ReadonlyMap<string, Run[]> {
  const out = new Map<string, Run[]>();
  for (const agent of view.state.agents) {
    const origin = originOf(agent);
    const goal = goalOfOrigin(view.state, origin);
    if (origin === null || goal === null) continue;
    out.set(goal, [...(out.get(goal) ?? []), { agent, origin }]);
  }
  return out;
}

export type TrainCi = 'failing' | 'passing' | null;

/** The CI of a train's pull requests together: failing where any is, passing where all are, else unsaid. */
export function ciOf(prs: readonly OpenPullRequest[]): TrainCi {
  const tones = prs.map((pr) => prGates(pr).gates[0].tone);
  if (tones.some((tone) => tone === 'fail' || tone === 'yours')) return 'failing';
  return tones.length > 0 && tones.every((tone) => tone === 'pass') ? 'passing' : null;
}

/** The CI of several trains drawn as one: of those with an agent out, or of all where none has. */
export function ciTogether(trains: readonly { ci: TrainCi; working: readonly string[] }[]): TrainCi {
  const busy = trains.filter((t) => t.working.length > 0);
  const said = (busy.length > 0 ? busy : trains).map((t) => t.ci).filter((ci) => ci !== null);
  if (said.includes('failing')) return 'failing';
  return said.length > 0 ? 'passing' : null;
}

/** Whether it rains on a train: CI fails, a robot is out in it, and no ask is waiting, whose wait is drawn instead. */
export const rainsOn = (train: { ci: TrainCi; working: readonly string[]; asks: readonly unknown[] }): boolean =>
  train.ci === 'failing' && train.working.length > 0 && train.asks.length === 0;

/** What a train's weather has been: whether its CI failed and has not passed since, and whether it just has. */
export interface Weather {
  ci: TrainCi;
  wet: boolean;
  sun: boolean;
}

export const weatherOf = (ci: TrainCi): Weather => ({ ci, wet: ci === 'failing', sun: false });

/** A new reading of the train's CI. A run in progress says nothing, so the sun still comes out after it. */
export function weatherNext(before: Weather, ci: TrainCi): Weather {
  if (ci === before.ci) return before;
  if (ci === null) return { ...before, ci, sun: false };
  return ci === 'failing' ? { ci, wet: true, sun: false } : { ci, wet: false, sun: before.wet };
}
