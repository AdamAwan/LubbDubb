import { SnoozeControl } from './goalSnooze.js';
import { useState, type JSX } from 'react';
import type { CockpitView } from '../view/viewModel.js';
import type { CockpitActions } from '../cockpit/actions.js';
import type { GoalPageView } from '../view/goalPage.js';
import type { Issue, ValidationVerdict } from '../types.js';
import { ProfilePicker } from '../components/ProfilePicker.js';
import { RaiseBugModal } from '../components/RaiseBugModal.js';
import { InstructionModal } from '../components/InstructionModal.js';
import { EndRunModal } from '../components/EndRunModal.js';
import { issueTypeTone } from '../issueGroups.js';
import { Tag } from '../components/tag.js';
import { relTime } from '../components/util.js';
import { TicketLink } from '../components/refs.js';
import { askPrompt } from '../cockpit/desktopLink.js';
import { DesktopLink } from '../components/DesktopLink.js';
import { Icon } from '../components/icons.js';
import {
  CONTROL_CLASS,
  ControlBar,
  ControlButton,
  ControlGroup,
  ControlSegment,
  ControlSegments,
} from '../components/controls.js';
import { watchBucket } from '../worldBuckets.js';
import { coolingOrigins } from '../view/goalRefs.js';
import { StaleChip } from './goalChips.js';
import { StateTag } from '../components/StateTag.js';
import { LIVE_AGENT } from './goalRunners.js';
import { GoalProblems } from './goalProblems.js';

// → docs/spec/cockpit.md

export function Header({
  page,
  view,
  actions,
}: {
  page: GoalPageView;
  view: CockpitView;
  actions: CockpitActions;
}): JSX.Element {
  const { issue } = page;
  const { config } = view.state;
  const [raisingBug, setRaisingBug] = useState(false);
  const [instructing, setInstructing] = useState(false);
  const [endingRun, setEndingRun] = useState(false);
  const [more, setMore] = useState(false);
  const owed = issue.validation !== null && issue.validation.state === 'flagged' ? issue.validation : null;
  const standing = issue.instructions.length;
  const live = page.agents.filter((a) => a.onPr === null && LIVE_AGENT.has(a.agent.status)).length;
  const livePr = page.agents.filter((a) => a.onPr !== null && LIVE_AGENT.has(a.agent.status)).length;

  return (
    <div className="cn-gh">
      <GoalIdent page={page} view={view} />
      <GoalProblems goalRef={`issue:${issue.number}`} view={view} actions={actions} />
      {/* One row of what an operator reaches for; the rest waits behind More.
          → docs/spec/look.md#the-goal-page */}
      <MainRow
        issue={issue}
        view={view}
        more={more}
        onMore={() => setMore((was) => !was)}
        onInstruct={() => setInstructing(true)}
      />
      {more && (
        <ControlBar>
          <RunStateGroup issue={issue} actions={actions} onEnd={() => setEndingRun(true)} />
          <SteerGroup issue={issue} view={view} actions={actions} />
          {config.canFileTickets && <ReportGroup onRaiseBug={() => setRaisingBug(true)} />}
        </ControlBar>
      )}
      {instructing && (
        <InstructionModal
          issueNumber={issue.number}
          issueTitle={issue.title}
          onSubmit={(text) => actions.addInstruction(issue.number, text)}
          onClose={() => setInstructing(false)}
        />
      )}
      {endingRun && (
        <EndRunModal
          issueNumber={issue.number}
          issueTitle={issue.title}
          outstanding={owed === null ? null : outstanding(owed)}
          agents={live}
          prAgents={livePr}
          instructions={standing}
          onSubmit={(note) => actions.dismissRun(issue.number, note)}
          onClose={() => setEndingRun(false)}
        />
      )}
      {raisingBug && (
        <RaiseBugModal
          issueNumber={issue.number}
          issueTitle={issue.title}
          onSubmit={(summary, title) => actions.raiseBug(issue.number, summary, title)}
          onClose={() => setRaisingBug(false)}
        />
      )}
    </div>
  );
}

function GoalIdent({ page, view }: { page: GoalPageView; view: CockpitView }): JSX.Element {
  const { issue } = page;
  const { config } = view.state;
  return (
    <div className="cn-ghid">
      <h1>
        #{issue.number} · {issue.title}
      </h1>
      {/* What the goal *is*, beside its name: the tracker's own two words for it.
          Neither is a verdict anybody passed on the work, which is why they sit
          up here rather than in the row below. */}
      {issue.issueType !== undefined && (
        <Tag tone={issueTypeTone(issue.issueType)} fill={issueTypeTone(issue.issueType) !== undefined}>
          {issue.issueType}
        </Tag>
      )}
      <StateTag state={issue.workItemState ?? issue.state} colours={config.stateColours} />
      {/* Beside the state chip, which on a retained run is the harness's copy and
          not the tracker's word: this is the chip that says so, and what the
          tracker says instead. */}
      {issue.stale !== undefined && <StaleChip stale={issue.stale} now={view.now} />}
    </div>
  );
}

