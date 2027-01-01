import type { JSX } from 'react';
import type { PetRarity } from '../types.js';
import { Tag } from './tag.js';

// → docs/spec/pets.md#the-pets-page

/** A tier, in the one colour it has wherever it is drawn. */
export function RarityTag({ rarity }: { rarity: PetRarity }): JSX.Element {
  return (
    <span className={`pet-rarity is-${rarity}`}>
      <Tag>{rarity}</Tag>
    </span>
  );
}
