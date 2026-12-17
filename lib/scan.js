// Reads Claude Code transcripts under ~/.claude/projects and keeps a live picture
// of each session and its subagents. Only new bytes are read on each tick.
import fs from 'node:fs';
import path from 'node:path';
import { describeBlock } from './describe.js';
import { saysAway, promptText } from './away.js';

const FIRST_READ_BYTES = 256 * 1024;
const WAIT_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode']);

// Permission prompts are never written to transcripts, so "stuck on a prompt" is a
// guess: a tool call left unanswered, with nothing new written, for longer than that
// tool normally takes. Measured on real transcripts: quick tools finish within ~40 s
// even in auto mode (its classifier adds time); commands can run for minutes.
const QUICK_TOOLS = new Set(['Read', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Grep', 'Glob', 'LS',
  'WebFetch', 'WebSearch', 'TodoWrite', 'ToolSearch', 'Skill']);
// Wait on purpose or run other agents: never a sign of a prompt.
const NO_PROMPT_TOOLS = new Set(['Agent', 'Task', 'TaskOutput', 'TaskStop', 'Monitor', 'SendMessage',
  'ScheduleWakeup', 'BashOutput', 'KillShell', 'EnterPlanMode']);
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);

// Seconds of silence before a pending tool counts as maybe waiting for your OK, or
// null if it never does. Exported for tests.
// Shell commands that often run for minutes on their own (installs, builds, test
// runs, containers…). Matched on the command text. Exported for tests.
const LONG_CMD = /\b(install|ci|build|test|tests|compile|bundle|docker|podman|cargo|make|cmake|msbuild|dotnet|pip|pip3|poetry|uv|conda|pytest|tox|jest|vitest|mocha|playwright|cypress|gradle|gradlew|mvn|deploy|terraform|kubectl|helm|rsync|clone|fetch|pull|push|sleep|wait|Start-Sleep|ffmpeg|train)\b/i;
export function looksLong(command) {
  return typeof command === 'string' && LONG_CMD.test(command);
}
const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);

export function approvalAfterMs(tool, mode, long = false) {
  if (WAIT_TOOLS.has(tool) || NO_PROMPT_TOOLS.has(tool)) return null;
  if (mode === 'bypassPermissions' || mode === 'dontAsk') return null;
  if (mode === 'acceptEdits' && EDIT_TOOLS.has(tool)) return null;
  const quick = QUICK_TOOLS.has(tool);
  // Auto mode rarely asks. An unknown mode (the prompt that set it was before the
  // part of the transcript we read) is treated the same, to avoid false alarms.
  if (mode === 'auto' || !mode) return quick ? 60_000 : null;
  if (quick) return 30_000;
  return long ? 5 * 60_000 : 90_000; // builds and test runs often take minutes
}

