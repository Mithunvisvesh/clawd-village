import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { pickLimits, statusText } from '../statusline.mjs';
import { readUsage } from '../lib/usage.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sample = {
  model: { display_name: 'Opus' },
  rate_limits: {
    five_hour: { used_percentage: 23.5, resets_at: 2000000000 },
    seven_day: { used_percentage: 41.2, resets_at: 2000500000 },
  },
};

test('picks the two windows and ignores missing or bad ones', () => {
  assert.deepEqual(pickLimits(sample).five_hour, { used_percentage: 23.5, resets_at: 2000000000 });
  assert.equal(pickLimits({}), null);
  assert.equal(pickLimits({ rate_limits: { five_hour: { used_percentage: 'x' } } }), null);
  assert.equal(pickLimits({ rate_limits: { seven_day: { used_percentage: 5 } } }).five_hour, null);
  assert.equal(statusText(sample, pickLimits(sample)), 'Opus · 5h 24% · week 41%');
  assert.equal(statusText({}, null), '');
});

test('the script saves limits and the server reads them back', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cvuse-'));
  const run = (payload) => spawnSync(process.execPath, [path.join(ROOT, 'statusline.mjs')], {
    input: JSON.stringify(payload), env: { ...process.env, CLAUDE_CONFIG_DIR: dir }, encoding: 'utf8',
  });
  const r = run(sample);
  assert.equal(r.status, 0);
  assert.equal(r.stdout.trim(), 'Opus · 5h 24% · week 41%');
  let u = readUsage(dir, 1900000000);
  assert.equal(u.five_hour.used_percentage, 23.5);
  assert.equal(u.seven_day.resets_at, 2000500000);
  // A later payload without the weekly window keeps the last weekly value.
  run({ rate_limits: { five_hour: { used_percentage: 30, resets_at: 2000000000 } } });
  u = readUsage(dir, 1900000000);
  assert.equal(u.five_hour.used_percentage, 30);
  assert.equal(u.seven_day.used_percentage, 41.2);
  // Garbage input still prints a line and exits cleanly.
  const bad = spawnSync(process.execPath, [path.join(ROOT, 'statusline.mjs')], { input: 'not json', encoding: 'utf8' });
  assert.equal(bad.status, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a window past its reset time shows 0%', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cvuse-'));
  fs.mkdirSync(path.join(dir, 'clawd-village'));
  fs.writeFileSync(path.join(dir, 'clawd-village', 'usage.json'), JSON.stringify({
    five_hour: { used_percentage: 90, resets_at: 100 }, seven_day: { used_percentage: 150, resets_at: 999 }, updated_at: 50,
  }));
  const u = readUsage(dir, 500);
  assert.deepEqual(u.five_hour, { used_percentage: 0, resets_at: null, restarted: true });
  assert.equal(u.seven_day.used_percentage, 100);
  assert.equal(readUsage(path.join(dir, 'nope')), null);
  fs.rmSync(dir, { recursive: true, force: true });
});
