import type { JSX } from 'react';
import type { CockpitActions } from '../cockpit/actions.js';
import type { SourceView } from '../cockpit/orchPlace.js';
import type { CockpitView } from '../view/viewModel.js';
import { InboxPage } from './InboxPage.js';
import { ReadsView } from './ReadsView.js';
import { Segmented } from './segmented.js';
import { SignalsView } from './SignalsView.js';

// → docs/spec/16-inbox.md#the-sources-tab

const LABEL: Record<SourceView, string> = { inbox: 'Inbox', signals: 'Signals', reads: 'Reads' };

/** What the harness reads: what the operator drops in, the signals it keeps, and the reads behind them. */
export function SourcesPage({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const views: SourceView[] = view.state.config.discussions ? ['inbox', 'signals', 'reads'] : ['signals', 'reads'];
  const shown = views.find((v) => v === view.sourceView) ?? views[0]!;
  return (
    <div className="bp src">
      <div className="orc-top">
        <div className="bp-head">
          <h2>Sources</h2>
          <p className="bp-blurb">Everything the harness reads to decide what the right work is.</p>
        </div>
        <Segmented
          label="Source"
          segments={views.map((v) => ({ value: v, label: LABEL[v] }))}
          value={shown}
          onPick={actions.openSources}
        />
      </div>
      {shown === 'inbox' && <InboxPage view={view} />}
      {shown === 'signals' && <SignalsView now={view.now} />}
      {shown === 'reads' && <ReadsView now={view.now} />}
    </div>
  );
}
