import { z } from 'zod';
import type { Plan, PlanInterface, ScratchEntry } from '../types.js';

// → docs/spec/planning.md#the-prototype-and-the-interfaces

export const INTERFACES_TOPIC = 'interfaces';

export const MAX_INTERFACES = 40;

export const MAX_PROTOTYPE_CHARS = 200_000;

export const InterfaceSchema = z.object({
  name: z.string().min(1),
  signature: z.string().min(1),
  lives: z.string().min(1),
  createdBy: z.string().min(1),
  usedBy: z.array(z.string().min(1)).default([]),
});

const StoredInterfaces = z.array(InterfaceSchema);

export function storedInterfaces(raw: string | null | undefined): PlanInterface[] {
  if (raw === null || raw === undefined) return [];
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  const parsed = StoredInterfaces.safeParse(value);
  return parsed.success ? parsed.data : [];
}

export function interfaceChanges(entries: readonly ScratchEntry[]): ScratchEntry[] {
  return entries.filter((e) => e.topic === INTERFACES_TOPIC);
}

export function prototypeNote(): string {
  return (
    `\n\n## Build a prototype first, when the work is more than one part\n\n` +
    `If you expect this to take more than one part, write a rough prototype of the whole change in this ` +
    `checkout before you cut it into parts. This is the one exception to "do not implement anything". No tests, ` +
    `no specs and no polish, but real code with the bodies written: writing a body is what shows that a method ` +
    `needs another parameter, or belongs in another module. A list of signatures written up front would not ` +
    `show it. Then:\n\n` +
    `- Declare \`interfaces\`: the types and functions that more than one part meets on. Give each one's ` +
    `signature, where it lives, which part creates it and which parts use it:\n\n` +
    `  "interfaces": [{"name": "PlanInterface", "signature": "interface PlanInterface { name: string; ... }",\n` +
    `                  "lives": "src/types/plans.ts", "createdBy": "schema", "usedBy": ["wire-up"]}]\n\n` +
    `- Hand in the prototype itself as \`prototype\`: the output of ` +
    `\`git add -A -N && git diff -- . ':(exclude).lubbdubb'\`. Do not commit it.\n\n` +
    `Cut the parts from what the prototype showed you. Each part's agent is shown the interfaces, can read the ` +
    `prototype, and builds its piece properly, with tests.\n\n` +
    `A plan you expect to be one part skips this. There is nothing for parts to meet on, so a prototype would ` +
    `only cost time.`
  );
}

function interfaceLine(entry: PlanInterface, slug: string): string {
  const users = entry.usedBy.length > 0 ? `; used by ${entry.usedBy.join(', ')}` : '';
  const mine =
    entry.createdBy === slug ? ' **(you create this)**' : entry.usedBy.includes(slug) ? ' (you use this)' : '';
  return `- \`${entry.name}\` in ${entry.lives}: \`${entry.signature}\` (created by ${entry.createdBy}${users})${mine}`;
}

export function interfacesNote(plan: Pick<Plan, 'interfaces'>, slug: string): string {
  const interfaces = plan.interfaces ?? [];
  if (interfaces.length === 0) return '';
  return (
    `\n\n## What the parts meet on\n\n` +
    `The planner built a prototype of the whole change and pulled these out of it. Build to them, so that ` +
    `the parts fit together without the next one reshaping your work:\n\n` +
    `${interfaces.map((i) => interfaceLine(i, slug)).join('\n')}\n\n` +
    `Read the prototype with **plan_prototype** before you start. It is a rough version of the whole change: ` +
    `a guide, not code to copy. It also returns every change a sibling part has made to these so far, so ` +
    `build on those rather than on the list above.\n\n` +
    `**These are a starting point, not a rule.** If you find a better shape, change it. Nobody needs to ` +
    `approve that. But make it visible: record it with scratch_append, topic "${INTERFACES_TOPIC}", saying what ` +
    `changed and why, and put the same line in your pull request. Later parts read it and build on what is ` +
    `there now.`
  );
}
