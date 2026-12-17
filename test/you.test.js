import test from 'node:test';
import assert from 'node:assert/strict';
import { spotBeside, pickTarget, AWAY_MS } from '../public/you.js';
import { clawdSize, MAIN_PX, SUB_PX } from '../public/art/clawd.js';
import { villagerSize } from '../public/art/villager.js';

function box(x, y, w, h) { return { x0: x - w / 2, x1: x + w / 2, y0: y - h, y1: y }; }
function overlaps(a, b) { return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1; }

for (const scale of [1, 2.2]) {
  test(`You never covers a Clawd (scale ${scale})`, () => {
    const anchor = { x: 0, y: 0, kind: 'main' };
    const others = [anchor, { x: 44 * scale, y: 0, kind: 'main' }, { x: -38, y: 13, kind: 'sub' }, { x: 38, y: 8, kind: 'sub' }];
    const s = spotBeside(anchor, others, scale);
    const v = villagerSize();
    const me = box(s.x, s.y, v.w * scale, v.h * scale);
    for (const o of others) {
      const c = clawdSize(o.kind === 'main' ? MAIN_PX : SUB_PX);
      assert.ok(!overlaps(me, box(o.x, o.y, c.w * scale, c.h * scale)), `covers Clawd at ${o.x},${o.y}`);
    }
  });
}

test('outfits: known types, sessions, and odd type names', async () => {
  const { outfitName } = await import('../public/art/clawd.js');
  assert.equal(outfitName(null), 'no outfit');
  assert.equal(outfitName('reviewer'), 'detective');
  assert.equal(outfitName('Explore'), 'explorer');
  assert.equal(outfitName('claude'), 'builder');
  for (const odd of ['constructor', '__proto__', 'toString', 'my-agent']) assert.equal(outfitName(odd), 'uniform');
});

test('pickTarget takes the newest prompt within the away window', () => {
  const now = 10_000_000;
  const a = { id: 'a', lastPromptTs: now - 5000 };
  const b = { id: 'b', lastPromptTs: now - 1000 };
  const old = { id: 'c', lastPromptTs: now - AWAY_MS - 1 };
  assert.equal(pickTarget([a, b, old], now).id, 'b');
  assert.equal(pickTarget([old, { id: 'd' }], now), null);
});
