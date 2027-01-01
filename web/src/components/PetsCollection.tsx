import { useState } from 'react';
import { Progress, TextInput } from '@mantine/core';
import type { PetState, PetView } from '../types.js';
import { AsyncButton } from './AsyncButton.js';
import { capitalise } from '../view/capitalise.js';
import { petLabel, speciesKnown } from '../pets/reveal.js';
import { PetSprite } from './PetSprite.js';
import { relTime } from './util.js';
import { Card, CardHead } from './kit.js';
import { Button } from './button.js';
import { RarityTag } from './RarityTag.js';

// → docs/spec/cockpit.md

export function PetsCollection({
  pets,
  now,
  blended,
  onShowBlended,
  onFeed,
  onRename,
  onPlace,
  onBlend,
  onHatch,
}: {
  pets: PetState;
  now: number;
  blended: boolean;
  onShowBlended: (show: boolean) => void;
  onFeed: (id: string, beats: number) => Promise<unknown>;
  onRename: (id: string, name: string) => Promise<unknown>;
  onPlace: (id: string, placed: boolean) => Promise<unknown>;
  onBlend: (id: string) => Promise<unknown>;
  onHatch: (id: string) => void;
}) {
  const { wallet } = pets;
  const live = new Map<PetView['species'], number>();
  for (const pet of pets.pets) if (pet.dissolvedAt === null) live.set(pet.species, (live.get(pet.species) ?? 0) + 1);
  /* Drawn from the collection by default. A blended pet is a record rather than an
     animal — it cannot be fed, put out or blended again — and a shelf that leads
     with the ones already gone reads as a collection that shrank. The record is
     never deleted, so the way back to it is a control rather than a rebuild, and
     it is a `Place` so a link to the fuller shelf is one. */
  const gone = pets.pets.filter((pet) => pet.dissolvedAt !== null).length;
  const shown = blended ? pets.pets : pets.pets.filter((pet) => pet.dissolvedAt === null);
  return (
    <div className="pets">
      <Card>
        <CardHead
          title="Your pets"
          count={pets.pets.length - gone}
          note={
            <>
              <b>{wallet.balance.toLocaleString()}</b> beats to spend
            </>
          }
        >
          {gone === 0 ? undefined : <BlendedToggle gone={gone} blended={blended} onShowBlended={onShowBlended} />}
        </CardHead>
        <p className="pets-text">
          Earned {wallet.earned.toLocaleString()} from what the fleet has spent, {wallet.spent.toLocaleString()} of it
          fed to something. Beats are a rebate on money already gone — spending more to raise a pet faster is a worse
          trade than not raising it.
        </p>
      </Card>

      {pets.pets.length === 0 ? (
        <p className="muted">
          Nothing has been found yet. Eggs come from things <em>you</em> do — answering an escalation, settling a task,
          accepting a plan, landing a stack. The fleet cannot earn one however much it spends.
        </p>
      ) : shown.length === 0 ? (
        <p className="muted">
          Every pet here has been blended back into beats. Show them to read where each one came from.
        </p>
      ) : (
        <div className="pets-grid">
          {shown.map((pet) => (
            <PetCard
              key={pet.id}
              pet={pet}
              now={now}
              balance={wallet.balance}
              full={pets.pets.filter((p) => p.placed).length >= pets.slots && !pet.placed}
              slots={pets.slots}
              duplicate={(live.get(pet.species) ?? 0) > 1}
              onFeed={onFeed}
              onRename={onRename}
              onPlace={onPlace}
              onBlend={onBlend}
              onHatch={onHatch}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function BlendedToggle({
  gone,
  blended,
  onShowBlended,
}: {
  gone: number;
  blended: boolean;
  onShowBlended: (show: boolean) => void;
}) {
  return (
    <span className="pets-gone">
      <span className="kit-note">{gone} blended back into beats. Their record stays either way.</span>
      <Button usage="pet.filter" ghost size="small" aria-pressed={blended} onClick={() => onShowBlended(!blended)}>
        {blended ? 'Hide' : 'Show'} blended
      </Button>
    </span>
  );
}

type PetActions = {
  onFeed: (id: string, beats: number) => Promise<unknown>;
  onRename: (id: string, name: string) => Promise<unknown>;
  onPlace: (id: string, placed: boolean) => Promise<unknown>;
  onBlend: (id: string) => Promise<unknown>;
  onHatch: (id: string) => void;
};

type PetCardProps = PetActions & {
  pet: PetView;
  now: number;
  balance: number;
  full: boolean;
  slots: number;
  duplicate: boolean;
};

function PetCard(props: PetCardProps) {
  const { pet, now, onRename } = props;
  const [name, setName] = useState(pet.name ?? '');
  const egg = pet.openedAt === null;
  const dissolved = pet.dissolvedAt !== null;
  const flawed = pet.flaw !== null;
  return (
    <Card className={`pet-card${dissolved ? ' is-dissolved' : ''}${flawed ? ' is-flawed' : ''}`}>
      <div className="pet-frame">
        <PetSprite pet={pet} size={84} beatMs={2400} />
      </div>
      <div className="pet-name">
        {/* Through `petLabel`, never `pet.display` — the species' own name is the
            answer to a question the sprite below is still asking, and printing it
            in the box above would hand it over at the shell *and* at the
            hatchling. It comes back when the juvenile says it itself. */}
        <TextInput
          size="xs"
          value={name}
          placeholder={petLabel(pet)}
          aria-label="Name"
          onChange={(e) => setName(e.target.value)}
          onBlur={() => {
            if (name.trim() !== (pet.name ?? '')) void onRename(pet.id, name.trim());
          }}
        />
        <RarityTag rarity={pet.rarity} />
      </div>
      <PetOrigin pet={pet} now={now} />
      {dissolved ? (
        <p className="pet-blended">Blended {relTime(pet.dissolvedAt ?? pet.hatchedAt, now)} — its record stays.</p>
      ) : null}
      {pet.flaw === null ? null : (
        <p className="pet-flaw">
          <b>Does not check out</b> — {pet.flaw.note}. It stays on the shelf: nothing here is ever deleted, but it
          cannot be fed, put out or blended.
        </p>
      )}
      {/* Only `modified` says anything. `official` is the ordinary case and needs no
          badge, and `unknown` — every pet from before the stamp, and every install
          that is not a git checkout — is a shrug rather than a suspicion, so drawing
          it would turn an honest collection into a wall of warnings. */}
      {pet.provenance === 'modified' && pet.flaw === null ? (
        <p className="pet-origin">Found by a build with uncommitted changes.</p>
      ) : null}
      {egg ? null : <PetGrowth pet={pet} />}
      <div className="pet-acts">
        {/* An egg has one act and the server agrees: it cannot be fed, and it
            cannot be blended, because neither is a decision anybody can make about
            an animal they have not been shown. It can still be put out — a shell
            in the corner of the rail is the whole point of one. */}
        {egg ? (
          <>
            <Button usage="pet.expand" tone="primary" size="small" onClick={() => props.onHatch(pet.id)}>
              Open it
            </Button>
            <PlaceButton {...props} />
          </>
        ) : dissolved || flawed ? null : (
          <LiveActs {...props} />
        )}
      </div>
    </Card>
  );
}

function PetOrigin({ pet, now }: { pet: PetView; now: number }) {
  return (
    <p className="pet-origin">
      {/* The sentence carries the label, so it is the thing that can run long —
          clamped in CSS with the whole of it on hover, rather than shortened
          here, since only the layout knows how wide this card came out. */}
      <span className="pet-origin-said" title={originLine(pet)}>
        {originLine(pet)}
      </span>
      <br />
      <span className="muted">
        {relTime(pet.hatchedAt, now)}
        {/* The ref is already the whole sentence when there is no label, and
            printing it twice would say nothing. Where there is one it stays
            here, in mono, because it is what an operator quotes back at a
            database. */}
        {pet.originLabel === null ? null : (
          <>
            {' · '}
            <code className="pet-origin-ref">{pet.originRef}</code>
          </>
        )}
      </span>
    </p>
  );
}

function PetGrowth({ pet }: { pet: PetView }) {
  return (
    <>
      <Progress size="xs" value={stageFill(pet)} title={`${pet.fed.toLocaleString()} beats fed`} />
      <div className="pet-stage">
        <span>{capitalise(pet.stage)}</span>
        <span className="muted">
          {pet.beatsToNextStage === null ? 'Fully grown' : `${pet.beatsToNextStage.toLocaleString()} to go`}
        </span>
      </div>
    </>
  );
}

function PlaceButton({ pet, full, slots, onPlace }: PetCardProps) {
  return (
    <AsyncButton
      usage="pet.filter"
      ghost
      size="small"
      disabled={full}
      title={full ? `The vivarium holds ${slots} — take one out first` : undefined}
      onClick={() => onPlace(pet.id, !pet.placed)}
    >
      {pet.placed ? 'Take out' : 'Put out'}
    </AsyncButton>
  );
}

function blendRefusal(pet: PetView, duplicate: boolean): string | undefined {
  if (duplicate) return undefined;
  return speciesKnown(pet)
    ? `This is your only ${pet.display} — blending is for duplicates`
    : 'This is the only one of these you have — blending is for duplicates';
}

function LiveActs(props: PetCardProps) {
  const { pet, balance, duplicate, onFeed, onBlend } = props;
  const toNext = pet.beatsToNextStage === null ? 0 : Math.min(pet.beatsToNextStage, balance);
  return (
    <>
      <AsyncButton usage="pet.spend" size="small" disabled={balance < 100} onClick={() => onFeed(pet.id, 100)}>
        Feed 100
      </AsyncButton>
      <AsyncButton usage="pet.spend" size="small" disabled={toNext <= 0} onClick={() => onFeed(pet.id, toNext)}>
        {pet.beatsToNextStage === null ? 'Grown' : `Feed ${toNext.toLocaleString()}`}
      </AsyncButton>
      <PlaceButton {...props} />
      <AsyncButton
        usage="pet.abandon"
        ghost
        size="small"
        disabled={!duplicate}
        title={blendRefusal(pet, duplicate)}
        onClick={() => onBlend(pet.id)}
      >
        Blend
      </AsyncButton>
    </>
  );
}

function originLine(pet: PetView): string {
  if (pet.originLabel === null) {
    const bare: Record<PetView['originKind'], string> = {
      escalation: 'Found when you answered',
      'human-task': 'Found when you settled',
      plan: 'Found when you accepted',
      landing: 'Found when you landed',
      job: 'Found when you launched',
      claim: 'Found when you ruled on',
      finding: 'Found when you triaged',
      upgrade: 'Found when the harness updated itself,',
    };
    return `${bare[pet.originKind]} ${pet.originRef}`;
  }
  const said: Record<PetView['originKind'], (label: string) => string> = {
    escalation: (label) => `Found when you answered “${label}”`,
    'human-task': (label) => `Found when you settled “${label}”`,
    plan: (label) => `Found when you accepted the plan “${label}”`,
    landing: (label) => `Found when you landed the stack for ${label}`,
    job: (label) => `Found when you launched “${label}”`,
    claim: (label) => `Found when you ruled on “${label}”`,
    finding: (label) => `Found when you triaged “${label}”`,
    upgrade: (label) => `Found when the harness updated itself to ${label}`,
  };
  return said[pet.originKind](pet.originLabel);
}

function stageFill(pet: PetView): number {
  if (pet.beatsToNextStage === null) return 100;
  const target = pet.fed + pet.beatsToNextStage;
  if (target <= 0) return 2;
  return Math.max(2, Math.min(100, Math.round((pet.fed / target) * 100)));
}
