import { useMemo, type JSX } from 'react';
import type { CockpitView } from '../view/viewModel.js';
import type { CockpitActions } from '../cockpit/actions.js';
import type { ListenItem } from '../types.js';
import { assignedToYou, prsOnYou, type PrOnYou } from '../view/prsOnYou.js';
import type { NeedRow } from '../view/needsYou.js';
import { asksByPr } from '../view/goalLine.js';
import { goalPrCards, PrCards } from './PrCards.js';
import { ClaudeButton, ListenerStatus, SentLine } from './listenControls.js';
import { Page } from '../components/Page.js';

// → docs/spec/11-needs-you.md#pull-requests

export function PullRequestsPage({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const pullRequests = view.state.world.pullRequests;
  const prs = useMemo(() => prsOnYou(pullRequests), [pullRequests]);
  const byPr = asksByPr(view.needsYou);
  const assigned: PrOnYou[] = [];
  const own: PrOnYou[] = [];
  for (const row of prs) (assignedToYou(row.pr) ? assigned : own).push(row);
  const onYou = new Set(prs.map((row) => row.pr.number));
  const rest: PrOnYou[] = pullRequests.filter((pr) => !onYou.has(pr.number)).map((pr) => ({ pr, reasons: [] }));
  const box = { view, actions, byPr };
  return (
    <Page
      title="Pull requests"
      width="reading"
      className="cn-prs"
      count={`${prs.length} waiting on you`}
      actions={
        <ListenerStatus asks={view.needsYou} listener={view.state.listener} folder={view.state.config.desktopFolder} />
      }
    >
      <div className="cn-prs-cols">
        <PrBox title="Assigned to you" empty="Nobody has asked you to review anything." prs={assigned} {...box} />
        <PrBox title="Your pull requests" empty="None of yours or the fleet’s is waiting on you." prs={own} {...box} />
        <PrBox title="Every other open pull request" empty="Nothing else is open." prs={rest} {...box} />
      </div>
    </Page>
  );
}

function PrBox({
  title,
  empty,
  prs,
  view,
  actions,
  byPr,
}: {
  title: string;
  empty: string;
  prs: readonly PrOnYou[];
  view: CockpitView;
  actions: CockpitActions;
  byPr: ReadonlyMap<number, NeedRow>;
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
      </h3>
      {prs.length === 0 ? (
        <p className="cn-empty">{empty}</p>
      ) : (
        <PrCards cards={cards} view={view} actions={actions} ghosts />
      )}
    </section>
  );
}