/* Working, done and ended are three states of one thing, so they are one
   control rather than two buttons at opposite ends of the row. What
   "Mark done" and "End the run" each did was never legible from their
   names side by side; as segments of a run state they are obviously
   alternatives, and which one the goal is in is readable without pressing
   anything. Ending still wears the danger tone and still opens the modal. */
/** @public drawn behind More, so a test renders it directly */
export function RunStateGroup({
  issue,
  actions,
  onEnd,
}: {
  issue: Issue;
  actions: CockpitActions;
  onEnd: () => void;
}): JSX.Element {
  const finished = issue.conclusion.verdict === 'done';
  const retained = issue.run !== undefined && !issue.run.dismissed;
  const ended = issue.run !== undefined && issue.run.dismissed;
  return (
    <ControlGroup caption="Run state" icon="clock">
      <ControlSegments label="Run state">
        <ControlSegment
          icon="play"
          usage="goal.undo"
          pressed={!finished && !ended}
          onClick={() => {
            if (finished) void actions.setIssueConclusion(issue.number, null);
          }}
          title={
            finished
              ? 'Withdraw "finished" — the goal goes back to whatever its agents and its plan say'
              : 'The harness is free to schedule work for this goal'
          }
        >
          Working
        </ControlSegment>
        <ControlSegment
          icon="check"
          tone="on"
          usage={{ counted: 'goal.accept' }}
          pressed={finished}
          onClick={() => {
            if (!finished) void actions.setIssueConclusion(issue.number, 'done');
          }}
          title="Mark this goal finished, so the harness schedules nothing more for it. Agents already running are left alone."
        >
          Done
        </ControlSegment>
        {/* Keyed on the run existing, never on anything else the page is
            showing: for as long as the harness holds a run there is a way to
            end it, and once one has been ended the segment stays — drawn
            inert — because a control that vanishes says nothing about which
            state the goal ended up in. */}
        {retained && (
          <ControlSegment
            icon="stop"
            tone="danger"
            usage="goal.expand"
            onClick={onEnd}
            title="Abandon the harness's run at this goal — one way, terminal for the dispatcher, and it stops the agents, jobs and instructions still standing on it. It asks before it does."
          >
            Abandon…
          </ControlSegment>
        )}
        {ended && (
          <ControlSegment
            icon="stop"
            tone="danger"
            usage={{ counted: 'goal.abandon' }}
            inert
            title="This run was abandoned. Nothing more is scheduled for it."
          >
            Abandoned
          </ControlSegment>
        )}
      </ControlSegments>
    </ControlGroup>
  );
}

/* What steers the work the harness does on this goal. Every control here
   is reversible by pressing it again, which is what holds it apart from
   the group before. */
