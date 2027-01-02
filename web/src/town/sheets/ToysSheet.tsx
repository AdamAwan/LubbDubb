import { useEffect, useRef, useState, type JSX } from 'react';
import { Confetti, still } from '../../console/confetti.js';
import { AsyncButton } from '../../components/AsyncButton.js';
import { Notice } from '../../components/notice.js';
import type { ToyId, TownView } from '../../types.js';
import { plural } from '../../view/plural.js';
import { toyMachineArt } from '../art/square.js';
import { toyArt } from '../art/toys.js';
import { once } from '../Drawn.js';
import { Cogs, Picture, Purse, Sheet, moreCogs, useAct, type SheetProps } from './parts.js';

// → docs/spec/robot-town.md#the-toy-machine

const CRANK_MS = 1100;
const DROP_MS = 900;

type Phase = 'idle' | 'asking' | 'crank' | 'drop' | 'out';

/** The machine, and the ball on its way out of it. */
function Machine({ phase, toy }: { phase: Phase; toy: ToyId | null }): JSX.Element {
  const from = useRef<HTMLDivElement>(null);
  const out = phase === 'out' && toy !== null;
  return (
    <div className={`ts-stage ts-night ts-machine ${phase === 'crank' ? 'ts-cranking' : ''}`}>
      <Picture of={toyMachineArt({ crank: phase === 'crank' })} label="The toy machine" />
      <div ref={from} className="ts-tray">
        {phase === 'drop' && <i className="ts-ball" aria-hidden="true" />}
        {out && <Picture className="ts-prize" of={toyArt(toy)} />}
      </div>
      {out && !still() && <Confetti from={from} />}
    </div>
  );
}

function Go({ town, busy, onGo }: { town: TownView; busy: boolean; onGo: () => Promise<void> }): JSX.Element {
  const { set, cogs } = town.shop.toys;
  const free = town.freeGoes > 0;
  const short = !free && town.cogs < cogs;
  if (set === null && !free) return <p>There is nothing left to win for now.</p>;
  const says = set === null ? `Swap a free go for ${cogs} cogs` : free ? 'Use a free go' : `Have a go, ${cogs} cogs`;
  return (
    <>
      <AsyncButton usage="town.spend" tone="primary" disabled={busy || short} onClick={onGo}>
        {says}
      </AsyncButton>
      {short && <p>{moreCogs(cogs, town.cogs)}. Every goal that finishes brings a free go too.</p>}
    </>
  );
}

function SetCard({ town }: { town: TownView }): JSX.Element {
  const { set, cogs } = town.shop.toys;
  if (set === null)
    return (
      <div className="ts-facts">
        <p>
          <b>Every toy in every set is out.</b>
        </p>
        <p>A free go is worth {plural(cogs, 'cog')} instead.</p>
      </div>
    );
  return (
    <div className="ts-facts">
      <p>
        <b>
          Set {set.number}: {set.name}
        </b>
      </p>
      <p>
        {set.left} of {set.of} toys left
      </p>
      <p>Never the same one twice</p>
      <p>
        A go costs <Cogs n={cogs} />, unless it is a free one
      </p>
    </div>
  );
}

/** Waits for the crank and the ball before it says what came out. With reduced motion there is no wait. */
function useReveal(): {
  phase: Phase;
  toy: ToyId | null;
  begin: () => void;
  stop: () => void;
  show: (toy: ToyId | null) => void;
} {
  const [phase, setPhase] = useState<Phase>('idle');
  const [toy, setToy] = useState<ToyId | null>(null);
  useEffect(() => {
    if (phase !== 'crank' && phase !== 'drop') return;
    const next = setTimeout(() => setPhase(phase === 'crank' ? 'drop' : 'out'), phase === 'crank' ? CRANK_MS : DROP_MS);
    return () => clearTimeout(next);
  }, [phase]);
  return {
    phase,
    toy,
    begin: () => setPhase('asking'),
    stop: () => setPhase('idle'),
    show: (won) => {
      setToy(won);
      setPhase(won === null || still() ? 'out' : 'crank');
    },
  };
}

export function ToysSheet({ town: live, actions, onOpen }: SheetProps): JSX.Element {
  const { refusal, run } = useAct();
  const { phase, toy, begin, stop, show } = useReveal();
  const before = useRef(live);
  const settled = phase === 'idle' || phase === 'out';
  const town = settled ? live : before.current;
  const go = async (): Promise<void> => {
    before.current = live;
    begin();
    const won = await run(() => actions.toy());
    if (won === null) stop();
    else show(won.toy);
  };
  const name = live.shop.toys.owned.find((each) => each.id === toy)?.name;
  return (
    <Sheet
      title="Toy machine"
      beside={<Purse cogs={town.cogs} freeGoes={town.freeGoes} />}
      refusal={refusal}
      onClose={() => onOpen(null)}
    >
      <div className="ts-split">
        <Machine phase={phase} toy={toy} />
        <div className="ts-side">
          <SetCard town={town} />
          <div className="ts-till">
            <Go town={town} busy={!settled} onGo={go} />
          </div>
          <div aria-live="polite">
            {phase === 'out' &&
              (toy === null ? (
                <Notice tone="green">Every set is out, so that go became {plural(town.shop.toys.cogs, 'cog')}.</Notice>
              ) : (
                <p className="ts-won">{name ?? 'A new toy'}! It is out in the town now.</p>
              ))}
          </div>
        </div>
      </div>
      <h4>Toys in town</h4>
      {town.shop.toys.owned.length === 0 ? (
        <p className="ts-dim">None yet.</p>
      ) : (
        <ul className="ts-toys">
          {town.shop.toys.owned.map((each) => (
            <li key={each.id}>
              <Picture of={once(`sheet toy ${each.id}`, () => toyArt(each.id))} />
              <span>{each.name}</span>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}
