import { useEffect, useRef, useState } from 'react';
import type { JSX, ReactNode, RefObject } from 'react';
import { discussPrompt } from '../cockpit/desktopLink.js';
import { AsyncButton } from './AsyncButton.js';
import { DesktopLink } from './DesktopLink.js';
import { Button } from './button.js';
import { heldTitle } from './CaveatChecklist.js';
import { HeadRow } from './panel.js';
import { isPick } from '../planCaveats.js';
import type { CaveatAnswerInput, ControlUsage, PlanCaveat } from '../types.js';

// → docs/spec/cockpit.md

interface PlanAnswersProps {
  proposalId: string;
  issueNumber: number | null;
  /** What the accept says on a plan with no card. */
  approveLabel: string;
  carded?: boolean;
  /** The picks go against the plan, so the accept sends it back rather than releasing it. */
  against?: boolean;
  outstanding: PlanCaveat[];
  acknowledged: string[];
  answers: CaveatAnswerInput[];
  seedNote?: string;
  desktopFolder: string;
  discussExplain: string;
  onReadPlan?: () => void;
  onDecide: (
    id: string,
    verdict: 'accept' | 'reject',
    note?: string,
    acknowledged?: string[],
    answers?: CaveatAnswerInput[],
  ) => Promise<unknown> | unknown;
  onBackOut: (id: string, verdict: 'close' | 'hold', note?: string) => Promise<unknown> | unknown;
}

