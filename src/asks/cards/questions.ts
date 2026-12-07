import { agentParked, authoredFrame, escalationOf, goalTag, type AskFrame, type FamilyCards } from './card.js';
import type { AskDraft, AskInputs } from '../queue.js';

// → docs/spec/11-needs-you.md#one-card

const parkedOrNull = (row: AskDraft): string | null => agentParked(row);

function escalationFrame(row: AskDraft, inputs: AskInputs): AskFrame {
  const e = escalationOf(row, inputs);
  const goal = goalTag(row);
  const on = goal === null ? 'this goal' : `goal ${goal}`;
  let defaults: AskFrame;
  if (e?.context.blocked) {
    defaults = {
      why: `The agent concluded ${on} is blocked on something outside its reach; only you can release it`,
      waiting: `${on === 'this goal' ? 'The goal' : `Goal ${goal}`} stays parked until you release it`,
    };
  } else if (e?.context.supervisor !== undefined) {
    defaults = { why: 'The supervisor needs a decision it cannot take on its own', waiting: parkedOrNull(row) };
  } else if (Array.isArray(e?.context.questions) && e.context.questions.length > 1) {
    defaults = { why: 'The agent needs several answers that only you can give', waiting: parkedOrNull(row) };
  } else {
    defaults = { why: 'The agent hit a question that only you can answer', waiting: parkedOrNull(row) };
  }
  return { ...defaults, ...authoredFrame(e?.context) };
}

export const QUESTION_CARDS: FamilyCards<'questions'> = {
  escalation: {
    label: 'Question',
    symbol: '?',
    tone: 'blue',
    verb: 'Answer',
    urgency: 'now',
    stage: 3,
    frame: escalationFrame,
  },
  questions: {
    label: 'Open questions',
    symbol: '\u2047',
    tone: 'amber',
    verb: 'Answer',
    urgency: 'next',
    stage: 4,
    frame: (row) => ({
      why: 'The discussion on this story has open questions that only people can settle',
      waiting: `${goalTag(row) === null ? 'The story' : `Story ${goalTag(row)}`} will not be picked up until they are answered`,
    }),
  },
  permission: {
    label: 'Permission',
    symbol: '\u2298',
    tone: 'amber',
    verb: 'Allow or deny',
    urgency: 'now',
    stage: 3,
    frame: (row, inputs) => {
      const permission = escalationOf(row, inputs)?.context.permission;
      const wants = permission === undefined ? 'a tool' : `“${permission.toolName}”`;
      return {
        why: `The agent asked to use ${wants}, which needs your say-so`,
        waiting: parkedOrNull(row),
        ...authoredFrame(escalationOf(row, inputs)?.context),
      };
    },
  },
  profile: {
    label: 'Profile',
    symbol: '\u2299',
    tone: 'blue',
    verb: 'Answer',
    urgency: 'next',
    stage: 4,
    frame: (row, inputs) => {
      const number = /^issue:(\d+)/.exec(row.goalRef ?? '')?.[1];
      const profile = inputs.world.issues.find((i) => String(i.number) === number)?.appraisal?.proposedProfile;
      return {
        why: `${profile == null ? 'A different' : `The “${profile}”`} agent profile was proposed for this goal; which profile runs it is your call`,
        waiting: `${goalTag(row) === null ? 'The goal' : `Goal ${goalTag(row)}`} is not started until you answer`,
      };
    },
  },
  reply: {
    label: 'Reply',
    symbol: '\u21b5',
    tone: 'amber',
    verb: 'Review draft',
    urgency: 'next',
    stage: 1,
    frame: (row, inputs) => ({
      why: 'The agent drafted a reply to a reviewer; what goes out under your name is yours to approve',
      waiting: 'The reply is not posted, and the review thread stays open, until you approve',
      ...authoredFrame(escalationOf(row, inputs)?.context),
    }),
  },
};
