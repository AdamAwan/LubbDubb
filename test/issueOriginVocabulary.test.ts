import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  handoverSource,
  issueOriginFamilies,
  issueOriginRef,
  issueOriginRole,
  parseIssueOrigin,
} from '../src/issueOrigins.js';

// Every string here is persisted — `tasks.origin_ref`, `decisions.rule`, plan part refs, escalation
// origins, `agentModels.byRule` prices — so each is spelled out rather than built.
const ROLES: Record<string, 'work' | 'evidence' | 'deliberation' | 'unrecognised'> = {
  'issue:12': 'work',
  'issue:12:part:schema': 'work',
  'issue:12:describe:44': 'evidence',
  'issue:12:describe-check:44': 'evidence',
  'issue:12:validate-local-fix:lv1': 'work',
  'issue:12:assess': 'evidence',
  'issue:12:retro': 'evidence',
  'issue:12:validate-plan': 'evidence',
  'issue:12:watch-plan': 'evidence',
  'issue:12:validate:merged-branch-gone': 'evidence',
  'issue:12:validate-failure:merged-branch-gone': 'evidence',
  'issue:12:validate-local:lv1': 'evidence',
  'issue:12:validate-remote:run1': 'evidence',
  'issue:12:run:r1': 'evidence',
  'issue:12:local:q1': 'evidence',
  'issue:12:plan': 'deliberation',
  'issue:12:appraisal': 'deliberation',
  'issue:12:investigate': 'deliberation',
  'issue:12:criteria-alignment': 'deliberation',
  'issue:12:prediction-judge': 'deliberation',
  'issue:12:sequence': 'deliberation',
  'issue:12:split:44': 'deliberation',
  'issue:12:summary': 'unrecognised',
  'issue:12:shortfall': 'unrecognised',
  'issue:12:review-stranded': 'unrecognised',
};

const MINTED: Record<string, string> = {
  root: issueOriginRef('root', 12),
  plan: issueOriginRef('plan', 12),
  appraisal: issueOriginRef('appraisal', 12),
  investigate: issueOriginRef('investigate', 12),
  criteriaAlignment: issueOriginRef('criteriaAlignment', 12),
  predictionJudge: issueOriginRef('predictionJudge', 12),
  sequence: issueOriginRef('sequence', 12),
  summary: issueOriginRef('summary', 12),
  shortfall: issueOriginRef('shortfall', 12),
  reviewStranded: issueOriginRef('reviewStranded', 12),
  assess: issueOriginRef('assess', 12),
  retro: issueOriginRef('retro', 12),
  validationPlan: issueOriginRef('validationPlan', 12),
  watchPlan: issueOriginRef('watchPlan', 12),
  part: issueOriginRef('part', 12, 'schema'),
  split: issueOriginRef('split', 12, 44),
  describe: issueOriginRef('describe', 12, 44),
  describeCheck: issueOriginRef('describeCheck', 12, 44),
  validate: issueOriginRef('validate', 12, 'merged-branch-gone'),
  validateFailure: issueOriginRef('validateFailure', 12, 'merged-branch-gone'),
  localValidation: issueOriginRef('localValidation', 12, 'lv1'),
  localValidationFix: issueOriginRef('localValidationFix', 12, 'lv1'),
  remoteValidation: issueOriginRef('remoteValidation', 12, 'run1'),
  run: issueOriginRef('run', 12, 'r1'),
  localQueue: issueOriginRef('localQueue', 12, 'q1'),
};

test('each origin family mints exactly the string it has always minted', async () => {
  assert.deepEqual(MINTED, {
    root: 'issue:12',
    plan: 'issue:12:plan',
    appraisal: 'issue:12:appraisal',
    investigate: 'issue:12:investigate',
    criteriaAlignment: 'issue:12:criteria-alignment',
    predictionJudge: 'issue:12:prediction-judge',
    sequence: 'issue:12:sequence',
    summary: 'issue:12:summary',
    shortfall: 'issue:12:shortfall',
    reviewStranded: 'issue:12:review-stranded',
    assess: 'issue:12:assess',
    retro: 'issue:12:retro',
    validationPlan: 'issue:12:validate-plan',
    watchPlan: 'issue:12:watch-plan',
    part: 'issue:12:part:schema',
    split: 'issue:12:split:44',
    describe: 'issue:12:describe:44',
    describeCheck: 'issue:12:describe-check:44',
    validate: 'issue:12:validate:merged-branch-gone',
    validateFailure: 'issue:12:validate-failure:merged-branch-gone',
    localValidation: 'issue:12:validate-local:lv1',
    localValidationFix: 'issue:12:validate-local-fix:lv1',
    remoteValidation: 'issue:12:validate-remote:run1',
    run: 'issue:12:run:r1',
    localQueue: 'issue:12:local:q1',
  });
});

test('every declared family is minted, parsed and classified, so a new one cannot arrive unclassified', async () => {
  assert.deepEqual([...issueOriginFamilies].sort(), Object.keys(MINTED).sort());

  for (const family of issueOriginFamilies) {
    const ref = MINTED[family];
    assert.ok(ref !== undefined, `family ${family} mints nothing this test asserts`);
    const parsed = parseIssueOrigin(ref);
    assert.deepEqual(
      { family: parsed?.family, issueNumber: parsed?.issueNumber },
      { family, issueNumber: 12 },
      `${ref} parses back to ${family}`,
    );
    assert.equal(issueOriginRole(12, ref), ROLES[ref], `${ref} carries its declared role`);
  }
});

test('an origin outside the issue, or under an unknown suffix, keeps its own answer', async () => {
  assert.equal(issueOriginRole(12, null), null);
  assert.equal(issueOriginRole(12, 'issue:120'), null);
  assert.equal(issueOriginRole(12, 'pr:40:ci'), null);
  assert.equal(issueOriginRole(12, 'issue:12:something-added-later'), 'unrecognised');
  assert.equal(parseIssueOrigin('issue:12:something-added-later'), null);
  assert.equal(parseIssueOrigin('pr:40:ci'), null);
  assert.equal(parseIssueOrigin(null), null);
});

test('a role is judged on the suffix, so a malformed id is still that family', async () => {
  assert.equal(issueOriginRole(12, 'issue:12:validate-local:'), 'evidence');
  assert.equal(issueOriginRole(12, 'issue:12:validate-local-fix:no such id'), 'work');
  assert.equal(issueOriginRole(12, 'issue:12:part:'), 'work');
  assert.equal(issueOriginRole(12, 'issue:12:validate-plan:extra'), 'unrecognised');
});

test('the handover pairs are declared, and only the planner inherits one', async () => {
  assert.deepEqual(handoverSource('issue:12:plan'), { issueNumber: 12, from: 'appraisal' });
  for (const family of issueOriginFamilies) {
    if (family === 'plan') continue;
    const ref = MINTED[family];
    assert.equal(handoverSource(ref!), null, `${ref} inherits nothing — a pair not declared here is no pair`);
  }
  assert.equal(handoverSource('issue:12:something-added-later'), null);
  assert.equal(handoverSource(null), null);
});
