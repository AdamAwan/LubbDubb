import type { JSX } from 'react';
import type { CockpitView } from '../view/viewModel.js';
import type { CockpitActions, ConsoleTab } from '../cockpit/actions.js';
import { tabUsage } from '../cockpit/usage.js';
import type { PrPageView } from '../view/prPage.js';
import { TAB_LABEL, TopBar } from './TopBar.js';
import { GoalPage } from './GoalPage.js';
import { PrPage } from './PrPage.js';
import { PanelShell, renderPanel } from './ConsoleRootPanels.js';

import { Overview } from './Overview.js';
import { NeedsYouPage } from './NeedsYouPage.js';
import { PullRequestsPage } from './PullRequestsPage.js';
import { FocusOverview } from './overviews/FocusOverview.js';
import { RecoveryPanel } from '../components/RecoveryPanel.js';
import { TicketsPanel } from '../components/TicketsPanel.js';
import { FeatureBoard, FeaturePage } from '../components/FeatureBoard.js';
import { Crumb, type CrumbStep } from './Crumb.js';
import { isContainerType } from '../issueGroups.js';
import { ConfigPage } from '../components/ConfigPage.js';
import { PetsPage } from '../components/PetsPage.js';
import { InsightsPage } from '../components/InsightsPage.js';
import { WatchPage } from '../components/WatchPage.js';
import { BotPrsPage } from '../components/BotPrsPage.js';
import { ReviewersPage } from './ReviewersPage.js';
import { HandledPage } from '../components/HandledPage.js';
import { SourcesPage } from '../components/SourcesPage.js';
import { HomePage } from '../components/HomePage.js';
import { OrchestratorPage } from '../components/OrchestratorPage.js';
import { AppErrorsPage } from '../components/AppErrorsPage.js';
import { Ref } from '../components/refs.js';
import { PluginBand } from './PluginBand.js';
import { ListenBand } from './listenControls.js';
import { Page } from '../components/Page.js';
import { OverviewSwitch } from './overviews/OverviewSwitch.js';

// → docs/spec/17-cockpit.md

export function ConsoleRoot({ view, actions }: { view: CockpitView; actions: CockpitActions }) {
  if (!view.connected) {
    return (
      <div className="cn">
        <TopBar view={view} actions={actions} />
        <div className="cn-offline">
          <h1>Off the air</h1>
          <p>
            The link to the harness dropped. The harness is unaffected; the console returns by itself when it
            reconnects.
          </p>
        </div>
      </div>
    );
  }

  const panel = renderPanel(view, actions);
  const beside = opensBeside(view);

  return (
    <div className="cn">
      <TopBar view={view} actions={actions} />
      <PluginBand actions={actions} />
      <ListenBand view={view} />
      {recoveryBand(view, actions)}
      {/* No queue rail: Needs you is the queue. → docs/spec/06-feed.md#navigation */}
      <div className="cn-body cn-body-railless">
        <main className="cn-sit">{beside ? tabBody(view.tab, view, actions) : situationOf(view, actions)}</main>
      </div>
      {beside && <SidePage view={view} actions={actions} />}
      {panel}
    </div>
  );
}

/** A goal or pull request opened from Needs you is drawn over it. → docs/spec/11-needs-you.md#opening-in-place */
function opensBeside(view: CockpitView): boolean {
  return view.tab === 'needs' && (view.selectedGoal !== null || view.selectedPr !== null);
}

