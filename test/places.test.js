import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { placeFor, listVillageBuildings } from '../lib/places.js';

const ROOT = 'E:\\Villages';

test('coding projects, including subfolders', () => {
  assert.deepEqual(placeFor('E:\\Villages\\coding-village\\academic\\nextclass', ROOT),
    { district: 'coding', building: 'nextclass', id: 'coding/nextclass' });
  assert.equal(placeFor('e:\\villages\\coding-village\\academic\\nextclass\\src\\core', ROOT).id, 'coding/nextclass');
});

test('research and content', () => {
  assert.equal(placeFor('E:\\Villages\\research-village\\03-FDS', ROOT).district, 'research');
  assert.equal(placeFor('E:\\Villages\\content-village\\cluelessbutsmart\\drafts', ROOT).building, 'cluelessbutsmart');
});

test('everything else goes to the outskirts', () => {
  assert.equal(placeFor('E:\\', ROOT).district, 'outskirts');
  assert.equal(placeFor('E:\\', ROOT).building, 'E: (root)');
  assert.equal(placeFor('D:\\Projects\\thing', ROOT).building, 'thing');
  assert.equal(placeFor('E:\\Villages', ROOT).district, 'outskirts');
  assert.equal(placeFor('E:\\Villages\\coding-village\\academic', ROOT).district, 'outskirts');
  assert.equal(placeFor('E:\\VillagesOther\\x', ROOT).district, 'outskirts');
});

test('lists every Villages project, skipping _templates', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-'));
  for (const p of ['coding-village/academic/a', 'coding-village/personal/b', 'research-village/01-x',
    'content-village/page', '_templates']) fs.mkdirSync(path.join(root, p), { recursive: true });
  const ids = listVillageBuildings(root).map((b) => b.id);
  assert.deepEqual(ids, ['coding/a', 'coding/b', 'content/page', 'research/01-x']);
  fs.rmSync(root, { recursive: true, force: true });
});
