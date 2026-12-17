import test from 'node:test';
import assert from 'node:assert/strict';
import { lightAt, worldTints, skyColors, currentHour } from '../public/daylight.js';
import { usableView } from '../public/view.js';

test('day, dusk, night and dawn', () => {
  assert.deepEqual(lightAt(12), { night: 0, warm: 0 });
  assert.equal(lightAt(23).night, 1);
  assert.equal(lightAt(2).night, 1);
  const dusk = lightAt(18.5);
  assert.ok(dusk.night > 0 && dusk.night < 0.5 && dusk.warm === 1);
  assert.ok(lightAt(6).night > 0 && lightAt(6).warm > 0.5);
  assert.equal(lightAt(24 + 12).night, 0); // wraps
  assert.equal(worldTints(lightAt(12)).length, 0);
  assert.ok(worldTints(lightAt(23)).some((x) => x.alpha === 0.5));
});

test('sky colours are valid CSS at every hour', () => {
  for (let h = 0; h < 24; h += 0.25) {
    for (const c of skyColors(lightAt(h))) assert.match(c, /^rgb\(\d+,\d+,\d+\)$/);
  }
  assert.deepEqual(skyColors(lightAt(12)), ['rgb(143,211,255)', 'rgb(201,236,255)']);
});

test('?hour= overrides the clock', () => {
  assert.equal(currentHour('?hour=22'), 22);
  assert.equal(currentHour('?demo&hour=6.5'), 6.5);
  assert.equal(currentHour('', new Date(2026, 11, 18, 9, 30)), 9.5);
  assert.equal(currentHour('?hour=abc', new Date(2026, 11, 18, 9, 30)), 9.5);
});

test('a saved camera view is used only if it is sane and on the map', () => {
  const b = { x0: 0, x1: 1000, y0: 0, y1: 500 };
  assert.deepEqual(usableView({ x: 500, y: 250, zoom: 1.2 }, b), { x: 500, y: 250, zoom: 1.2 });
  assert.equal(usableView(null, b), null);
  assert.equal(usableView({ x: 'a', y: 1, zoom: 1 }, b), null);
  assert.equal(usableView({ x: 500, y: 250, zoom: 9 }, b), null);
  assert.equal(usableView({ x: 5000, y: 250, zoom: 1 }, b), null);
  assert.ok(usableView({ x: -50, y: 250, zoom: 1 }, b)); // a little past the edge is fine
});

test('you: inside when your last prompt said away; tombstone, then bench, when a limit runs out', async () => {
  const { youMode, latestPrompt, MOURN_MS } = await import('../public/you.js');
  const now = 1_000_000_000;
  const sessions = [
    { id: 'a', lastPromptTs: now - 60_000, away: true },
    { id: 'b', lastPromptTs: now - 120_000, away: false },
  ];
  assert.equal(latestPrompt(sessions).id, 'a');
  assert.equal(youMode(sessions, now, null), 'inside');
  // a newer prompt anywhere brings you back out
  assert.equal(youMode([...sessions, { id: 'c', lastPromptTs: now - 1000, away: false }], now, null), 'normal');
  assert.equal(youMode(sessions, now, { since: now - 1000 }), 'mourn');
  assert.equal(youMode(sessions, now, { since: now - MOURN_MS - 1 }), 'bench');
  assert.equal(youMode([], now, null), 'normal');
});
