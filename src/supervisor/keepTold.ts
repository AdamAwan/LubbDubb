import type { SupervisorEvent } from '../types.js';

// → docs/spec/supervisor.md#keeping-what-the-operator-said

type Level = 'goal' | 'feature' | 'module';

const WHERE: Record<Level, string> = {
  goal: 'so your next turn, and the next worker on this goal, still know it',
  feature:
    'so every goal under the feature is handed it. Where it belongs on a story’s ticket — an acceptance ' +
    'criterion, a requirement, a decision — also suggest it there with suggest_change; your notes keep it until ' +
    'that is accepted',
  module:
    'so every feature in the module is handed it. Where it belongs in the module’s document, also suggest it ' +
    'there with suggest_doc_change; your notes keep it until that is accepted',
};

function said(event: SupervisorEvent): boolean {
  if (event.kind === 'goal_decision') return typeof event.payload.text === 'string' && event.payload.text.trim() !== '';
  if (event.kind !== 'operator_answered' || event.payload.kind === 'story_change') return false;
  return ['response', 'text', 'note'].some((k) => {
    const value = event.payload[k];
    return typeof value === 'string' && value.trim() !== '';
  });
}

/** Appended when the operator said something this wake: what it settles goes into the notes, not only this turn. */
export function keepToldLines(events: readonly SupervisorEvent[], level: Level): string[] {
  const told = events.filter(said);
  if (told.length === 0) return [];
  const counts = (['operator_answered', 'goal_decision'] as const)
    .map((kind) => [kind, told.filter((e) => e.kind === kind).length] as const)
    .filter(([, n]) => n > 0)
    .map(([kind, n]) => `${n} ${kind}`)
    .join(', ');
  return [
    '## Keep what the operator told you',
    '',
    `The operator said something above (${counts}). Write what it settles into your notes with ` +
      `notes_write — what was asked, the answer, and that it is the operator’s word — ${WHERE[level]}. ` +
      'Leave out only what your notes or the ticket already say.',
    '',
  ];
}
