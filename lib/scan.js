// Reads Claude Code transcripts under ~/.claude/projects and keeps a live picture
// of each session and its subagents. Only new bytes are read on each tick.
import fs from 'node:fs';
import path from 'node:path';
import { describeBlock } from './describe.js';

const FIRST_READ_BYTES = 256 * 1024;
const WAIT_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode']);

function newTrack() {
  return {
    offset: 0,
    partial: Buffer.alloc(0),
    cwd: null,
    title: null,
    lastTs: 0,
    lastPromptTs: 0, // when you last typed into this session
    lastKind: null, // 'tool' | 'text' | 'thinking' | 'result' | 'user'
    stopReason: null,
    pending: new Map(), // tool_use id -> tool name
    actions: [], // newest last: { text, ts }
  };
}

// True for a message you typed: not injected (isMeta), not from another agent.
// Older transcripts have no `origin`, so a missing one counts as human.
export function isHumanPrompt(rec) {
  if (rec.isMeta === true) return false;
  const kind = rec.origin && rec.origin.kind;
  return !kind || kind === 'human';
}

// Applies one transcript record to a track. Exported for tests.
export function applyRecord(t, rec) {
  if (!rec || typeof rec !== 'object') return;
  if (rec.type === 'custom-title' && rec.customTitle) t.title = rec.customTitle;
  if (rec.type === 'agent-name' && rec.agentName && !t.title) t.title = rec.agentName;
  if (rec.type !== 'assistant' && rec.type !== 'user') return;
  if (rec.cwd) t.cwd = rec.cwd;
  const ts = Date.parse(rec.timestamp || '') || 0;
  if (ts > t.lastTs) t.lastTs = ts;
  const content = rec.message && rec.message.content;
  if (rec.type === 'user') {
    if (Array.isArray(content)) {
      let sawResult = false;
      for (const b of content) {
        if (b && b.type === 'tool_result') {
          t.pending.delete(b.tool_use_id);
          sawResult = true;
        }
      }
      t.lastKind = sawResult ? 'result' : 'user';
      // A new prompt (no tool result) means any unanswered tool call was
      // interrupted or rejected, so it no longer counts as running.
      if (!sawResult) t.pending.clear();
      if (!sawResult && isHumanPrompt(rec) && ts > t.lastPromptTs) t.lastPromptTs = ts;
    } else {
      t.lastKind = 'user';
      t.pending.clear();
      if (isHumanPrompt(rec) && ts > t.lastPromptTs) t.lastPromptTs = ts;
    }
    t.stopReason = null;
    return;
  }
  // assistant
  if (rec.message && 'stop_reason' in rec.message) t.stopReason = rec.message.stop_reason;
  if (!Array.isArray(content)) return;
  for (const b of content) {
    const text = describeBlock(b);
    if (!text) continue;
    if (b.type === 'tool_use') {
      t.pending.set(b.id, b.name);
      t.lastKind = 'tool';
    } else {
      t.lastKind = b.type === 'text' ? 'text' : 'thinking';
    }
    const last = t.actions[t.actions.length - 1];
    if (!last || last.text !== text) t.actions.push({ text, ts });
    else last.ts = ts;
    if (t.actions.length > 8) t.actions.shift();
  }
}

// Works out working / waiting / idle from a track. Exported for tests.
export function stateOf(t, now, { idleMs = 2 * 60_000, quietMs = 30_000, stuckMs = 10 * 60_000 } = {}) {
  const age = now - t.lastTs;
  for (const name of t.pending.values()) {
    if (WAIT_TOOLS.has(name)) return 'waiting';
  }
  if (t.pending.size > 0 && age < stuckMs) return 'working';
  if (t.lastKind === 'text' && t.stopReason === 'end_turn') return 'idle';
  if (age < quietMs) return 'working';
  if (age < idleMs && t.lastKind !== 'text') return 'working';
  return 'idle';
}

