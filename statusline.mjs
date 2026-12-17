#!/usr/bin/env node
// Claude Code status line for clawd-village.
// Claude Code pipes session JSON to this script. If it includes `rate_limits`
// (Pro/Max, after the first reply), we save the 5-hour and weekly percentages to
// ~/.claude/clawd-village/usage.json for the village's top bar, then print a short
// status line. Never throws: a broken status line must not bother the user.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function pickLimits(input) {
  const rl = input && typeof input === 'object' ? input.rate_limits : null;
  if (!rl || typeof rl !== 'object') return null;
  const win = (w) => (w && Number.isFinite(w.used_percentage)
    ? { used_percentage: Math.max(0, w.used_percentage), resets_at: Number.isFinite(w.resets_at) ? w.resets_at : null }
    : null);
  const out = { five_hour: win(rl.five_hour), seven_day: win(rl.seven_day) };
  return out.five_hour || out.seven_day ? out : null;
}

export function statusText(input, limits) {
  const parts = [];
  const model = input?.model?.display_name;
  if (model) parts.push(model);
  if (limits?.five_hour) parts.push(`5h ${Math.round(limits.five_hour.used_percentage)}%`);
  if (limits?.seven_day) parts.push(`week ${Math.round(limits.seven_day.used_percentage)}%`);
  return parts.join(' · ');
}

export function saveLimits(limits, dir) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'usage.json');
  // Keep a window we didn't get this time (it may simply be absent from this payload).
  let prev = {};
  try { prev = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first run */ }
  const data = {
    five_hour: limits.five_hour || prev.five_hour || null,
    seven_day: limits.seven_day || prev.seven_day || null,
    updated_at: Math.floor(Date.now() / 1000),
  };
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, file);
}

async function main() {
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  let input = {};
  try { input = JSON.parse(raw); } catch { /* not JSON */ }
  const limits = pickLimits(input);
  if (limits) {
    try {
      const base = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
      saveLimits(limits, path.join(base, 'clawd-village'));
    } catch { /* ignore */ }
  }
  process.stdout.write(statusText(input, limits) + '\n');
}

if (process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
  main().catch(() => process.stdout.write('\n'));
}
