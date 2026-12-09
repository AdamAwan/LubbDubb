import { test } from 'node:test';
import assert from 'node:assert/strict';
import { trackerFieldMap, validateTrackerFields } from '../src/integrations/azure/trackerFields.js';

test('tracker fields take reference names for known slots, each a different field', () => {
  validateTrackerFields({ plan: 'Custom.Plan', goalCheck: 'Custom.GoalCheck', arrival: 'Custom.ReachedEnvironment' });
  assert.throws(() => validateTrackerFields({ proof: 'Custom.Proof' }), /not a slot/);
  assert.throws(() => validateTrackerFields({ plan: 'Plan' }), /reference name/);
  assert.throws(() => validateTrackerFields({ plan: 'Custom.Plan', goalCheck: 'custom.plan' }), /same field/);
});

test('a blank field name leaves its slot a comment', () => {
  assert.deepEqual(
    [...trackerFieldMap({ plan: ' ', goalCheck: 'Custom.GoalCheck' })],
    [['goalCheck', 'Custom.GoalCheck']],
  );
  assert.deepEqual([...trackerFieldMap(undefined)], []);
});