function SteerGroup({
  issue,
  view,
  actions,
}: {
  issue: Issue;
  view: CockpitView;
  actions: CockpitActions;
}): JSX.Element {
  const { config } = view.state;
  const watched = watchBucket(issue.labels, config.watchLabel);
  const cooling = coolingOrigins(view.state, issue.number);
  return (
    <ControlGroup caption="Steer the work" icon="pen" divider>
      {/* One label, both ways: un-watching takes the tag off and writes nothing
          in its place, which is why the goal lands back in Unwatched rather than
          in a bucket of its own. */}
      <ControlButton
        icon="eye"
        tone={watched === 'watched' ? 'on' : undefined}
        usage={watched === 'watched' ? 'ticket.reject' : 'ticket.accept'}
        onClick={() => void actions.setIssueWatched(issue.number, watched !== 'watched')}
        title={
          watched === 'watched'
            ? `Remove "${config.watchLabel}" so the harness leaves this goal alone`
            : `Tag this goal "${config.watchLabel}" so the harness picks it up`
        }
      >
        {watched === 'watched' ? 'Watching' : 'Watch'}
      </ControlButton>
      {/* "Work this one first." Beside the watch toggle because it is the next
          thing an operator says after "work this" — and deliberately worded as a
          queue statement rather than an importance one: it changes what the
          fleet reaches for while it is short of slots, and it changes nothing
          about whether the goal is allowed to move. A goal sitting on a cooldown
          or an unapproved plan is still sitting there, flagged. */}
      <ControlButton
        icon="bolt"
        tone={issue.priority !== null ? 'on' : undefined}
        usage={issue.priority === null ? 'priority.create' : 'priority.undo'}
        onClick={() => void actions.setGoalPriority(issue.number, issue.priority === null)}
        title={
          issue.priority === null
            ? 'Work this goal first: everything under it — its plan, its parts, its pull requests — takes the next free slots ahead of the rest. It does not lift a cooldown, a part cap or an unapproved plan.'
            : `Marked a priority ${relTime(issue.priority.since, view.now)} — click to hand the queue back to its natural order`
        }
      >
        {issue.priority !== null ? 'Priority' : 'Prioritise'}
      </ControlButton>
      <SnoozeControl issue={issue} now={view.now} actions={actions} />
      {cooling.length > 0 && (
        <ControlButton
          icon="bolt"
          usage="cooldown.waive"
          onClick={() => void actions.liftCooldown(issue.number, cooling)}
          title={`Let ${cooling.join(', ')} run at the next cycle instead of waiting out its cooldown. The attempt cap still counts.`}
        >
          Lift cooldown
        </ControlButton>
      )}
      {/* Which profile this goal's work runs on (#342). Beside the watch toggle
          because it is the same kind of statement about the same object — "work
          this" and "work this at this depth" — and because an operator who has
          just read a hard ticket is already here. It dresses itself through
          the kit's `ControlSelect`, so this row says nothing about how a
          `<select>` is made to match the controls beside it. */}
      <ProfilePicker
        profiles={config.profiles}
        value={issue.modelPin.profile}
        defaultProfile={config.defaultProfile}
        inheritLabel="Not pinned"
        onPick={(profile) => void actions.setIssueProfile(issue.number, profile)}
      />
    </ControlGroup>
  );
}

function MainRow({
  issue,
  view,
  more,
  onMore,
  onInstruct,
}: {
  issue: Issue;
  view: CockpitView;
  more: boolean;
  onMore: () => void;
  onInstruct: () => void;
}): JSX.Element {
  const { config } = view.state;
  const moreWork = issue.conclusion.verdict === 'more_work';
  const standing = issue.instructions.length;
  return (
    <div className="cn-ctlbar">
      <span className="cn-ctlrow">
        {issue.state === 'open' && (
          <ControlButton
            icon="pen"
            tone={moreWork ? 'on' : undefined}
            count={standing}
            usage="goal.expand"
            onClick={onInstruct}
            title={
              standing === 0
                ? 'Say what you want done next on this goal — your words go to the next agent, and the goal goes back in front of the harness: a "delivered" verdict is retracted, and a plan whose parts have all landed is sent back to a planner for you to approve again'
                : `Add to the ${standing} instruction${standing === 1 ? '' : 's'} already standing on this goal`
            }
          >
            Give instructions
          </ControlButton>
        )}
        <DesktopLink
          control
          usage="goal.open"
          folder={config.desktopFolder}
          prompt={askPrompt(issue.number)}
          ready="ready for your question"
          explain="answered from what the harness actually recorded about this goal — the plan, the pull requests, what was escalated, what it cost, and where the work has reached."
        />
        <TicketLink className={CONTROL_CLASS} number={issue.number} url={issue.url}>
          <Icon name="ticket" />
          Open ticket ↗
        </TicketLink>
        <ControlButton
          icon="menu"
          usage="goal.expand"
          tone={more ? 'on' : undefined}
          onClick={onMore}
          title="Working or done, watch, priority, profile, and filing a bug"
        >
          {more ? 'Less' : 'More'}
        </ControlButton>
      </span>
    </div>
  );
}

function ReportGroup({ onRaiseBug }: { onRaiseBug: () => void }): JSX.Element {
  return (
    <ControlGroup caption="Report" icon="bug" divider>
      <ControlButton
        icon="bug"
        usage="ticket.expand"
        onClick={onRaiseBug}
        title="Report that this does not work as you expect — an agent files it as a separate bug against this goal. It changes nothing about this goal's own verdict."
      >
        File a new bug
      </ControlButton>
    </ControlGroup>
  );
}

function outstanding(verdict: ValidationVerdict): string {
  return `Its checks are not clear — ${verdict.failed} failed, ${verdict.unrun} not run, ${verdict.deferred} left for later, of ${verdict.total}.`;
}

/* The tooltip behind the header's agent count: one line per agent, in the words
   the drawer uses for the same facts. → docs/spec/cockpit.md#who-is-on-the-goal */
