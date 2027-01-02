import type { ToyId } from '../../types.js';
import { PARTY_TOYS } from './toysParty.js';
import { SEASIDE_TOYS } from './toysSeaside.js';
import type { Standing } from './types.js';

// → docs/spec/robot-town.md#the-drawings

const TOYS: Readonly<Record<ToyId, Standing>> = { ...SEASIDE_TOYS, ...PARTY_TOYS };

export const toyArt = (id: ToyId): Standing => TOYS[id];
