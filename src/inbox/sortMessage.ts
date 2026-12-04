import { resolveSubject } from '../discussions/subject.js';
import type { InboxDrop, Issue } from '../types.js';

// → docs/spec/16-inbox.md#sorting-a-drop

const MAX_HOMES = 300;

export interface SortMessage {
  message: string;
  /** The numbers the turn was offered as homes. */
  shown: Set<number>;
}

export function renderSortMessage(
  drop: InboxDrop,
  imagePaths: readonly { name: string; path: string }[],
  issues: readonly Issue[],
  containerTypes: readonly string[] | undefined,
): SortMessage {
  const open = issues.filter((i) => i.state === 'open').slice(0, MAX_HOMES);
  const shown = new Set(open.map((i) => i.number));
  const lines = ['# One drop to sort', ''];
  if (drop.from) lines.push(`From: ${drop.from}`);
  if (drop.teams) lines.push(`Read from the Teams chat: ${drop.teams.chat}`);
  if (drop.about !== null) {
    const about = issues.find((i) => i.number === drop.about);
    lines.push(`The operator says it is about: #${drop.about}${about ? ` ${about.title}` : ''}`);
  }
  lines.push('', '## The drop, as pasted', '', '<<<', drop.text.trim() === '' ? '(no text)' : drop.text, '>>>');
  if (imagePaths.length > 0) {
    lines.push('', '## Screenshots — read each with the Read tool', '');
    for (const image of imagePaths) lines.push(`- \`${image.path}\` (“${image.name}”)`);
  }
  lines.push('', '## Open stories and features', '');
  if (open.length === 0) lines.push('(none — give every item a null home)');
  for (const issue of open) {
    const kind = resolveSubject(issues, issue.number, containerTypes).kind ?? 'story';
    const parent = issue.parent ? ` (under #${issue.parent.number})` : '';
    lines.push(`- #${issue.number} ${kind}: ${issue.title}${parent}`);
  }
  return { message: lines.join('\n'), shown };
}
