import type { PetState } from '../types.js';
import type { CockpitActions } from '../cockpit/actions.js';
import { PetSprite } from '../components/PetSprite.js';
import { BareButton } from '../components/button.js';

// → docs/spec/17-cockpit.md

/**
 * The way to the pets surface, from wherever an operator reaches for one.
 *
 * One destination rather than two. An animal used to open a panel over whatever
 * was in front and the strip around it opened the page, so the collection and
 * the catalogue were two surfaces for one subsystem — and reading both meant
 * closing one. Both go to the page now, which holds each.
 * → docs/spec/22-pets.md#the-pets-page
 */
export function openPets(actions: CockpitActions): void {
  actions.selectGoal(null);
  actions.openTab('pets');
}

/**
 * The creatures themselves, with nothing said about them.
 *
 * Lifted out of the strip because the focus shape wants the vivarium without the
 * banner: on a surface whose argument is that one thing is at full voice, a bar
 * carrying three counts and a chevron is a second thing reading as loudly as the
 * ask. The sprites alone are decoration, which is all this subsystem ever was —
 * the counts keep their home on every other shape, and the Pets tab is still
 * where they are read. → docs/spec/22-pets.md
 */
export function PetFloor({
  pets,
  runningAgents,
  paused,
  onOpen,
  onHatch,
}: {
  pets: PetState;
  runningAgents: number;
  paused: boolean;
  onOpen: () => void;
  onHatch: (id: string) => void;
}) {
  const placed = pets.pets.filter((pet) => pet.placed);
  return (
    <div className="cn-viv-floor">
      {placed.length === 0 ? (
        <BareButton usage={{ counted: 'pet.view' }} className="cn-viv-empty" onClick={onOpen}>
          Nothing has hatched yet
        </BareButton>
      ) : (
        placed.map((pet) =>
          pet.openedAt === null ? (
            <BareButton
              key={pet.id}
              usage={{ counted: 'pet.view' }}
              className="cn-viv-egg"
              title="An egg. Click to open it."
              onClick={() => onHatch(pet.id)}
            >
              <PetSprite pet={pet} size={sizeFor(pet.stage)} beatMs={beatMs(runningAgents, paused)} />
            </BareButton>
          ) : (
            <BareButton
              key={pet.id}
              usage={{ counted: 'pet.view' }}
              className="cn-viv-pet"
              title="Open the Pets page"
              onClick={onOpen}
            >
              <PetSprite pet={pet} size={sizeFor(pet.stage)} beatMs={beatMs(runningAgents, paused)} />
            </BareButton>
          ),
        )
      )}
    </div>
  );
}

function sizeFor(stage: PetState['pets'][number]['stage']): number {
  return stage === 'adult' ? 42 : stage === 'juvenile' ? 34 : 26;
}

function beatMs(runningAgents: number, paused: boolean): number {
  if (paused) return 0;
  return Math.max(1100, 2600 - runningAgents * 400);
}
