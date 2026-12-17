import test from 'node:test';
import assert from 'node:assert/strict';
import { addSample, forecast, LEN } from '../lib/forecast.js';

const H = 3600_000;
const NOW = Date.parse('2026-12-18T01:00:00Z');
const reset5 = (NOW + 2 * H) / 1000; // window started 3 h ago, resets in 2 h

test('5-hour: with an hour of samples, uses the recent pace', () => {
  let samples = [];
  // 30% an hour ago, 50% now: 20%/h for the next 2 h gives 90%.
  samples = addSample(samples, { five_hour: { used_percentage: 30, resets_at: reset5 }, updated_at: (NOW - H + 60_000) / 1000 }, NOW);
  samples = addSample(samples, { five_hour: { used_percentage: 50, resets_at: reset5 }, updated_at: NOW / 1000 }, NOW);
  const f = forecast('five_hour', { used_percentage: 50, resets_at: reset5 }, samples, NOW);
  assert.equal(f.method, 'recent');
  assert.ok(f.projected >= 88 && f.projected <= 92, String(f.projected));
  assert.equal(f.fullAt, null);
});

test('5-hour: on course to run out gives the time it happens', () => {
  const samples = [
    { t: NOW - 30 * 60_000, five_hour: { used: 40, reset: reset5 } },
    { t: NOW, five_hour: { used: 70, reset: reset5 } },
  ];
  const f = forecast('five_hour', { used_percentage: 70, resets_at: reset5 }, samples, NOW);
  // 60%/h: 100% in 30 minutes.
  assert.equal(f.fullAt, NOW + 30 * 60_000);
  assert.ok(f.projected > 100);
});

test('5-hour: without enough history, falls back to the average since the window started', () => {
  const f = forecast('five_hour', { used_percentage: 30, resets_at: reset5 }, [], NOW);
  assert.equal(f.method, 'average'); // 30% in 3 h = 10%/h, 2 h left
  assert.equal(f.projected, 50);
  assert.equal(f.rate, 10);
});

test('weekly: average pace since the week started', () => {
  const resetWeek = (NOW + 3.5 * 24 * H) / 1000; // half the week gone
  const f = forecast('seven_day', { used_percentage: 40, resets_at: resetWeek }, [], NOW);
  assert.equal(f.projected, 80);
  assert.equal(f.method, 'average');
  assert.equal(LEN.seven_day, 7 * 24 * H);
});

test('edge cases: no reset time, already past reset, limit hit, too early to tell', () => {
  assert.equal(forecast('five_hour', { used_percentage: 10, resets_at: null }, [], NOW), null);
  assert.equal(forecast('five_hour', { used_percentage: 10, resets_at: NOW / 1000 - 5 }, [], NOW), null);
  assert.equal(forecast('five_hour', null, [], NOW), null);
  assert.deepEqual(forecast('five_hour', { used_percentage: 100, resets_at: reset5 }, [], NOW).hit, true);
  const justStarted = (NOW + 5 * H - 60_000) / 1000; // 1 minute in
  assert.equal(forecast('five_hour', { used_percentage: 2, resets_at: justStarted }, [], NOW), null);
});

test('samples from an older window are ignored; old samples are dropped', () => {
  const oldReset = reset5 - 5 * 3600;
  const samples = [{ t: NOW - 40 * 60_000, five_hour: { used: 90, reset: oldReset } }, { t: NOW - 7 * H, five_hour: { used: 1, reset: oldReset } }];
  const f = forecast('five_hour', { used_percentage: 30, resets_at: reset5 }, samples, NOW);
  assert.equal(f.method, 'average');
  assert.equal(addSample(samples, null, NOW).length, 2);
  assert.equal(addSample(samples, { five_hour: { used_percentage: 1, resets_at: reset5 }, updated_at: NOW / 1000 }, NOW).length, 2); // 7 h old one dropped
});

test('a reset a few seconds off still counts as the same window; future readings are dropped', () => {
  const samples = [
    { t: NOW - 40 * 60_000, five_hour: { used: 40, reset: reset5 - 3 } },
    { t: NOW, five_hour: { used: 50, reset: reset5 } },
  ];
  assert.equal(forecast('five_hour', { used_percentage: 50, resets_at: reset5 }, samples, NOW).method, 'recent');
  const future = [{ t: NOW + 3 * H, five_hour: { used: 1, reset: reset5 } }];
  const next = addSample(future, { five_hour: { used_percentage: 20, resets_at: reset5 }, updated_at: NOW / 1000 }, NOW);
  assert.equal(next.length, 1);
  assert.equal(next[0].t, NOW);
});