function newTrack() {
  return {
    offset: 0,
    partial: Buffer.alloc(0),
    cwd: null,
    title: null,
    lastTs: 0,
    lastPromptTs: 0, // when you last typed into this session
    away: false, // that prompt said you're stepping away (lib/away.js)
    lastKind: null, // 'tool' | 'text' | 'thinking' | 'result' | 'user'
    stopReason: null,
    mode: null, // permission mode, from your prompts (default, auto, acceptEdits, plan…)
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
    if (typeof rec.permissionMode === 'string') t.mode = rec.permissionMode;
    if (Array.isArray(content)) {
      let sawResult = false;
      for (const b of content) {
        if (b && b.type === 'tool_result') {
          t.pending.delete(b.tool_use_id);
          t.longCalls?.delete(b.tool_use_id);
          sawResult = true;
        }
      }
      t.lastKind = sawResult ? 'result' : 'user';
      // A new prompt (no tool result) means any unanswered tool call was
      // interrupted or rejected, so it no longer counts as running.
      if (!sawResult) { t.pending.clear(); t.longCalls?.clear(); }
      if (!sawResult && isHumanPrompt(rec) && ts > t.lastPromptTs) { t.lastPromptTs = ts; t.away = saysAway(promptText(content)); }
    } else {
      t.lastKind = 'user';
      t.pending.clear();
      t.longCalls?.clear();
      if (isHumanPrompt(rec) && ts > t.lastPromptTs) { t.lastPromptTs = ts; t.away = saysAway(promptText(content)); }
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
      if (SHELL_TOOLS.has(b.name) && looksLong(b.input && b.input.command)) (t.longCalls ||= new Set()).add(b.id);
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
// classify() also says why a 'waiting' track waits: waitKind 'question' (it asked
// you) or 'approval' (a guess: maybe a permission prompt; `tool` names the call).
export function stateOf(t, now, { idleMs = 2 * 60_000, quietMs = 30_000, stuckMs = 10 * 60_000, mode } = {}) {
  return classify(t, now, { idleMs, quietMs, stuckMs, mode }).state;
}

export function classify(t, now, { idleMs = 2 * 60_000, quietMs = 30_000, stuckMs = 10 * 60_000, mode } = {}) {
  const age = now - t.lastTs;
  for (const name of t.pending.values()) {
    if (WAIT_TOOLS.has(name)) return { state: 'waiting', waitKind: 'question' };
  }
  // The quickest-expected pending tool decides: if even it has gone quiet too long,
  // something is holding the session up. After stuckMs (10 min) we stop guessing:
  // a session closed or killed mid-tool leaves its call pending forever, and it
  // should go idle like before, not keep asking for an OK nobody can give.
  let after = null;
  let tool = null;
  for (const [id, name] of t.pending) {
    const ms = approvalAfterMs(name, t.mode || mode || null, !!t.longCalls?.has(id));
    if (ms !== null && (after === null || ms < after)) { after = ms; tool = name; }
  }
  if (after !== null && age >= after && age < stuckMs) return { state: 'waiting', waitKind: 'approval', tool };
  return { state: legacyState(t, age, { idleMs, quietMs, stuckMs }) };
}

function legacyState(t, age, { idleMs, quietMs, stuckMs }) {
  if (t.pending.size > 0 && age < stuckMs) return 'working';
  if (t.lastKind === 'text' && t.stopReason === 'end_turn') return 'idle';
  if (age < quietMs) return 'working';
  if (age < idleMs && t.lastKind !== 'text') return 'working';
  return 'idle';
}

function bubbleFor(c, t) {
  if (c.waitKind === 'approval') return 'Needs your OK?';
  return t.actions[t.actions.length - 1]?.text ?? null;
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
        let c = classify(t, now);
        const subagents = this._subagents(path.join(projDir, id, 'subagents'), now, seen, t.mode);
        // A helper's permission prompt shows up in its session, so the session waits too.
        const stuck = subagents.find((h) => h.waitKind === 'approval');
        if (c.state !== 'waiting' && stuck) c = { state: 'waiting', waitKind: 'approval', tool: `${stuck.type}: ${stuck.waitTool}` };
        const state = c.state;
        sessions.push({
          id,
          cwd: t.cwd,
          title: t.title,
          state,
          waitKind: c.waitKind || null,
          waitTool: c.tool || null,
          bubble: state === 'idle' ? null : bubbleFor(c, t),
          actions: t.actions.slice(-5).map((a) => a.text),
          lastTs: t.lastTs,
          lastPromptTs: t.lastPromptTs,
          away: t.away,
          subagents,
        });
      }
    }
    for (const key of this.tracks.keys()) if (!seen.has(key)) this.tracks.delete(key);
    sessions.sort((a, b) => a.id.localeCompare(b.id));
    return sessions;
  }

  _subagents(dir, now, seen, mode) {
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
      const c = classify(t, now, { mode }); // helpers inherit the session's permission mode
      const state = c.state;
      if (state === 'idle') continue;
      out.push({
        id: ent.name.replace(/^agent-/, '').replace(/\.jsonl$/, ''),
        type: meta.agentType || 'helper',
        description: meta.description || null,
        state,
        waitKind: c.waitKind || null,
        waitTool: c.tool || null,
        bubble: c.waitKind === 'approval' ? bubbleFor(c, t) : (t.actions[t.actions.length - 1]?.text ?? 'Getting started'),
        actions: t.actions.slice(-5).map((a) => a.text),
      });
    }
    out.sort((a, b) => a.id.localeCompare(b.id));
    return out;
  }
}
