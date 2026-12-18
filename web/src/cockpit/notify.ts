import type { AppState, EnvironmentHealthReading, LocalValidationStatus } from '../types.js';
import { refLabel } from '../components/refs.js';
import { goalIssue, standsFor } from '../view/goalRefs.js';
import { STATUS_WORD } from '../view/localValidation.js';
import { needsYouOf, type NeedKind } from '../view/needsYou.js';

// → docs/spec/cockpit.md#the-address-bar

type NotifyCategory = 'needsYou' | 'errors' | 'agents' | 'validations' | 'environments';

export interface NotifyPrefs {
  enabled: boolean;
  categories: Record<NotifyCategory, boolean>;
}

export const NOTIFY_CATEGORIES: readonly { id: NotifyCategory; label: string; blurb: string }[] = [
  { id: 'needsYou', label: 'Needs you', blurb: 'A new escalation, plan, permission request or task for you' },
  { id: 'errors', label: 'Errors', blurb: 'A failure recorded by the harness' },
  { id: 'agents', label: 'Agent finished', blurb: 'A run reached an end — frequent on a busy fleet' },
  {
    id: 'validations',
    label: 'Validation finished',
    blurb: 'A validation run on your machine or an environment ended, and its results are ready to review',
  },
  {
    id: 'environments',
    label: 'Environments',
    blurb: 'An environment stopped being well, got worse or better, or recovered',
  },
];

const PREFS_KEY = 'lubbdubb.notify';

const DEFAULT_PREFS: NotifyPrefs = {
  enabled: false,
  categories: { needsYou: true, errors: true, agents: true, validations: true, environments: true },
};

export function loadNotifyPrefs(): NotifyPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<NotifyPrefs>;
    return {
      enabled: parsed.enabled === true,
      categories: { ...DEFAULT_PREFS.categories, ...(parsed.categories ?? {}) },
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function saveNotifyPrefs(prefs: NotifyPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // TECHDEBT: a browser refusing storage (private mode, quota) costs the preference its
    // durability, not the session its notifications.
  }
}

export function notifyPermission(): NotificationPermission | 'unsupported' {
  return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
}

export async function requestNotifyPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof Notification === 'undefined') return 'unsupported';
  return Notification.requestPermission();
}

interface NotifyItem {
  category: NotifyCategory;
  tag: string;
  title: string;
  body: string;
  name: string;
}

interface NotifyAgent {
  id: string;
  status: string;
  task: string | null;
  origin: string | null;
  note: string | null;
  numTurns: number | null;
}

interface NotifyValidation {
  id: string;
  title: string;
  where: string;
  summary: string | null;
}

interface NotifySnapshot {
  needsYou: { id: string; kind: NeedKind; title: string }[];
  errors: { id: string; message: string }[];
  agents: NotifyAgent[];
  validations: NotifyValidation[];
  environments: EnvironmentHealthReading[];
}

const ENDING_WORD: Record<string, string> = {
  done: 'Finished',
  killed: 'Killed',
  interrupted: 'Interrupted',
  failed: 'Failed',
  crashed: 'Crashed',
};

const AGENT_ENDINGS = new Set(Object.keys(ENDING_WORD));

const NEED_KIND_LABEL: Record<NeedKind, string> = {
  config: "This harness's own configuration is stopping it",
  config_gap: "Something in this harness's configuration is hiding work",
  recovery: 'Runs orphaned by a restart',
  escalation: 'An agent is asking you',
  plan: 'A plan is waiting on your approval',
  amendment: 'A change to a running plan has no card to answer it',
  order: 'A story order is waiting on your answer',
  reply: 'A drafted reply is waiting to be sent',
  merge: 'A merge is waiting on your verdict',
  describe: 'An open pull request has nobody\u2019s description on it',
  description_wrong: 'Your description says something the diff does not do',
  description_note: 'The diff raises something your description does not',
  shortfall: 'Delivered work did not reach its goal',
  intake: 'The appraisal could not say a goal is workable',
  questions: 'A story is waiting on open questions',
  findings: 'An investigation’s findings are waiting on your call',
  permission: 'An agent wants a command',
  profile: 'A goal is waiting on which profile to run on',
  placement: 'A goal is missing from the backlog',
  bench: 'Work only you can do',
  close_out: 'A delivered goal needs closing',
  validate: 'A delivered goal is ready to be validated',
  validation_plan: 'Some checks need your OK',
  watch: 'A post-deploy watch is reporting a regression',
  watch_reading: 'A post-deploy watch needs a reading only you can take',
  unwatched: 'A watched feature has stories the fleet cannot see',
  spot_check: 'What your switches let through is ready to spot-check',
  burn: 'A run is spending far more than usual',
  limit: 'An agent is out of account limit',
  supply: 'The fleet is running out of work',
  dispatch: 'A dispatch is being refused every pulse',
  assigned: 'A pull request is assigned to you',
  assign: 'A pull request is ready for somebody to look at',
  bot_pr: 'A bot pull request on you is failing',
  upgrade: 'An update to the harness is waiting',
  project_pull: 'The project checkout cannot be pulled',
  fleet_stall: 'The fleet has work and room, and is starting nothing',
};