export function PlanAnswers({
  proposalId,
  issueNumber,
  approveLabel,
  carded = false,
  against = false,
  outstanding,
  acknowledged,
  answers,
  seedNote,
  desktopFolder,
  discussExplain,
  onReadPlan,
  onDecide,
  onBackOut,
}: PlanAnswersProps): JSX.Element {
  const [open, setOpen] = useState<DrawerId | null>(null);
  const [text, setText] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const held = outstanding.length > 0;

  useEffect(() => {
    if (open === null) return;
    setText(open === 'change' ? (seedNote ?? '') : '');
    field.current?.focus();
  }, [open, seedNote]);

  const drawer = open === null ? null : DRAWERS[open];

  const discuss = issueNumber !== null && (
    <DesktopLink
      usage="plan.open"
      folder={desktopFolder}
      prompt={discussPrompt(issueNumber)}
      explain={discussExplain}
    />
  );

  return (
    <>
      <AnswerRow
        held={held}
        outstanding={outstanding}
        approveLabel={carded ? cardedLabel(outstanding, against) : approveLabel}
        carded={carded}
        against={against}
        changeLabel={carded ? 'Not what I meant' : 'Change something first'}
        onApprove={() => onDecide(proposalId, 'accept', undefined, acknowledged, answers)}
        changing={open === 'change'}
        onToggleChange={() => setOpen(open === 'change' ? null : 'change')}
        onReadPlan={onReadPlan}
        discuss={discuss}
      />

      {/* Set apart below the answers, because neither of these is about the plan.
          A change asks a planner for a different one, which is the wrong "no" for a
          goal that should not be worked at all — and reading the plan is what tends
          to produce exactly that reading. */}
      <BackOutRow
        discuss={carded && discuss}
        closing={open === 'close'}
        onToggleClose={() => setOpen(open === 'close' ? null : 'close')}
        onHold={() => onBackOut(proposalId, 'hold')}
      />

      {drawer && (
        <PlanDrawer
          drawer={drawer}
          field={field}
          text={text}
          onText={setText}
          onSubmit={(words) =>
            open === 'change' ? onDecide(proposalId, 'reject', words) : onBackOut(proposalId, 'close', words)
          }
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}

/** What the press will do, or what it is waiting for: a held button that still says Build reads as a broken one. */
function cardedLabel(outstanding: PlanCaveat[], against: boolean): string {
  const [first, ...rest] = outstanding;
  if (first === undefined) return against ? 'Replan this way' : 'Build this';
  if (rest.length > 0) return `${outstanding.length} to settle first`;
  return isPick(first) ? 'Choose one to build' : 'Tick the box to build';
}

function AnswerRow({
  held,
  outstanding,
  approveLabel,
  carded,
  against,
  changeLabel,
  onApprove,
  changing,
  onToggleChange,
  onReadPlan,
  discuss,
}: {
  held: boolean;
  outstanding: PlanCaveat[];
  approveLabel: string;
  carded: boolean;
  against: boolean;
  changeLabel: string;
  onApprove: () => Promise<unknown> | unknown;
  changing: boolean;
  onToggleChange: () => void;
  onReadPlan?: () => void;
  discuss: ReactNode;
}): JSX.Element {
  return (
    <HeadRow className="pa-row">
      <AsyncButton
        usage={{ counted: 'plan.accept' }}
        tone="primary"
        disabled={held}
        title={
          held
            ? heldTitle(outstanding)
            : against
              ? 'Send the plan back to be written on your answers — nothing is built until you see it again'
              : 'Release the plan — each part gets its own agent, branch and pull request'
        }
        onClick={onApprove}
      >
        {approveLabel}
      </AsyncButton>
      <Button
        usage={changing ? 'plan.close' : 'plan.expand'}
        ghost
        className={changing ? 'pa-on' : ''}
        title="Say what should be different — the planner amends this plan with your words rather than starting over"
        onClick={onToggleChange}
      >
        {changeLabel}
      </Button>
      {/* The way into the plan, drawn as a peer of the answers rather than as a
          banner above them: it is one of the things you can do here, and a card
          that asks for a verdict should put reading the plan on the same row as
          giving one. */}
      {onReadPlan && (
        <Button
          usage={{ counted: 'plan.view' }}
          ghost
          title="The split, the evidence, what it rules out"
          onClick={onReadPlan}
        >
          {carded ? 'Full plan' : 'Read the full plan →'}
        </Button>
      )}
      {!carded && discuss}
    </HeadRow>
  );
}

function BackOutRow({
  discuss,
  closing,
  onToggleClose,
  onHold,
}: {
  discuss: ReactNode;
  closing: boolean;
  onToggleClose: () => void;
  onHold: () => Promise<unknown> | unknown;
}): JSX.Element {
  return (
    <div className="pa-backout">
      <span className="muted small">Not the work you want?</span>
      <Button
        usage={closing ? 'plan.close' : 'plan.expand'}
        ghost
        size="small"
        className={closing ? 'pa-on' : ''}
        title="Comment on the ticket, close it, stop watching it and abandon this plan"
        onClick={onToggleClose}
      >
        Close the ticket
      </Button>
      <AsyncButton
        usage={{ counted: 'plan.abandon' }}
        ghost
        size="small"
        title="Stops watching the ticket and sends this plan back. Nothing is scheduled for it — watch it again and a fresh plan is written."
        onClick={onHold}
      >
        Just stop watching
      </AsyncButton>
      {discuss}
    </div>
  );
}

function PlanDrawer({
  drawer,
  field,
  text,
  onText,
  onSubmit,
  onClose,
}: {
  drawer: (typeof DRAWERS)[DrawerId];
  field: RefObject<HTMLInputElement | null>;
  text: string;
  onText: (text: string) => void;
  onSubmit: (words: string) => Promise<unknown> | unknown;
  onClose: () => void;
}): JSX.Element {
  const words = text.trim();
  return (
    <div
      className={`pa-drawer ${drawer.kind}`}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
      }}
    >
      <span className="pa-drawer-q">{drawer.question}</span>
      <HeadRow className="pa-drawer-row">
        <input
          ref={field}
          className="pa-drawer-note"
          placeholder={drawer.placeholder}
          value={text}
          onChange={(e) => onText(e.target.value)}
        />
        <AsyncButton
          usage={drawer.usage}
          disabled={words.length === 0}
          title={words.length === 0 ? drawer.held : drawer.ready}
          onClick={() => onSubmit(words)}
        >
          {drawer.submit}
        </AsyncButton>
        <Button usage="plan.close" ghost size="small" onClick={onClose}>
          Cancel
        </Button>
      </HeadRow>
      <span className="pa-drawer-hint">{drawer.hint}</span>
    </div>
  );
}

type DrawerId = 'change' | 'close';

const DRAWERS: Record<
  DrawerId,
  Record<'kind' | 'question' | 'placeholder' | 'submit' | 'held' | 'ready' | 'hint', string> & {
    usage: ControlUsage;
  }
> = {
  change: {
    usage: 'plan.reject',
    kind: 'pa-change',
    question: 'What should be different?',
    placeholder: 'The planner gets these words and amends the plan',
    submit: 'Send it back',
    held: 'Say what should change — this is the whole instruction the planner gets, and without it the replan asks the same question again',
    ready: 'Sends the plan back to a planner with your words',
    hint: 'Parts you keep, keep their branches and pull requests. Parts nothing has started for are retired; anything already in flight keeps running.',
  },
  close: {
    usage: { counted: 'plan.abandon' },
    kind: 'pa-close',
    question: 'Why are you closing this ticket?',
    placeholder: 'Posted on the ticket as the closing comment',
    submit: 'Comment & close',
    held: 'Say why — your words go on the ticket as the closing comment, and a close nobody can read the reason for is what this asks for words to prevent',
    ready: 'Comments with your words, closes the ticket, stops watching it and abandons this plan',
    hint: 'The ticket closes, the watch tag comes off and this plan is abandoned — nothing is scheduled for it.',
  },
};
