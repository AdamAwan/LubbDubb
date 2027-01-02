import type { JSX } from 'react';
import type { CockpitView } from '../view/viewModel.js';
import { greeting } from '../view/greeting.js';
import { isUrgent } from '../view/needsYou.js';
import { Greeter } from '../console/goalLineFigures.js';
import { Card } from './kit.js';

// → docs/spec/needs-you.md#the-greeter

export function HomeGreeter({ view, other }: { view: CockpitView; other: boolean }): JSX.Element {
  const asks = view.needsYou.length;
  const urgent = view.needsYou.filter(isUrgent).length;
  const { connected, now } = view;
  const { paused } = view.state.control;
  const said = greeting({ now, connected, paused, asks, urgent, agents: view.live.length, other });
  return (
    <Card className="home-hello">
      <span className="home-hello-bot" aria-hidden="true">
        <Greeter mood={said.mood} asks={asks} urgent={urgent} />
        {said.mood === 'asleep' && (
          <span className="home-hello-zs">
            <i>z</i>
            <i>z</i>
            <i>z</i>
          </span>
        )}
      </span>
      <span className="home-hello-said">
        <b>{said.title}</b>
        <span className={said.urgent ? 'home-bad' : undefined}>{said.said}</span>
      </span>
    </Card>
  );
}
