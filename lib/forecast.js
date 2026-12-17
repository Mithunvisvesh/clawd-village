// Limit forecast: where the 5-hour and weekly bars will be when they reset, at the
// current pace. Pure functions; the server feeds it usage samples it has seen.
//
// 5-hour: the pace over the last hour of samples (at least 15 minutes of them),
// else the average since the window started. Weekly: the average since the week
// started, since use comes in bursts with sleep in between.
const HOUR = 3600_000;
export const LEN = { five_hour: 5 * HOUR, seven_day: 7 * 24 * HOUR };

// Keeps samples [{ t, five_hour, seven_day }] (each { used, reset }) for the last
// 6 hours, adding `usage` if it's new. Returns the new array.
export function addSample(samples, usage, now = Date.now()) {
  if (!usage) return samples;
  const pick = (w) => (w && Number.isFinite(w.used_percentage) ? { used: w.used_percentage, reset: w.resets_at ?? null } : null);
  const s = { t: (usage.updated_at ? usage.updated_at * 1000 : now), five_hour: pick(usage.five_hour), seven_day: pick(usage.seven_day) };
  // Drop readings dated in the future (clock skew), so they can't block new ones.
  const kept = samples.filter((x) => x.t <= now + 60_000);
  const last = kept[kept.length - 1];
  const out = last && last.t >= s.t ? kept : (s.t <= now + 60_000 ? [...kept, s] : kept);
  return out.filter((x) => now - x.t <= 6 * HOUR);
}

// { projected, fullAt, rate, method } or { hit: true } or null if there's no way
// to tell yet. projected is the % at reset (can pass 100); fullAt is when it would
// reach 100% (ms), if before the reset; rate is % per hour.
export function forecast(key, w, samples, now = Date.now()) {
  if (!w || !Number.isFinite(w.used_percentage) || !Number.isFinite(w.resets_at) || w.restarted) return null;
  const used = w.used_percentage;
  const resetMs = w.resets_at * 1000;
  if (resetMs <= now) return null;
  if (used >= 100) return { hit: true, projected: 100, fullAt: null, rate: null, method: null };
  const start = resetMs - LEN[key];
  let rate = null;
  let method = null;
  if (key === 'five_hour') {
    const recent = samples
      // Same window: the two sources can report its reset a few seconds apart.
      .filter((s) => s[key] && Math.abs((s[key].reset ?? -1e12) - w.resets_at) <= 60 && now - s.t <= HOUR && s.t <= now)
      .sort((a, b) => a.t - b.t);
    if (recent.length >= 2 && recent[recent.length - 1].t - recent[0].t >= 15 * 60_000) {
      const a = recent[0];
      const b = recent[recent.length - 1];
      // Measure up to now, so a quiet spell since the last change lowers the pace.
      rate = Math.max(0, (used - a[key].used) / ((now - a.t) / HOUR));
      method = 'recent';
      if (b[key].used < a[key].used) rate = null; // numbers went backwards: don't guess
    }
  }
  const elapsed = now - start;
  if (rate === null && elapsed >= (key === 'five_hour' ? 5 * 60_000 : HOUR)) {
    rate = used / (elapsed / HOUR);
    method = 'average';
  }
  if (rate === null) return null;
  const left = (resetMs - now) / HOUR;
  const projected = Math.min(999, used + rate * left);
  // To the minute, so the snapshot (and the page) only changes when the answer does.
  const fullAt = rate > 0 && projected >= 100 ? Math.round((now + ((100 - used) / rate) * HOUR) / 60_000) * 60_000 : null;
  return { projected: Math.round(projected), fullAt, rate: Math.round(rate * 10) / 10, method };
}
