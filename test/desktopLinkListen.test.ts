import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ListenItem, ListenerView } from '../web/src/types.js';
import { decode } from './support/html.js';

(globalThis as { React?: typeof React }).React = React;

const { DesktopLink } = await import('../web/src/components/DesktopLink.js');
const { ListenRouteProvider } = await import('../web/src/components/listenRoute.js');

/* → docs/spec/needs-you.md#every-claude-button */

const LINK = {
  usage: 'plan.open',
  folder: '/code/app',
  prompt: '/lubbdubb:plan 395',
  label: 'Plan it',
  explain: 'to talk through the plan.',
} as const;

function render(state: ListenerView['state'] | null, direct = false, queue: ListenItem[] = []): string {
  const link = createElement(DesktopLink, { ...LINK, direct });
  const sent: ListenItem[] = [];
  const tree =
    state === null
      ? link
      : createElement(ListenRouteProvider, {
          listener: { state, on: null, queue, sent: [] },
          send: (item: ListenItem) => {
            sent.push(item);
            return Promise.resolve();
          },
          children: link,
        });
  return decode(renderToStaticMarkup(tree));
}

test('with a chat listening, a Claude button sends its prompt to the chat rather than opening a new one', () => {
  for (const state of ['listening', 'busy'] as const) {
    const html = render(state);
    assert.ok(html.startsWith('<button'), `${state}: not a send`);
    assert.ok(!html.includes('claude://'), `${state}: opens a chat of its own`);
    assert.ok(html.includes('Plan it'));
  }
});

test('with no chat listening, a Claude button starts the listen loop, never a one-off chat on its prompt', () => {
  const html = render('off');
  assert.match(html, /q=%2Flubbdubb%3Alisten/);
  assert.doesNotMatch(html, /lubbdubb%3Aplan/);
  assert.ok(html.includes('Plan it ↗'));
});

test('a direct link, or one drawn outside the shell, opens a chat on its own prompt', () => {
  for (const html of [render('listening', true), render(null)]) {
    assert.match(html, /q=%2Flubbdubb%3Aplan/);
  }
});

test('a Claude button whose prompt the chat has queued is a mark, so a second press opens no second chat', () => {
  const queued: ListenItem = { kind: 'prompt', prompt: LINK.prompt, title: 'Plan it · /lubbdubb:plan 395' };
  for (const state of ['off', 'listening'] as const) {
    const html = render(state, false, [queued]);
    assert.ok(html.includes('Queued for your Claude chat'), state);
    assert.ok(!html.includes('claude://'), state);
  }
});

test('a Claude button whose prompt the chat is on offers Send again, which opens a new listening chat', () => {
  const on: ListenItem = { kind: 'prompt', prompt: LINK.prompt, title: 'Plan it · /lubbdubb:plan 395' };
  const html = decode(
    renderToStaticMarkup(
      createElement(ListenRouteProvider, {
        listener: { state: 'busy', on, queue: [], sent: [] },
        send: () => Promise.resolve(),
        children: createElement(DesktopLink, LINK),
      }),
    ),
  );
  assert.ok(html.includes('Claude is on this'));
  assert.ok(html.includes('Not there? Send again ↗'));
  assert.match(html, /q=%2Flubbdubb%3Alisten/);
});
