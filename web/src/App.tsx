import { ListenRouteProvider } from './components/listenRoute.js';
import { UnauthorizedError } from './api.js';
import { useCockpit } from './cockpit/useCockpit.js';
import { ConsoleRoot } from './console/ConsoleRoot.js';
import { AgentDrawer } from './components/AgentDrawer.js';
import { HatchModal } from './components/HatchModal.js';
import { RetroModal } from './components/RetroModal.js';
import { ScratchpadModal } from './components/ScratchpadModal.js';
import { RefLinks } from './components/refs.js';
import { Kit } from './components/kit.js';
import { Search } from './components/SearchModal.js';
import { hasPrPage } from './view/prPage.js';
import { goalIssue, standsFor } from './view/goalRefs.js';
import type { CockpitView } from './view/viewModel.js';
import type { CockpitActions } from './cockpit/actions.js';
import { useAgentOutput } from './cockpit/liveFeed.js';

// → docs/spec/cockpit.md

function LockedOut({ error }: { error: UnauthorizedError }) {
  return (
    <div className="loading locked-out">
      <h1>{error.message}</h1>
      {error.status === 403 ? (
        <p>
          The harness refused this request&apos;s origin. Open the cockpit on <code>localhost</code> or{' '}
          <code>127.0.0.1</code> — a different hostname pointing at this machine is refused on purpose.
        </p>
      ) : (
        <p>
          Open the tokenised link the harness printed at startup — the <code>[lubbdubb] open the cockpit: …</code> line
          in its terminal. The token is stored per browser, so this is a one-off per machine.
        </p>
      )}
      <p className="muted">
        Running <code>npm start</code> again prints the same link; the token is reused across restarts.
      </p>
    </div>
  );
}

export function App() {
  const status = useCockpit();

  if (status.kind === 'denied') return <LockedOut error={status.error} />;
  if (status.kind === 'loading') return <div className="loading">Connecting to the cockpit…</div>;

  const state = status.view.state;
  const openAgent = status.view.selectedAgent;

  return (
    <Kit root>
      <RefLinks
        refUrls={state.refUrls}
        openGoal={(ref) => status.actions.selectGoal(ref)}
        hasGoal={(ref) => goalIssue(state, ref) !== undefined}
        openPr={(prNumber) => status.actions.selectPr(prNumber)}
        hasPr={(prNumber) => hasPrPage(state, prNumber)}
      >
        <ListenRouteProvider listener={state.listener} send={status.actions.listenSend}>
          <ConsoleRoot view={status.view} actions={status.actions} />
          {openAgent && <OpenAgent agent={openAgent} view={status.view} actions={status.actions} />}
          {status.view.viewingRetro && (
            <RetroModal issueRef={status.view.viewingRetro} onClose={() => status.actions.viewRetro(null)} />
          )}
          {/* The collection goes in whole and the modal finds its own pet in it. A
          conditional here would unmount the ceremony the first time a snapshot
          arrived without that row, and a remount starts the wobble again. */}
          {state.pets !== null && status.view.hatching !== null && (
            <HatchModal
              petId={status.view.hatching}
              pets={state.pets.pets}
              onOpen={(id) => status.actions.openPet(id)}
              onClose={() => status.actions.hatchEgg(null)}
            />
          )}
          {status.view.viewingScratchpad && (
            <ScratchpadModal
              issueRef={status.view.viewingScratchpad}
              onClose={() => status.actions.viewScratchpad(null)}
            />
          )}
          <Search view={status.view} actions={status.actions} />
        </ListenRouteProvider>
      </RefLinks>
    </Kit>
  );
}

function OpenAgent({
  agent,
  view,
  actions,
}: {
  agent: NonNullable<CockpitView['selectedAgent']>;
  view: CockpitView;
  actions: CockpitActions;
}) {
  const state = view.state;
  const live = useAgentOutput(agent.id);
  return (
    <AgentDrawer
      agent={agent}
      task={view.taskFor(agent)}
      originStandsFor={standsFor(state, view.taskFor(agent)?.originRef ?? null)}
      refUrls={state.refUrls}
      live={live}
      flags={view.flagsByAgent.get(agent.id)}
      artifactUrls={state.artifactUrls ?? {}}
      limitParked={view.limitParked.has(agent.id)}
      onClose={() => actions.select(null)}
      onRespond={(text) => actions.respondAgent(agent.id, text)}
      onKill={() => actions.killAgent(agent.id)}
      onComplete={() => actions.completeAgent(agent.id)}
      onInterrupt={() => actions.interruptAgent(agent.id)}
      onResume={() => actions.resumeAgent(agent.id)}
      profiles={state.config.profiles}
      onLift={(profile) => actions.liftAgentProfile(agent.id, profile)}
      onTrace={agent.taskId === null ? undefined : () => actions.openTrace(`task:${agent.taskId}`)}
    />
  );
}
