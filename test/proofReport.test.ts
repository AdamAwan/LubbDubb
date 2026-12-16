import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { scanSession } from '../scripts/proofReport.js';

const use = (id: string, name: string) => ({ message: { content: [{ type: 'tool_use', id, name, input: {} }] } });
const result = (id: string, text: string, isError = false) => ({
  message: {
    content: [{ type: 'tool_result', tool_use_id: id, is_error: isError, content: [{ type: 'text', text }] }],
  },
});

describe('scanSession', () => {
  it('counts the channel, a project source and a permission refusal, and keeps no text', () => {
    const lines = [
      use('a', 'mcp__lubbdubb__suggest_change'),
      result('a', '{"card":"c1"}'),
      use('b', 'mcp__crm__read_calls'),
      result('b', 'secret customer words'),
      use('c', 'mcp__crm__delete_call'),
      result(
        'c',
        "Permission to use mcp__crm__delete_call has been denied because Claude Code is running in don't ask mode.",
        true,
      ),
      use('d', 'mcp__lubbdubb__notify_goal'),
      result('d', 'notify_goal refused: #9 is not a live goal', true),
      use('e', 'Read'),
      result('e', 'file'),
    ];
    const scan = scanSession(`${lines.map((l) => JSON.stringify(l)).join('\n')}\nnot json`);
    assert.equal(scan.channelOk, 1);
    assert.equal(scan.projectOk, 1);
    assert.equal(scan.permissionRefused, 1);
    assert.deepEqual([...scan.toolsOk], [['suggest_change', 1]]);
    assert.equal(JSON.stringify([...scan.toolsOk]).includes('secret'), false);
  });
});
