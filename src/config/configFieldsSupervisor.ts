import type { ConfigField } from './configFields.js';

// → docs/spec/09-configuration.md

export const SUPERVISOR_FIELDS: readonly ConfigField[] = [
  {
    path: 'decider',
    type: 'enum',
    options: ['supervisor', 'rules'],
    access: 'plain',
    env: 'LUBBDUBB_DECIDER',
    why: 'Who chooses each move on a goal: its supervisor, or the v1 rule pipeline. Read once, at boot.',
  },
  { path: 'supervisor.model', type: 'string', access: 'plain', why: 'The model a supervisor’s turn runs on.' },
  { path: 'supervisor.effort', type: 'string', access: 'plain', why: 'The effort a supervisor’s turn runs at.' },
  {
    path: 'supervisor.maxWakes',
    type: 'number',
    access: 'plain',
    why: 'Supervisor turns that may run at once across the fleet.',
  },
  { path: 'supervisor.wakesPerHour', type: 'number', access: 'plain', why: 'Wakes one goal may have in any hour.' },
  {
    path: 'supervisor.fleetWakesPerHour',
    type: 'number',
    access: 'plain',
    why: 'Wakes every supervisor together may have in any hour; past it, events wait.',
  },
  {
    path: 'supervisor.turnsPerSession',
    type: 'number',
    access: 'advanced',
    why: 'Turns before a supervisor’s session is renewed from its notes.',
  },
  {
    path: 'supervisor.skill',
    type: 'string',
    access: 'plain',
    why: 'The project’s judgement skill every supervisor is told to follow.',
  },
  {
    path: 'supervisor.conversationSkill',
    type: 'string',
    access: 'plain',
    why: 'The skill line a supervisor’s conversation runs, followed by the goal. Empty is /lubbdubb:ask.',
  },
  {
    path: 'supervisor.passThrough',
    type: 'stringList',
    access: 'advanced',
    why: 'Action types executed without asking a supervisor.',
  },
  {
    path: 'supervisor.maxWatchMs',
    type: 'number',
    ms: true,
    access: 'plain',
    why: 'The longest a goal may be watched after it is released.',
  },
  {
    path: 'supervisor.feedRetentionDays',
    type: 'number',
    access: 'advanced',
    why: 'How long supervisor feed rows are kept.',
  },
];
