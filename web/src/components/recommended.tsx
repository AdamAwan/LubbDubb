import type { JSX } from 'react';

// → docs/spec/reaching-the-operator.md#a-card

export interface Recommended {
  answer: string;
  why: string | null;
}

export function RecommendedLine({ recommended }: { recommended: Recommended }): JSX.Element {
  return (
    <p className="esc-recommend">
      <strong>Recommended: {recommended.answer}</strong>
      {recommended.why && <> — {recommended.why}</>}
    </p>
  );
}

/** The options with the recommended one first, each with the tone and label its button draws. */
export function recommendedFirst(
  options: readonly string[],
  recommended: Recommended | null,
): { option: string; tone: 'primary' | undefined; label: string }[] {
  const answer = recommended?.answer;
  const ordered =
    answer !== undefined && options.includes(answer) ? [answer, ...options.filter((o) => o !== answer)] : options;
  return ordered.map((option) =>
    option === answer ? { option, tone: 'primary', label: `★ ${option}` } : { option, tone: undefined, label: option },
  );
}
