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
  if (n.kind === 'module') return `Module · ${(n.line as ModuleSupervisorLine).name}`;
  if (n.kind === 'feature') return `Feature · ${(n.line as FeatureSupervisorLine).title ?? 'untitled'}`;
  return view.state.world.issues.find((i) => i.number === n.line.goal)?.title ?? 'Goal';
}

function TreeRow({
  n,
  depth,
  view,
  actions,
}: {
  n: SupervisorNode;
  depth: number;
  view: CockpitView;
  actions: CockpitActions;
}): JSX.Element {
  const on = view.feedGoal === n.line.goal;
  return (
    <li>
      <span className={on ? 'orc-tree-row cn-on' : 'orc-tree-row'} style={{ paddingLeft: `${depth * 14}px` }}>
        <BareButton
          usage="orchestrator.filter"
          className="orc-tree-name"
          aria-pressed={on}
          onClick={() => actions.filterFeed(n.line.goal)}
        >
          {nodeName(n, view)}
        </BareButton>
        {(n.kind === 'goal' || n.kind === 'feature') && (
          <span className="cn-refs">
            <Ref to={`issue:${n.line.goal}`} />
          </span>
        )}
        <span className={`orc-tree-state orc-tree-${n.state}`}>{STATE_WORD[n.state]}</span>
      </span>
      {n.children.length > 0 && (
        <ul className="orc-tree">
          {n.children.map((c) => (
            <TreeRow key={c.line.goal} n={c} depth={depth + 1} view={view} actions={actions} />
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
        className={all ? 'orc-tree-row orc-tree-name cn-on' : 'orc-tree-row orc-tree-name'}
        aria-pressed={all}
        onClick={() => actions.filterFeed(null)}
      >
        All supervisors
      </BareButton>
      <ul className="orc-tree">
        {tree.fleet !== null && <TreeRow n={tree.fleet} depth={0} view={view} actions={actions} />}
      </ul>
      {tree.modules.length > 0 && (
        <>
          <h3 className="orc-nav-head">By module</h3>
          <ul className="orc-tree">
            {tree.modules.map((n) => (
              <TreeRow key={n.line.goal} n={n} depth={0} view={view} actions={actions} />
            ))}
          </ul>
        </>
      )}
      {tree.loose.length > 0 && (
        <>
          <h3 className="orc-nav-head">{tree.modules.length > 0 ? 'In no module' : 'By feature'}</h3>
          <ul className="orc-tree">
            {tree.loose.map((n) => (
              <TreeRow key={n.line.goal} n={n} depth={0} view={view} actions={actions} />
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
