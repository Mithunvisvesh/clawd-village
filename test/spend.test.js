import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { weightOf, modelFactor, replyOf, SpendTracker, windowFor, summarize, WINDOW_MS, WEEK_MS } from '../lib/spend.js';

const reply = (id, ts, cwd, usage, model = 'claude-opus-5-5', block = 'text') => JSON.stringify({
  type: 'assistant', cwd, timestamp: new Date(ts).toISOString(),
  message: { id, model, content: [{ type: block }], usage },
});

test('weights: output 5x, cache reads 10%, 1h cache writes 2x, cheaper models less', () => {
  assert.equal(weightOf({ input_tokens: 100, output_tokens: 10 }, 'claude-opus-5-5'), 150);
  assert.equal(weightOf({ cache_read_input_tokens: 1000 }, 'opus'), 100);
  assert.equal(weightOf({ cache_creation: { ephemeral_1h_input_tokens: 100, ephemeral_5m_input_tokens: 100 } }, 'opus'), 325);
  assert.equal(weightOf({ cache_creation_input_tokens: 100 }, 'opus'), 125);
  assert.equal(modelFactor('claude-haiku-5-5'), 0.2);
  assert.equal(modelFactor('claude-sonnet-5-5'), 0.6);
  assert.equal(weightOf(null, 'opus'), 0);
  assert.equal(weightOf({ input_tokens: -5, output_tokens: 'x' }, 'opus'), 0);
});

test('replyOf ignores other records and broken lines', () => {
  assert.equal(replyOf('{"type":"user","message":{"content":"hi"}}'), null);
  assert.equal(replyOf('{"type":"assistant", "usage" broken'), null);
  const r = replyOf(reply('m1', 1000, 'E:\\p', { output_tokens: 2 }));
  assert.equal(r.id, 'm1');
  assert.equal(r.w, 10);
});

test('tracker counts each reply once, per project, inside the window', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-spend-'));
  const now = Date.now();
  const proj = path.join(dir, 'E--a');
  fs.mkdirSync(path.join(proj, 'sess1', 'subagents'), { recursive: true });
  const u = { output_tokens: 10 }; // weight 50
  fs.writeFileSync(path.join(proj, 'sess1.jsonl'), [
    reply('m1', now - 1000, 'E:\\a', u, 'opus', 'thinking'),
    reply('m1', now - 900, 'E:\\a', u, 'opus', 'tool_use'), // same reply, second block
    reply('m2', now - 800, 'E:\\b', u),
    reply('old', now - WINDOW_MS - 60_000, 'E:\\a', u), // before the window
    '',
  ].join('\n'));
  fs.writeFileSync(path.join(proj, 'sess1', 'subagents', 'agent-x.jsonl'),
    reply('s1', now - 500, 'E:\\a', { output_tokens: 10 }, 'claude-haiku-5-5') + '\n');
  const t = new SpendTracker({ projectsDir: dir });
  t.scan(now);
  const totals = t.totals(now - WINDOW_MS, now);
  assert.equal(totals.get('E:\\a'), 50 + 10); // m1 once + haiku helper
  assert.equal(totals.get('E:\\b'), 50);

  // new bytes, including a line split across two writes
  const half = reply('m3', now - 100, 'E:\\b', u);
  fs.appendFileSync(path.join(proj, 'sess1.jsonl'), half.slice(0, 20));
  t.scan(now);
  fs.appendFileSync(path.join(proj, 'sess1.jsonl'), half.slice(20) + '\n');
  t.scan(now);
  assert.equal(t.totals(now - WINDOW_MS, now).get('E:\\b'), 100);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a reply copied into a second transcript counts once; the latest copy wins', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-spend-'));
  const now = Date.now();
  const proj = path.join(dir, 'E--a');
  fs.mkdirSync(proj, { recursive: true });
  fs.writeFileSync(path.join(proj, 'old.jsonl'), [
    reply('m1', now - 2000, 'E:\\a', { output_tokens: 1 }),
    reply('m1', now - 1900, 'E:\\a', { output_tokens: 10 }), // final count
  ].join('\n') + '\n');
  fs.writeFileSync(path.join(proj, 'resumed.jsonl'), reply('m1', now - 1900, 'E:\\a', { output_tokens: 10 }) + '\n');
  fs.writeFileSync(path.join(proj, 'odd.jsonl'), JSON.stringify({ type: 'assistant', cwd: 42, timestamp: new Date(now - 100).toISOString(), message: { id: 'm9', usage: { output_tokens: 1 } } }) + '\n');
  const t = new SpendTracker({ projectsDir: dir });
  t.scan(now);
  const totals = t.totals(now - WINDOW_MS, now);
  assert.equal(totals.get('E:\\a'), 50);
  assert.equal(totals.size, 1); // the non-text cwd is ignored, not a crash
  fs.rmSync(dir, { recursive: true, force: true });
});

test('window: the plan window when its reset is known, else the last 5 hours', () => {
  const now = 10 * WINDOW_MS;
  const reset = now / 1000 + 3600;
  assert.deepEqual(windowFor({ five_hour: { resets_at: reset } }, now), { from: reset * 1000 - WINDOW_MS, to: now, mode: 'window' });
  assert.equal(windowFor(null, now).mode, 'last');
  assert.equal(windowFor({ five_hour: { resets_at: now / 1000 - 10 } }, now).mode, 'last');
});

