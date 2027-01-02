import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type JSX } from 'react';
import type { ThemeId, TownCard, TownView } from '../types.js';
import { BareButton } from '../components/button.js';
import { armDismiss } from '../components/Modal.js';
import { bridgeArt } from './art/ground.js';
import { seaArt } from './art/sea.js';
import { cameraOn, NARROW, type Camera } from './camera.js';
import { Drawn, once } from './Drawn.js';
import { actorsOn, IslandScene } from './IslandScene.js';
import { IslandHead, IslandNames, saidOfIsland } from './IslandView.js';
import { Lively, type Actor } from './Lively.js';
import type { TownOpen } from './open.js';
import { planOf, type IslandPlan, type TownPlan } from './plan.js';
import { useStage } from './useTown.js';

// → docs/spec/robot-town.md#the-page

const BEYOND = 900;

/** A giant's arm needs a giant at each end to hold hands with. */
const bridgeTheme = (one: IslandPlan, other: IslandPlan): ThemeId =>
  other.island.theme === 'giants' ? one.island.theme : other.island.theme;

/** The sea, the bridges and every island, in one drawing that the camera moves over. */
const World = memo(function World({
  plan,
  inside,
  cards,
  goals,
  onOpen,
}: {
  plan: TownPlan;
  inside: string | null;
  cards: readonly TownCard[];
  goals: number;
  onOpen: (open: TownOpen) => void;
}): JSX.Element {
  const { map, islands } = plan;
  const theme = islands[0]?.island.theme ?? 'seaside';
  const sea = once(`sea ${theme} ${JSON.stringify(map)}`, () => {
    const moved = map.islands.map((each) => ({ ...each, x: each.x + BEYOND, y: each.y + BEYOND }));
    return seaArt(map.width + BEYOND * 2, map.height + BEYOND * 2, theme, moved);
  });
  const at = (id: string): IslandPlan | undefined => islands.find((each) => each.island.id === id);
  return (
    <svg className="town-world tw-still" width={map.width} height={map.height} aria-hidden={inside === null}>
      <Drawn art={sea} x={-BEYOND} y={-BEYOND} />
      {islands.map((each) => (
        <Drawn key={each.island.id} art={each.ground.back} x={each.at.x} y={each.at.y} />
      ))}
      {map.bridges.map(([from, to]) => {
        const [one, other] = [at(from), at(to)];
        if (one === undefined || other === undefined) return null;
        return <Drawn key={`${from} ${to}`} art={bridgeArt(one.at, other.at, bridgeTheme(one, other))} />;
      })}
      {[...islands]
        .sort((a, b) => a.at.y - b.at.y)
        .map((each) => {
          const here = each.island.id === inside;
          return (
            <g key={each.island.id}>
              <IslandScene plan={each} cards={cards} goals={goals} onOpen={here ? onOpen : null} />
              <Drawn art={each.ground.front} x={each.at.x} y={each.at.y} />
            </g>
          );
        })}
    </svg>
  );
});

function MapIslands({
  plan,
  camera,
  onGo,
}: {
  plan: TownPlan;
  camera: Camera;
  onGo: (island: string) => void;
}): JSX.Element {
  return (
    <div className="town-islands">
      {plan.islands.map((each) => {
        const { island, at, ground } = each;
        const below = island.theme === 'giants' ? ground.bounds.y + ground.bounds.height : at.ry * 1.12;
        const style: CSSProperties = {
          left: camera.x + (at.x - at.rx * 1.08) * camera.scale,
          top: camera.y + (at.y - at.ry * 1.08) * camera.scale,
          width: at.rx * 2.16 * camera.scale,
          height: at.ry * 2.16 * camera.scale,
        };
        const said = saidOfIsland(island);
        return (
          <BareButton
            key={island.id}
            usage="town.filter"
            className="town-island"
            data-island={island.id}
            style={style}
            title={`Go to ${island.name}`}
            aria-label={`${island.name}: ${said}. Go to this island`}
            onClick={() => onGo(island.id)}
          >
            <span className="town-plate" style={{ top: (at.ry * 1.08 + below) * camera.scale }}>
              <b>{island.name}</b>
              <span>{said}</span>
            </span>
          </BareButton>
        );
      })}
    </div>
  );
}

