// → docs/spec/17-standup.md#the-answer

const TEXT_MAX = 20_000;

export type ParsedStandup = { ok: true; text: string } | { ok: false; why: string };

export function parseStandup(answer: string): ParsedStandup {
  const fenced = [...answer.matchAll(/```(?:markdown|md)\s*\n([\s\S]*?)```/g)].map((m) => m[1]!);
  const text = (fenced.at(-1) ?? answer).trim();
  if (text === '') return { ok: false, why: 'the answer was empty' };
  return { ok: true, text: text.slice(0, TEXT_MAX) };
}