test('summarize groups folders by building and sorts by share', () => {
  const byCwd = new Map([['E:\\x\\one', 30], ['E:\\x\\one\\sub', 30], ['E:\\y', 40]]);
  const place = (cwd) => (cwd.startsWith('E:\\x\\one') ? { id: 'c/one', building: 'one', district: 'coding' } : { id: 'o/y', building: 'y', district: 'outskirts' });
  const s = summarize(byCwd, place);
  assert.deepEqual(s.projects.map((p) => [p.id, p.share]), [['c/one', 0.6], ['o/y', 0.4]]);
  assert.equal(summarize(new Map(), place).projects.length, 0);
});

test('weekly window uses the seven_day reset', () => {
  const now = 100 * WEEK_MS;
  const reset = now / 1000 + 86400;
  assert.deepEqual(windowFor({ seven_day: { resets_at: reset } }, now, 'seven_day'), { from: reset * 1000 - WEEK_MS, to: now, mode: 'window' });
  const last = windowFor(null, now, 'seven_day');
  assert.equal(last.mode, 'last');
  assert.ok(now - last.from >= WEEK_MS && now - last.from < WEEK_MS + 60_000);
});

test('chunked reading: a small budget catches up over several scans with the same result', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-spend-'));
  const now = Date.now();
  const proj = path.join(dir, 'E--a');
  fs.mkdirSync(proj, { recursive: true });
  const lines = [];
  for (let i = 0; i < 400; i++) lines.push(reply(`m${i}`, now - 3 * 86_400_000 + i * 1000, `E:\\p${i % 3}`, { output_tokens: 1 }));
  fs.writeFileSync(path.join(proj, 's.jsonl'), lines.join('\n') + '\n');
  const t = new SpendTracker({ projectsDir: dir, chunkBytes: 1000 });
  assert.equal(t.catchingUp, true);
  let scans = 0;
  while (!t.scan(now, 0)) scans++;
  assert.ok(scans > 5, `expected several scans, got ${scans}`);
  assert.equal(t.catchingUp, false);
  const week = t.totals(now - WEEK_MS, now);
  assert.equal([...week.values()].reduce((a, b) => a + b, 0), 400 * 5);
  assert.equal(t.totals(now - WINDOW_MS, now).size, 0); // all 3 days old: none in the 5-hour window
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the time budget holds across many small files, and a line longer than a chunk still parses', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-spend-'));
  const now = Date.now();
  const proj = path.join(dir, 'E--a');
  fs.mkdirSync(proj, { recursive: true });
  for (let i = 0; i < 12; i++) fs.writeFileSync(path.join(proj, `s${i}.jsonl`), reply(`m${i}`, now - 1000, 'E:\\a', { output_tokens: 1 }) + '\n');
  const long = JSON.stringify({ type: 'assistant', cwd: 'E:\\b', timestamp: new Date(now - 500).toISOString(),
    message: { id: 'big', model: 'opus', content: [{ type: 'text', text: 'x'.repeat(5000) }], usage: { output_tokens: 2 } } });
  fs.writeFileSync(path.join(proj, 'long.jsonl'), long + '\n');
  const t = new SpendTracker({ projectsDir: dir, chunkBytes: 1024 });
  let scans = 1;
  while (!t.scan(now, 0)) scans++; // budget 0: one chunk per scan
  assert.ok(scans >= 12, `budget ignored: caught up in ${scans} scans`);
  const totals = t.totals(now - WINDOW_MS, now);
  assert.equal(totals.get('E:\\a'), 12 * 5);
  assert.equal(totals.get('E:\\b'), 10);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a transcript rewritten in place is read again from the start', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-spend-'));
  const now = Date.now();
  const proj = path.join(dir, 'E--a');
  fs.mkdirSync(proj, { recursive: true });
  const f = path.join(proj, 's.jsonl');
  fs.writeFileSync(f, reply('first', now - 2000, 'E:\\a', { output_tokens: 1 }) + '\n');
  const t = new SpendTracker({ projectsDir: dir });
  t.scan(now);
  assert.equal(t.totals(now - WINDOW_MS, now).get('E:\\a'), 5);
  // Same size, different content (ids are the same length), newer mtime.
  fs.writeFileSync(f, reply('other', now - 1000, 'E:\\b', { output_tokens: 1 }) + '\n');
  fs.utimesSync(f, new Date(), new Date(Date.now() + 5000));
  t.scan(now);
  const totals = t.totals(now - WINDOW_MS, now);
  assert.equal(totals.get('E:\\a'), undefined);
  assert.equal(totals.get('E:\\b'), 5);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('replies seen before the folder is known are counted once it is', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-spend-'));
  const now = Date.now();
  const proj = path.join(dir, 'E--a');
  fs.mkdirSync(proj, { recursive: true });
  const noCwd = JSON.parse(reply('early', now - 3000, 'E:\\a', { output_tokens: 1 }));
  delete noCwd.cwd;
  fs.writeFileSync(path.join(proj, 's.jsonl'), [JSON.stringify(noCwd), reply('later', now - 1000, 'E:\\a', { output_tokens: 1 })].join('\n') + '\n');
  const t = new SpendTracker({ projectsDir: dir });
  t.scan(now);
  assert.equal(t.totals(now - WINDOW_MS, now).get('E:\\a'), 10);
  fs.rmSync(dir, { recursive: true, force: true });
});
