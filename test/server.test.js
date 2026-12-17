import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 43000 + Math.floor(Math.random() * 1000);

function get(p, { host = `localhost:${PORT}`, method = 'GET' } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: PORT, path: p, method, headers: { host } }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

let child;
let tmp;

test.before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cvsrv-'));
  fs.mkdirSync(path.join(tmp, 'claude', 'projects'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'villages', 'coding-village', 'academic', 'demo'), { recursive: true });
  child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: { ...process.env, CLAWD_VILLAGE_PORT: String(PORT), CLAUDE_CONFIG_DIR: path.join(tmp, 'claude'), VILLAGES_ROOT: path.join(tmp, 'villages') },
    stdio: 'pipe',
  });
  await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => { if (String(d).includes('running')) resolve(); });
    child.on('exit', (c) => reject(new Error(`server exited ${c}`)));
  });
});

test.after(() => {
  child?.kill();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('serves state as JSON with security headers', async () => {
  const r = await get('/api/state');
  assert.equal(r.status, 200);
  assert.deepEqual(JSON.parse(r.body).buildings.map((b) => b.id), ['coding/demo']);
  assert.match(r.headers['content-security-policy'], /default-src 'self'/);
  assert.equal(r.headers['access-control-allow-origin'], undefined);
});

test('rejects other Host headers (DNS rebinding)', async () => {
  assert.equal((await get('/api/state', { host: 'evil.example:' + PORT })).status, 403);
});

test('only GET is allowed', async () => {
  assert.equal((await get('/api/state', { method: 'POST' })).status, 405);
});

test('bad paths do not crash the server or escape public/', async () => {
  assert.equal((await get('/%00')).status, 400);
  assert.equal((await get('/%E0%A4%A')).status, 400);
  assert.notEqual((await get('/..%5cserver.js')).status, 200);
  assert.notEqual((await get('/%2e%2e/server.js')).status, 200);
  assert.equal((await get('/')).status, 200); // still alive
});
