import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { createElement } from 'react';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildViewModel } from '../web/src/view/viewModel.js';
import type { CockpitActions } from '../web/src/cockpit/actions.js';
import type { HumanTask } from '../web/src/types.js';

(globalThis as { React?: typeof React }).React = React;

const { buildFixtureState } = await import('./support/cockpitFixtures.js');
const { taskBody } = await import('../web/src/console/taskAsks.js');
const { TaskAnswers, VerdictAnswers } = await import('../web/src/console/taskAnswers.js');

const verdict: HumanTask = {
  id: 'verdict-1',
  title: 'Sign off the verdict on #412: proven, usage not measured',
  detail: null,
  originRef: 'issue:412',
  partId: null,
  kind: 'outcome',
  agentId: null,
  taskId: null,
  status: 'open',
  resolution: null,
  createdAt: '2026-05-02T00:00:00.000Z',
  updatedAt: '2026-05-02T00:00:00.000Z',
  resolvedAt: null,
  dismissedAt: null,
} as HumanTask;

function verdictView() {
  const state = buildFixtureState();
  return buildViewModel({
    state: { ...state, humanTasks: [...(state.humanTasks ?? []), verdict] },
    now: Date.now(),
    connected: true,
    setup: null,
    selected: null,
    lastPulseAt: Date.now(),
    viewingPlan: null,
    viewingRetro: null,
    hatching: null,
    viewingScratchpad: null,
    selectedGoal: null,
    consolePanel: null,
    tab: 'home',
  });
}

test('an open verdict on the close-out row draws Sign off and Send back, not only a conversation', () => {
  const actions = new Proxy({}, { get: () => () => undefined }) as CockpitActions;
  const row = { id: verdict.id, kind: 'close_out' } as Parameters<typeof taskBody>[0];
  for (const inPane of [true, false]) {
    const html = renderToStaticMarkup(createElement(() => taskBody(row, verdictView(), actions, inPane)));
    assert.match(html, />Sign off</);
    assert.match(html, />Send back</);
  }
});

test('Sign off settles the verdict done and Send back settles it declined with the note', async () => {
  const calls: string[] = [];
  const actions = new Proxy(
    {},
    {
      get: (_t, name) => (id: string, note?: string) => {
        calls.push(`${String(name)}:${id}:${note ?? ''}`);
      },
    },
  ) as CockpitActions;
  const verdictEl = VerdictAnswers({ task: verdict, view: verdictView(), actions }) as ReactElement<
    Parameters<typeof TaskAnswers>[0]
  >;
  const el = TaskAnswers(verdictEl.props) as ReactElement<{
    onDone: (id: string, note?: string) => unknown;
    onDecline: (id: string, note: string) => unknown;
  }>;
  await el.props.onDone('verdict-1');
  await el.props.onDecline('verdict-1', 'usage was never read');
  assert.deepEqual(calls, ['completeHumanTask:verdict-1:', 'declineHumanTask:verdict-1:usage was never read']);
});
