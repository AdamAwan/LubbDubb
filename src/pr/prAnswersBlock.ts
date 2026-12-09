import { SIGNOFF_MARKER } from '../sink/signOff.js';

// → docs/spec/41-answers-on-a-pull-request.md#the-block

export const ANSWERS_START = '<!-- lubbdubb:answers -->';
export const ANSWERS_END = '<!-- /lubbdubb:answers -->';

/** `body` with any answers block taken out: the harness's answers are never read as a description. */
export function withoutAnswersBlock(body: string): string {
  const start = body.indexOf(ANSWERS_START);
  if (start < 0) return body;
  const end = body.indexOf(ANSWERS_END, start);
  const after = end < 0 ? '' : body.slice(end + ANSWERS_END.length);
  return joinParts(body.slice(0, start), after);
}

/**
 * `body` with `block` in place of any answers block it carried: inside the harness's footer, above
 * the sign-off marker and the automation note, or at the end of a body that has no footer.
 */
export function withAnswersBlock(body: string, block: string | null): string {
  const bare = withoutAnswersBlock(body);
  if (block === null) return bare;
  const marker = bare.indexOf(SIGNOFF_MARKER);
  if (marker < 0) return joinParts(bare, block);
  return joinParts(bare.slice(0, marker), `${block}\n\n${bare.slice(marker)}`);
}

function joinParts(before: string, after: string): string {
  return [before.trim(), after.trim()].filter((part) => part !== '').join('\n\n');
}
