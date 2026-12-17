import test from 'node:test';
import assert from 'node:assert/strict';
import { describeTool, describeBlock, clip } from '../lib/describe.js';

test('file tools show the file name only', () => {
  assert.equal(describeTool('Read', { file_path: 'E:\\Villages\\CLAUDE.md' }), 'Reading CLAUDE.md');
  assert.equal(describeTool('Edit', { file_path: '/a/b/server.js' }), 'Editing server.js');
  assert.equal(describeTool('Write', { file_path: 'x/y/z.md' }), 'Writing z.md');
});

test('shell commands drop a leading cd', () => {
  assert.equal(describeTool('Bash', { command: 'cd app && npm test' }), 'Running npm test');
  assert.equal(describeTool('PowerShell', { command: 'npm test' }), 'Running npm test');
});

test('long phrases are clipped to 28 characters', () => {
  const out = describeTool('Bash', { command: 'node scripts/some-really-long-script-name.js --flag' });
  assert.equal(out.length, 28);
  assert.ok(out.endsWith('…'));
  assert.equal(clip('a\n  b'), 'a b');
});

test('subagents, web and MCP tools', () => {
  assert.equal(describeTool('Agent', { subagent_type: 'reviewer' }), 'Briefing reviewer');
  assert.equal(describeTool('WebSearch', { query: 'x' }), 'Browsing the web');
  assert.equal(describeTool('mcp__Claude_Browser__navigate', {}), 'Using the browser');
  assert.equal(describeTool('mcp__github__create_issue', {}), 'Using github');
  assert.equal(describeTool('mcp__ccd_turn__update_plan', {}), 'Updating the plan');
});

test('unknown tools and bad input do not throw', () => {
  assert.equal(describeTool('Mystery', null), 'Using Mystery');
  assert.equal(describeTool(undefined), 'Using a tool');
  assert.equal(describeTool('Read', {}), 'Reading');
});

test('content blocks', () => {
  assert.equal(describeBlock({ type: 'thinking' }), 'Thinking…');
  assert.equal(describeBlock({ type: 'text', text: 'hi' }), 'Writing a reply');
  assert.equal(describeBlock({ type: 'image' }), null);
  assert.equal(describeBlock(null), null);
});
