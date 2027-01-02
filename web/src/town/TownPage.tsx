import { useCallback, type JSX } from 'react';
import type { TownGlance, TownView } from '../types.js';
import type { CockpitActions } from '../cockpit/actions.js';
import { Button } from '../components/button.js';
import { Notice } from '../components/notice.js';
import { Page } from '../components/Page.js';
import type { CockpitView } from '../view/viewModel.js';
import { TownCrew, TownHud } from './hud.js';
import type { TownOpen } from './open.js';
import { TownSheets } from './sheets/TownSheets.js';
import { TownMap } from './TownMap.js';
import { useTown, type TownActions } from './useTown.js';

// → docs/spec/robot-town.md#the-page

const TITLE = 'Robot Town';

export function TownPage({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const glance = view.state.town;
  return glance === null ? (
    <Page title={TITLE}>
      <p className="muted">There is no town on this deployment.</p>
    </Page>
  ) : (
    <ReadTown glance={glance} view={view} actions={actions} />
  );
}

function ReadTown({
  glance,
  view,
  actions,
}: {
  glance: TownGlance;
  view: CockpitView;
  actions: CockpitActions;
}): JSX.Element {
  const { town, failed, reload, actions: doing } = useTown(glance);
  const again = (
    <Button size="small" usage="town.filter" onClick={reload}>
      Try again
    </Button>
  );
  if (town === null)
    return (
      <Page title={TITLE} width="full">
        {failed ? (
          <Notice tone="red" actions={again}>
            The town could not be read.
          </Notice>
        ) : (
          <p className="muted">Reading the town…</p>
        )}
      </Page>
    );
  return (
    <Town
      town={town}
      island={view.townIsland}
      open={view.townOpen}
      actions={doing}
      setTown={actions.setTown}
      stale={
        failed ? (
          <Notice tone="amber" actions={again}>
            The town could not be read just now. This is how it last looked.
          </Notice>
        ) : null
      }
    />
  );
}

const count = (town: TownView): string =>
  town.goals === 0 ? '' : `${town.goals} ${town.goals === 1 ? 'goal' : 'goals'} finished`;

/** The page once there is a town to draw. @public seam — `test/townPage.test.ts` */
export function Town({
  town,
  island,
  open,
  actions,
  setTown,
  stale,
}: {
  town: TownView;
  island: string | null;
  open: TownOpen | null;
  actions: TownActions;
  setTown: CockpitActions['setTown'];
  stale: JSX.Element | null;
}): JSX.Element {
  const only = town.islands.length === 1 ? (town.islands[0]?.id ?? null) : null;
  const inside = only ?? (town.islands.some((each) => each.id === island) ? island : null);
  const onOpen = useCallback((townOpen: TownOpen | null) => setTown({ townOpen }), [setTown]);
  const onGo = useCallback((townIsland: string | null) => setTown({ townIsland, townOpen: null }), [setTown]);
  return (
    <Page
      title={TITLE}
      count={count(town)}
      width="full"
      className="town"
      actions={<TownHud town={town} onOpen={onOpen} />}
    >
      {stale}
      {town.goals === 0 && (
        <p className="town-new">
          No goal has finished yet. Each one that does builds something here, and a robot moves in for every five.
        </p>
      )}
      <TownMap town={town} inside={inside} open={open} onGo={onGo} onOpen={onOpen} />
      <TownCrew town={town} onOpen={onOpen} />
      <TownSheets town={town} at={inside} open={open} actions={actions} onOpen={onOpen} />
    </Page>
  );
}
