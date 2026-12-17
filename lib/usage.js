// Plan limits for the top bar. Two sources, newest wins (see server.js):
// - the file statusline.mjs saves from Claude Code's status-line data;
// - lib/usage-api.js, which polls Anthropic's usage endpoint.
import fs from 'node:fs';
import path from 'node:path';

// Raw contents of the status-line file, or null.
export function readUsageFile(claudeDir) {
  try {
    return JSON.parse(fs.readFileSync(path.join(claudeDir, 'clawd-village', 'usage.json'), 'utf8'));
  } catch {
    return null;
  }
}

// Cleans up a usage object for the page. A window whose reset time has passed
// is shown as 0% (it has started over).
export function normalizeUsage(data, nowSec = Math.floor(Date.now() / 1000)) {
  if (!data || typeof data !== 'object') return null;
  const win = (w) => {
    if (!w || !Number.isFinite(w.used_percentage)) return null;
    const resetsAt = Number.isFinite(w.resets_at) ? w.resets_at : null;
    if (resetsAt !== null && resetsAt <= nowSec) return { used_percentage: 0, resets_at: null, restarted: true };
    return { used_percentage: Math.min(100, Math.max(0, w.used_percentage)), resets_at: resetsAt };
  };
  return {
    five_hour: win(data.five_hour),
    seven_day: win(data.seven_day),
    updated_at: Number.isFinite(data.updated_at) ? data.updated_at : null,
    source: data.source === 'api' ? 'api' : 'statusline',
  };
}

// Status-line file only (kept for callers and tests).
export function readUsage(claudeDir, nowSec) {
  return normalizeUsage(readUsageFile(claudeDir), nowSec);
}