export function notifySnapshot(state: AppState): NotifySnapshot {
  const tasks = new Map(state.tasks.map((t) => [t.id, t]));
  return {
    needsYou: needsYouOf(state.asks ?? []).map((r) => ({ id: r.id, kind: r.kind, title: r.title })),
    errors: state.errors.map((e) => ({ id: e.id, message: e.message })),
    agents: state.agents.map((a) => {
      const task = tasks.get(a.taskId);
      return {
        id: a.id,
        status: a.status,
        task: task?.title ?? null,
        origin: task ? standsFor(state, task.originRef) : null,
        note: a.note,
        numTurns: a.numTurns,
      };
    }),
    validations: validationsOf(state),
    environments: state.environmentHealth ?? [],
  };
}

const REVIEWABLE: ReadonlySet<LocalValidationStatus> = new Set(['passed', 'failed', 'blocked']);

function validationsOf(state: AppState): NotifyValidation[] {
  const out: NotifyValidation[] = [];
  for (const issue of state.world.issues) {
    const lv = issue.localValidation;
    if (!lv || !REVIEWABLE.has(lv.status)) continue;
    out.push({
      id: `local:${lv.id}`,
      title: `Validation ${STATUS_WORD[lv.status]}: ${refLabel(lv.originRef)} ${issue.title}`,
      where: 'your machine',
      summary: lv.summary,
    });
  }
  for (const sheet of state.remoteSheets ?? []) {
    const run = sheet.run;
    if (run?.status !== 'ended') continue;
    const title = goalIssue(state, run.goalRef)?.title;
    out.push({
      id: `remote:${run.id}`,
      title: `Validation finished: ${refLabel(run.goalRef)}${title ? ` ${title}` : ''}`,
      where: run.environment,
      summary: run.note,
    });
  }
  return out;
}

export function notifiableChanges(prev: NotifySnapshot | null, next: NotifySnapshot): NotifyItem[] {
  if (prev === null) return [];
  const items: NotifyItem[] = [];

  const seenNeeds = new Set(prev.needsYou.map((r) => r.id));
  for (const row of next.needsYou) {
    if (seenNeeds.has(row.id)) continue;
    items.push({
      category: 'needsYou',
      tag: `need:${row.id}`,
      title: NEED_KIND_LABEL[row.kind],
      body: row.title,
      name: row.title,
    });
  }

  const seenErrors = new Set(prev.errors.map((e) => e.id));
  for (const err of next.errors) {
    if (seenErrors.has(err.id)) continue;
    items.push({
      category: 'errors',
      tag: `error:${err.id}`,
      title: 'Error recorded',
      body: err.message,
      name: err.message,
    });
  }

  const before = new Map(prev.agents.map((a) => [a.id, a.status]));
  for (const agent of next.agents) {
    if (!AGENT_ENDINGS.has(agent.status)) continue;
    const was = before.get(agent.id);
    if (was !== undefined && AGENT_ENDINGS.has(was)) continue;
    items.push({
      category: 'agents',
      tag: `agent:${agent.id}`,
      title: agentTitle(agent),
      body: agentBody(agent),
      name: agent.task ?? agent.id,
    });
  }

  items.push(...newValidations(prev.validations, next.validations));

  const wasRead = new Map(prev.environments.map((e) => [e.environment, e]));
  for (const env of next.environments) {
    const was = wasRead.get(env.environment);
    if (was === undefined) continue;
    if (was.state === env.state && was.tier === env.tier) continue;
    items.push({
      category: 'environments',
      tag: `env:${env.environment}:${env.changedAt}`,
      title: healthTitle(env),
      body: healthBody(env, was),
      name: env.environment,
    });
  }

  return coalesce(items);
}

function newValidations(prev: readonly NotifyValidation[], next: readonly NotifyValidation[]): NotifyItem[] {
  const seen = new Set(prev.map((v) => v.id));
  return next
    .filter((v) => !seen.has(v.id))
    .map((v) => ({
      category: 'validations',
      tag: `validation:${v.id}`,
      title: v.title,
      body: v.summary ? `${v.where} · ${v.summary}` : v.where,
      name: v.title,
    }));
}

