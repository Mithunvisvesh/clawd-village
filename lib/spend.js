// Where your 5-hour and weekly windows went: adds up the token counts Claude Code records for
// each reply (message.usage) per project folder. Read-only, local, no model calls.
//
// Tokens are weighted roughly like API prices, because plan limits track cost far
// more than raw token counts: cache reads count 10%, cache writes 125% (5-minute)
// or 200% (1-hour), output 500%; Sonnet replies 60% and Haiku 20% of Opus. The
// result is an estimate of each project's share, not an official number.
import fs from 'node:fs';
import path from 'node:path';

export const WINDOW_MS = 5 * 3600_000;
export const WEEK_MS = 7 * 86_400_000;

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


// Reads transcripts incrementally in chunks, so a first catch-up over hundreds of
// MB never blocks the server for long: scan() stops when its time budget is used
// and carries on next call. Newest files go first, so recent numbers come quickly.
const HEAD_BYTES = 256;

function resetTrack(t) {
  t.offset = 0;
  t.partial = Buffer.alloc(0);
  t.replies.clear();
  t.head = null;
}

function readHead(file) {
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const buf = Buffer.alloc(HEAD_BYTES);
      return buf.subarray(0, fs.readSync(fd, buf, 0, HEAD_BYTES, 0));
    } finally { fs.closeSync(fd); }
  } catch { return null; }
}

export class SpendTracker {
  constructor({ projectsDir, keepMs = WEEK_MS + 3600_000, chunkBytes = 2 * 1024 * 1024 }) {
    this.projectsDir = projectsDir;
    this.keepMs = keepMs;
    this.chunkBytes = chunkBytes;
    this.files = new Map(); // path -> { offset, partial, cwd, replies: Map id -> { ts, w, cwd } }
    this.catchingUp = true; // until every file has been read to its end once
  }

  // Transcripts (main and subagent) changed since `since`, newest first.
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
    return out.map((p) => [p, safeStat(p)])
      .filter(([, st]) => st && st.mtimeMs >= since)
      .sort((a, b) => b[1].mtimeMs - a[1].mtimeMs);
  }

  // Reads one chunk of new bytes. Returns true when the file is read to `size`.
  // Remembers the file's first bytes, to spot a rewrite later.
  _readChunk(file, t, size, now) {
    if (size < t.offset) resetTrack(t);
    if (size === t.offset) return true;
    const len = Math.min(size - t.offset, this.chunkBytes);
    const buf = Buffer.alloc(len);
    let got = 0;
    const fd = fs.openSync(file, 'r');
    try { got = fs.readSync(fd, buf, 0, len, t.offset); } finally { fs.closeSync(fd); }
    if (got <= 0) return true;
    if (t.offset === 0) t.head = Buffer.from(buf.subarray(0, Math.min(got, HEAD_BYTES)));
    t.offset += got;
    const all = Buffer.concat([t.partial, buf.subarray(0, got)]);
    const cut = all.lastIndexOf(0x0a);
    // Copy the unfinished tail: a subarray would keep the whole chunk alive in memory.
    t.partial = cut === -1 ? all : Buffer.from(all.subarray(cut + 1));
    if (cut !== -1) {
      const cutoff = now - this.keepMs;
      for (const line of all.subarray(0, cut).toString('utf8').split('\n')) {
        const r = replyOf(line);
        if (!r) continue;
        if (r.cwd && !t.cwd) {
          // Replies seen before the folder was known get it now.
          for (const old of t.replies.values()) if (!old.cwd) old.cwd = r.cwd;
        }
        if (r.cwd) t.cwd = r.cwd;
        if (r.ts < cutoff) continue; // older than anything we report on
        // Later copies of a reply win: they carry the final token counts.
        t.replies.set(r.id, { ts: r.ts, w: r.w, cwd: r.cwd || t.cwd });
      }
    }
    return t.offset >= size;
  }

  // Reads what's new, for at most `budgetMs`. Call every second or so.
  scan(now = Date.now(), budgetMs = Infinity) {
    const start = Date.now();
    const seen = new Set();
    let done = true;
    let read = false; // at least one chunk per scan, so a tiny budget still makes progress
    for (const [file, st] of this._files(now - this.keepMs)) {
      seen.add(file);
      let t = this.files.get(file);
      if (!t) { t = { offset: 0, partial: Buffer.alloc(0), cwd: null, replies: new Map(), head: null, mtimeMs: 0 }; this.files.set(file, t); }
      // A file rewritten in place (not just appended to) starts over. Appends keep
      // the start of the file, so compare its first bytes when the file changes.
      if (t.head && st.mtimeMs !== t.mtimeMs) {
        const now0 = readHead(file);
        if (now0 && !now0.subarray(0, t.head.length).equals(t.head)) resetTrack(t);
      }
      t.mtimeMs = st.mtimeMs;
      try {
        while (t.offset !== st.size) {
          if (read && Date.now() - start > budgetMs) { done = false; break; }
          read = true;
          if (this._readChunk(file, t, st.size, now)) break;
        }
      } catch { /* unreadable right now; try next time */ }
      for (const [id, r] of t.replies) if (r.ts < now - this.keepMs) t.replies.delete(id);
      if (!done) break;
    }
    // Only forget files once we've seen the whole list this scan.
    if (done) for (const file of this.files.keys()) if (!seen.has(file)) this.files.delete(file);
    this.catchingUp = !done;
    return done;
  }

  // A reply copied into another transcript (e.g. by --resume) counts once.
  // Weighted use per cwd for replies in [from, to].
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

// The window to report on for a limit ('five_hour' or 'seven_day'): the plan's
// current window when we know its reset time, otherwise the last 5 hours / 7 days.
export function windowFor(usage, now = Date.now(), key = 'five_hour') {
  const len = key === 'seven_day' ? WEEK_MS : WINDOW_MS;
  const reset = usage && usage[key] && usage[key].resets_at;
  if (reset && reset * 1000 > now) return { from: reset * 1000 - len, to: now, mode: 'window' };
  const from = Math.floor((now - len) / 60_000) * 60_000; // to the minute, so the page isn't re-sent every scan
  return { from, to: now, mode: 'last' };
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
