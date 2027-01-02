import { useState, type JSX } from 'react';
import { NativeSelect, Tabs } from '@mantine/core';
import { logControl } from '../../cockpit/usage.js';
import { AsyncButton } from '../../components/AsyncButton.js';
import { BareButton } from '../../components/button.js';
import type { OutfitId, TownRobotView, TownShop, TownView, Trade } from '../../types.js';
import { robotArt } from '../art/crew.js';
import { once } from '../Drawn.js';
import { PLAIN, TRADES, tradeOf } from './names.js';
import { Cogs, Picture, Purse, Sheet, moreCogs, useAct, type SheetProps } from './parts.js';

// → docs/spec/robot-town.md#the-sheets

type Outfit = TownShop['outfits'][number];

function Cards({
  outfits,
  tried,
  onTry,
}: {
  outfits: readonly Outfit[];
  tried: OutfitId;
  onTry: (id: OutfitId) => void;
}): JSX.Element {
  return (
    <ul className="ts-outfits">
      {outfits.map((outfit) => (
        <li key={outfit.id}>
          <BareButton
            usage="town.expand"
            className="ts-tile ts-outfit"
            aria-pressed={outfit.id === tried}
            onClick={() => onTry(outfit.id)}
          >
            <Picture
              of={once(`sheet robot ${outfit.trade} ${outfit.id}`, () =>
                robotArt({ trade: outfit.trade, outfit: outfit.id }, 'stand'),
              )}
            />
            <span>
              <b>{outfit.name}</b>
              {outfit.owned ? <em>Yours</em> : <Cogs n={outfit.cogs} />}
            </span>
          </BareButton>
        </li>
      ))}
    </ul>
  );
}

function Till({
  robot,
  outfit,
  cogs,
  busy,
  onTake,
}: {
  robot: TownRobotView | null;
  outfit: Outfit;
  cogs: number;
  busy: boolean;
  onTake: () => Promise<void>;
}): JSX.Element {
  const short = !outfit.owned && outfit.cogs > cogs;
  if (robot === null) return <p className="ts-dim">No {tradeOf(outfit.trade).name.toLowerCase()} lives in town yet.</p>;
  if (robot.outfit === outfit.id) return <p>{robot.name} is wearing this.</p>;
  return (
    <>
      <AsyncButton
        usage={outfit.owned ? 'town.edit' : 'town.spend'}
        tone="primary"
        disabled={busy || short}
        onClick={onTake}
      >
        {outfit.owned ? 'Wear it' : `Buy and wear, ${outfit.cogs} cogs`}
      </AsyncButton>
      {short && <p>{moreCogs(outfit.cogs, cogs)}.</p>}
    </>
  );
}

interface Fitting {
  trade: Trade;
  robot: TownRobotView | null;
  outfits: Outfit[];
  outfit: Outfit | undefined;
  onTry: (id: OutfitId) => void;
  /** Turns to one robot, or to the first who does a trade. */
  serve: (to: { robot: number } | { trade: Trade }) => void;
}

/** Who is being dressed, and what they have on in the mirror. */
function useFitting(town: TownView, dressing: number | null, onDressing: (robot: number | null) => void): Fitting {
  const asked = town.crew.find((each) => each.id === dressing) ?? town.crew[0];
  const [trade, setTrade] = useState<Trade>(asked?.trade ?? 'builder');
  const [trying, setTrying] = useState<OutfitId | null>(null);
  const first = (its: Trade): TownRobotView | null => town.crew.find((each) => each.trade === its) ?? null;
  const robot = asked?.trade === trade ? asked : first(trade);
  const outfits = town.shop.outfits.filter((each) => each.trade === trade);
  const wanted = trying ?? robot?.outfit ?? PLAIN[trade];
  return {
    trade,
    robot,
    outfits,
    outfit: outfits.find((each) => each.id === wanted) ?? outfits[0],
    onTry: setTrying,
    serve: (to) => {
      const next = 'robot' in to ? (town.crew.find((each) => each.id === to.robot) ?? null) : first(to.trade);
      setTrade('trade' in to ? to.trade : (next?.trade ?? trade));
      setTrying(null);
      onDressing(next?.id ?? null);
    },
  };
}

function Mirror({
  town,
  fitting,
  busy,
  onTake,
}: {
  town: TownView;
  fitting: Fitting;
  busy: boolean;
  onTake: () => Promise<void>;
}): JSX.Element {
  const { trade, robot, outfit, serve } = fitting;
  return (
    <div className="ts-mirror">
      {outfit !== undefined && (
        <Picture
          of={robotArt({ trade, outfit: outfit.id }, robot?.outfit === outfit.id ? 'cheer' : 'stand')}
          label={`${robot?.name ?? tradeOf(trade).name} in the ${outfit.name} outfit`}
        />
      )}
      <NativeSelect
        label="Dressing"
        value={robot?.id ?? ''}
        disabled={busy || robot === null}
        data={town.crew.map((each) => ({
          value: String(each.id),
          label: `${each.name}, ${tradeOf(each.trade).name.toLowerCase()}`,
        }))}
        onChange={(event) => serve({ robot: Number(event.target.value) })}
      />
      <div className="ts-till" aria-live="polite">
        {outfit !== undefined && <Till robot={robot} outfit={outfit} cogs={town.cogs} busy={busy} onTake={onTake} />}
      </div>
    </div>
  );
}

function TradeTabs({ trade, onTrade }: { trade: Trade; onTrade: (trade: Trade) => void }): JSX.Element {
  return (
    <Tabs
      value={trade}
      onChange={(value) => {
        const its = TRADES.find((each) => each.trade === value)?.trade;
        if (its === undefined || its === trade) return;
        logControl('town.expand');
        onTrade(its);
      }}
    >
      <Tabs.List className="kit-tabs" aria-label="Trades">
        {TRADES.map((each) => (
          <Tabs.Tab key={each.trade} value={each.trade}>
            {each.name}
          </Tabs.Tab>
        ))}
      </Tabs.List>
    </Tabs>
  );
}

export function TailorSheet({
  town,
  actions,
  onOpen,
  dressing,
  onDressing,
}: SheetProps & { dressing: number | null; onDressing: (robot: number | null) => void }): JSX.Element {
  const { busy, refusal, run } = useAct();
  const fitting = useFitting(town, dressing, onDressing);
  const { trade, robot, outfit, outfits } = fitting;
  const take = async (): Promise<void> => {
    if (robot === null || outfit === undefined) return;
    await run(async () => {
      const bought = outfit.owned ? null : await actions.buy('outfit', outfit.id);
      return bought?.ok === false ? bought : actions.dress(robot.id, outfit.id);
    });
  };
  return (
    <Sheet
      title="Tailor"
      beside={<Purse cogs={town.cogs} />}
      size="wide"
      refusal={refusal}
      onClose={() => onOpen(null)}
    >
      <div className="ts-tailor">
        <div className="ts-awning" aria-hidden="true" />
        <Mirror town={town} fitting={fitting} busy={busy} onTake={take} />
        <div className="ts-rail">
          <TradeTabs trade={trade} onTrade={(its) => fitting.serve({ trade: its })} />
          {outfit !== undefined && <Cards outfits={outfits} tried={outfit.id} onTry={fitting.onTry} />}
          <p className="ts-dim">An outfit is yours for good, and everyone in that trade can wear it.</p>
        </div>
      </div>
    </Sheet>
  );
}
