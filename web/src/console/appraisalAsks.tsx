import type { JSX, ReactNode } from 'react';
import type { CockpitView } from '../view/viewModel.js';
import type { CockpitActions } from '../cockpit/actions.js';
import type { NeedRow } from '../view/needsYou.js';
import type { Escalation, Issue } from '../types.js';
import { AsyncButton } from '../components/AsyncButton.js';
import { DesktopLink } from '../components/DesktopLink.js';
import { ButtonRow } from '../components/button.js';
import { goalIssue } from '../view/goalRefs.js';
import { discussionPrompt, discussPrompt } from '../cockpit/desktopLink.js';
import { awaitedFindings, awaitedProfile, FINDINGS_ANSWERS } from '../view/issueAsks.js';

// → docs/spec/17-cockpit.md

function rowIssue(row: NeedRow, view: CockpitView): Issue | undefined {
  return row.goalRef === null ? undefined : goalIssue(view.state, row.goalRef);
}

export function intakeBody(row: NeedRow, view: CockpitView, actions: CockpitActions): ReactNode {
  const issue = rowIssue(row, view);
  const appraisal = issue?.appraisal;
  if (!issue || appraisal?.verdict !== 'unclear') return null;
  return (
    <>
      <p>
        <strong>The goal appraisal could not say this is workable</strong> — nothing is dispatched for it until the
        verdict moves.
      </p>
      <p className="cn-tick">“{appraisal.summary}”</p>
      <Lines items={appraisal.missing} className="cn-tick" />
      <p className="cn-tick">
        The hold clears by itself when the goal&rsquo;s own text changes, so answering those on the ticket is the other
        way out and costs no click here. Overriding says the brief is good enough as it stands.
      </p>
      <ButtonRow bar>
        <AsyncButton
          tone="primary"
          usage="intake.accept"
          onClick={() => actions.setIssueAppraisal(issue.number, 'workable')}
          title="Work it anyway — the harness stops holding pickup and runs a cycle now"
        >
          Override → workable
        </AsyncButton>
        <DesktopLink
          usage="intake.open"
          folder={view.state.config.desktopFolder}
          prompt={discussPrompt(issue.number)}
          explain="so the gaps are talked through with a session that can rewrite the ticket — the hold stands until the goal's text changes or you override it here."
        />
      </ButtonRow>
    </>
  );
}

function supervisorGoal(escalation: Escalation): number | null {
  const mark = escalation.context.supervisor;
  if (typeof mark !== 'object' || mark === null) return null;
  const { goal } = mark as Record<string, unknown>;
  return typeof goal === 'number' ? goal : null;
}

/**
 * The intake hold, drawn under the supervisor's own card on a goal held at intake: the queue raises
 * no separate intake ask while that card is open. → docs/spec/05-reaching-the-operator.md#a-card
 */
export function heldAtIntake(escalation: Escalation, view: CockpitView, actions: CockpitActions): ReactNode {
  const goal = supervisorGoal(escalation);
  const issue = goal === null ? undefined : goalIssue(view.state, `issue:${goal}`);
  if (issue?.appraisal?.verdict !== 'unclear') return null;
  return (
    <>
      <p className="cn-tick">
        <strong>Held at intake</strong> — nothing is dispatched for it until the ticket&rsquo;s text changes or you
        override the hold.
      </p>
      <ButtonRow bar>
        <AsyncButton
          usage="intake.accept"
          onClick={() => actions.setIssueAppraisal(issue.number, 'workable')}
          title="Work it anyway — the harness stops holding pickup and runs a cycle now"
        >
          Override → workable
        </AsyncButton>
      </ButtonRow>
    </>
  );
}

/** → docs/spec/40-discussions.md#where-else-it-is-reached-from */
export function questionsBody(row: NeedRow, view: CockpitView): ReactNode {
  const issue = rowIssue(row, view);
  if (!issue) return null;
  return (
    <>
      <p>
        <strong>New work on this story waits on open questions in its discussion</strong> — nothing is planned or
        dispatched for it until they are answered.
      </p>
      {row.note !== undefined && <p className="cn-tick">{row.note}</p>}
      <p className="cn-tick">
        Answering the last one lets it start on the next cycle. Expediting the goal or giving it a priority lifts the
        hold without them.
      </p>
      <ButtonRow bar>
        <DesktopLink
          usage="discussion.open"
          folder={view.state.config.desktopFolder}
          prompt={discussionPrompt(issue.number)}
          explain="so the questions are talked through and the answers written into the file — the hold lifts on the next cycle once none is open."
        />
      </ButtonRow>
    </>
  );
}

