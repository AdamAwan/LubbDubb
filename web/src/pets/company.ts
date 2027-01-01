import type { PetState, PetView } from '../types.js';

// → docs/spec/pets.md#the-platform

/** The one pet drawn on the goal line: out of its shell and not blended; one put out first, then one named, then the last opened. */
export function platformPet(pets: PetState | null): PetView | null {
  const met = (pets?.pets ?? []).filter((pet) => pet.openedAt !== null && pet.dissolvedAt === null);
  const [first] = met.sort(
    (a, b) =>
      Number(b.placed) - Number(a.placed) ||
      Number(Boolean(b.name)) - Number(Boolean(a.name)) ||
      (b.openedAt ?? '').localeCompare(a.openedAt ?? '') ||
      a.id.localeCompare(b.id),
  );
  return first ?? null;
}