function SidePage({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  return (
    <PanelShell
      face="side"
      heading={false}
      title="Opened over Needs you"
      closeLabel="Back to Needs you"
      closeUsage="goal.close"
      onClose={() => actions.selectGoal(null)}
    >
      <div className="cn-pbody">{situationOf(view, actions)}</div>
    </PanelShell>
  );
}

function situationOf(view: CockpitView, actions: CockpitActions): JSX.Element {
  return view.prPage !== null ? (
    <>
      <PrCrumb page={view.prPage} tab={view.tab} actions={actions} />
      <PrPage page={view.prPage} view={view} actions={actions} />
    </>
  ) : view.selectedPr !== null ? (
    <PrGone number={view.selectedPr} goalRef={view.selectedGoal} tab={view.tab} actions={actions} />
  ) : view.goalPage !== null &&
    view.state.config.featureBoard &&
    isContainerType(view.goalPage.issue, view.state.config.containerTypes) ? (
    /* A container is never worked, so its goal page has nothing to draw — its page
       is the Feature's. → docs/spec/17-cockpit.md#the-feature-page */
    <FeaturePage number={view.goalPage.issue.number} back={tabStep(view.tab, actions)} view={view} actions={actions} />
  ) : view.goalPage !== null ? (
    <>
      <Crumb
        trail={[tabStep(view.tab, actions)]}
        here={`#${view.goalPage.issue.number} ${view.goalPage.issue.title}`}
      />
      <GoalPage page={view.goalPage} view={view} actions={actions} />
    </>
  ) : view.selectedGoal !== null ? (
    <GoalGone ref_={view.selectedGoal} tab={view.tab} actions={actions} />
  ) : (
    tabBody(view.tab, view, actions)
  );
}

function recoveryBand(view: CockpitView, actions: CockpitActions): JSX.Element | null {
  return view.crashed.length > 0 ? (
    <div className="cn-recovery">
      <RecoveryPanel
        crashed={view.crashed}
        now={view.now}
        refUrls={view.state.refUrls}
        onDecide={(id, verdict) => actions.decideRecovery(id, verdict)}
      />
    </div>
  ) : null;
}

function tabBody(tab: ConsoleTab, view: CockpitView, actions: CockpitActions): JSX.Element {
  switch (tab) {
    case 'home':
      return <HomePage view={view} actions={actions} />;
    case 'overview':
      return <OverviewTab view={view} actions={actions} />;
    case 'needs':
      return <NeedsYouPage view={view} actions={actions} />;
    case 'insights':
      return <InsightsPage actions={actions} />;
    case 'tickets':
      return <TicketsTab view={view} actions={actions} />;
    default:
      return quieterTab(tab, view, actions);
  }
}

function quieterTab(
  tab: Exclude<ConsoleTab, 'home' | 'overview' | 'needs' | 'insights' | 'tickets'>,
  view: CockpitView,
  actions: CockpitActions,
): JSX.Element {
  switch (tab) {
    case 'prs':
      return <PullRequestsPage view={view} actions={actions} />;
    case 'bots':
      return <BotPrsPage now={view.now} />;
    case 'reviewers':
      return <ReviewersPage view={view} actions={actions} />;
    case 'handled':
      return <HandledPage now={view.now} />;
    case 'inbox':
      return <SourcesPage view={view} actions={actions} />;
    case 'feed':
      return <OrchestratorPage view={view} actions={actions} />;
    case 'errors':
      return <AppErrorsPage view={view} actions={actions} />;
    case 'watch':
      return <WatchPage view={view} actions={actions} />;
    case 'features':
      return view.state.config.featureBoard ? (
        <FeatureBoard view={view} actions={actions} />
      ) : (
        <Page title="Features">
          <p className="muted">This deployment has no feature board.</p>
        </Page>
      );
    case 'pets':
      return view.state.pets === null ? (
        <Page title="Pets">
          <p className="muted">Pets are hidden on this deployment.</p>
        </Page>
      ) : (
        <PetsPage pets={view.state.pets} now={view.now} blended={view.petsBlended} actions={actions} />
      );
    case 'config':
      return <ConfigPage view={view} actions={actions} />;
  }
}

function OverviewTab({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  return (
    <Page title="Overview" width="full" actions={<OverviewSwitch shape={view.overviewShape} actions={actions} />}>
      {view.overviewShape === 'focus' ? (
        <FocusOverview view={view} actions={actions} />
      ) : (
        <Overview view={view} actions={actions} />
      )}
    </Page>
  );
}

function TicketsTab({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  return (
    <TicketsPanel
      query={{
        watch: view.ticketWatch,
        tracking: view.ticketTracking,
        state: view.ticketState,
        feature: view.ticketFeature,
        group: view.ticketGroup,
        order: view.ticketOrder,
        view: view.ticketView,
        columns: view.ticketColumns,
      }}
      onQuery={(next) =>
        actions.setTicketQuery({
          ...(next.watch !== undefined ? { ticketWatch: next.watch } : {}),
          ...(next.tracking !== undefined ? { ticketTracking: next.tracking } : {}),
          ...(next.state !== undefined ? { ticketState: next.state } : {}),
          ...(next.feature !== undefined ? { ticketFeature: next.feature } : {}),
          ...(next.group !== undefined ? { ticketGroup: next.group } : {}),
          ...(next.order !== undefined ? { ticketOrder: next.order } : {}),
          ...(next.view !== undefined ? { ticketView: next.view } : {}),
          ...(next.columns !== undefined ? { ticketColumns: next.columns } : {}),
        })
      }
      view={view}
      actions={actions}
      now={view.now}
    />
  );
}

function GoalGone({ ref_, tab, actions }: { ref_: string; tab: ConsoleTab; actions: CockpitActions }): JSX.Element {
  const number = /^issue:(\d+)$/.exec(ref_)?.[1] ?? null;
  return (
    <>
      <Crumb trail={[tabStep(tab, actions)]} here={number === null ? ref_ : `#${number}`} />
      <section className="cn-gone">
        <h2>{number === null ? ref_ : `#${number}`} is not in the current world</h2>
        <p>
          The harness has a record of this item, but the last scan did not return it — so there is no plan, no run and
          no verdict to draw. That is what a closed, reassigned or untagged ticket looks like from here.
        </p>
        <span className="cn-refs">
          <Ref to={ref_} />
        </span>
      </section>
    </>
  );
}

function PrCrumb({ page, tab, actions }: { page: PrPageView; tab: ConsoleTab; actions: CockpitActions }): JSX.Element {
  const goalRef = page.goalRef;
  return (
    <Crumb
      trail={[
        tabStep(tab, actions),
        ...(page.goal !== null && goalRef !== null
          ? [
              {
                label: `#${page.goal.number} ${page.goal.title}`,
                usage: { counted: 'goal.view' } as const,
                go: () => actions.selectGoal(goalRef),
              },
            ]
          : []),
      ]}
      here={`PR #${page.pr.number}`}
    />
  );
}

function PrGone({
  number,
  goalRef,
  tab,
  actions,
}: {
  number: number;
  goalRef: string | null;
  tab: ConsoleTab;
  actions: CockpitActions;
}): JSX.Element {
  return (
    <>
      <Crumb
        trail={[
          tabStep(tab, actions),
          ...(goalRef !== null
            ? [
                {
                  label: goalLabel(goalRef),
                  usage: { counted: 'goal.view' } as const,
                  go: () => actions.selectPr(null),
                },
              ]
            : []),
        ]}
        here={`PR #${number}`}
      />
      <section className="cn-gone">
        <h2>PR #{number} is not in the current world</h2>
        <p>
          The last scan did not return this pull request — so there is no review, no check and no verdict to draw. That
          is what a pull request closed longer ago than the retention window looks like from here.
        </p>
        <span className="cn-refs">
          <Ref to={`pr:${number}`} />
        </span>
      </section>
    </>
  );
}

function tabStep(tab: ConsoleTab, actions: CockpitActions): CrumbStep {
  return { label: TAB_LABEL[tab], usage: tabUsage(tab), go: () => actions.selectGoal(null) };
}

function goalLabel(ref: string): string {
  return `#${/^issue:(\d+)$/.exec(ref)?.[1] ?? ref}`;
}
