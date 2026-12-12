import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../src/store/store.js';

test('batched transcript: getTranscript returns the full concatenation', () => {
  const store = new Store(':memory:');
  const agentId = 'agent_x';

  const chunks = Array.from({ length: 500 }, (_, i) => `chunk-${i};`);
  for (const c of chunks) store.transcripts.appendTranscript(agentId, c);

  assert.equal(store.transcripts.getTranscript(agentId), chunks.join(''));
  store.close();
});

test('mid-stream getTranscript flushes the buffer so reads see everything', () => {
  const store = new Store(':memory:');
  const agentId = 'agent_mid';

  store.transcripts.appendTranscript(agentId, 'aaa');
  store.transcripts.appendTranscript(agentId, 'bbb');
  assert.equal(store.transcripts.getTranscript(agentId), 'aaabbb');

  store.transcripts.appendTranscript(agentId, 'ccc');
  assert.equal(store.transcripts.getTranscript(agentId), 'aaabbbccc');
  store.close();
});

test('explicit flushTranscript persists buffered data', () => {
  const store = new Store(':memory:');
  const agentId = 'agent_flush';
  store.transcripts.appendTranscript(agentId, 'hello ');
  store.transcripts.appendTranscript(agentId, 'world');
  store.transcripts.flushTranscript(agentId);
  assert.equal(store.transcripts.getTranscript(agentId), 'hello world');
  store.close();
});

test('batching writes one gzip member a flush, far fewer than chunks appended', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lubbdubb-transcript-'));
  const dbPath = join(dir, 'store.db');
  const store = new Store(dbPath);
  const agentId = 'agent_rows';

  const chunks = Array.from({ length: 400 }, (_, i) => `small-${i};`);
  for (const c of chunks) store.transcripts.appendTranscript(agentId, c);
  store.transcripts.getTranscript(agentId);

  const bytes = readFileSync(join(`${dbPath}-files`, 'transcripts', `${agentId}.gz`));
  let members = 0;
  for (let i = 0; i + 2 < bytes.length; i++)
    if (bytes[i] === 0x1f && bytes[i + 1] === 0x8b && bytes[i + 2] === 8) members++;
  assert.ok(members < chunks.length, `expected batching to write fewer than ${chunks.length} members, got ${members}`);
  assert.ok(members >= 1, 'at least one member should be written');
  assert.equal(store.transcripts.getTranscript(agentId), chunks.join(''));
  store.close();
});
