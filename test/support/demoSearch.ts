import { searchRecords, type SearchInputs } from '../../src/search/records.js';
import { runSearch } from '../../src/search/search.js';
import type { SearchPayload } from '../../src/wire.js';
import { buildFixtureState } from './cockpitFixtures.js';
import type { DemoRoutes } from './demoRoutes.js';

// → docs/spec/development.md#the-hosted-demo

export const EMPTY_SEARCH_INPUTS: SearchInputs = {
  tickets: [],
  issues: [],
  issueRuns: [],
  pullRequests: [],
  nodes: [],
  plans: [],
  planParts: [],
  escalations: [],
  featureQuestions: [],
  moduleQuestions: [],
  humanTasks: [],
  picks: [],
  reviewDecisions: [],
  investigations: [],
  conclusions: [],
  deliveries: [],
  shortfalls: [],
  appraisals: [],
  prReviews: [],
  evidence: [],
  checks: [],
  localValidations: [],
  retrospectives: [],
  notes: [],
  jobs: [],
  tasks: [],
};

function found(q: string): SearchPayload {
  const state = buildFixtureState();
  const { world } = state;
  const records = searchRecords({
    ...EMPTY_SEARCH_INPUTS,
    issues: world.issues,
    pullRequests: [...(state.archivedPullRequests ?? []), ...(world.closedPullRequests ?? []), ...world.pullRequests],
    plans: state.plans,
    planParts: state.planParts,
    escalations: state.escalations,
    humanTasks: state.humanTasks,
    checks: state.validationChecks,
    jobs: state.jobs,
    tasks: state.tasks,
  });
  return { ...runSearch(records, q), refUrls: state.refUrls };
}

export const demoSearchRoutes: DemoRoutes = {
  '/api/search': (url) => found(url.searchParams.get('q') ?? ''),
};
