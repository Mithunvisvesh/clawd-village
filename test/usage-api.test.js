import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readToken, parseUsage, UsagePoller, mergeUsage } from '../lib/usage-api.js';
import { normalizeUsage } from '../lib/usage.js';

const SECRET = 'sk-ant-oat-TEST-SECRET';
const BODY = {
  five_hour: { utilization: 72.0, utilization_precise: 71.8, resets_at: '2026-12-17T17:30:00+00:00' },
  seven_day: { utilization: 30.0, resets_at: '2026-12-23T15:00:00+00:00' },
  seven_day_opus: null,
};

function credsDir(oauth) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cvapi-'));
  if (oauth !== undefined) fs.writeFileSync(path.join(dir, '.credentials.json'), JSON.stringify({ claudeAiOauth: oauth }));
  return dir;
}

test('reads the token, and refuses missing or expired ones', () => {
  assert.equal(readToken(credsDir({ accessToken: SECRET, expiresAt: Date.now() + 60_000 })).token, SECRET);
  assert.match(readToken(credsDir({ accessToken: SECRET, expiresAt: Date.now() - 1 })).reason, /expired/);
  assert.match(readToken(credsDir()).reason, /no credentials/);
  assert.match(readToken(credsDir({})).reason, /no login token/);
});

test('parses the usage response into percentages and epoch seconds', () => {
  const u = parseUsage(BODY, 123);
  assert.deepEqual(u.five_hour, { used_percentage: 71.8, resets_at: Date.parse('2026-12-17T17:30:00Z') / 1000 });
  assert.equal(u.seven_day.used_percentage, 30);
  assert.equal(u.updated_at, 123);
  assert.equal(u.source, 'api');
  assert.equal(parseUsage({}), null);
  assert.equal(parseUsage(null), null);
});

test('poller keeps the last good value, backs off, and never logs the token', async () => {
  const dir = credsDir({ accessToken: SECRET, expiresAt: Date.now() + 60_000 });
  const logs = [];
  const replies = [
    { status: 200, body: JSON.stringify(BODY) },
    { status: 429, body: '' },
    { status: 401, body: 'bad ' + SECRET },
    { status: 0, body: '', error: 'ENOTFOUND' },
    { status: 200, body: 'not json' },
  ];
  const seen = [];
  const p = new UsagePoller({
    claudeDir: dir, everyMs: 1, backoffMs: 99,
    fetcher: async (token) => { seen.push(token); return replies.shift(); },
    log: (m) => logs.push(m),
  });
  assert.equal(await p.pollOnce(), 1);
  assert.equal(p.latest.five_hour.used_percentage, 71.8);
  for (let i = 0; i < 4; i++) assert.equal(await p.pollOnce(), 99);
  assert.equal(p.latest.five_hour.used_percentage, 71.8); // last good value kept
  assert.deepEqual(seen, [SECRET, SECRET, SECRET, SECRET, SECRET]);
  assert.equal(logs.length, 4);
  assert.ok(logs.every((l) => !l.includes(SECRET)));
});

test('no credentials means no request at all', async () => {
  let called = false;
  const p = new UsagePoller({ claudeDir: credsDir(), fetcher: async () => { called = true; }, log: () => {} });
  await p.pollOnce();
  assert.equal(called, false);
  assert.equal(p.latest, null);
});

test('merge picks the newer source per window', () => {
  const api = { five_hour: { used_percentage: 72, resets_at: 9e9 }, seven_day: null, updated_at: 200, source: 'api' };
  const line = { five_hour: { used_percentage: 60, resets_at: 9e9 }, seven_day: { used_percentage: 30, resets_at: 9e9 }, updated_at: 100 };
  const m = normalizeUsage(mergeUsage(api, line), 150);
  assert.equal(m.five_hour.used_percentage, 72);
  assert.equal(m.seven_day.used_percentage, 30);
  assert.equal(m.source, 'api');
  assert.equal(mergeUsage(null, line), line);
  assert.equal(mergeUsage(null, null), null);
});
