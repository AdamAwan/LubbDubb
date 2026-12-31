import { useState, type JSX, type ReactNode } from 'react';
import type { CockpitView } from '../view/viewModel.js';
import type { CockpitActions } from '../cockpit/actions.js';
import type { NeedRow } from '../view/needsYou.js';
import { AsyncButton, useAsyncAction } from '../components/AsyncButton.js';
import { EscalationCard } from '../components/EscalationCard.js';
import { cardedPlan, type CardedPlan } from '../components/PlanCard.js';
import { PrDescription } from '../components/PrDescription.js';
import { scrollToAnchor } from './jump.js';
import { Ref } from '../components/refs.js';
import { buildPrPage } from '../view/prPage.js';
import { oneLine } from '../view/needLines.js';
import { relTime } from '../components/util.js';
import { KIND_VERB, holdingLabel } from './askRows.js';
import { KIND_LABEL, KIND_SYMBOL, KIND_TONE } from '../view/askKinds.js';
import { BareButton, Button, ButtonRow } from '../components/button.js';
import { taskBody } from './taskAsks.js';
import { AskFrameLines } from './askFrame.js';
import { fleetStallBody, recoveryBody } from './fleetAsks.js';
import { placementBody } from './placementAsks.js';
import { orderBody } from './orderAsks.js';
import { AssignButtons, assignBody } from './assignAsks.js';
import { botPrBody } from './botPrAsks.js';
import { findingsBody, heldAtIntake, intakeBody, Lines, profileBody, questionsBody } from './appraisalAsks.js';
import { assignAskOf } from '../view/askGroups.js';
import { quickAnswer } from '../view/quickAnswer.js';
import type { QuickAnswer } from '../view/quickAnswer.js';

// → docs/spec/cockpit.md

export function NeedsBand({
  row,
  view,
  actions,
  checksBelow = false,
  line = false,
}: {
  row: NeedRow;
  view: CockpitView;
  actions: CockpitActions;
  /** This band is drawn on the goal page, which draws what the ask is about below it — the checks, the reach. */
  checksBelow?: boolean;
  /**
   * Draw the ask as one row rather than the whole thing, answered on the row where
   * the answer fits and opened in place under it where it does not. It is what the goal page gives every ask it carries: a band
   * between the navigation and the pane it selects leaves the two reading as
   * unrelated surfaces, and three hundred pixels of band is what put the pane's
   * own content below the fold.
   * → docs/spec/cockpit.md#an-ask-that-asks-for-work-draws-the-work
   */
  line?: boolean;
}): JSX.Element | null {
  const body = needBody(row, view, actions, checksBelow);
  if (body === null) return null;
  if (line) {
    const quick = quickAnswer(row, view.state);
    if (quick !== null) return <QuickLine row={row} quick={quick} view={view} actions={actions} />;
    const assign = assignAskOf(row, view.state);
    if (assign !== null)
      return (
        <AnswerLine row={row} view={view} actions={actions}>
          <AssignButtons ask={assign} actions={actions} />
        </AnswerLine>
      );
    return <FoldLine row={row} view={view} actions={actions} />;
  }
  return (
    <div className={`cn-needs cn-t-${KIND_TONE[row.kind]}`}>
      <header>
        <span className="cn-sym" aria-hidden="true">
          {KIND_SYMBOL[row.kind]}
        </span>
        Needs you · {KIND_LABEL[row.kind]}
        <NeedAge row={row} now={view.now} />
        {/* The same ask, alone and in front — for a goal carrying several, or a
            page scrolled past this one. It is the panel the rail opens for an ask
            with no goal page, drawn from the same `needBody`, so there is one
            implementation of the ask and two ways to reach it rather than two
            asks. */}
        <BareButton
          usage={{ counted: 'escalation.view' }}
          className="cn-open"
          onClick={() => actions.openPanel({ ask: row.id })}
        >
          Open
        </BareButton>
      </header>
      <div className="cn-in">
        <AskFrameLines frame={row.frame} subject={row.summary ?? row.title} />
        {body}
      </div>
    </div>
  );
}

