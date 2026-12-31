import type { JSX } from 'react';
import { relTime, linkify } from './util.js';
import { UntilTime } from './Elapsed.js';
import { renderMarkdown } from './markdown.js';
import { AsyncButton } from './AsyncButton.js';
import { CheckSetAsk, useCheckDeclines } from './CheckSetAsk.js';
import { Button } from './button.js';
import { Tag } from './tag.js';
import type { Escalation } from '../types.js';
import type { Card, CardProps } from './escalationReading.js';
import { Collapsible } from './collapsible.js';
import { RecommendedLine, recommendedFirst } from './recommended.js';
import type { TicketChange } from './ticketChange.js';

// → docs/spec/cockpit.md

type Declines = ReturnType<typeof useCheckDeclines>;

export function CardHead({
  escalation,
  card,
  resumedAt,
  now,
  refUrls,
}: {
  escalation: Escalation;
  card: Card;
  resumedAt: string | null | undefined;
  now: number | undefined;
  refUrls: Record<string, string>;
}): JSX.Element {
  const { questions, decidable, permission, resumed, expiring, signal } = card;
  return (
    <div className="card-head">
      <span className={`esc-kind${card.block ? ' esc-kind-hold' : ''}`}>
        <i className={`dot ${card.block ? 'amber' : 'blue'}`} />
        {card.kind}
      </span>
      {questions && (
        <Tag tone="blue" title="Answered together, in one reply">
          {questions.length} questions
        </Tag>
      )}
      {decidable && (
        <Tag tone="amber" title="Accepting performs this act; nothing happens until you do">
          needs your decision
        </Tag>
      )}
      {permission && (
        <Tag tone="amber" title="An agent is blocked on this command until you allow or deny it">
          wants permission
        </Tag>
      )}
      {resumed && (
        <Tag
          tone="green"
          title={`The agent has made tool calls since asking (last ${relTime(resumedAt!, now)}), so it carried on rather than waiting. Probably safe to dismiss.`}
        >
          agent resumed
        </Tag>
      )}
      {expiring && (
        <span
          className="tag t-amber esc-expiry"
          title="This agent stopped without saying whether it had finished, and did not answer when asked. Unless you say otherwise, the harness records it done when this runs out — its branch, commits and pull request are kept, and its worktree slot goes back to the fleet."
        >
          done in <UntilTime at={expiring} />
        </span>
      )}
      {signal && <Tag>{linkify(signal, refUrls)}</Tag>}
      <span className="muted small esc-time">{relTime(escalation.createdAt, now)}</span>
    </div>
  );
}

export function CardProse({
  escalation,
  card,
  refUrls,
}: {
  escalation: Escalation;
  card: Card;
  refUrls: Record<string, string>;
}): JSX.Element {
  const { context } = escalation;
  return (
    <>
      <div className="escalation-prompt">{linkify(card.headline, refUrls)}</div>
      {/* The rest of the harness's own prose, paragraph breaks kept. They were
          always in the string and the renderer was eating them — `plan-approval`
          and a wedged plan both write what accepting and rejecting do as their own
          paragraphs, and both arrived as one run-on sentence. */}
      {card.body ? (
        card.bodyFolded ? (
          <Collapsible
            subject="escalation"
            className="escalation-body esc-fold"
            title="What accepting and rejecting do"
          >
            {renderMarkdown(card.body, refUrls)}
          </Collapsible>
        ) : (
          <div className="escalation-body">{renderMarkdown(card.body, refUrls)}</div>
        )
      ) : null}

      {card.ticketChange ? <TicketChangeDiff change={card.ticketChange} refUrls={refUrls} /> : null}

      {card.block ? <BlockFacts block={card.block} refUrls={refUrls} /> : null}

      {context.taskTitle ? <div className="muted small">re: {linkify(String(context.taskTitle), refUrls)}</div> : null}

      {context.recentOutput ? (
        <Collapsible subject="escalation" className="esc-context" title="What the agent was doing">
          <pre className="esc-output">{context.recentOutput}</pre>
        </Collapsible>
      ) : null}
    </>
  );
}

const DIFF_MARK = { added: '+', removed: '−', same: ' ' } as const;

