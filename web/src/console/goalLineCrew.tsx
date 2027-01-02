import { createContext, useCallback, type JSX, type ReactNode } from 'react';
import type { AppState, TownGlance } from '../types.js';
import { Drawn } from '../town/Drawn.js';
import { hatArt } from '../town/art/crew.js';

// → docs/spec/needs-you.md#the-crew-on-the-line

export type CrewMember = TownGlance['out'][string];

/** Who an agent is in Robot Town, by its id; null for one with no crew member, or with the town off. */
export const CrewContext = createContext<(agent: string) => CrewMember | null>(() => null);

export function CrewProvider({
  state,
  children,
}: {
  state: Pick<AppState, 'agents' | 'town'>;
  children: ReactNode;
}): JSX.Element {
  const { agents, town } = state;
  const crewOf = useCallback(
    (agent: string): CrewMember | null => {
      const task = agents.find((a) => a.id === agent)?.taskId;
      return task === undefined ? null : (town?.out[task] ?? null);
    },
    [agents, town],
  );
  return <CrewContext.Provider value={crewOf}>{children}</CrewContext.Provider>;
}

/** What a crew member wears on its head, face and all. */
export const OutfitHat = ({ outfit }: Pick<CrewMember, 'outfit'>): JSX.Element => (
  <g className="cn-gl-outfit">
    <Drawn art={hatArt(outfit)} />
  </g>
);
