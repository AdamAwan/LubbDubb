import type { JSX } from 'react';
import type { CockpitView } from '../view/viewModel.js';
import type { CockpitActions } from '../cockpit/actions.js';
import { smallPlans } from '../view/smallPlans.js';
import { AsyncButton } from '../components/AsyncButton.js';
import { Button } from '../components/button.js';
import { PartChange } from '../components/PlanCard.js';
import { Ref } from '../components/refs.js';

// → docs/spec/needs-you.md#small-plans

export function SmallPlans({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element | null {
  const rows = smallPlans(view.state);
  if (rows.length === 0) return null;
  return (
    <section className="cn-card" aria-label="Small plans">
      <h3>
        Small plans
        <span className="cn-more">
          one small pull request each, on what is already there. Easy to change at review.
        </span>
      </h3>
      {rows.map(({ plan, part, proposalId, unlooked, noCriteria }) => (
        <div key={plan.id} className="cn-small-plan">
          <span className="cn-refs">
            <Ref to={plan.originRef} />
          </span>
          <span className="cn-small-plan-what">
            <b>{part.title}</b>
            <span className="cn-small-plan-why">
              <PartChange part={part} />
              {noCriteria && <span className="muted small">no criteria on the ticket</span>}
              {unlooked.map((label) => (
                <span key={label} className="muted small">
                  {label}
                </span>
              ))}
            </span>
          </span>
          <span className="cn-small-plan-do">
            <Button ghost size="small" usage={{ counted: 'plan.view' }} onClick={() => actions.viewPlan(plan.id)}>
              Plan
            </Button>
            <AsyncButton
              tone="primary"
              size="small"
              usage={{ counted: 'plan.accept' }}
              title="Release the plan: one agent, one branch, one pull request"
              onClick={() => actions.decideProposal(proposalId, 'accept')}
            >
              Build
            </AsyncButton>
          </span>
        </div>
      ))}
    </section>
  );
}
