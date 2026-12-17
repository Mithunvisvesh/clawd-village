import test from 'node:test';
import assert from 'node:assert/strict';
import { newlyWaiting, titleFor } from '../public/alerts.js';

const s = (id, state) => ({ id, state });

test('only sessions that just started waiting alert', () => {
  const prev = new Set(['a']);
  const now = [s('a', 'waiting'), s('b', 'waiting'), s('c', 'working')];
  assert.deepEqual(newlyWaiting(prev, now).map((x) => x.id), ['b']);
});

test('a session that stops and starts waiting again alerts again', () => {
  assert.deepEqual(newlyWaiting(new Set(), [s('a', 'waiting')]).map((x) => x.id), ['a']);
});

test('tab title shows the waiting count', () => {
  assert.equal(titleFor(0), 'Clawd Village');
  assert.equal(titleFor(2), '(2) Clawd Village');
});
