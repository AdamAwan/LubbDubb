import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { ROADMAP, STATUS_LABEL, currentStage } from '../web/src/console/roadmap.js';

const doc = readFileSync('docs/roadmap.md', 'utf8');

test('the roadmap panel names the stages docs/roadmap.md does, in order, with the same status', () => {
  const headings = [...doc.matchAll(/^## (\d+) — (.+)$/gm)].map((m) => `${m[1]} — ${m[2]}`);
  assert.deepEqual(
    ROADMAP.map((stage) => `${stage.n} — ${stage.title}`),
    headings,
    'a stage was added, renamed or reordered in one place and not the other',
  );
  for (const stage of ROADMAP) {
    const row = doc.split('\n').find((line) => line.startsWith(`| [${stage.n} — ${stage.title}]`));
    assert.ok(row, `the table in docs/roadmap.md has no row for stage ${stage.n}`);
    const status = row.split('|')[3]?.trim();
    assert.equal(status, STATUS_LABEL[stage.status], `stage ${stage.n} has a different status in the document`);
  }
});

test('every stage and feature says what it is and why it exists', () => {
  for (const stage of ROADMAP) {
    assert.ok(stage.line.length > 0 && stage.why.length > 0, `stage ${stage.n} is missing its line or its why`);
    assert.ok(stage.features.length > 0, `stage ${stage.n} has no features`);
    for (const feature of stage.features) {
      assert.ok(feature.what.length > 0 && feature.why.length > 0, `${feature.name} is missing its what or why`);
    }
  }
});

test('the panel opens on the first stage that is not done', () => {
  assert.equal(currentStage(ROADMAP), 2);
});

test('the roadmap panel reads nothing from the server', () => {
  const panelModules = ['web/src/components/RoadmapPanel.tsx', 'web/src/console/roadmap.ts'];
  const serverReads =
    /(?:\/api(?:Transport|Socket)?\.js|\/hooks\.js|\/cockpit\/)['"]|\bfetch\(|\bWebSocket\b|\bEventSource\b/;
  for (const file of panelModules) {
    assert.doesNotMatch(
      readFileSync(file, 'utf8'),
      serverReads,
      `${file} reaches the server; the panel draws from its own data alone`,
    );
  }
  assert.match(
    readFileSync('web/src/components/RoadmapPanel.tsx', 'utf8'),
    /export function RoadmapPanel\(\): JSX\.Element/,
    'the panel takes no props, so nothing the cockpit read can reach it',
  );
  assert.match(
    readFileSync('web/src/console/ConsoleRootPanels.tsx', 'utf8'),
    /<RoadmapPanel \/>/,
    'the panel is mounted with nothing passed in',
  );
});

test('every started feature has its open work on the finish list', () => {
  const finishList = readFileSync('docs/finish-list.md', 'utf8');
  const specs = readdirSync('docs/spec');
  for (const stage of ROADMAP) {
    for (const feature of stage.features) {
      if (feature.spec === null || feature.spec.startsWith('v1/')) continue;
      const file = specs.find((name) => name.startsWith(`${feature.spec}-`));
      assert.ok(file, `${feature.name} names spec ${feature.spec}, which docs/spec/ does not have`);
      if (feature.status !== 'started') continue;
      assert.ok(
        finishList.includes(`spec/${file}`),
        `${feature.name} is started but docs/finish-list.md cites nothing in ${file}: mark it done, or put what is left on the list`,
      );
    }
  }
});
