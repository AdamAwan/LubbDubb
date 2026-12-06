import { useMemo, type JSX, type ReactNode } from 'react';
import type { CockpitView } from '../view/viewModel.js';
import type { CockpitActions } from '../cockpit/actions.js';
import type { ListenItem } from '../types.js';
import { assignedToYou, prsOnYou, type PrOnYou } from '../view/prsOnYou.js';
import type { NeedRow } from '../view/needsYou.js';
import { asksByPr } from '../view/goalLine.js';
import { tabUsage } from '../cockpit/usage.js';
import { BareButton } from '../components/button.js';
import { goalPrCards, PrCards } from './PrCards.js';
import { ClaudeButton, ListenerStatus, SentLine } from './listenControls.js';

// → docs/spec/11-needs-you.md#pull-requests

export function PullRequestsPage({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const pullRequests = view.state.world.pullRequests;
  const prs = useMemo(() => prsOnYou(pullRequests), [pullRequests]);
  const byPr = asksByPr(view.needsYou);
  const assigned: PrOnYou[] = [];
  const own: PrOnYou[] = [];
  for (const row of prs) (assignedToYou(row.pr) ? assigned : own).push(row);
  const box = { view, actions, byPr };
  return (
    <div className="cn-ny cn-prs">
      <header className="cn-ny-head">
        <h2>Pull requests</h2>
        <span className="cn-ny-counts">{prs.length} waiting on you</span>
        <ListenerStatus asks={view.needsYou} listener={view.state.listener} folder={view.state.config.desktopFolder} />
      </header>
      <div className="cn-prs-cols">
        <PrBox title="Assigned to you" empty="Nobody has asked you to review anything." prs={assigned} {...box} />
        <PrBox
          title="Your pull requests"
          empty="None of yours or the fleet’s is waiting on you."
          prs={own}
          {...box}
          tail={
            pullRequests.length > 0 && (
              <BareButton
                usage={tabUsage('inflight')}
                className="cn-ny-all"
                onClick={() => {
                  actions.selectGoal(null);
                  actions.openTab('inflight');
                }}
              >
                All {pullRequests.length} open →
              </BareButton>
            )
          }
        />
      </div>
    </div>
  );
}

function PrBox({
  title,
  empty,
  prs,
  view,
  actions,
  byPr,
  tail,
}: {
  title: string;
  empty: string;
  prs: readonly PrOnYou[];
  view: CockpitView;
  actions: CockpitActions;
  byPr: ReadonlyMap<number, NeedRow>;
  tail?: ReactNode;
}): JSX.Element {
  const cards = goalPrCards(
    prs.map(({ pr }) => pr),
    view,
  ).map((card) => {
    const item: ListenItem = { kind: 'pr', number: card.pr.number };
    const ask = byPr.get(card.pr.number);
    return {
      ...card,
      ...(ask === undefined
        ? {}
        : { open: { go: () => actions.openAsk(ask.id), title: `${card.pr.title} — open its ask on Needs you` } }),
      action: <ClaudeButton item={item} view={view} actions={actions} compact />,
      below: <SentLine item={item} view={view} />,
    };
  });
  return (
    <section className="cn-card cn-ny-prbox">
      <h3>
        {title} <i className="cn-n">{prs.length}</i>
        {tail}
      </h3>
      {prs.length === 0 ? (
        <p className="cn-empty">{empty}</p>
      ) : (
        <PrCards cards={cards} view={view} actions={actions} ghosts />
      )}
    </section>
  );
}