function TicketChangeDiff({ change, refUrls }: { change: TicketChange; refUrls: Record<string, string> }): JSX.Element {
  return (
    <>
      <dl className="cd esc-facts">
        <dt>Why</dt>
        <dd>{linkify(change.why, refUrls)}</dd>
        <dt>Source</dt>
        <dd>{linkify(change.source, refUrls)}</dd>
      </dl>
      {change.parts.map((part) => (
        <div key={part.label} className="ticket-diff">
          <div className="ticket-diff-label">{part.label}</div>
          {part.lines.map((line, i) =>
            line.kind === 'gap' ? (
              <div key={i} className="ticket-diff-line gap">
                … {line.count} unchanged {line.count === 1 ? 'line' : 'lines'}
              </div>
            ) : (
              <div key={i} className={`ticket-diff-line ${line.kind}`}>
                <span className="ticket-diff-mark">{DIFF_MARK[line.kind]}</span>
                {line.text || '\u00a0'}
              </div>
            ),
          )}
        </div>
      ))}
      {change.commit ? (
        <>
          <div className="muted small">
            Accepting writes nothing: commit the new text to {change.commit.doc} yourself.
          </div>
          <Collapsible subject="escalation" className="esc-context" title="The whole new text">
            <pre className="esc-output">{change.commit.text}</pre>
          </Collapsible>
        </>
      ) : null}
    </>
  );
}

function BlockFacts({
  block,
  refUrls,
}: {
  block: NonNullable<Escalation['context']['blocked']>;
  refUrls: Record<string, string>;
}): JSX.Element {
  return (
    <>
      <dl className="cd esc-facts">
        <dt>Why it stopped</dt>
        <dd>{renderMarkdown(block.reason, refUrls)}</dd>
        {block.note.trim() ? (
          <>
            <dt>Done so far</dt>
            <dd>{renderMarkdown(block.note, refUrls)}</dd>
          </>
        ) : null}
      </dl>
      <div className="esc-hold">
        <i className="dot amber" />
        On hold: nothing is dispatched for this goal until you release it.
      </div>
    </>
  );
}

