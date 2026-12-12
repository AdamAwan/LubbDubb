import { test } from 'node:test';
import assert from 'node:assert/strict';

import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import type { PulsePassReading, PulseReading } from '../src/types.js';
import { summarisePulse } from '../web/src/view/pulseView.js';
import { PulseTipBody } from '../web/src/console/PulseTip.js';
import { decode } from './support/html.js';

function pass(id: string, lastMs: number, pacesItself = false): PulsePassReading {
  return {
    id,
    phase: 'world',
    everyMs: null,
    pacesItself,
    readWorld: false,
    outcome: 'ran',
    lastRanAt: '2026-12-04T10:00:00.000Z',
    lastMs,
    nextDueAt: null,
  };
}

const pulse: PulseReading = {
  lastCycle: { cycleId: 'c1', source: 'timer', at: '2026-12-04T10:00:00.000Z', totalMs: 900, steps: [] },
  passes: [pass('naming', 40), pass('schedules', 500, true), pass('graph', 10), pass('retention', 300, true)],
};

test('a desk that paces itself is not counted as running every cycle, nor among the slowest', () => {
  const s = summarisePulse(pulse, Date.parse('2026-12-04T10:00:01.000Z'));
  assert.deepEqual(
    s.ran.map((p) => p.id),
    ['naming', 'graph'],
  );
  assert.deepEqual(s.ownClock, ['schedules', 'retention']);
});

test('the pulse card names the desks that keep their own clock', () => {
  const html = decode(
    renderToStaticMarkup(
      createElement(PulseTipBody, { pulse, heading: 'Next scan', now: Date.parse('2026-12-04T10:00:01.000Z') }),
    ),
  );
  const text = html.replace(/<[^>]+>/g, '');
  assert.match(text, /Ran 2/);
  assert.match(text, /Own clock 2 · schedules · retention/);
  assert.doesNotMatch(text, /Ran 4/);
});
