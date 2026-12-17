// Where your 5-hour window went: adds up the token counts Claude Code records for
// each reply (message.usage) per project folder. Read-only, local, no model calls.
//
// Tokens are weighted roughly like API prices, because plan limits track cost far
// more than raw token counts: cache reads count 10%, cache writes 125% (5-minute)
// or 200% (1-hour), output 500%; Sonnet replies 60% and Haiku 20% of Opus. The
// result is an estimate of each project's share, not an official number.
import fs from 'node:fs';
import path from 'node:path';

export const WINDOW_MS = 5 * 3600_000;
const KEEP_MS = 6 * 3600_000; // keep a little more than one window

export function modelFactor(model) {
  const m = String(model || '').toLowerCase();
  if (m.includes('haiku')) return 0.2;
  if (m.includes('sonnet')) return 0.6;
  return 1;
}

export function weightOf(u, model) {
  if (!u || typeof u !== 'object') return 0;
  const n = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
  const cc = u.cache_creation;
  const write = cc && typeof cc === 'object'
    ? n(cc.ephemeral_1h_input_tokens) * 2 + n(cc.ephemeral_5m_input_tokens) * 1.25
    : n(u.cache_creation_input_tokens) * 1.25;
  return modelFactor(model) * (n(u.input_tokens) + write + 0.1 * n(u.cache_read_input_tokens) + 5 * n(u.output_tokens));
}

// One transcript line -> { id, ts, w, cwd } for a reply with usage, else null.
// Claude Code writes the same reply once per content block, so callers dedupe on id.
export function replyOf(line) {
  if (!line.includes('"usage"') || !line.includes('"assistant"')) return null;
  let rec;
  try { rec = JSON.parse(line); } catch { return null; }
  if (!rec || rec.type !== 'assistant' || !rec.message || !rec.message.usage) return null;
  const id = rec.message.id || rec.requestId || rec.uuid;
  const ts = Date.parse(rec.timestamp || '');
  if (!id || !ts) return null;
  const cwd = typeof rec.cwd === 'string' && rec.cwd ? rec.cwd : null;
  return { id, ts, w: weightOf(rec.message.usage, rec.message.model), cwd };
}

function safeList(p) {
  try { return fs.readdirSync(p, { withFileTypes: true }); } catch { return []; }
}
function safeStat(p) {
  try { return fs.statSync(p); } catch { return null; }
}

export class SpendTracker {
  constructor({ projectsDir }) {
    this.projectsDir = projectsDir;
    this.files = new Map(); // path -> { offset, partial, cwd, replies: Map id -> { ts, w, cwd } }
  }

  // Transcripts (main and subagent) changed since `since`.
  _files(since) {
    const out = [];
    for (const proj of safeList(this.projectsDir)) {
      if (!proj.isDirectory()) continue;
      const pdir = path.join(this.projectsDir, proj.name);
      for (const ent of safeList(pdir)) {
        const p = path.join(pdir, ent.name);
        if (ent.isFile() && ent.name.endsWith('.jsonl')) out.push(p);
        else if (ent.isDirectory()) {
          for (const sub of safeList(path.join(p, 'subagents'))) {
            if (sub.isFile() && sub.name.endsWith('.jsonl')) out.push(path.join(p, 'subagents', sub.name));
          }
        }
      }
    }
    return out.map((p) => [p, safeStat(p)]).filter(([, st]) => st && st.mtimeMs >= since);
  }

  _read(file, t, size) {
    if (size < t.offset) { t.offset = 0; t.partial = Buffer.alloc(0); t.replies.clear(); }
    if (size === t.offset) return;
    const len = size - t.offset;
    const buf = Buffer.alloc(len);
    let got = 0;
    const fd = fs.openSync(file, 'r');
    try { got = fs.readSync(fd, buf, 0, len, t.offset); } finally { fs.closeSync(fd); }
    t.offset += got;
    const all = Buffer.concat([t.partial, buf.subarray(0, got)]);
    const cut = all.lastIndexOf(0x0a);
    t.partial = cut === -1 ? all : all.subarray(cut + 1);
    if (cut === -1) return;
    for (const line of all.subarray(0, cut).toString('utf8').split('\n')) {
      const r = replyOf(line);
      if (!r) continue;
      if (r.cwd) t.cwd = r.cwd;
      // Later copies of a reply win: they carry the final token counts.
      t.replies.set(r.id, { ts: r.ts, w: r.w, cwd: r.cwd || t.cwd });
    }
  }

  // Reads anything new. Call every few seconds.
  scan(now = Date.now()) {
    const seen = new Set();
    for (const [file, st] of this._files(now - KEEP_MS)) {
      seen.add(file);
      let t = this.files.get(file);
      if (!t) { t = { offset: 0, partial: Buffer.alloc(0), cwd: null, replies: new Map() }; this.files.set(file, t); }
      try { this._read(file, t, st.size); } catch { /* unreadable right now; try next time */ }
      for (const [id, r] of t.replies) if (r.ts < now - KEEP_MS) t.replies.delete(id);
    }
    for (const file of this.files.keys()) if (!seen.has(file)) this.files.delete(file);
  }

  // Weighted use per cwd for replies in [from, to].
  // A reply copied into another transcript (e.g. by --resume) counts once.
  totals(from, to) {
    const byId = new Map();
    for (const t of this.files.values()) {
      for (const [id, r] of t.replies) {
        const prev = byId.get(id);
        if (!prev || r.ts >= prev.ts) byId.set(id, r);
      }
    }
    const byCwd = new Map();
    for (const r of byId.values()) {
      if (r.ts < from || r.ts > to || !r.cwd) continue;
      byCwd.set(r.cwd, (byCwd.get(r.cwd) || 0) + r.w);
    }
    return byCwd;
  }
}

// The 5-hour window to report on: the plan's current window when we know its
// reset time, otherwise the last 5 hours.
export function windowFor(usage, now = Date.now()) {
  const reset = usage && usage.five_hour && usage.five_hour.resets_at;
  if (reset && reset * 1000 > now) return { from: reset * 1000 - WINDOW_MS, to: now, mode: 'window' };
  const from = Math.floor((now - WINDOW_MS) / 60_000) * 60_000; // to the minute, so the page isn't re-sent every scan
  return { from, to: now, mode: 'last5h' };
}

// cwd totals -> per-project shares, biggest first. placeFor maps a cwd to a building.
export function summarize(byCwd, placeFor, { limit = 15 } = {}) {
  const byPlace = new Map();
  let total = 0;
  for (const [cwd, w] of byCwd) {
    const p = placeFor(cwd);
    const cur = byPlace.get(p.id) || { id: p.id, building: p.building, district: p.district, w: 0 };
    cur.w += w;
    total += w;
    byPlace.set(p.id, cur);
  }
  const projects = [...byPlace.values()]
    .sort((a, b) => b.w - a.w)
    .slice(0, limit)
    .map((p) => ({ id: p.id, building: p.building, district: p.district, share: total ? Math.round((p.w / total) * 1000) / 1000 : 0 }));
  return { total: Math.round(total), projects };
}
