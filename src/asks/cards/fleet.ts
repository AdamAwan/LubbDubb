import { projectName } from '../updateAsks.js';
import { agentParked, authoredFrame, goalTag, taskOf } from './card.js';
import type { AskFrame, FamilyCards } from './card.js';
import type { AskDraft, AskInputs } from '../queue.js';

// → docs/spec/11-needs-you.md#one-card

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

function ofTask(row: AskDraft, inputs: AskInputs, defaults: AskFrame): AskFrame {
  return { ...defaults, ...authoredFrame(taskOf(row, inputs)) };
}

function recoveryFrame(row: AskDraft): AskFrame {
  const n = row.subject.type === 'recovery' ? row.subject.taskIds.length : 0;
  return {
    why: `${plural(n, 'run')} died with the last restart; only you can say whether to restore, requeue or drop each one.`,
    waiting: 'Nothing new starts, merges or syncs until each run is decided.',
  };
}

function dispatchFrame(row: AskDraft): AskFrame {
  const goal = goalTag(row);
  const n = row.refusal?.pulses ?? 0;
  return {
    why: `The same start was refused ${n} times running; what it names is outside the fleet's reach to clear.`,
    waiting: goal === null ? 'This work cannot start.' : `Goal ${goal} cannot start its next piece of work.`,
  };
}

function stallFrame(_row: AskDraft, inputs: AskInputs): AskFrame {
  const n = inputs.fleetStall?.candidates.length ?? 0;
  return {
    why: 'There is work and room to run it, yet every attempt to start was refused; the fleet cannot clear that itself.',
    waiting: `${plural(n, 'piece')} of queued work cannot start.`,
  };
}

export const FLEET_CARDS: FamilyCards<'fleet'> = {
  config: {
    label: 'Config',
    symbol: '\u2699',
    tone: 'red',
    verb: 'Fix the config',
    urgency: 'now',
    stage: 5,
    frame: () => ({
      why: 'A setup check is failing and the fleet cannot repair your configuration on its own.',
      waiting: 'Parts of the fleet that depend on this setting may not work.',
    }),
  },
  config_gap: {
    label: 'Config gap',
    symbol: '\u2296',
    tone: 'amber',
    verb: 'Fill it in',
    urgency: 'next',
    stage: 5,
    frame: () => ({ why: 'A setting is missing or unconfirmed, and only you know the right value.', waiting: null }),
  },
  recovery: {
    label: 'Recovery',
    symbol: '\u21ba',
    tone: 'red',
    verb: 'Decide each run',
    urgency: 'now',
    stage: 3,
    frame: recoveryFrame,
  },
  dispatch: {
    label: 'Refused',
    symbol: '\u22a0',
    tone: 'red',
    verb: 'See why',
    urgency: 'now',
    stage: 3,
    frame: dispatchFrame,
  },
  fleet_stall: {
    label: 'Stalled',
    symbol: '\u25a0',
    tone: 'red',
    verb: 'See why',
    urgency: 'now',
    stage: 3,
    frame: stallFrame,
  },
  burn: {
    label: 'Spending fast',
    symbol: '\u25b2',
    tone: 'amber',
    verb: 'Review spend',
    urgency: 'later',
    stage: 3,
    frame: (row, inputs) =>
      ofTask(row, inputs, {
        why: 'An agent is spending well above what its work normally costs; only you can say if that is worth it.',
        waiting: agentParked(row),
      }),
  },
  limit: {
    label: 'Usage limit',
    symbol: '\u2016',
    tone: 'amber',
    verb: 'Resume',
    urgency: 'later',
    stage: 3,
    frame: (row) => ({
      why: 'The account has no usage allowance left, so the agent stopped; resuming is your call.',
      waiting: agentParked(row),
    }),
  },
  supply: {
    label: 'Work running low',
    symbol: '\u25bd',
    tone: 'amber',
    verb: 'Top it up',
    urgency: 'next',
    stage: 4,
    frame: (row, inputs) =>
      ofTask(row, inputs, {
        why: 'Queued work is running low, and deciding what the fleet should take on next is yours.',
        waiting: 'Agents will run out of work to start once the queue is empty.',
      }),
  },
  upgrade: {
    label: 'Upgrade',
    symbol: '\u2191',
    tone: 'amber',
    verb: 'Upgrade',
    urgency: 'later',
    stage: 5,
    frame: (_row, inputs) => ({
      why: 'A newer build is ready, and restarting the fleet onto it interrupts running work, so you pick the moment.',
      waiting: inputs.build.live > 0 ? `${plural(inputs.build.live, 'agent')} must finish before it applies.` : null,
    }),
  },
  project_pull: {
    label: 'Auto-pull off',
    symbol: '\u21a5',
    tone: 'amber',
    verb: 'Turn it on',
    urgency: 'later',
    stage: 5,
    frame: (_row, inputs) => ({
      why: `${projectName(inputs)} has newer commits the fleet cannot pull until you fix its checkout or turn auto-pull on.`,
      waiting: 'Agents keep working from an out-of-date copy of the project.',
    }),
  },
};
