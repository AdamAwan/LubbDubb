import type { OutfitId, RoofId, ThemeId, ThingKind, TownView, ToyId } from './types.js';
import { authFetch, json, post } from './apiTransport.js';

// → docs/spec/robot-town.md#routes

export const townApi = {
  read: () => authFetch('/api/town').then((r) => json<TownView>(r)),
  pick: (goal: number, thing: ThingKind) => post<unknown>('/api/town/pick', { goal, thing }),
  robot: (robot: number, change: { name: string } | { outfit: OutfitId }) =>
    post<unknown>(`/api/town/robots/${robot}`, change),
  buy: (kind: 'outfit' | 'theme', item: OutfitId | ThemeId) => post<unknown>('/api/town/buy', { kind, item }),
  toy: () => post<{ toy: ToyId | null }>('/api/town/toy'),
  theme: (island: string, theme: ThemeId) =>
    post<unknown>(`/api/town/islands/${encodeURIComponent(island)}/theme`, { theme }),
  roof: (feature: number, roof: RoofId) => post<unknown>(`/api/town/features/${feature}/roof`, { roof }),
};
