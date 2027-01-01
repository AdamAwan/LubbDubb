import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Button } from '../web/src/components/button.js';
import { Tag } from '../web/src/components/tag.js';
import { repoText } from './support/paths.js';

// → docs/spec/look.md#the-component-library

const button = (tone?: 'primary'): string =>
  renderToStaticMarkup(createElement(Button, { tone, usage: { counted: 'pr.view' }, children: 'Decide' }));
const tag = (fill: boolean): string =>
  renderToStaticMarkup(createElement(Tag, { tone: 'red', fill, children: 'Held' }));
const ground = (html: string): string | undefined => /--badge-bg:([^;"]+)/.exec(html)?.[1];

test('library components are coloured by the cockpit’s tokens', () => {
  assert.match(button('primary'), /--button-bg:var\(--accent\)/);
  assert.match(button(), /--button-bg:var\(--cn-panel-2\)/);
  assert.match(tag(false), /--badge-bg:color-mix\(in srgb, var\(--tone/);
  assert.doesNotMatch(button('primary') + tag(true), /#[0-9a-f]{6}|rgba?\(/i, 'a colour no theme can reach');
});

test('a filled tag has a stronger ground than a plain one', () => {
  assert.ok(ground(tag(true)));
  assert.notEqual(ground(tag(true)), ground(tag(false)));
});

test('only the app writes the library’s variables, so a lone part renders nothing but itself', () => {
  assert.match(button(), /^<button/);
  assert.match(repoText('web/src/App.tsx'), /<Kit root>/);
});

test('only per-component library sheets are imported, ahead of the cockpit’s own', () => {
  const main = repoText('web/src/main.tsx');
  assert.doesNotMatch(main, /@mantine\/core\/(styles\.css|styles\/(global|baseline)\.css)/);
  assert.ok(main.lastIndexOf('@mantine/core/styles/') < main.indexOf("'./styles.css'"));
});
