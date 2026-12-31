import type { CockpitView } from '../view/viewModel.js';
import type { CockpitActions } from '../cockpit/actions.js';
import { isProposed } from '../view/watchChecks.js';
import { PlanModal } from './PlanModal.js';

// → docs/spec/cockpit.md#the-plan-sheet

export function PlanPage({ view, actions }: { view: CockpitView; actions: CockpitActions }) {
  const state = view.state;
  const viewedPlan = (state.plans ?? []).find((p) => p.id === view.viewingPlan) ?? null;
  if (!viewedPlan) return null;
  const proposal = (state.proposals ?? []).find((p) => p.kind === 'plan' && p.ref === `${viewedPlan.originRef}:plan`);
  // A plan written again is asked about again, and nothing picked on the last one answers it.
  const key = `${viewedPlan.id}:${proposal?.id ?? ''}`;
  return <PlanView key={key} plan={viewedPlan} proposal={proposal} view={view} actions={actions} />;
}

function PlanView({
  plan: viewedPlan,
  proposal,
  view,
  actions,
}: {
  plan: NonNullable<CockpitView['state']['plans']>[number];
  proposal: NonNullable<CockpitView['state']['proposals']>[number] | undefined;
  view: CockpitView;
  actions: CockpitActions;
}) {
  const state = view.state;
  return (
    <PlanModal
      plan={viewedPlan}
      parts={(state.planParts ?? []).filter((p) => p.planId === viewedPlan.id).sort((a, b) => a.seq - b.seq)}
      atoms={(state.planAtoms ?? []).filter((a) => a.planId === viewedPlan.id)}
      checks={(state.validationChecks ?? []).filter((c) => c.originRef === viewedPlan.originRef)}
      validationPlan={(state.validationPlans ?? []).find((r) => r.originRef === viewedPlan.originRef) ?? null}
      caveatAnswers={(state.planCaveatAnswers ?? []).filter((a) => a.planId === viewedPlan.id)}
      watches={(state.goalWatches ?? []).filter((w) => w.originRef === viewedPlan.originRef && !isProposed(w))}
      queries={(state.stateQueries ?? []).filter((q) => q.originRef === viewedPlan.originRef)}
      upcoming={state.upcoming?.items ?? []}
      proposal={proposal}
      spend={state.world.issues.find((i) => `issue:${i.number}` === viewedPlan.originRef)?.spend ?? null}
      planning={state.planning}
      now={view.now}
      refUrls={state.refUrls}
      onClose={() => actions.viewPlan(null)}
      onReplan={(id, fresh) => actions.replan(id, fresh)}
      onDecide={(id, verdict, note, acknowledged, answers) =>
        actions.decideProposal(id, verdict, note, acknowledged, answers)
      }
      onBackOut={(id, verdict, note) => actions.backOutProposal(id, verdict, note)}
      onOpenGoal={(ref) => actions.selectGoal(ref)}
      onPartProfile={(id, slug, profile) => actions.setPartProfile(id, slug, profile)}
      onRestartPart={(id, slug) => actions.restartPart(id, slug)}
      regrouping={view.regroupingPlan}
      onRegroupView={(on) => actions.regroupPlanView(on)}
      onRegroup={(id, groups) => actions.regroupPlan(id, groups)}
      canClosePr={state.config.canClosePr}
      profiles={state.config.profiles}
      defaultProfile={state.config.defaultProfile}
      desktopFolder={state.config.desktopFolder}
    />
  );
}
