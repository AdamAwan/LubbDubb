import type { JSX } from 'react';
import type { CockpitView } from '../view/viewModel.js';
import type { CockpitActions } from '../cockpit/actions.js';
import { LINE_STATIONS, LINE_WATCH, lightStands, type LineGoal } from '../view/goalLine.js';
import { BareButton } from '../components/button.js';
import { classes } from '../components/classes.js';
import { SpeciesSprite } from '../components/SpeciesSprite.js';
import { tabUsage } from '../cockpit/usage.js';
import { platformPet } from '../pets/company.js';
import { petLabel } from '../pets/reveal.js';
import { x } from './goalLineTracks.js';

// → docs/spec/needs-you.md#places-on-the-line

/** At the Watch station while a goal's release is being watched, wherever the goal's own train stands. */
export function Lighthouse({ goal, y }: { goal: LineGoal; y: number }): JSX.Element | null {
  const stands = lightStands(goal);
  if (stands === null || goal.releaseWatch === null) return null;
  const { said, regressed } = goal.releaseWatch;
  const title = [
    ...said,
    ...(stands === 'ahead' ? [`The goal itself is at ${LINE_STATIONS[goal.at] ?? ''}`] : []),
  ].join('\n');
  return (
    <span
      className={classes('cn-gl-light', `cn-gl-light-${stands}`, regressed && 'cn-gl-light-regressed')}
      style={{ left: `${String(x(LINE_WATCH) / 10)}%`, top: y }}
      role="img"
      aria-label={title}
      title={title}
    >
      <i className="cn-gl-beam" />
      <svg aria-hidden="true" width="18" height="26" viewBox="0 0 18 26">
        <path className="cn-gl-light-tower" d="M6 9.5H12L14 24H4Z" />
        <path className="cn-gl-light-band" d="M5.7 12H12.3L12.9 16H5.1ZM4.6 19.5H13.4L14 23.5H4Z" />
        <path className="cn-gl-light-lamp" d="M6 5H12V9.5H6Z" />
        <path className="cn-gl-light-band" d="M4.5 5.3L9 1L13.5 5.3Z" />
        <path className="cn-gl-light-base" d="M2 23.5H16V26H2Z" />
      </svg>
    </span>
  );
}

/** One of the operator's own pets beside the Watch heading, asleep unless an ask is waiting. */
export function PetPlatform({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element | null {
  const pet = platformPet(view.state.pets);
  if (pet === null) return null;
  const awake = view.needsYou.length > 0;
  const said = `${petLabel(pet)} — ${awake ? 'awake: an ask is waiting' : 'asleep: no ask is waiting'}`;
  return (
    <BareButton
      usage={tabUsage('pets')}
      className={classes('cn-gl-perch', awake && 'cn-gl-perch-awake')}
      title={said}
      aria-label={`${said}. Open the Pets page`}
      onClick={() => actions.openTab('pets')}
    >
      <span className="cn-gl-perch-pet" aria-hidden="true">
        <SpeciesSprite
          species={pet.species}
          rarity={pet.rarity}
          stage={pet.stage}
          seed={pet.seed}
          size={30}
          asleep={!awake}
        />
      </span>
      {!awake && (
        <svg className="cn-gl-perch-zs" aria-hidden="true" width="14" height="12" viewBox="0 0 14 12">
          <path d="M8 6H12L8 11H12" />
          <path d="M1 1H6L1 7H6" />
        </svg>
      )}
      <i className="cn-gl-planks" />
    </BareButton>
  );
}
