import type { ReactNode } from 'react';
import type { CockpitView } from '../view/viewModel.js';
import type { CockpitActions } from '../cockpit/actions.js';
import type { NeedRow } from '../view/needsYou.js';
import { AsyncButton } from '../components/AsyncButton.js';
import { Button, ButtonRow } from '../components/button.js';
import { Discuss, Edges } from '../components/featureOrder.js';

// → docs/spec/38-unanswered-story-order.md#on-needs-you

export function orderBody(row: NeedRow, view: CockpitView, actions: CockpitActions): ReactNode {
  if (row.subject.type !== 'feature_order') return null;
  const feature = row.subject.featureNumber;
  const sequence = (view.state.featureSequences ?? []).find(
    (s) => s.originRef === `issue:${feature}` && s.status === 'proposed',
  );
  if (sequence === undefined) return null;
  const by = view.state.config.desktopFolder || 'you';
  return (
    <>
      <p>{sequence.reason}</p>
      {sequence.unsure !== null && (
        <p className="cn-tick">
          <b>Least sure about</b> {sequence.unsure}
        </p>
      )}
      <Edges sequence={sequence} />
      <p className="cn-tick">
        {row.note} {row.note?.includes(',') ? 'wait' : 'waits'} on your answer. Accepting keeps{' '}
        {row.note?.includes(',') ? 'them' : 'it'} waiting until what the order puts first lands; running them all starts{' '}
        {row.note?.includes(',') ? 'them' : 'it'} now.
      </p>
      <ButtonRow bar>
        <AsyncButton
          tone="primary"
          usage="sequence.accept"
          onClick={() => actions.answerFeatureOrder(feature, 'accepted', by)}
        >
          Accept
        </AsyncButton>
        <AsyncButton ghost usage="sequence.reject" onClick={() => actions.answerFeatureOrder(feature, 'declined', by)}>
          Run them all
        </AsyncButton>
        <Button usage={{ counted: 'goal.view' }} onClick={() => actions.openFeature(feature)}>
          Open the Feature
        </Button>
        <Discuss feature={feature} folder={view.state.config.desktopFolder} />
      </ButtonRow>
    </>
  );
}
