import type { JSX } from 'react';
import type { CockpitActions } from '../cockpit/actions.js';
import type { SourceView } from '../cockpit/orchPlace.js';
import type { CockpitView } from '../view/viewModel.js';
import { GuidanceList } from './guidanceList.js';
import { HistoryView } from './HistoryView.js';
import { InboxPage } from './InboxPage.js';
import { ReadsView } from './ReadsView.js';
import { StepInList } from './stepInList.js';
import { Segmented } from './segmented.js';
import { SignalsView } from './SignalsView.js';
import { Page } from '../components/Page.js';

// → docs/spec/inbox.md#the-sources-tab

const LABEL: Record<SourceView, string> = {
  inbox: 'Inbox',
  signals: 'Signals',
  reads: 'Reads',
  decisions: 'Decisions',
  'step-ins': 'Step‑ins',
  history: 'History',
};

/** What the harness reads: what the operator drops in, the signals it keeps, and the reads behind them. */
export function SourcesPage({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const views: SourceView[] = view.state.config.discussions
    ? ['inbox', 'signals', 'reads', 'decisions', 'step-ins', 'history']
    : ['signals', 'reads', 'decisions', 'step-ins', 'history'];
  const shown = views.find((v) => v === view.sourceView) ?? views[0]!;
  return (
    <Page
      title="Sources"
      width="reading"
      className="src"
      blurb="Everything the harness reads to decide what the right work is, and what it decided from it."
      actions={
        <Segmented
          label="Source"
          segments={views.map((v) => ({ value: v, label: LABEL[v] }))}
          value={shown}
          onPick={actions.openSources}
        />
      }
    >
      {shown === 'inbox' && <InboxPage view={view} />}
      {shown === 'signals' && <SignalsView now={view.now} />}
      {shown === 'reads' && <ReadsView now={view.now} />}
      {shown === 'decisions' && <GuidanceList goal={null} now={view.now} />}
      {shown === 'step-ins' && <StepInList now={view.now} />}
      {shown === 'history' && <HistoryView now={view.now} />}
    </Page>
  );
}
