import type { ErrorRecorder } from '../errorLog.js';
import type { FleetStall, SupervisorEvent, SupervisorTimer } from '../types.js';
import type { SupervisorDeps } from './deps.js';
import { isEnvironment } from './environment.js';
import { isModuleKey, moduleIdOf } from './module/moduleKey.js';
import { eventLines, timerLines } from './wakeMessage.js';

// → docs/spec/19-fleet-supervisor.md

/** The fleet supervisor's row in every supervisor table: no issue is numbered 0. */
export const FLEET_GOAL = 0;

export function isFleet(goal: number): boolean {
  return goal === FLEET_GOAL;
}

/** The fleet's and the environment's supervisors: reserved keys that no issue, feature or module owns. */
export function isReserved(goal: number): boolean {
  return isFleet(goal) || isEnvironment(goal);
}

/** Whether a supervisor's key is a tracker item's number: not the fleet's 0, nor a module's negative key. */
export function isIssueKey(goal: number): boolean {
  return goal > 0;
}

/** How a supervisor is named in a feed row or a card. */
export function supervisorName(goal: number): string {
  if (isFleet(goal)) return 'the fleet';
  if (isEnvironment(goal)) return 'the local environment';
  return isModuleKey(goal) ? `module ${moduleIdOf(goal)}` : `#${goal}`;
}

/** Whether the fleet supervisor may be born and woken. */
function fleetOn(deps: { config: Pick<SupervisorDeps['config'], 'supervisor'> }): boolean {
  return deps.config.supervisor.fleet;
}

/** Whether the setting that turns a supervisor's kind on is on: off, it is neither enqueued for nor woken. */
export function supervisorOn(
  deps: { store: Pick<SupervisorDeps['store'], 'features'>; config: Pick<SupervisorDeps['config'], 'supervisor'> },
  goal: number,
): boolean {
  if (isFleet(goal)) return fleetOn(deps);
  if (isModuleKey(goal)) return deps.config.supervisor.module;
  return !deps.store.features.isFeature(goal) || deps.config.supervisor.feature;
}

interface FleetWakeInput {
  events: readonly SupervisorEvent[];
  cards: readonly { id: string; prompt: string }[];
  timers: readonly SupervisorTimer[];
  notes: string;
  renewed: boolean;
  /** The fleet's counts and LubbDubb's open issues, on the daily look's wake only. */
  look: readonly string[] | null;
}

const RENEWED = [
  '## You are resuming from notes',
  '',
  'This is a fresh session. Your earlier conversation is not loaded: your notes below are what you kept ' +
    'of it. Call fleet_read before you choose, and rewrite your notes if anything in them is out of date.',
  '',
];

const CLOSING =
  'Call fleet_read for the state of the fleet. Then choose: tell the supervisor of a goal what it should ' +
  'know with notify_supervisor, raise a card, set a timer, file a suggestion from a look with fleet_suggest, or hold. Give each a one-line reason for the ' +
  'operator, and end your turn.';

export function renderFleetWakeMessage(input: FleetWakeInput): string {
  const cards = input.cards.map((c) => `- Card ${c.id} to the operator, unanswered: ${c.prompt.split('\n')[0]}`);
  return [
    '# Wake: the fleet',
    '',
    ...(input.renewed ? RENEWED : []),
    `## What happened (${input.events.length})`,
    '',
    ...eventLines(input.events),
    '',
    '## Your cards',
    '',
    ...(cards.length > 0 ? cards : ['- None open.']),
    '',
    '## Your timers',
    '',
    ...timerLines(input.timers),
    '',
    '## Your notes',
    '',
    input.notes.trim() === '' ? '(none yet)' : input.notes.trim(),
    '',
    ...(input.look === null ? [] : input.look),
    CLOSING,
  ].join('\n');
}

interface FleetStallDeps {
  deps: Pick<SupervisorDeps, 'events' | 'config'>;
  stall: { reading(): FleetStall | null };
  errors: ErrorRecorder;
}

/** Tells the fleet supervisor when the fleet stops dispatching, once per stall. */
export class FleetStallSource {
  constructor(private readonly d: FleetStallDeps) {}

  run(): void {
    if (!fleetOn(this.d.deps)) return;
    try {
      const stall = this.d.stall.reading();
      if (stall === null) return;
      this.d.deps.events.enqueue({
        goal: FLEET_GOAL,
        kind: 'fleet_stall',
        summary:
          `the fleet has started nothing for ${String(stall.cycles)} cycles, with ` +
          `${String(stall.candidates.length)} waiting above the cut-line`,
        payload: { since: stall.since, candidates: stall.candidates, refusal: stall.refusal },
        dedupeKey: `fleet_stall:${stall.since}`,
      });
    } catch (err) {
      this.d.errors.record({
        source: 'cycle',
        message: `telling the fleet supervisor of a stall failed: ${(err as Error).message}`,
      });
    }
  }
}