export function profileBody(row: NeedRow, view: CockpitView, actions: CockpitActions): ReactNode {
  const issue = rowIssue(row, view);
  const appraisal = issue?.appraisal;
  const proposed = issue === undefined ? null : awaitedProfile(issue);
  if (!issue || !appraisal || proposed === null) return null;
  const { config } = view.state;
  const pinned = issue.modelPin.profile;
  const standing = pinned ?? config.defaultProfile;
  const described = config.profiles.find((p) => p.name === proposed)?.description;
  return (
    <>
      <p>
        <strong>The goal appraisal wants this run on “{proposed}”</strong>
        {standing !== null && ` — ${pinned === null ? 'it would otherwise run on' : 'you pinned it to'} “${standing}”`}
        {standing === null && ' — nothing is pinned to it yet'}
      </p>
      <p className="cn-tick">
        {described ?? appraisal.summary} Nothing is dispatched for this goal until you say which to use — that is one
        click either way, and it is not a rejection.
      </p>
      <ButtonRow bar>
        <AsyncButton
          tone="primary"
          usage="profile.accept"
          onClick={() => actions.setIssueProfile(issue.number, proposed)}
          title={`Pin this goal to “${proposed}” and let the funnel move`}
        >
          Use “{proposed}”
        </AsyncButton>
        <AsyncButton
          usage="profile.reject"
          onClick={() => actions.setIssueProfile(issue.number, pinned)}
          title={
            pinned === null
              ? 'Leave this goal unpinned, so each rule runs on its own profile'
              : `Keep “${pinned}” and let the funnel move`
          }
        >
          {pinned === null ? 'Leave it unpinned' : `Keep “${pinned}”`}
        </AsyncButton>
      </ButtonRow>
    </>
  );
}

export function findingsBody(row: NeedRow, view: CockpitView, actions: CockpitActions): ReactNode {
  const issue = rowIssue(row, view);
  const found = issue === undefined ? null : awaitedFindings(issue);
  if (!issue || found === null) return null;
  return (
    <>
      <p>
        <strong>An agent investigated this before it was planned</strong> — nothing is planned or picked up for it until
        you answer the findings.
      </p>
      <Finding label="Reproduction" text={found.reproduction} />
      <Finding label={`Root cause · ${found.confidence} confidence`} text={found.rootCause} />
      <Finding label="Where" text={found.locations} />
      <Finding label="Blast radius" text={found.blastRadius} />
      <p className="cn-tick">
        The agent recommends{' '}
        <strong>{FINDINGS_ANSWERS.find((a) => a.resolution === found.recommendation)?.label}</strong>. Planning it
        carries these findings into the planner&rsquo;s brief.
      </p>
      <ButtonRow bar>
        {FINDINGS_ANSWERS.map(({ resolution, label, title }) => {
          const recommended = resolution === found.recommendation;
          return (
            <AsyncButton
              key={resolution}
              tone={recommended ? 'primary' : undefined}
              usage={resolution === 'plan' ? 'investigation.accept' : 'investigation.reject'}
              onClick={() => actions.resolveInvestigation(issue.number, resolution)}
              title={recommended ? `Recommended — ${title}` : title}
            >
              {label}
              {recommended && ' · recommended'}
            </AsyncButton>
          );
        })}
        <AsyncButton
          usage="investigation.undo"
          onClick={() => actions.resolveInvestigation(issue.number, null)}
          title="Throw these findings away — a fresh agent investigates the issue again"
        >
          Investigate again
        </AsyncButton>
      </ButtonRow>
    </>
  );
}

function Finding({ label, text }: { label: string; text: string }): JSX.Element | null {
  if (text.trim() === '') return null;
  return (
    <p className="cn-tick">
      <strong>{label}</strong> — {text}
    </p>
  );
}

export function Lines({ items, className }: { items: readonly string[]; className: string }): JSX.Element | null {
  if (items.length === 0) return null;
  return (
    <ul className={className}>
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}