function readNew(file, t, size) {
  let start = t.offset;
  let skipFirst = false;
  if (start === 0 && size > FIRST_READ_BYTES) {
    start = size - FIRST_READ_BYTES;
    skipFirst = true;
  }
  if (size < start) { // file was replaced or truncated
    start = 0;
    t.partial = Buffer.alloc(0);
  }
  if (size === start) return [];
  const len = size - start;
  const buf = Buffer.alloc(len);
  let got = 0;
  const fd = fs.openSync(file, 'r');
  try {
    got = fs.readSync(fd, buf, 0, len, start);
  } finally {
    fs.closeSync(fd);
  }
  t.offset = start + got;
  // Keep the unfinished last line as bytes, so a UTF-8 character split
  // between two reads is decoded only once it is complete.
  const all = Buffer.concat([t.partial, buf.subarray(0, got)]);
  const cut = all.lastIndexOf(0x0a);
  // Copy the unfinished tail: a subarray would keep the whole read alive in memory.
  t.partial = cut === -1 ? all : Buffer.from(all.subarray(cut + 1));
  if (cut === -1) return [];
  const lines = all.subarray(0, cut).toString('utf8').split('\n');
  if (skipFirst) lines.shift();
  const recs = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    try { recs.push(JSON.parse(line)); } catch { /* skip broken line */ }
  }
  return recs;
}

function safeStat(p) {
  try { return fs.statSync(p); } catch { return null; }
}

function safeList(p) {
  try { return fs.readdirSync(p, { withFileTypes: true }); } catch { return []; }
}

function readMeta(p) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; }
}

export class Scanner {
  constructor({ projectsDir, activeMs = 30 * 60_000, subagentMs = 10 * 60_000, now = () => Date.now() }) {
    this.projectsDir = projectsDir;
    this.activeMs = activeMs;
    this.subagentMs = subagentMs;
    this.now = now;
    this.tracks = new Map(); // file path -> track
  }

  _track(file, size) {
    let t = this.tracks.get(file);
    if (!t) { t = newTrack(); this.tracks.set(file, t); }
    for (const rec of readNew(file, t, size)) applyRecord(t, rec);
    return t;
  }

  // Returns the list of live sessions, each with its subagents.
  tick() {
    const now = this.now();
    const sessions = [];
    const seen = new Set();
    for (const proj of safeList(this.projectsDir)) {
      if (!proj.isDirectory()) continue;
      const projDir = path.join(this.projectsDir, proj.name);
      for (const ent of safeList(projDir)) {
        if (!ent.isFile() || !ent.name.endsWith('.jsonl')) continue;
        const file = path.join(projDir, ent.name);
        const st = safeStat(file);
        if (!st || now - st.mtimeMs > this.activeMs) continue;
        seen.add(file);
        const t = this._track(file, st.size);
        if (!t.cwd) continue;
        const id = ent.name.replace(/\.jsonl$/, '');
        const state = stateOf(t, now);
        sessions.push({
          id,
          cwd: t.cwd,
          title: t.title,
          state,
          bubble: state === 'idle' ? null : (t.actions[t.actions.length - 1]?.text ?? null),
          actions: t.actions.slice(-5).map((a) => a.text),
          lastTs: t.lastTs,
          lastPromptTs: t.lastPromptTs,
          subagents: this._subagents(path.join(projDir, id, 'subagents'), now, seen),
        });
      }
    }
    for (const key of this.tracks.keys()) if (!seen.has(key)) this.tracks.delete(key);
    sessions.sort((a, b) => a.id.localeCompare(b.id));
    return sessions;
  }

  _subagents(dir, now, seen) {
    const out = [];
    for (const ent of safeList(dir)) {
      if (!ent.isFile() || !ent.name.endsWith('.jsonl')) continue;
      const file = path.join(dir, ent.name);
      const st = safeStat(file);
      if (!st || now - st.mtimeMs > this.subagentMs) continue;
      const meta = readMeta(file.replace(/\.jsonl$/, '.meta.json')) || {};
      if (meta.finished === true) continue;
      seen.add(file);
      const t = this._track(file, st.size);
      const state = stateOf(t, now);
      if (state === 'idle') continue;
      out.push({
        id: ent.name.replace(/^agent-/, '').replace(/\.jsonl$/, ''),
        type: meta.agentType || 'helper',
        description: meta.description || null,
        state,
        bubble: t.actions[t.actions.length - 1]?.text ?? 'Getting started',
        actions: t.actions.slice(-5).map((a) => a.text),
      });
    }
    out.sort((a, b) => a.id.localeCompare(b.id));
    return out;
  }
}
