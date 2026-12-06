import type { JSX } from 'react';
import type { CockpitActions } from '../cockpit/actions.js';
import type { FeatureSupervisorLine, ModuleSupervisorLine } from '../types.js';
import type { CockpitView } from '../view/viewModel.js';
import { supervisorTree, type SupervisorNode, type WakeState } from '../view/orchestrator.js';
import { BareButton } from './button.js';
import { Ref } from './refs.js';

// → docs/spec/06-feed.md#the-orchestrator-tab

const STATE_WORD: Record<WakeState, string> = {
  waking: 'waking',
  failing: 'failing',
  'over-budget': 'over budget',
  queued: 'news waiting',
  idle: 'idle',
};

function nodeName(n: SupervisorNode, view: CockpitView): string {
  if (n.kind === 'fleet') return 'The fleet';
  if (n.kind === 'module') return (n.line as ModuleSupervisorLine).name;
  if (n.kind === 'feature') return (n.line as FeatureSupervisorLine).title ?? `Feature #${n.line.goal}`;
  return view.state.world.issues.find((i) => i.number === n.line.goal)?.title ?? `Goal #${n.line.goal}`;
}

function TreeRow({ n, view, actions }: { n: SupervisorNode; view: CockpitView; actions: CockpitActions }): JSX.Element {
  const on = view.feedGoal === n.line.goal;
  const name = nodeName(n, view);
  return (
    <li className={`orc-tree-item orc-tree-${n.kind}`}>
      <span className={on ? 'orc-tree-row cn-on' : 'orc-tree-row'}>
        <i className={`orc-tree-dot orc-tree-${n.state}`} aria-hidden="true" />
        <BareButton
          usage="orchestrator.filter"
          className="orc-tree-name"
          aria-pressed={on}
          title={`${name} — ${STATE_WORD[n.state]}`}
          onClick={() => actions.filterFeed(n.line.goal)}
        >
          <span className="orc-tree-label">{name}</span>
          <span className={`orc-tree-state orc-tree-${n.state}`}>{STATE_WORD[n.state]}</span>
        </BareButton>
        {(n.kind === 'goal' || n.kind === 'feature') && (
          <span className="cn-refs">
            <Ref to={`issue:${n.line.goal}`} />
          </span>
        )}
      </span>
      {n.children.length > 0 && (
        <ul className="orc-tree orc-tree-nested">
          {n.children.map((c) => (
            <TreeRow key={c.line.goal} n={c} view={view} actions={actions} />
          ))}
        </ul>
      )}
    </li>
  );
}

export function SupervisorTreeNav({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const tree = supervisorTree(view.state.supervisor);
  const all = view.feedGoal === null;
  return (
    <nav className="cn-card orc-nav" aria-label="Supervisors">
      <BareButton
        usage="orchestrator.filter"
        className={all ? 'orc-tree-name cn-on' : 'orc-tree-name'}
        aria-pressed={all}
        onClick={() => actions.filterFeed(null)}
      >
        All supervisors
      </BareButton>
      <ul className="orc-tree">{tree.fleet !== null && <TreeRow n={tree.fleet} view={view} actions={actions} />}</ul>
      {tree.modules.length > 0 && (
        <>
          <h3 className="orc-nav-head">By module</h3>
          <ul className="orc-tree">
            {tree.modules.map((n) => (
              <TreeRow key={n.line.goal} n={n} view={view} actions={actions} />
            ))}
          </ul>
        </>
      )}
      {tree.loose.length > 0 && (
        <>
          <h3 className="orc-nav-head">{tree.modules.length > 0 ? 'In no module' : 'By feature'}</h3>
          <ul className="orc-tree">
            {tree.loose.map((n) => (
              <TreeRow key={n.line.goal} n={n} view={view} actions={actions} />
            ))}
          </ul>
        </>
      )}
      {tree.fleet === null && tree.modules.length === 0 && tree.loose.length === 0 && (
        <p className="empty">No supervisor has been born yet. One is, with each watched goal’s first event.</p>
      )}
    </nav>
  );
}
