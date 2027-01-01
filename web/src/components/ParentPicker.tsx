import type { JSX } from 'react';
import { useState } from 'react';
import { NativeSelect } from '@mantine/core';
import type { CockpitView } from '../view/viewModel.js';
import type { CockpitActions } from '../cockpit/actions.js';
import type { Issue } from '../types.js';
import { AsyncButton } from './AsyncButton.js';
import { ButtonRow } from './button.js';
import { Kit } from './kit.js';
import { proposedParentTitle } from '../view/orphanGoal.js';

// → docs/spec/cockpit.md

export function ParentPicker({
  issue,
  proposed,
  view,
  actions,
}: {
  issue: Issue;
  proposed: number | null;
  view: CockpitView;
  actions: CockpitActions;
}): JSX.Element {
  const [chosen, setChosen] = useState<string>('');
  const options = view.state.world.parentCandidates.filter((c) => c.number !== issue.number);
  const proposedTitle = proposedParentTitle(view.state, proposed);
  return (
    <ButtonRow>
      {proposed !== null && (
        <AsyncButton
          usage="placement.accept"
          tone="primary"
          onClick={() => actions.setIssueParent(issue.number, proposed)}
          title={`Hang this goal off #${proposed}${proposedTitle === null ? '' : ` — ${proposedTitle}`}`}
        >
          {proposedTitle === null ? `Use #${proposed}` : `Use “${proposedTitle}”`}
        </AsyncButton>
      )}
      {options.length > 0 && (
        <>
          <Kit>
            <NativeSelect
              value={chosen}
              aria-label={proposed === null ? 'A parent for this goal' : 'A different parent'}
              onChange={(e) => setChosen(e.currentTarget.value)}
            >
              {/* The list is the whole offer where nothing was proposed, so it says so:
                "Choose another" beside no first choice names a comparison the
                operator cannot make. */}
              <option value="">{proposed === null ? 'Choose a Feature…' : 'Choose another…'}</option>
              {options.map((o) => (
                <option key={o.number} value={String(o.number)}>
                  {o.title} (#{o.number})
                </option>
              ))}
            </NativeSelect>
          </Kit>
          <AsyncButton
            usage="placement.edit"
            tone={proposed === null ? 'primary' : undefined}
            disabled={chosen === ''}
            onClick={() => actions.setIssueParent(issue.number, Number(chosen))}
            title="Hang this goal off the container you picked"
          >
            Use that one
          </AsyncButton>
        </>
      )}
      <AsyncButton
        usage="placement.reject"
        onClick={() => actions.setIssueParent(issue.number, null)}
        title="This goal belongs under nothing — stop asking"
      >
        Not applicable
      </AsyncButton>
    </ButtonRow>
  );
}