/**
 * An ask whose answer does not fit on a row: the row is its headline and the press opens the whole of
 * it underneath, where the operator already is. The card's own Open still takes it to the ask panel.
 * → docs/spec/cockpit.md#a-row-opens-in-place
 */
function FoldLine({ row, view, actions }: { row: NeedRow; view: CockpitView; actions: CockpitActions }): JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <div className={open ? 'cn-needs-fold cn-needs-fold-open' : 'cn-needs-fold'}>
      <BareButton
        usage={open ? 'escalation.close' : 'escalation.expand'}
        className={`cn-needs-line cn-t-${KIND_TONE[row.kind]}`}
        onClick={() => setOpen((was) => !was)}
        aria-expanded={open}
        title={open ? 'Fold this ask away' : 'Read and answer this ask here'}
      >
        <LineFace row={row} now={view.now} />
        {/* The verb, drawn as the press it is. It is a span rather than a button because
            the row *is* the button — nesting a second one is invalid.
            → docs/spec/cockpit.md#an-ask-is-the-loudest-thing-on-its-page */}
        <span className="cn-needs-do">
          {row.verb ?? KIND_VERB[row.kind]} {open ? '\u25be' : '\u25b8'}
        </span>
      </BareButton>
      {open && <NeedsBand row={row} view={view} actions={actions} checksBelow={row.kind === 'validate'} />}
    </div>
  );
}

/** An ask the open pane already draws in full: kept in its place in the row so the page does not jump, dimmed, and a press down to it. */
export function BelowLine({ row, anchor, now }: { row: NeedRow; anchor: string; now: number }): JSX.Element {
  return (
    <BareButton
      usage={{ counted: 'escalation.view' }}
      className={`cn-needs-line cn-needs-below cn-t-${KIND_TONE[row.kind]}`}
      onClick={() => scrollToAnchor(anchor)}
      title="This ask is answered in the pane below"
    >
      <LineFace row={row} now={now} />
      <span className="cn-needs-do">Below {'\u2193'}</span>
    </BareButton>
  );
}

function LineFace({ row, now }: { row: NeedRow; now: number }): JSX.Element {
  return (
    <>
      <span className="cn-sym" aria-hidden="true">
        {KIND_SYMBOL[row.kind]}
      </span>
      <span className="cn-needs-kind">{KIND_LABEL[row.kind]}</span>
      <NeedAge row={row} now={now} />
      <span className="cn-needs-what">{oneLine(row.title)}</span>
    </>
  );
}

function applyQuick(quick: QuickAnswer, value: string, actions: CockpitActions): Promise<void> {
  return quick.field === 'profile'
    ? actions.setIssueProfile(quick.issue, value)
    : actions.setIssueAreaPath(quick.issue, value);
}

