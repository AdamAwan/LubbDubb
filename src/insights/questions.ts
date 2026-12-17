import type { FineCheck, Finding, FindingCheck, InsightQuestion, PageFinding } from '../types.js';

// → docs/spec/insights.md#the-four-questions

/** Which question each check answers. Total, so a new check does not compile until it is placed. */
const QUESTION_OF: Readonly<Record<FindingCheck, InsightQuestion>> = {
  ask_wait: 'time',
  goal_over_rank: 'right_work',
  module_bugs: 'done_right',
  allowance: 'capacity',
  unreachable_tool: 'capacity',
  review_kind: 'done_right',
  shipped_not_holding: 'done_right',
  gap_repeats: 'time',
  flaky_check: 'done_right',
  other_overused: 'time',
  advice_declined: 'time',
  shipped_unchecked: 'done_right',
  triage_missed: 'done_right',
  module_look: 'done_right',
  fleet_look: 'capacity',
};

/** A finding tagged by its first line's check: the one LubbDubb counted, or the supervisor's own look. */
export function tagFinding(finding: Finding): PageFinding {
  const check = finding.lines[0]?.check ?? 'fleet_look';
  return { ...finding, question: QUESTION_OF[check] };
}

/** A check counted and fine, tagged with the question it answers. */
export function tagFine(fine: Omit<FineCheck, 'question'>): FineCheck {
  return { ...fine, question: QUESTION_OF[fine.key] };
}
