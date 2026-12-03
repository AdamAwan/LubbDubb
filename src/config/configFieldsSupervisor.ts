import type { ConfigField } from './configFields.js';

// → docs/spec/09-configuration.md

export const SUPERVISOR_FIELDS: readonly ConfigField[] = [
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
  {
    path: 'supervisor.shelveAfterMinutes',
    type: 'number',
    access: 'plain',
    why: 'How long a worker may wait on your answer, while other work waits for a slot, before its supervisor may shelve it. 0 never.',
  },
  {
    path: 'priorities.enabled',
    type: 'boolean',
    access: 'plain',
    why: 'Whether a model turn orders the work waiting for a slot. Off, the rule pipeline’s order stands.',
  },
  { path: 'priorities.model', type: 'string', access: 'plain', why: 'The model a ranking turn runs on.' },
  { path: 'priorities.effort', type: 'string', access: 'plain', why: 'The effort a ranking turn runs at.' },
  {
    path: 'priorities.skill',
    type: 'string',
    access: 'plain',
    why: 'The project’s skill that says what to weigh when ordering work.',
  },
  {
    path: 'priorities.mcpConfig',
    type: 'string',
    access: 'plain',
    why: 'An MCP config file, relative to the repository, whose servers a ranking turn may use. Empty: none.',
  },
  { path: 'priorities.wakesPerHour', type: 'number', access: 'advanced', why: 'Ranking turns in any hour.' },
  {
    path: 'priorities.refreshMinutes',
    type: 'number',
    access: 'advanced',
    why: 'How old a ranking may get before the queue is ranked again.',
  },
  {
    path: 'standup.enabled',
    type: 'boolean',
    access: 'plain',
    why: 'Whether a model turn writes the daily standup update. Off, one is written only when you ask.',
  },
  {
    path: 'standup.time',
    type: 'string',
    access: 'plain',
    why: 'The local time of day the update is written, as HH:MM.',
  },
  {
    path: 'standup.weekdaysOnly',
    type: 'boolean',
    access: 'plain',
    why: 'Whether the daily update skips Saturday and Sunday.',
  },
  { path: 'standup.model', type: 'string', access: 'plain', why: 'The model the standup turn runs on.' },
  { path: 'standup.effort', type: 'string', access: 'plain', why: 'The effort the standup turn runs at.' },
  {
    path: 'standup.skill',
    type: 'string',
    access: 'plain',
    why: 'The project’s skill that sets the update’s style and content.',
  },
  {
    path: 'standup.mcpConfig',
    type: 'string',
    access: 'plain',
    why: 'An MCP config file, relative to the repository, whose servers the standup turn may use. Empty: none.',
  },
  {
    path: 'supervisor.fleet',
    type: 'boolean',
    access: 'plain',
    why: 'Whether the fleet supervisor watches what belongs to no goal: errors on no goal, a stalled fleet.',
  },
];