function QuickLine({
  row,
  quick,
  view,
  actions,
}: {
  row: NeedRow;
  quick: QuickAnswer;
  view: CockpitView;
  actions: CockpitActions;
}): JSX.Element {
  const change = useAsyncAction();
  return (
    <AnswerLine row={row} view={view} actions={actions}>
      <AsyncButton
        size="small"
        tone="primary"
        usage={quick.field === 'profile' ? 'profile.accept' : 'placement.accept'}
        onClick={() => applyQuick(quick, quick.proposed, actions)}
        title={`Use the proposed answer, “${quick.proposed}”`}
      >
        ✓ {quick.proposed}
      </AsyncButton>
      {quick.others.length > 0 && (
        <select
          className="cn-in cn-needs-change"
          value=""
          aria-label="Answer with something else"
          title={change.refusal ?? 'Answer with something else'}
          disabled={change.phase === 'pending'}
          onChange={(e) => {
            const value = e.currentTarget.value;
            if (value !== '') void change.run(() => applyQuick(quick, value, actions));
          }}
        >
          <option value="">Change…</option>
          {quick.others.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      )}
    </AnswerLine>
  );
}

/** A one-line ask answered on the row: the text opens the ask panel, the controls after it answer. */
function AnswerLine({
  row,
  view,
  actions,
  children,
}: {
  row: NeedRow;
  view: CockpitView;
  actions: CockpitActions;
  children: ReactNode;
}): JSX.Element {
  return (
    <div className={`cn-needs-line cn-needs-quick cn-t-${KIND_TONE[row.kind]}`}>
      <BareButton
        usage={{ counted: 'escalation.view' }}
        className="cn-needs-open"
        onClick={() => actions.openPanel({ ask: row.id })}
        title="Open this ask"
      >
        <LineFace row={row} now={view.now} />
      </BareButton>
      {children}
    </div>
  );
}

function NeedAge({ row, now }: { row: NeedRow; now: number }): JSX.Element {
  return (
    <span className="cn-age">
      {row.raisedAt !== '' && relTime(row.raisedAt, now)}
      {row.holding > 0 && ` · ${holdingLabel(row.holding)}`}
    </span>
  );
}

type BodyOf = (row: NeedRow, view: CockpitView, actions: CockpitActions, checksBelow: boolean) => ReactNode;

const BODY_OF: Partial<Record<NeedRow['kind'], BodyOf>> = {
  watch: taskBody,
  validate: taskBody,
  close_out: taskBody,
  supply: taskBody,
  unwatched: taskBody,
  spot_check: taskBody,
  bench: taskBody,
  burn: taskBody,
  intake: intakeBody,
  questions: questionsBody,
  profile: profileBody,
  findings: findingsBody,
  placement: placementBody,
  order: orderBody,
  limit: limitBody,
  assigned: assignedBody,
  assign: assignBody,
  bot_pr: botPrBody,
  describe: describeBody,
  description_wrong: descriptionFeedbackBody,
  description_note: descriptionFeedbackBody,
  dispatch: dispatchBody,
  recovery: recoveryBody,
  fleet_stall: fleetStallBody,
  amendment: amendmentBody,
};

/**
 * What answers this ask — the shared component that owns its verdict. `look` is
 * the one seam a station passes, [`Button`](../components/button.tsx)'s own props.
 *
 * Null means the row's source is no longer in the snapshot, which is also how the
 * ask panel closes itself.
 *
 * @public shared with the ask panel, which draws the body under its own header
 */
export function needBody(row: NeedRow, view: CockpitView, actions: CockpitActions, checksBelow = false): ReactNode {
  const isTask = (view.state.humanTasks ?? []).some((t) => t.id === row.id);
  return (BODY_OF[row.kind] ?? (isTask ? taskBody : escalationBody))(row, view, actions, checksBelow);
}

function limitBody(row: NeedRow, view: CockpitView, actions: CockpitActions): ReactNode {
  const agent = row.agentId ? view.agentById.get(row.agentId) : undefined;
  if (!agent || !view.limitParked.has(agent.id)) return null;
  return (
    <>
      <p>{agent.waitingReason ?? 'This account has no usage allowance left right now.'}</p>
      <p className="cn-tick">
        Nothing failed and nothing is lost: the branch, the worktree and the conversation are as the agent left them.
        Resuming re-opens that conversation where it stopped.
      </p>
      <ButtonRow bar>
        <AsyncButton
          tone="primary"
          usage="agent.send"
          onClick={() => actions.resumeAgent(agent.id)}
          pendingLabel="Resuming…"
        >
          Resume
        </AsyncButton>
        <Button usage={{ counted: 'agent.view' }} onClick={() => actions.select(agent.id)}>
          Open transcript
        </Button>
      </ButtonRow>
    </>
  );
}

function assignedBody(row: NeedRow, view: CockpitView): ReactNode {
  const number = Number(/^assigned:pr:(\d+)$/.exec(row.id)?.[1]);
  const pr = view.state.world.pullRequests.find((p) => p.number === number);
  if (!pr) return null;
  /* The threads waiting on a reply, because that is what somebody assigning a
     pull request to you is usually asking for, and a count of them is the one
     fact that says how much of an evening this is. Drawn through `buildPrPage`,
     the pull request page's own reading, so the two cannot disagree about which
     thread is still open.
     → docs/spec/cockpit.md#an-ask-that-asks-for-work-draws-the-work */
  const page = buildPrPage(view.state, pr.number);
  const waiting = (page?.threads ?? []).filter((t) => t.state === 'open' || t.state === 'reopened');
  return (
    <>
      <p>
        <strong>{pr.title}</strong>
      </p>
      {/* One reason per line, not joined: they are separate facts about why this
          is in front of you — who put it there, what the harness is not doing
          about it — and a `·` between them reads as one sentence nobody wrote. */}
      <Lines items={pr.attention?.reasons ?? []} className="cn-tick cn-ask-why" />
      {waiting.length > 0 && (
        <ul className="cn-ask-threads">
          {waiting.slice(0, THREADS_SHOWN).map((thread) => (
            <li key={thread.id}>
              <b>{thread.author}</b>
              <span className="cn-grow">{oneLine(thread.body)}</span>
              {thread.path !== undefined && <i className="cn-n">{thread.path}</i>}
            </li>
          ))}
          {waiting.length > THREADS_SHOWN && (
            <li className="cn-ask-supply-rest">{waiting.length - THREADS_SHOWN} more waiting on the pull request.</li>
          )}
        </ul>
      )}
      <p className="cn-tick">
        Nothing in the harness will act on this. It is here because somebody put it on you where the fleet cannot see
        it, and it stops being drawn the moment they take it off you again.
      </p>
      <RefLine to={`pr:${pr.number}`} title="Open the pull request" />
    </>
  );
}

function amendmentBody(row: NeedRow, view: CockpitView): ReactNode {
  const amendment = (view.state.uncardedAmendments ?? []).find((a) => `amendment:${a.amendmentId}` === row.id);
  if (amendment === undefined) return null;
  return (
    <>
      {/* → docs/spec/needs-you.md#an-amendment-nobody-was-asked-about */}
      <p>
        <strong>{amendment.author === 'operator' ? 'You proposed' : 'An agent proposed'}:</strong> {amendment.note}
      </p>
      <p className="cn-tick">
        It was recorded {relTime(amendment.createdAt, view.now)} and no card was raised to ask you. The plan carries on
        unchanged until it is answered on the plan sheet.
      </p>
      <RefLine to={`issue:${amendment.goal}`} title="Open the goal’s plan" />
    </>
  );
}

function describeBody(row: NeedRow, view: CockpitView): ReactNode {
  const waiting = (view.state.undescribedParts ?? []).find((p) => `describe:${p.originRef}` === row.id);
  if (waiting === undefined) return null;
  return (
    <>
      {/* The pull request's own description card, so the ask is answered where it is asked.
          → docs/spec/pull-request-descriptions.md#the-rail-asks-for-it-and-nothing-waits-on-the-answer */}
      <PrDescription prNumber={waiting.prNumber} open desktopFolder={view.state.config.desktopFolder} now={view.now} />
      <RefLine to={`pr:${waiting.prNumber}`} title="Read the change you are describing" />
    </>
  );
}

function descriptionFeedbackBody(row: NeedRow, view: CockpitView, actions: CockpitActions): ReactNode {
  const feedback = (view.state.descriptionFeedback ?? []).find((f) => `description:${f.versionId}` === row.id);
  if (feedback === undefined) return null;
  return (
    <>
      <p className="cn-tick">
        {row.kind === 'description_wrong'
          ? 'An agent read your description against the diff and found it saying something the change does not do. Worth fixing before a reviewer meets it.'
          : 'An agent read your description against the diff. Nothing in it is wrong, but the change does something a reviewer may want told. Yours to take or leave.'}
      </p>
      {/* → docs/spec/pull-request-descriptions.md#what-the-check-raises */}
      <PrPress
        prNumber={feedback.prNumber}
        label="Read what it found"
        refTitle="Open the pull request"
        actions={actions}
      />
    </>
  );
}

function dispatchBody(row: NeedRow, view: CockpitView): ReactNode {
  const { refusal } = row;
  if (!refusal) return null;
  const rule = refusal.rule === null ? undefined : view.state.dispatchRules[refusal.rule];
  return (
    <>
      <p>
        <strong>
          Nothing has dispatched for this since {relTime(refusal.since, view.now)} — {refusal.pulses} pulses, each
          refused.
        </strong>
      </p>
      <p className="cn-tick">{refusal.detail}</p>
      <p className="cn-tick">
        The harness is proposing it again on every pulse and will go on doing so; it is not paused, and nothing about it
        is retried differently. Clearing what the refusal names is the whole of the fix.
        {rule && ` The rule proposing it is “${rule.name}”.`}
      </p>
      {refusal.originRef !== null && <RefLine to={refusal.originRef} title="Open what the refused dispatch is about" />}
    </>
  );
}

function cardedFor(planId: unknown, view: CockpitView): CardedPlan | null {
  if (typeof planId !== 'string') return null;
  return cardedPlan(
    view.state.plans.find((p) => p.id === planId),
    view.state.planParts,
  );
}

function escalationBody(row: NeedRow, view: CockpitView, actions: CockpitActions): ReactNode {
  const escalation = view.state.escalations.find((e) => e.id === row.id);
  if (!escalation) return null;
  return (
    <>
      <EscalationCard
        escalation={escalation}
        proposal={view.proposalFor.get(escalation.id)}
        resumedAt={escalation.agentId ? (view.agentById.get(escalation.agentId)?.resumedAt ?? null) : null}
        now={view.now}
        refUrls={view.state.refUrls}
        desktopFolder={view.state.config.desktopFolder}
        onAnswer={(text) => actions.answerEscalation(escalation.id, text)}
        onAnswerQuestions={(answers) => actions.answerQuestions(escalation.id, answers)}
        onDecide={(id, verdict, note, acknowledged, answers, declined) =>
          actions.decideProposal(id, verdict, note, acknowledged, answers, declined)
        }
        onBackOut={(id, verdict, note) => actions.backOutProposal(id, verdict, note)}
        onOverrule={(issueNumber, proposalId, text) => actions.overruleShortfall(issueNumber, proposalId, text)}
        onPermission={(id, allow, note) => actions.decidePermission(id, allow, note)}
        onDismiss={(id, note) => actions.dismissEscalation(id, note)}
        onOpenAgent={(id) => actions.select(id)}
        onComplete={(id) => actions.completeAgent(id)}
        stallExpiresAt={escalation.agentId ? (view.stallExpiryByAgent.get(escalation.agentId) ?? null) : null}
        onExtend={(id) => actions.extendStall(id)}
        onViewPlan={(id) => actions.viewPlan(id)}
        carded={cardedFor(escalation.context.planId, view)}
      />
      {heldAtIntake(escalation, view, actions)}
    </>
  );
}

function RefLine({ to, title }: { to: string; title: string }): JSX.Element {
  return (
    <div className="cn-refs">
      <Ref to={to} title={title} />
    </div>
  );
}

function PrPress({
  prNumber,
  label,
  refTitle,
  actions,
}: {
  prNumber: number;
  label: string;
  refTitle: string;
  actions: CockpitActions;
}): JSX.Element {
  return (
    <>
      <ButtonRow>
        <Button
          tone="primary"
          usage={{ counted: 'pr.view' }}
          onClick={() => {
            actions.openPanel(null);
            actions.selectPr(prNumber);
          }}
        >
          {label}
        </Button>
      </ButtonRow>
      <RefLine to={`pr:${prNumber}`} title={refTitle} />
    </>
  );
}

/** How many waiting threads the assigned-pull-request ask draws before it points at the pull request. */
const THREADS_SHOWN = 5;
