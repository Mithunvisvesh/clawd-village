// clawd-village server: reads Claude Code transcripts and serves the village page.
// Local only: binds 127.0.0.1, checks the Host header, no CORS. The one outside call
// is the usage poll to api.anthropic.com (lib/usage-api.js); turn it off with
// CLAWD_VILLAGE_USAGE_API=0.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Scanner } from './lib/scan.js';
import { placeFor, listVillageBuildings } from './lib/places.js';
import { readUsageFile, normalizeUsage } from './lib/usage.js';
import { UsagePoller, mergeUsage } from './lib/usage-api.js';
import { SpendTracker, windowFor, summarize } from './lib/spend.js';
import { addSample, forecast } from './lib/forecast.js';

const PORT = Number(process.env.CLAWD_VILLAGE_PORT || 4321);
const HOST = '127.0.0.1';
const CLAUDE_DIR = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const PROJECTS_DIR = path.join(CLAUDE_DIR, 'projects');
const VILLAGES_ROOT = process.env.VILLAGES_ROOT || 'E:\\Villages';
const PUBLIC_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const ALLOWED_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const scanner = new Scanner({ projectsDir: PROJECTS_DIR });
const USE_API = process.env.CLAWD_VILLAGE_USAGE_API !== '0';
const poller = USE_API ? new UsagePoller({ claudeDir: CLAUDE_DIR }) : null;
const spendTracker = new SpendTracker({ projectsDir: PROJECTS_DIR });
let spend = null;
let usageSamples = []; // recent usage readings, for the limit forecast
// The page shows only projected %, fullAt and method. The rate drifts every few
// seconds, so leaving it out keeps the snapshot (and SSE) quiet until the answer changes.
const slimPace = (f) => f && { projected: f.projected, fullAt: f.fullAt, method: f.method, hit: f.hit || undefined };
let spendAt = 0;
let buildings = [];
let buildingsAt = 0;
let snapshot = { buildings: [], sessions: [] };
let snapshotJson = '';
const clients = new Set();

function refresh() {
  const now = Date.now();
  if (now - buildingsAt > 60_000) { // the folder list rarely changes
    buildings = listVillageBuildings(VILLAGES_ROOT);
    buildingsAt = now;
  }
  const sessions = scanner.tick().map((s) => ({ ...s, place: placeFor(s.cwd, VILLAGES_ROOT) }));
  const byId = new Map(buildings.map((b) => [b.id, b]));
  for (const s of sessions) if (!byId.has(s.place.id)) byId.set(s.place.id, s.place);
  const usage = normalizeUsage(mergeUsage(poller?.latest, readUsageFile(CLAUDE_DIR)));
  usageSamples = addSample(usageSamples, usage, now);
  const pace = {
    five: slimPace(forecast('five_hour', usage?.five_hour, usageSamples, now)),
    week: slimPace(forecast('seven_day', usage?.seven_day, usageSamples, now)),
  };
  // Per-project use: every 15 s once caught up; while still reading a week of
  // transcripts, a little every second (150 ms budget) so the server stays responsive.
  if (spendTracker.catchingUp || now - spendAt > 15_000) {
    spendAt = now;
    try {
      spendTracker.scan(now, 150);
      const place = (cwd) => placeFor(cwd, VILLAGES_ROOT);
      const report = (key) => {
        const win = windowFor(usage, now, key);
        return { from: win.from, mode: win.mode, ...summarize(spendTracker.totals(win.from, win.to), place) };
      };
      spend = { five: report('five_hour'), week: report('seven_day'), partial: spendTracker.catchingUp };
    } catch (err) {
      console.error('spend scan failed:', err.message);
    }
  }
  const next = { buildings: [...byId.values()], sessions, usage, spend, pace };
  const json = JSON.stringify(next);
  if (json !== snapshotJson) {
    snapshot = next;
    snapshotJson = json;
    broadcast(`data: ${json}\n\n`);
  }
}

function broadcast(text) {
  for (const res of clients) {
    try { res.write(text); } catch { clients.delete(res); }
  }
}

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
  // Transcript text is untrusted: only our own files may run or load.
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
  'Referrer-Policy': 'no-referrer',
};

function send(res, code, body, type = 'text/plain; charset=utf-8') {
  if (res.headersSent) return res.end();
  res.writeHead(code, { 'Content-Type': type, ...SECURITY_HEADERS });
  res.end(body);
}

function serveStatic(req, res) {
  let rel;
  try {
    rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    return send(res, 400, 'Bad request');
  }
  if (rel.includes('\0')) return send(res, 400, 'Bad request');
  if (rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return send(res, 403, 'Forbidden');
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, 'Not found');
    send(res, 200, data, TYPES[path.extname(file)] || 'application/octet-stream');
  });
}

const server = http.createServer((req, res) => {
  try {
    handle(req, res);
  } catch (err) {
    console.error('request failed:', err.message);
    send(res, 500, 'Server error');
  }
});

function handle(req, res) {
  if (!ALLOWED_HOSTS.has(String(req.headers.host || '').toLowerCase())) {
    return send(res, 403, 'Forbidden: local use only');
  }
  if (req.method !== 'GET') return send(res, 405, 'Method not allowed');
  let pathname;
  try {
    ({ pathname } = new URL(req.url, 'http://x'));
  } catch {
    return send(res, 400, 'Bad request');
  }
  if (pathname === '/api/state') return send(res, 200, snapshotJson || '{"buildings":[],"sessions":[]}', 'application/json; charset=utf-8');
  if (pathname === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'keep-alive', ...SECURITY_HEADERS });
    if (snapshotJson) res.write(`data: ${snapshotJson}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    res.on('error', () => clients.delete(res));
    return;
  }
  return serveStatic(req, res);
}

function safeRefresh() {
  try { refresh(); } catch (err) { console.error('scan failed:', err.message); }
}
safeRefresh();
setInterval(safeRefresh, 1000);
poller?.start();
// Keep SSE connections alive through idle periods.
setInterval(() => broadcast(': ping\n\n'), 20_000);
// Last line of defence: log and keep serving rather than exit.
process.on('uncaughtException', (err) => console.error('unexpected error:', err.message));

server.listen(PORT, HOST, () => {
  console.log(`clawd-village running at http://localhost:${PORT} (this PC only)`);
  console.log(`Reading ${PROJECTS_DIR}; Villages root ${VILLAGES_ROOT}`);
});
