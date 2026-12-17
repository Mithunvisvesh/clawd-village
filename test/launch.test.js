import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import { probe } from '../launch.mjs';
import { ico, png, pixels } from '../scripts/make-icon.mjs';

const listen = (handler) => new Promise((resolve) => {
  const srv = http.createServer(handler).listen(0, '127.0.0.1', () => resolve(srv));
});

test('probe tells our server from another program and from nothing', async () => {
  const ours = await listen((req, res) => res.end(JSON.stringify({ buildings: [], sessions: [] })));
  const other = await listen((req, res) => res.end('<html>hello</html>'));
  assert.equal(await probe(ours.address().port), 'ours');
  assert.equal(await probe(other.address().port), 'other');
  const free = ours.address().port;
  ours.close();
  other.close();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(await probe(free), 'none');
});

test('the icon is a valid ICO holding 16, 32, 48 and 256 px PNGs of the sprite', () => {
  const buf = ico();
  assert.equal(buf.readUInt16LE(2), 1);
  assert.equal(buf.readUInt16LE(4), 4);
  const sizes = [16, 32, 48, 256];
  sizes.forEach((s, i) => {
    const e = 6 + i * 16;
    assert.equal(buf[e], s === 256 ? 0 : s);
    const off = buf.readUInt32LE(e + 12);
    const len = buf.readUInt32LE(e + 8);
    const img = buf.subarray(off, off + len);
    assert.deepEqual([...img.subarray(1, 4)], [0x50, 0x4e, 0x47]); // "PNG"
    assert.equal(img.readUInt32BE(16), s); // IHDR width
  });
  // Decoding the 32 px image gives back the same pixels.
  const p = png(32);
  const idat = p.subarray(8 + 25 + 8, p.length - 12 - 4);
  const raw = zlib.inflateSync(idat);
  const px = pixels(32);
  assert.equal(raw.length, 32 * (32 * 4 + 1));
  assert.deepEqual(raw.subarray(1 + 6 * 129 - 1 + 1, 1 + 6 * 129 - 1 + 1 + 128), px.subarray(6 * 128, 7 * 128));
  // Some pixels are opaque orange, corners are transparent.
  assert.equal(px[3], 0);
  assert.ok([...Array(32 * 32).keys()].some((i) => px[i * 4] === 0xd9 && px[i * 4 + 3] === 255));
});

test('probe: a huge snapshot is still ours, an error page or a non-village 200 is other, a silent server is slow', async () => {
  const big = await listen((req, res) => { res.write('{"buildings":['); res.end('0,'.repeat(3_000_000) + '0]}'); });
  const notFound = await listen((req, res) => { res.statusCode = 404; res.end('{"buildings":[]}'); });
  const page = await listen((req, res) => res.end('{"status":"ok","items":[1,2,3]}'));
  const silent = await listen(() => {}); // accepts, never answers
  assert.equal(await probe(big.address().port), 'ours');
  assert.equal(await probe(notFound.address().port), 'other');
  assert.equal(await probe(page.address().port), 'other');
  assert.equal(await probe(silent.address().port, 300), 'slow');
  for (const s of [big, notFound, page, silent]) { s.closeAllConnections(); s.close(); }
});