/** Escape goes back to the map, after whatever is open over the town has had it. */
function useEscape(armed: boolean, back: () => void): void {
  const latest = useRef(back);
  useEffect(() => {
    latest.current = back;
  });
  useEffect(() => (armed ? armDismiss(() => latest.current()) : undefined), [armed]);
}

function useActors(plan: TownPlan, inside: string | null, { cards, goals }: TownView): Actor[] {
  return useMemo(
    () =>
      plan.islands
        .filter((each) => inside === null || each.island.id === inside)
        .flatMap((each) => actorsOn(each, cards, goals)),
    [plan, inside, cards, goals],
  );
}

/** The map, and the island you are on: one drawing, and where the camera is over it. */
export function TownMap({
  town,
  inside,
  open,
  onGo,
  onOpen,
}: {
  town: TownView;
  /** The island's id, or null for the map. */
  inside: string | null;
  open: TownOpen | null;
  onGo: (island: string | null) => void;
  onOpen: (open: TownOpen) => void;
}): JSX.Element {
  const stage = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const { measured, inView, ...size } = useStage(stage, { width: 1400, height: 760 });
  const narrow = size.width < NARROW;
  const plan = useMemo(() => planOf(town, narrow), [town, narrow]);
  const here = plan.islands.find((each) => each.island.id === inside) ?? null;
  const camera = cameraOn(plan, here, size, narrow);
  const alone = plan.islands.length === 1;
  useEscape(here !== null && !alone && open === null, () => onGo(null));

  const [shown, setShown] = useState(inside);
  const [moving, setMoving] = useState(false);
  if (shown !== inside) {
    setShown(inside);
    setMoving(true);
  }
  const [toy, setToy] = useState<string | null>(null);
  const actors = useActors(plan, inside, town);
  const was = useRef(inside);
  useEffect(() => {
    if (was.current === inside) return;
    const from = was.current ?? '';
    was.current = inside;
    const next = frame.current?.querySelector<HTMLElement>(
      inside !== null ? '.town-head button' : `[data-island="${CSS.escape(from)}"]`,
    );
    next?.focus({ preventScroll: !narrow });
  }, [inside, narrow]);
  useEffect(() => {
    const el = stage.current;
    if (el !== null && measured) el.scrollLeft = (camera.width - el.clientWidth) / 2;
  }, [inside, measured, camera.width]);

  return (
    <div ref={frame} className="town-frame">
      {here !== null && <IslandHead island={here.island} onBack={alone ? null : () => onGo(null)} onOpen={onOpen} />}
      <div ref={stage} className={`town-stage ${here === null ? '' : 'town-stage-in'}`}>
        <div
          className="town-canvas"
          style={{ width: camera.width, height: camera.height }}
          onPointerOver={(event) => {
            const over = event.target instanceof Element ? event.target.closest('[data-toy]') : null;
            setToy(over?.getAttribute('data-toy') ?? null);
          }}
          onPointerLeave={() => setToy(null)}
        >
          <div
            className={`town-camera ${moving ? 'town-camera-moving' : ''}`}
            style={{ transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.scale})` }}
            onTransitionEnd={(event) => {
              if (event.target === event.currentTarget) setMoving(false);
            }}
          >
            <World plan={plan} inside={here?.island.id ?? null} cards={town.cards} goals={town.goals} onOpen={onOpen} />
          </div>
          {!moving && (
            <Lively actors={actors} many={here === null ? 2 : 3} camera={camera} inView={inView} world={stage} />
          )}
          {here === null ? (
            <MapIslands plan={plan} camera={camera} onGo={onGo} />
          ) : (
            <IslandNames key={here.island.id} plan={here} camera={camera} toy={toy} />
          )}
        </div>
      </div>
    </div>
  );
}
