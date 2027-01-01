import type { JSX, ReactNode } from 'react';
import type { CockpitView } from '../view/viewModel.js';
import type { CockpitActions } from '../cockpit/actions.js';
import type { GoalPageView, GoalSection } from '../view/goalPage.js';
import { goalSectionsOpen, GOAL_SECTIONS } from '../view/goalPage.js';
import { FoldToggle, type FoldSubject } from '../components/collapsible.js';
import { Card } from '../components/kit.js';

// → docs/spec/cockpit.md

export interface Fold {
  open: boolean;
  onToggle: (open: boolean) => void;
  reveal: () => void;
}

export function buildFolds(page: GoalPageView, view: CockpitView, actions: CockpitActions): Record<GoalSection, Fold> {
  const byDefault = goalSectionsOpen(page);
  const entries = GOAL_SECTIONS.map((section): [GoalSection, Fold] => {
    const open = view.goalOpen.has(section) ? true : view.goalShut.has(section) ? false : byDefault[section];
    return [
      section,
      {
        open,
        onToggle: (next) => actions.openGoalSection(section, next),
        reveal: () => {
          if (!open) actions.openGoalSection(section, true);
        },
      },
    ];
  });
  return Object.fromEntries(entries) as Record<GoalSection, Fold>;
}

/** A card on a pane. The id is what a jump scrolls to. */
export function GoalCard({
  id,
  className,
  children,
}: {
  id?: string;
  className?: string;
  children: ReactNode;
}): JSX.Element {
  const card = <Card className={className === undefined ? 'cn-gcard' : `cn-gcard ${className}`}>{children}</Card>;
  return id === undefined ? card : <div id={id}>{card}</div>;
}

export function Disclosure({
  subject,
  open,
  onToggle,
  label,
}: {
  subject: FoldSubject;
  open: boolean;
  onToggle: (open: boolean) => void;
  label: string;
}): JSX.Element {
  return <FoldToggle subject={subject} open={open} onToggle={onToggle} label={label} />;
}
