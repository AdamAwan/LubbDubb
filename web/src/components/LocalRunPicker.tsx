import { useState, type JSX } from 'react';
import { Checkbox } from '@mantine/core';
import type { Issue, LocalRunRefFacts, LocalRunTargetView, LocalRunView } from '../types.js';
import { AsyncButton } from './AsyncButton.js';
import { BareButton } from './button.js';
import { Ref } from './refs.js';
import { Tag } from './tag.js';
import { RefSummary } from './LocalRunReadings.js';
import { Collapsible, FoldToggle } from './collapsible.js';
import { Card } from './kit.js';
import { classes } from './classes.js';

// → docs/spec/cockpit.md

interface Pick {
  issueNumber: number;
  ref?: string;
}

/* The picker, folded while something is up. Rows rather than a `select`: what
   a row has to say does not fit in an option's label, and a choice you cannot
   see is what this panel got wrong first. */
export function GoalPicker({
  run,
  live,
  goals,
  targets,
  now,
  onStart,
}: {
  run: LocalRunView | null;
  live: boolean;
  goals: Issue[];
  targets: LocalRunTargetView[];
  now: number;
  onStart: (issueNumber: number, ref?: string) => Promise<unknown> | unknown;
}): JSX.Element {
  const [picked, setPicked] = useState<Pick | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [pickerOpen, setPickerOpen] = useState<boolean | null>(null);

  const byNumber = new Map(targets.map((t) => [t.issueNumber, t]));
  const candidates = goals.flatMap((goal) => {
    const target = byNumber.get(goal.number);
    return target === undefined ? [] : [{ goal, target }];
  });
  const rows = showAll ? candidates : candidates.filter((row) => row.target.runnable);
  const holdingBack = candidates.length - rows.length;
  const chosenFacts = factsOf(picked, byNumber);
  const runningOrigin = live && run !== null ? run.originRef : null;

  return (
    <Card className="lrun-foldcard">
      <Collapsible
        subject="local-run"
        className="lrun-fold"
        open={pickerOpen ?? !live}
        onToggle={setPickerOpen}
        title={live ? 'Run a different goal' : 'Run a goal'}
        aside={live ? <span className="kit-note">stops what is running now</span> : undefined}
      >
        <div className="lrun-pick-body">
          {(holdingBack > 0 || showAll) && (
            <Checkbox
              size="xs"
              radius="sm"
              className="lrun-filter"
              label="Show every goal"
              checked={showAll}
              onChange={(e) => setShowAll(e.target.checked)}
            />
          )}

          {rows.length === 0 && <p className="lrun-note">{emptyPickerNote(holdingBack, goals.length)}</p>}

          {rows.map(({ goal, target }) => (
            <GoalRow
              key={goal.number}
              goal={goal}
              target={target}
              now={now}
              running={runningOrigin === target.originRef}
              picked={picked?.issueNumber === goal.number ? picked : null}
              expanded={expanded === goal.number}
              onPick={(ref) =>
                setPicked(ref === undefined ? { issueNumber: goal.number } : { issueNumber: goal.number, ref })
              }
              onExpand={() => setExpanded(expanded === goal.number ? null : goal.number)}
            />
          ))}

          {/* The Start button appears with a choice, not before it: a disabled "Pick a
            goal" is a control that cannot be used, standing where the instruction
            should be. The rows are the instruction. */}
          {picked !== null && chosenFacts !== null && (
            <StartRow picked={picked} chosen={chosenFacts.ref} live={live} onStart={onStart} />
          )}
        </div>
      </Collapsible>
    </Card>
  );
}

function StartRow({
  picked,
  chosen,
  live,
  onStart,
}: {
  picked: Pick;
  chosen: string;
  live: boolean;
  onStart: (issueNumber: number, ref?: string) => Promise<unknown> | unknown;
}): JSX.Element {
  return (
    <div className="lrun-go">
      <AsyncButton
        tone="primary"
        usage={{ counted: 'local-run.create' }}
        onClick={() => onStart(picked.issueNumber, picked.ref)}
      >
        {`${live ? 'Swap to' : 'Start'} #${String(picked.issueNumber)}`}
      </AsyncButton>
      {/* The ref, on the button's own line: this is the last chance to see what
          is about to be checked out, and the goal number does not say it. */}
      <code className="lrun-go-ref">{chosen}</code>
    </div>
  );
}

function factsOf(picked: Pick | null, byNumber: Map<number, LocalRunTargetView>): LocalRunRefFacts | null {
  const chosen = picked === null ? null : (byNumber.get(picked.issueNumber) ?? null);
  if (chosen === null) return null;
  if (picked?.ref === undefined) return chosen.target;
  return chosen.options.find((o) => o.option.ref === picked.ref)?.facts ?? chosen.target;
}

function emptyPickerNote(holdingBack: number, goalCount: number): string {
  if (holdingBack > 0)
    return `No goal has a branch of its own yet. ${String(holdingBack)} would run the integration branch — tick “Show every goal” to pick one.`;
  if (goalCount === 0) return 'The cockpit is not drawing any goals yet, so there is nothing to run.';
  return 'None of these goals has anywhere to run yet.';
}

function GoalRow({
  goal,
  target,
  now,
  running,
  picked,
  expanded,
  onPick,
  onExpand,
}: {
  goal: Issue;
  target: LocalRunTargetView;
  now: number;
  running: boolean;
  picked: Pick | null;
  expanded: boolean;
  onPick: (ref?: string) => void;
  onExpand: () => void;
}): JSX.Element {
  const others = target.options.filter((o) => o.option.ref !== target.target.ref);
  return (
    <div className={classes('lrun-row', picked !== null && 'on')}>
      <div className="lrun-row-top">
        {/* The row's name is the control; its refs sit beside it. One click
            cannot have two destinations. */}
        <BareButton
          usage="local-run.filter"
          className="lrun-row-pick"
          onClick={() => onPick()}
          aria-pressed={picked !== null && picked.ref === undefined}
        >
          <span className="lrun-row-name">
            #{goal.number} {goal.title}
          </span>
          <RefSummary facts={target.target} now={now} />
        </BareButton>
        <span className="lrun-refs">
          {running && <Tag tone="green">Running</Tag>}
          <Ref to={target.originRef} />
          {target.target.pr !== null && <Ref to={`pr:${String(target.target.pr.number)}`} />}
        </span>
      </div>

      {others.length > 0 && (
        <FoldToggle
          subject="local-run"
          className="lrun-more"
          open={expanded}
          onToggle={onExpand}
          label={`Run another part (${String(others.length)})`}
          hint={false}
        />
      )}
      {expanded &&
        others.map(({ option, facts }) => (
          <div className="lrun-row-top lrun-sub" key={option.ref}>
            <BareButton
              usage="local-run.filter"
              className="lrun-row-pick"
              onClick={() => onPick(option.ref)}
              aria-pressed={picked !== null && picked.ref === option.ref}
            >
              <span className="lrun-row-name">
                {option.part === null
                  ? 'The goal’s own branch'
                  : `Part ${String(option.part.seq)} · ${option.part.title}`}
              </span>
              <RefSummary facts={facts} now={now} />
            </BareButton>
            <span className="lrun-refs">{facts.pr !== null && <Ref to={`pr:${String(facts.pr.number)}`} />}</span>
          </div>
        ))}
    </div>
  );
}
