// → docs/spec/17-cockpit.md

export function fmtPct(fraction: number): string {
  const pct = fraction * 100;
  if (pct === 0) return '0%';
  return pct < 1 ? '<1%' : `${Math.round(pct)}%`;
}
