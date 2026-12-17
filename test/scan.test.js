import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Scanner, applyRecord, stateOf } from '../lib/scan.js';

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