export function CardDetail({
  escalation,
  card,
  refUrls,
  declines,
  now,
}: {
  escalation: Escalation;
  card: Card;
  refUrls: Record<string, string>;
  declines: Declines;
  now: number | undefined;
}): JSX.Element {
  const { context } = escalation;
  const { checkSet, decidable } = card;
  return (
    <>
      {context.approvals?.length ? (
        <div className="esc-context">
          <div className="lb lb-sm">Approved by</div>
          <ul className="esc-approvals">
            {context.approvals.map((a, i) => (
              <li key={i}>
                {a.by}
                {a.at ? <span className="muted"> · {relTime(a.at, now)}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {/* Markdown, unlike `recentOutput` above it: that is terminal output and
          preformatted is what it *is*, while this is someone writing to a human
          and a `<pre>` flattens its structure into one grey block.

          Not a `<details>`, and not height-capped. This is the thing you opened
          the panel to read — `Bench.tsx` makes the same call for its stations,
          "a `<details>` you have to open first is a step between you and the job"
          — and a 180px window onto a two-thousand-character assessment is the
          wall it replaced, with a scrollbar. The card grows; the panel scrolls. */}
      {checkSet !== null ? <CheckSetAsk set={checkSet} declines={declines} /> : null}

      {context.detail && checkSet === null && card.carded === null ? (
        <div className="esc-context">
          <div className="lb lb-sm">{detailLabel(context, escalation.agentId)}</div>
          <div className="esc-detail">{renderMarkdown(String(context.detail), refUrls)}</div>
        </div>
      ) : null}

      {context.draft ? (
        <Collapsible
          subject="escalation"
          className="esc-context"
          defaultOpen={decidable?.kind === 'reply_draft'}
          title="Draft reply"
        >
          <pre className="esc-output">{context.draft}</pre>
        </Collapsible>
      ) : null}
    </>
  );
}

export function AgentActions({
  agentId,
  expiring,
  onOpenAgent,
  onComplete,
  onExtend,
}: {
  agentId: string;
  expiring: string | null;
  onOpenAgent?: ((agentId: string) => void) | undefined;
  onComplete?: ((agentId: string) => Promise<unknown> | unknown) | undefined;
  onExtend?: ((agentId: string) => Promise<unknown> | unknown) | undefined;
}): JSX.Element {
  return (
    <div className="esc-agent-actions">
      {onOpenAgent ? (
        <Button
          ghost
          size="small"
          usage={{ counted: 'agent.view' }}
          className="esc-open"
          onClick={() => onOpenAgent(agentId)}
        >
          Open agent transcript →
        </Button>
      ) : null}
      {onComplete ? (
        <AsyncButton
          ghost
          size="small"
          usage="agent.accept"
          title="The agent is finished: record it done, reclaim its worktree, and close this out"
          onClick={() => onComplete(agentId)}
        >
          Mark work done
        </AsyncButton>
      ) : null}
      {/* Only where a clock is actually running: an Extend button on a card with
          no countdown would offer to postpone nothing, and 409. */}
      {expiring && onExtend ? (
        <AsyncButton
          ghost
          size="small"
          usage="escalation.defer"
          title="Hold the countdown for another fifteen minutes while you read the transcript. Nothing is decided by this."
          onClick={() => onExtend(agentId)}
        >
          Give me 15 minutes
        </AsyncButton>
      ) : null}
    </div>
  );
}

export function PlanOpen({
  card,
  onViewPlan,
}: {
  card: Card;
  onViewPlan: CardProps['onViewPlan'];
}): JSX.Element | null {
  const { planId, planDecidable } = card;
  if (!planId || planDecidable) return null;
  return (
    <Button className="esc-plan-open" usage={{ counted: 'plan.view' }} onClick={() => onViewPlan!(planId)}>
      <span className="esc-plan-open-label">Read the full plan</span>
      <span className="esc-plan-open-hint">the split, the evidence, what it rules out →</span>
    </Button>
  );
}

export function QuickAnswers({ card, onAnswer }: { card: Card; onAnswer: CardProps['onAnswer'] }): JSX.Element | null {
  const { decidable, permission, questions, quick, recommended } = card;
  if (decidable || permission || questions) return null;
  return (
    <>
      {recommended && <RecommendedLine recommended={recommended} />}
      {quick.length > 0 && (
        <div className="esc-quick">
          {recommendedFirst(quick, recommended).map(({ option, tone, label }) => (
            <AsyncButton
              key={option}
              size="small"
              tone={tone}
              usage={{ counted: 'escalation.send' }}
              onClick={() => onAnswer(option)}
            >
              {label}
            </AsyncButton>
          ))}
        </div>
      )}
    </>
  );
}

/* Not on a card that asks for a verdict: those already carry the answer
   that clears them — Reject, or the ticket answers under a plan — and a
   second control that rejects by another name is one an operator presses
   meaning "not now". */
export function DismissRow({
  card,
  escalationId,
  text,
  onDismiss,
}: {
  card: Card;
  escalationId: string;
  text: string;
  onDismiss: CardProps['onDismiss'];
}): JSX.Element | null {
  if (!onDismiss || card.decidable || card.block) return null;
  const { permission } = card;
  return (
    <div className="esc-dismiss">
      <AsyncButton
        ghost
        size="small"
        usage={{ counted: 'escalation.reject' }}
        title={DISMISS_HINT[permission ? 'permission' : 'question']}
        onClick={() => onDismiss(escalationId, text.trim() || undefined)}
      >
        {permission ? 'Dismiss (denies)' : 'Dismiss'}
      </AsyncButton>
      {card.resumed && <span className="muted small">the agent moved on without this</span>}
    </div>
  );
}

function detailLabel(context: Record<string, unknown>, agentId: string | null | undefined): string {
  const declared = context.detailFrom;
  if (typeof declared === 'string' && declared.trim()) return declared.trim();
  return agentId ? 'Detail from the agent' : 'Detail';
}

const DISMISS_HINT: Record<string, string> = {
  question: 'Clear this from "Needs you" without sending the agent anything',
  permission: 'Clear this by denying the command — the agent is told and carries on',
};
