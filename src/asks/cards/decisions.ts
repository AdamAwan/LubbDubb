import type { Proposal } from '../../types.js';
import type { AskDraft, AskInputs } from '../queue.js';
import { agentParked, authoredFrame, escalationOf, goalTag, type AskFrame, type FamilyCards } from './card.js';

// → docs/spec/needs-you.md#one-card

function proposalOf(row: AskDraft, inputs: AskInputs): Proposal | undefined {
  const escalation = escalationOf(row, inputs);
  if (escalation === undefined) return undefined;
  return (inputs.proposals ?? []).find((p) => p.escalationId === escalation.id);
}

function prNumberOf(row: AskDraft, inputs: AskInputs): number | null {
  if (row.prNumber !== undefined) return row.prNumber;
  const fromAction = proposalOf(row, inputs)?.action.prNumber;
  if (typeof fromAction === 'number') return fromAction;
  const fromContext = escalationOf(row, inputs)?.context.prNumber;
  return typeof fromContext === 'number' ? fromContext : null;
}

function waitsOn(row: AskDraft, text: string): string {
  return agentParked(row) ?? text;
}

function goalOrThis(row: AskDraft, fallback: string): string {
  return goalTag(row) ?? fallback;
}

function authored(row: AskDraft, inputs: AskInputs, defaults: AskFrame): AskFrame {
  return { ...defaults, ...authoredFrame(escalationOf(row, inputs)?.context) };
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export const DECISION_CARDS: FamilyCards<'decisions'> = {
  plan: {
    label: 'Plan',
    symbol: '◇',
    tone: 'blue',
    verb: 'Approve plan',
    urgency: 'now',
    stage: 3,
    frame: (row, inputs) => {
      const planId = proposalOf(row, inputs)?.action.planId;
      const parts = (inputs.planParts ?? []).filter((p) => p.planId === planId && p.status !== 'retired').length;
      const goal = goalOrThis(row, 'The goal');
      return authored(row, inputs, {
        why:
          parts > 0
            ? `The planner split it into ${plural(parts, 'part', 'parts')}; nothing is scheduled until you approve or change it.`
            : 'Plans need a person’s approval before any of the work is scheduled.',
        waiting: waitsOn(row, `${goal} can’t start building until the plan is approved`),
      });
    },
  },
  amendment: {
    label: 'Amendment',
    symbol: '△',
    tone: 'amber',
    verb: 'Open the plan',
    urgency: 'next',
    stage: 3,
    frame: (row) => ({
      why: 'A change to the running plan is recorded and only you can accept it, yet no card was ever raised to ask you.',
      waiting: `${goalOrThis(row, 'The goal')}’s plan carries on unchanged until it is answered`,
    }),
  },
  order: {
    label: 'Order',
    symbol: '≡',
    tone: 'amber',
    verb: 'Answer order',
    urgency: 'now',
    stage: 4,
    frame: (row) => ({
      why: 'An agent proposed which stories under this Feature go first; an order holds work, so a person answers it.',
      waiting: row.note === undefined ? null : `${row.note} can’t start until you answer`,
    }),
  },
  merge: {
    label: 'Merge',
    symbol: '⊕',
    tone: 'amber',
    verb: 'Merge or hold',
    urgency: 'now',
    stage: 0,
    frame: (row, inputs) => {
      const pr = prNumberOf(row, inputs);
      const name = pr === null ? 'The pull request' : `PR #${pr}`;
      return authored(row, inputs, {
        why: `${name} is ready, but merging is irreversible, so a person gives the verdict.`,
        waiting: waitsOn(row, `${name} can’t merge until you say yes`),
      });
    },
  },
  shortfall: {
    label: 'Shortfall',
    symbol: '✗',
    tone: 'blue',
    verb: 'Choose next step',
    urgency: 'next',
    stage: 2,
    frame: (row, inputs) =>
      authored(row, inputs, {
        why: 'Everything planned was delivered, yet the goal isn’t met; whether to do more or accept it is your call.',
        waiting: waitsOn(row, `${goalOrThis(row, 'The goal')} can’t be closed out until you decide`),
      }),
  },
  findings: {
    label: 'Findings',
    symbol: '⌕',
    tone: 'blue',
    verb: 'Act on findings',
    urgency: 'now',
    stage: 3,
    frame: (row) => ({
      why: 'The investigation found a cause and recommends a way forward; choosing it is up to a person.',
      waiting: `${goalOrThis(row, 'The goal')} isn’t planned or picked up until you answer`,
    }),
  },
  intake: {
    label: 'Intake',
    symbol: '◌',
    tone: 'blue',
    verb: 'Let it in',
    urgency: 'next',
    stage: 4,
    frame: (row) => ({
      why: 'The ticket reads as too unclear to build from; clarify it or let it in anyway.',
      waiting: `Nothing is built for ${goalOrThis(row, 'it')} until the ticket changes or you let it in`,
    }),
  },
  validation_plan: {
    label: 'Checks',
    symbol: '◈',
    tone: 'green',
    verb: 'Approve checks',
    urgency: 'next',
    stage: 2,
    frame: (row, inputs) => {
      const checks = proposalOf(row, inputs)?.action.checks;
      const count = typeof checks === 'number' ? ` ${plural(checks, 'check', 'checks')}` : ' checks';
      return authored(row, inputs, {
        why: `The proof for this goal is${count} someone must agree on: what counts as working.`,
        waiting: waitsOn(row, `${goalOrThis(row, 'The goal')} can’t be tested until the checks are agreed`),
      });
    },
  },
  placement: {
    label: 'Backlog',
    symbol: '▣',
    tone: 'amber',
    verb: 'Pick a parent',
    urgency: 'later',
    stage: 4,
    frame: (row) => ({
      why:
        row.placementField === 'areaPath'
          ? 'It sits on no team’s board, and which team owns it is your call.'
          : 'It has no parent Feature, and where it belongs in the backlog is your call.',
      waiting: null,
    }),
  },
  assign: {
    label: 'Assign',
    symbol: '→',
    tone: 'blue',
    verb: 'Pick someone',
    urgency: 'next',
    stage: 1,
    frame: (row, inputs) => {
      const pr = prNumberOf(row, inputs);
      const name = pr === null ? 'The pull request' : `PR #${pr}`;
      return {
        why: `${name} is ready for a person and nobody is on it; only you know who should look.`,
        waiting: `${name} sits unreviewed until someone is assigned`,
      };
    },
  },
  assigned: {
    label: 'Assigned',
    symbol: '⤓',
    tone: 'blue',
    verb: 'Review',
    urgency: 'later',
    stage: 1,
    frame: (row, inputs) => {
      const pr = prNumberOf(row, inputs);
      const name = pr === null ? 'The pull request' : `PR #${pr}`;
      return {
        why:
          row.note === undefined
            ? `${name} is assigned to you, and the fleet doesn’t review for you.`
            : `${name} is waiting on you as a reviewer (${row.note.toLowerCase()}).`,
        waiting: `${name} can’t move on until you’ve looked`,
      };
    },
  },
  bot_pr: {
    label: 'Bot PR',
    symbol: '⇡',
    tone: 'amber',
    verb: 'Sort out PR',
    urgency: 'next',
    stage: 1,
    frame: (row, inputs) => {
      const pr = prNumberOf(row, inputs);
      const name = pr === null ? 'A bot’s pull request' : `PR #${pr}`;
      return {
        why: `${name}${row.note === undefined ? '' : ` (from ${row.note})`} was put on you and is in trouble; the fleet leaves bots’ PRs alone.`,
        waiting: `${name} stays stuck until it is fixed or closed`,
      };
    },
  },
};
