import type { TrackerSlot } from '../../sink/actionSink.js';

// → docs/spec/40-tracker-fields.md

const SLOTS: readonly TrackerSlot[] = [
  'plan',
  'goalCheck',
  'arrival',
  'planStatus',
  'proofPlan',
  'proofResults',
  'watchStatus',
  'nextReading',
  'reachedEnvironment',
  'reachedAt',
];

const REFERENCE_NAME = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/;

export function validateTrackerFields(fields: Partial<Record<string, unknown>>): void {
  const seen = new Map<string, string>();
  for (const [slot, name] of Object.entries(fields)) {
    if (!(SLOTS as readonly string[]).includes(slot))
      throw new Error(`azureDevOps.fields.${slot} is not a slot. The slots are ${SLOTS.join(', ')}.`);
    if (name === undefined || (typeof name === 'string' && name.trim() === '')) continue;
    if (typeof name !== 'string' || !REFERENCE_NAME.test(name.trim()))
      throw new Error(
        `azureDevOps.fields.${slot} must be a field's reference name, such as Custom.Plan, not ${JSON.stringify(name)}.`,
      );
    const other = seen.get(name.trim().toLowerCase());
    if (other !== undefined)
      throw new Error(`azureDevOps.fields.${slot} and azureDevOps.fields.${other} name the same field, ${name}.`);
    seen.set(name.trim().toLowerCase(), slot);
  }
}

/** The field each slot is written to, by slot, with unset and blank names dropped. */
export function trackerFieldMap(fields: Partial<Record<TrackerSlot, string>> | undefined): Map<TrackerSlot, string> {
  const map = new Map<TrackerSlot, string>();
  for (const slot of SLOTS) {
    const name = fields?.[slot]?.trim();
    if (name) map.set(slot, name);
  }
  return map;
}