function agentTitle(agent: NotifyAgent): string {
  const word = ENDING_WORD[agent.status]!;
  return agent.task ? `${word}: ${agent.task}` : `Agent ${word.toLowerCase()}`;
}

function agentBody(agent: NotifyAgent): string {
  const said = agent.note
    ? `"${agent.note}"`
    : agent.status !== 'done' && agent.numTurns
      ? `stopped after ${agent.numTurns} turns`
      : null;
  const parts = [agent.origin ? refLabel(agent.origin) : null, said].filter((p): p is string => p !== null);
  return parts.length > 0 ? parts.join(' · ') : agent.id;
}

function healthTitle(env: EnvironmentHealthReading): string {
  if (env.state === 'healthy') return `${env.environment} is well again`;
  if (env.state === 'unknown') return `${env.environment} did not answer`;
  return `${env.environment} is not well`;
}

function healthBody(env: EnvironmentHealthReading, was: EnvironmentHealthReading): string {
  if (env.state === 'healthy') return `After ${spell(was.changedAt, env.changedAt)} ${SAID[was.state]}`;
  const said = env.state === 'unknown' ? (env.detail ?? '') : '';
  const parts = [env.tier === null ? null : TIER_WORD[env.tier], said, ...env.reasons].filter(
    (part): part is string => part !== null && part !== '',
  );
  return parts.length > 0 ? parts.join(' · ') : `The check said ${SAID[env.state]} and gave no reason`;
}

const SAID: Record<EnvironmentHealthReading['state'], string> = {
  healthy: 'well',
  unhealthy: 'not well',
  unknown: 'unanswered',
};

const TIER_WORD: Record<'red' | 'orange', string> = { red: 'Red', orange: 'Orange' };

function spell(fromIso: string, toIso: string): string {
  const mins = Math.max(0, Math.round((new Date(toIso).getTime() - new Date(fromIso).getTime()) / 60_000));
  if (mins < 60) return `${mins}m`;
  return `${Math.floor(mins / 60)}h ${mins % 60}m`;
}

const SUMMARY_BODIES = 3;

const SUMMARY_TITLE: Record<NotifyCategory, (n: number) => string> = {
  needsYou: (n) => `${n} things need you`,
  errors: (n) => `${n} errors recorded`,
  agents: (n) => `${n} runs ended`,
  validations: (n) => `${n} validations finished`,
  environments: (n) => `${n} environments changed`,
};

function coalesce(items: readonly NotifyItem[]): NotifyItem[] {
  const out: NotifyItem[] = [];
  for (const { id } of NOTIFY_CATEGORIES) {
    const batch = items.filter((i) => i.category === id);
    if (batch.length === 0) continue;
    if (batch.length === 1) {
      out.push(batch[0]!);
      continue;
    }
    const named = batch.slice(0, SUMMARY_BODIES).map((i) => i.name);
    const rest = batch.length - named.length;
    const title = SUMMARY_TITLE[id](batch.length);
    out.push({
      category: id,
      tag: `${batch[0]!.tag}+${batch.length - 1}`,
      title,
      body: [...named, ...(rest > 0 ? [`+${rest} more`] : [])].join(' · '),
      name: title,
    });
  }
  return out;
}

export function fireNotifications(items: readonly NotifyItem[], prefs: NotifyPrefs): void {
  if (!prefs.enabled) return;
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  if (typeof document !== 'undefined' && document.visibilityState === 'visible' && document.hasFocus()) return;
  for (const item of items) {
    if (!prefs.categories[item.category]) continue;
    try {
      new Notification(item.title, { body: item.body, tag: item.tag });
    } catch {
      // TECHDEBT: some engines throw on Notification construction; a failed notification must
      // never take the render down.
    }
  }
}

export type NotifyTestResult = 'sent' | 'undelivered' | 'blocked' | 'unsupported' | 'failed';

export function sendTestNotification(onUndelivered?: () => void): NotifyTestResult {
  if (typeof Notification === 'undefined') return 'unsupported';
  if (Notification.permission !== 'granted') return 'blocked';
  try {
    const raised = new Notification('LubbDubb', {
      body: 'Notifications are working. The cockpit will reach you like this when it needs you.',
      tag: 'lubbdubb:test',
    });
    raised.onerror = () => onUndelivered?.();
    return 'sent';
  } catch {
    return 'failed';
  }
}
