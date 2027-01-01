import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Kit, KitButton, Pill } from '../web/src/components/kit.js';
import { repoText } from './support/paths.js';

// → docs/spec/look.md#the-component-library

const draw = (primary: boolean): string =>
  renderToStaticMarkup(
    createElement(
      Kit,
      null,
      createElement(KitButton, { primary, usage: { counted: 'pr.view' }, children: 'Decide' }),
      createElement(Pill, { tone: 'red', children: 'Held' }),
    ),
  ).replace(/<style[\s\S]*?<\/style>/g, '');

test('library components are coloured by the cockpit’s tokens', () => {
  const html = draw(true);
  assert.match(html, /--button-bg:var\(--accent\)/);
  assert.match(html, /--badge-bg:color-mix\(in srgb, var\(--cn-red\)/);
  assert.doesNotMatch(html, /#[0-9a-f]{6}|rgba?\(/i, 'a colour no theme can reach');
  assert.match(draw(false), /--button-bg:var\(--cn-panel-2\)/);
});

test('only per-component library sheets are imported, ahead of the cockpit’s own', () => {
  const main = repoText('web/src/main.tsx');
  assert.doesNotMatch(main, /@mantine\/core\/(styles\.css|styles\/(global|baseline)\.css)/);
  assert.ok(main.lastIndexOf('@mantine/core/styles/') < main.indexOf("'./styles.css'"));
});

test('the PRs tab has one filled button', () => {
  const page = repoText('web/src/console/PullRequestsPage.tsx');
  assert.match(page, /first=\{row\.pr\.number === stops\[0\]\}/);
  assert.match(page, /primary=\{block\.stops\[0\] === stops\[0\]\}/);
});
