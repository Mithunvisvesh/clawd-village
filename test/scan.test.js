import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Scanner, applyRecord, stateOf, classify, approvalAfterMs, looksLong } from '../lib/scan.js';

const T0 = Date.parse('2026-12-17T10:00:00Z');
const iso = (ms) => new Date(T0 + ms).toISOString();

function rec(type, content, ms, extra = {}) {
  return { type, cwd: 'E:\\Villages\\coding-village\\academic\\nextclass', timestamp: iso(ms), message: { content, ...extra } };
}

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cvscan-'));
  const proj = path.join(dir, 'E--Villages-coding-village-academic-nextclass');
  fs.mkdirSync(path.join(proj, 'sess1', 'subagents'), { recursive: true });
  return { dir, proj };
}

const write = (file, recs) => fs.writeFileSync(file, recs.map((r) => JSON.stringify(r)).join('\n') + '\n');
const append = (file, recs) => fs.appendFileSync(file, recs.map((r) => JSON.stringify(r)).join('\n') + '\n');

test('a running tool makes the session working, with a bubble', () => {
  const { dir, proj } = setup();
  const f = path.join(proj, 'sess1.jsonl');
  write(f, [
    { type: 'custom-title', customTitle: 'Fix tests', sessionId: 'sess1' },
    rec('user', 'please fix', 0),
    rec('assistant', [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm test' } }], 1000),
  ]);
  const s = new Scanner({ projectsDir: dir, now: () => T0 + 5000 });
  const [one] = s.tick();
  assert.equal(one.title, 'Fix tests');
  assert.equal(one.state, 'working');
  assert.equal(one.bubble, 'Running npm test');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('only new lines are read, and a finished turn goes idle', () => {
  const { dir, proj } = setup();
  const f = path.join(proj, 'sess1.jsonl');
  write(f, [rec('assistant', [{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: 'a/b.md' } }], 0)]);
  let now = T0 + 1000;
  const s = new Scanner({ projectsDir: dir, now: () => now });
  assert.equal(s.tick()[0].bubble, 'Reading b.md');
  append(f, [
    rec('user', [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }], 2000),
    rec('assistant', [{ type: 'text', text: 'Done.' }], 3000, { stop_reason: 'end_turn' }),
  ]);
  now = T0 + 4000;
  const [one] = s.tick();
  assert.equal(one.state, 'idle');
  assert.equal(one.bubble, null);
  assert.deepEqual(one.actions, ['Reading b.md', 'Writing a reply']);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a question to the user means waiting', () => {
  const t = { pending: new Map([['x', 'AskUserQuestion']]), lastTs: T0, lastKind: 'tool', stopReason: 'tool_use', actions: [] };
  assert.equal(stateOf(t, T0 + 60 * 60_000), 'waiting');
});

test('quiet sessions go idle; old files are ignored', () => {
  const t = { pending: new Map(), lastTs: T0, lastKind: 'result', stopReason: null, actions: [] };
  assert.equal(stateOf(t, T0 + 10_000), 'working');
  assert.equal(stateOf(t, T0 + 3 * 60_000), 'idle');
  const { dir, proj } = setup();
  const f = path.join(proj, 'sess1.jsonl');
  write(f, [rec('user', 'hi', 0)]);
  const old = new Date(Date.now() - 2 * 60 * 60_000);
  fs.utimesSync(f, old, old);
  assert.equal(new Scanner({ projectsDir: dir }).tick().length, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('live subagents are listed with their type; finished ones are not', () => {
  const { dir, proj } = setup();
  write(path.join(proj, 'sess1.jsonl'), [rec('assistant', [{ type: 'tool_use', id: 'a', name: 'Agent', input: { subagent_type: 'reviewer' } }], 0)]);
  const sub = path.join(proj, 'sess1', 'subagents');
  write(path.join(sub, 'agent-r1.jsonl'), [rec('assistant', [{ type: 'tool_use', id: 'g', name: 'Grep', input: { pattern: 'TODO' } }], 500)]);
  fs.writeFileSync(path.join(sub, 'agent-r1.meta.json'), JSON.stringify({ agentType: 'reviewer', finished: false }));
  write(path.join(sub, 'agent-r2.jsonl'), [rec('assistant', [{ type: 'text', text: 'x' }], 500)]);
  fs.writeFileSync(path.join(sub, 'agent-r2.meta.json'), JSON.stringify({ agentType: 'Explore', finished: true }));
  const s = new Scanner({ projectsDir: dir, now: () => T0 + 2000 });
  const [one] = s.tick();
  assert.equal(one.bubble, 'Briefing reviewer');
  assert.equal(one.subagents.length, 1);
  assert.equal(one.subagents[0].type, 'reviewer');
  assert.equal(one.subagents[0].bubble, "Searching 'TODO'");
  fs.rmSync(dir, { recursive: true, force: true });
});

test('broken lines and a partial last line are handled', () => {
  const { dir, proj } = setup();
  const f = path.join(proj, 'sess1.jsonl');
  const good = JSON.stringify(rec('assistant', [{ type: 'thinking', thinking: '' }], 0));
  fs.writeFileSync(f, 'not json\n' + good + '\n{"type":"assis');
  const s = new Scanner({ projectsDir: dir, now: () => T0 + 1000 });
  assert.equal(s.tick()[0].bubble, 'Thinking…');
  fs.appendFileSync(f, 'tant","cwd":"E:\\\\x","timestamp":"' + iso(900) + '","message":{"content":[{"type":"text","text":"hi"}]}}\n');
  assert.equal(s.tick()[0].bubble, 'Writing a reply');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a UTF-8 character split between two reads stays intact', () => {
  const { dir, proj } = setup();
  const f = path.join(proj, 'sess1.jsonl');
  fs.writeFileSync(f, JSON.stringify({ type: 'custom-title', customTitle: 'x' }) + '\n');
  const s = new Scanner({ projectsDir: dir, now: () => T0 + 1000 });
  s.tick();
  const line = Buffer.from(JSON.stringify({ type: 'custom-title', customTitle: 'café 🎉' }) + '\n'
    + JSON.stringify(rec('user', 'hi', 0)) + '\n');
  const at = line.indexOf(Buffer.from('🎉')) + 2; // cut inside the emoji
  fs.appendFileSync(f, line.subarray(0, at));
  s.tick();
  fs.appendFileSync(f, line.subarray(at));
  assert.equal(s.tick()[0].title, 'café 🎉');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a new prompt clears a tool call that never got a result', () => {
  const t = { pending: new Map(), actions: [], lastTs: 0 };
  applyRecord(t, rec('assistant', [{ type: 'tool_use', id: 'x', name: 'Bash', input: { command: 'ls' } }], 0));
  assert.equal(t.pending.size, 1);
  applyRecord(t, rec('user', 'stop, do something else', 1000));
  assert.equal(t.pending.size, 0);
});

test('only messages you typed count as your last prompt', () => {
  const t = { pending: new Map(), actions: [], lastTs: 0, lastPromptTs: 0 };
  applyRecord(t, { ...rec('user', 'fix it', 1000), origin: { kind: 'human' } });
  assert.equal(t.lastPromptTs, T0 + 1000);
  applyRecord(t, { ...rec('user', 'report from helper', 2000), isMeta: true, origin: { kind: 'peer' } });
  applyRecord(t, { ...rec('user', 'task note', 3000), origin: { kind: 'task-notification' } });
  applyRecord(t, rec('user', [{ type: 'tool_result', tool_use_id: 'z', content: 'ok' }], 4000));
  assert.equal(t.lastPromptTs, T0 + 1000);
  applyRecord(t, rec('user', [{ type: 'text', text: 'older format, no origin' }], 5000));
  assert.equal(t.lastPromptTs, T0 + 5000);
});

test('applyRecord ignores junk', () => {
  const t = { pending: new Map(), actions: [], lastTs: 0 };
  applyRecord(t, null);
  applyRecord(t, { type: 'assistant' });
  assert.equal(t.actions.length, 0);
});

const newT = () => ({ lastTs: 0, lastPromptTs: 0, lastKind: null, stopReason: null, mode: null, pending: new Map(), actions: [] });

test('approval thresholds depend on the tool and the permission mode', () => {
  assert.equal(approvalAfterMs('Edit', 'default'), 30_000);
  assert.equal(approvalAfterMs('Bash', 'default'), 90_000);
  assert.equal(approvalAfterMs('mcp__x__y', 'plan'), 90_000);
  assert.equal(approvalAfterMs('Edit', 'acceptEdits'), null);
  assert.equal(approvalAfterMs('Bash', 'acceptEdits'), 90_000);
  assert.equal(approvalAfterMs('Edit', 'auto'), 60_000);
  assert.equal(approvalAfterMs('Bash', 'auto'), null);
  assert.equal(approvalAfterMs('Edit', null), 60_000);
  assert.equal(approvalAfterMs('Bash', null), null);
  assert.equal(approvalAfterMs('Bash', 'bypassPermissions'), null);
  assert.equal(approvalAfterMs('Agent', 'default'), null);
  assert.equal(approvalAfterMs('AskUserQuestion', 'default'), null);
});

test('a quiet pending Edit in default mode becomes "maybe needs your OK"; its result clears it', () => {
  const t = newT();
  applyRecord(t, { ...rec('user', 'fix it', 0), permissionMode: 'default' });
  applyRecord(t, rec('assistant', [{ type: 'tool_use', id: 'e1', name: 'Edit', input: { file_path: 'a.js' } }], 1000));
  assert.equal(t.mode, 'default');
  assert.equal(classify(t, T0 + 20_000).state, 'working');
  assert.deepEqual(classify(t, T0 + 40_000), { state: 'waiting', waitKind: 'approval', tool: 'Edit' });
  applyRecord(t, rec('user', [{ type: 'tool_result', tool_use_id: 'e1', content: 'ok' }], 45_000));
  assert.equal(classify(t, T0 + 46_000).state, 'working');
});

test('a long command in auto mode never counts as waiting for approval; a question still does', () => {
  const t = newT();
  applyRecord(t, { ...rec('user', 'build', 0), permissionMode: 'auto' });
  applyRecord(t, rec('assistant', [{ type: 'tool_use', id: 'b1', name: 'Bash', input: { command: 'npm run build' } }], 1000));
  assert.equal(classify(t, T0 + 5 * 60_000).state, 'working');
  applyRecord(t, rec('assistant', [{ type: 'tool_use', id: 'q1', name: 'AskUserQuestion', input: {} }], 6 * 60_000));
  assert.deepEqual(classify(t, T0 + 6 * 60_000 + 1000), { state: 'waiting', waitKind: 'question' });
});

test('the scanner reports approval waits for sessions and for helpers (which inherit the mode)', () => {
  const { dir, proj } = setup();
  write(path.join(proj, 'sess1.jsonl'), [
    { ...rec('user', 'go', 0), permissionMode: 'default' },
    rec('assistant', [{ type: 'tool_use', id: 'a1', name: 'Agent', input: { subagent_type: 'reviewer', description: 'review' } }], 1000),
  ]);
  write(path.join(proj, 'sess1', 'subagents', 'agent-x1.jsonl'), [
    rec('user', 'review the diff', 1500),
    rec('assistant', [{ type: 'tool_use', id: 'w1', name: 'Write', input: { file_path: 'notes.md' } }], 2000),
  ]);
  fs.writeFileSync(path.join(proj, 'sess1', 'subagents', 'agent-x1.meta.json'), JSON.stringify({ agentType: 'reviewer', finished: false }));
  const s = new Scanner({ projectsDir: dir, now: () => T0 + 60_000 });
  const [one] = s.tick();
  // Its own Agent call is never a prompt, but the helper's prompt shows in this session.
  assert.equal(one.state, 'waiting');
  assert.equal(one.waitKind, 'approval');
  assert.equal(one.waitTool, 'reviewer: Write');
  assert.equal(one.subagents[0].state, 'waiting');
  assert.equal(one.subagents[0].waitKind, 'approval');
  assert.equal(one.subagents[0].waitTool, 'Write');
  assert.equal(one.subagents[0].bubble, 'Needs your OK?');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the approval guess stops after 10 minutes, so a killed session goes idle', () => {
  const t = newT();
  applyRecord(t, { ...rec('user', 'go', 0), permissionMode: 'default' });
  applyRecord(t, rec('assistant', [{ type: 'tool_use', id: 'b1', name: 'Bash', input: { command: 'node tool.js' } }], 1000));
  assert.equal(classify(t, T0 + 60_000).state, 'working');
  assert.equal(classify(t, T0 + 2 * 60_000).waitKind, 'approval');
  assert.equal(classify(t, T0 + 11 * 60_000).state, 'idle');
});

test('parallel calls: a result for one restarts the clock; the quickest pending tool sets the limit', () => {
  const t = newT();
  applyRecord(t, { ...rec('user', 'go', 0), permissionMode: 'acceptEdits' });
  applyRecord(t, rec('assistant', [
    { type: 'tool_use', id: 'r1', name: 'Read', input: { file_path: 'a' } },
    { type: 'tool_use', id: 'b1', name: 'Bash', input: { command: 'node tool.js' } },
    { type: 'tool_use', id: 'e1', name: 'Edit', input: { file_path: 'b' } },
  ], 1000));
  assert.equal(classify(t, T0 + 35_000).tool, 'Read'); // Edit is auto-approved in acceptEdits
  applyRecord(t, rec('user', [{ type: 'tool_result', tool_use_id: 'r1', content: 'x' }], 36_000));
  assert.equal(classify(t, T0 + 60_000).state, 'working'); // only Bash (90 s) and Edit (never) left, clock restarted
  assert.deepEqual(classify(t, T0 + 130_000), { state: 'waiting', waitKind: 'approval', tool: 'Bash' });
});

test('long-looking commands get 5 minutes before the approval guess; plain ones keep 90 s', () => {
  assert.ok(looksLong('npm install'));
  assert.ok(looksLong('cd app && npm run build'));
  assert.ok(looksLong('python -m pytest -q'));
  assert.ok(looksLong('docker compose up'));
  assert.ok(!looksLong('ls -la'));
  assert.ok(!looksLong('git status'));
  assert.equal(approvalAfterMs('Bash', 'default', true), 5 * 60_000);
  assert.equal(approvalAfterMs('Bash', 'auto', true), null);
  const t = newT();
  applyRecord(t, { ...rec('user', 'go', 0), permissionMode: 'default' });
  applyRecord(t, rec('assistant', [{ type: 'tool_use', id: 'b1', name: 'Bash', input: { command: 'npm test' } }], 1000));
  assert.equal(classify(t, T0 + 2 * 60_000).state, 'working');
  assert.equal(classify(t, T0 + 6 * 60_000).waitKind, 'approval');
  applyRecord(t, rec('user', [{ type: 'tool_result', tool_use_id: 'b1', content: 'ok' }], 6 * 60_000));
  assert.equal(t.longCalls.size, 0);
});

test('a prompt saying you are stepping away is flagged, and the next prompt clears it', async () => {
  const { applyRecord } = await import('../lib/scan.js');
  const t = { lastTs: 0, lastPromptTs: 0, away: false, pending: new Map(), actions: [], lastKind: null };
  applyRecord(t, { type: 'user', timestamp: '2026-12-18T01:00:00Z', message: { content: "I'm going to sleep, carry on" } });
  assert.equal(t.away, true);
  applyRecord(t, { type: 'user', timestamp: '2026-12-18T01:00:05Z', message: { content: [{ type: 'tool_result', tool_use_id: 'x' }] } });
  assert.equal(t.away, true); // tool results aren't you
  applyRecord(t, { type: 'user', timestamp: '2026-12-18T07:00:00Z', message: { content: [{ type: 'text', text: 'morning, how did it go?' }] } });
  assert.equal(t.away, false);
});
