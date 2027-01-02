// → docs/spec/robot-town.md

/** The same number for the same text, always: everything that varies in the town varies by this. */
export function seedOf(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash ^ (hash >>> 15)) >>> 0;
}

export function chosen<T>(from: readonly T[], seed: number): T {
  return from[seed % from.length] as T;
}

/** Whether a title holds the word on its own, or its plural: `mail` is not in `email`. */
export function hasWord(title: string, word: string): boolean {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:s|es)?(?:[^a-z0-9]|$)`).test(title.toLowerCase());
}

const NUMBERS = [
  'no',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
];

export function numberWord(n: number): string {
  return NUMBERS[n] ?? String(n);
}

export function times(n: number): string {
  if (n === 1) return 'once';
  return n === 2 ? 'twice' : `${numberWord(n)} times`;
}

export function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
