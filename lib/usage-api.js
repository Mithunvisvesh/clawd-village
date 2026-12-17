// Polls Anthropic's usage endpoint with the Claude Code login token, so the limit
// bars stay fresh even when only the desktop app, cloud sessions or claude.ai chat
// are being used. The endpoint is undocumented and may change; on any failure we
// keep the last good value and the status-line data still works.
//
// Token handling: read from ~/.claude/.credentials.json on each poll, sent only to
// api.anthropic.com, never logged, stored or refreshed (Claude Code refreshes it).
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';

const HOST = 'api.anthropic.com';
const PATH = '/api/oauth/usage';

export function readToken(claudeDir, nowMs = Date.now()) {
  let oauth;
  try {
    oauth = JSON.parse(fs.readFileSync(path.join(claudeDir, '.credentials.json'), 'utf8')).claudeAiOauth;
  } catch {
    return { token: null, reason: 'no credentials file' };
  }
  if (!oauth || typeof oauth.accessToken !== 'string' || !oauth.accessToken) return { token: null, reason: 'no login token' };
  if (Number.isFinite(oauth.expiresAt) && oauth.expiresAt <= nowMs) return { token: null, reason: 'login token expired (open Claude Code to refresh it)' };
  return { token: oauth.accessToken, reason: null };
}

function toSec(iso) {
  const ms = Date.parse(iso || '');
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

// Turns the endpoint's response into the same shape the status line saves.
export function parseUsage(body, nowSec = Math.floor(Date.now() / 1000)) {
  const win = (w) => {
    if (!w || typeof w !== 'object') return null;
    const pct = Number.isFinite(w.utilization_precise) ? w.utilization_precise : w.utilization;
    if (!Number.isFinite(pct)) return null;
    return { used_percentage: pct, resets_at: toSec(w.resets_at) };
  };
  const five = win(body?.five_hour), week = win(body?.seven_day);
  if (!five && !week) return null;
  return { five_hour: five, seven_day: week, updated_at: nowSec, source: 'api' };
}

function get(token, timeoutMs) {
  return new Promise((resolve) => {
    const req = https.request({
      host: HOST,
      path: PATH,
      method: 'GET',
      headers: { Authorization: `Bearer ${token}`, 'anthropic-beta': 'oauth-2025-04-20', Accept: 'application/json' },
      timeout: timeoutMs,
    }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { if (body.length < 1_000_000) body += c; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (err) => resolve({ status: 0, body: '', error: err.message }));
    req.end();
  });
}

export class UsagePoller {
  constructor({ claudeDir, everyMs = 2 * 60_000, backoffMs = 10 * 60_000, fetcher = get, log = console.log }) {
    Object.assign(this, { claudeDir, everyMs, backoffMs, fetcher, log });
    this.latest = null;
    this.lastProblem = null;
    this.timer = null;
  }

  async pollOnce() {
    const { token, reason } = readToken(this.claudeDir);
    if (!token) return this._problem(reason, this.everyMs);
    const res = await this.fetcher(token, 8000);
    if (res.status === 200) {
      let parsed = null;
      try { parsed = parseUsage(JSON.parse(res.body)); } catch { /* bad JSON */ }
      if (!parsed) return this._problem('usage response had no 5h/weekly numbers', this.backoffMs);
      this.latest = parsed;
      if (this.lastProblem) this.log('usage API: working again');
      this.lastProblem = null;
      return this.everyMs;
    }
    if (res.status === 429) return this._problem('usage API rate-limited, backing off', this.backoffMs);
    if (res.status === 401 || res.status === 403) return this._problem(`usage API refused the login token (${res.status})`, this.backoffMs);
    return this._problem(res.status ? `usage API answered ${res.status}` : `usage API unreachable (${res.error})`, this.backoffMs);
  }

  _problem(msg, nextMs) {
    if (msg !== this.lastProblem) this.log(`usage API: ${msg}`); // log once per new problem, never the token
    this.lastProblem = msg;
    return nextMs;
  }

  start() {
    const loop = async () => {
      let next = this.everyMs;
      try { next = await this.pollOnce(); } catch { next = this.backoffMs; }
      this.timer = setTimeout(loop, next);
      this.timer.unref?.();
    };
    loop();
  }
}

// Picks the fresher of the API result and the status-line file, per window.
export function mergeUsage(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  const [newer, older] = (a.updated_at || 0) >= (b.updated_at || 0) ? [a, b] : [b, a];
  return {
    five_hour: newer.five_hour || older.five_hour || null,
    seven_day: newer.seven_day || older.seven_day || null,
    updated_at: newer.updated_at,
    source: newer.source || 'statusline',
  };
}
