import type { JSX } from 'react';
import type { LineGoal, LineTrain } from '../view/goalLine.js';
import { Ref } from '../components/refs.js';
import { classes } from '../components/classes.js';
import { plural } from '../view/plural.js';
import { BareButton } from '../components/button.js';
import { Tag } from '../components/tag.js';

// → docs/spec/needs-you.md#owners-on-the-line

export interface Head {
  kind: 'module' | 'feature';
  /** The owner's waiting-questions key, `module:<name>` or `feature:<n>`. */
  key: string;
  /** What the operator's fold is kept under in the address; a feature's carries its module, as _No feature_ is in each. */
  fold: string;
  folded: boolean;
  y: number;
  /** How many goals are under this owner. */
  count: number;
  /** Folded, the one train its row carries for everything under it (`foldedOwner`); null while open. */
  train: LineTrain | null;
  label: string;
  ref: string | null;
  /** The feature's issue number, which opens it on the Features tab. */
  feature: number | null;
  urgent: boolean;
}

export const moduleKey = (goal: LineGoal): string => goal.module ?? '';
export const featureKey = (goal: LineGoal): string => `${moduleKey(goal)}:${String(goal.feature?.number ?? 0)}`;
/* The module's name is encoded: the address joins fold keys with commas, and a module may have one in its name. */
export const moduleFoldKey = (goal: LineGoal): string => `module:${encodeURIComponent(moduleKey(goal))}`;
export const featureFoldKey = (goal: LineGoal): string =>
  `feature:${encodeURIComponent(moduleKey(goal))}:${String(goal.feature?.number ?? 0)}`;
export const isOwnerFold = (key: string): boolean => key.startsWith('module:') || key.startsWith('feature:');

function ownerName(head: Head, onFeature: (issueNumber: number) => void): JSX.Element {
  const feature = head.feature;
  if (feature === null) return <b>{head.label}</b>;
  return (
    <BareButton
      usage={{ counted: 'goal.view' }}
      className="cn-gl-owner-open"
      title={`${head.label} — open the Feature`}
      onClick={() => onFeature(feature)}
    >
      <b>{head.label}</b>
    </BareButton>
  );
}

/** An owner's row: its stop as a square node in the tree, its name, and the questions waiting on it. */
export function OwnerLabel({
  head,
  height,
  room,
  waiting,
  onFeature,
  onFold,
}: {
  head: Head;
  height: number;
  /** What a robot on its folded row needs above the track. */
  room: number;
  waiting: number;
  onFeature: (issueNumber: number) => void;
  onFold: (key: string, open: boolean) => void;
}): JSX.Element {
  const whose = head.kind === 'module' ? 'module' : 'feature';
  return (
    <div
      className={classes(
        'cn-gl-label',
        'cn-gl-owner-label',
        `cn-gl-owner-${head.kind}`,
        waiting > 0 && 'cn-gl-owner-asks',
        head.urgent && 'cn-gl-label-urgent',
      )}
      style={{ height: height + room, paddingTop: room }}
    >
      <BareButton
        usage={head.folded ? 'escalation.expand' : 'escalation.close'}
        className={classes('cn-gl-node', head.folded && 'cn-gl-node-folded')}
        aria-expanded={!head.folded}
        aria-label={`${head.folded ? 'Show' : 'Fold'} the goals under the ${whose} ${head.label}`}
        title={`${head.folded ? 'Show' : 'Fold'} the goals under this ${whose}`}
        onClick={() => onFold(head.fold, head.folded)}
      />
      {head.ref !== null && (
        <span className="cn-refs">
          <Ref to={head.ref} />
        </span>
      )}
      {ownerName(head, onFeature)}
      {head.folded && <em className="cn-gl-owner-count">{plural(head.count, 'goal')}</em>}
      {head.urgent && (
        <Tag tone="red" fill>
          Urgent
        </Tag>
      )}
      {waiting > 0 && <Tag tone="amber">{plural(waiting, 'question')} waiting</Tag>}
    </div>
  );
}
