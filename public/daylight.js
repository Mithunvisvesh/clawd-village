// Day and night from your local clock. Pure, for tests.
//   night: 0 by day, 1 at night (ramps 18:00-20:30 and 05:00-07:00)
//   warm:  sunset/sunrise glow, peaking around 18:30 and 06:00

const ramp = (h, a, b) => Math.min(1, Math.max(0, (h - a) / (b - a)));

export function lightAt(hour) {
  const h = ((hour % 24) + 24) % 24;
  let night;
  if (h >= 7 && h <= 18) night = 0;
  else if (h > 18) night = ramp(h, 18, 20.5);
  else if (h < 5) night = 1;
  else night = 1 - ramp(h, 5, 7);
  const warm = Math.max(0, 1 - Math.abs(h - 18.5) / 1.5) + 0.7 * Math.max(0, 1 - Math.abs(h - 6) / 1.2);
  return { night: round(night), warm: round(Math.min(1, warm)) };
}

const round = (x) => Math.round(x * 1000) / 1000;

// Layers painted over the village (not the Clawds, labels or bubbles).
const NIGHT = [12, 20, 52];
const WARM = [255, 140, 60];
export function worldTints({ night, warm }) {
  const out = [];
  if (warm > 0) out.push({ rgb: WARM, alpha: 0.16 * warm * (1 - night * 0.5) });
  if (night > 0) out.push({ rgb: NIGHT, alpha: 0.5 * night });
  return out;
}

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const css = (c) => `rgb(${c.map((v) => Math.round(Math.min(255, Math.max(0, v)))).join(',')})`;

// Sky colours (top, bottom). The tints above are painted over the whole canvas,
// sky included, so the sky is drawn lighter to come out right underneath them.
export function skyColors(light) {
  const day = [[143, 211, 255], [201, 236, 255]];
  const dusk = [[255, 150, 90], [255, 205, 140]];
  const nightSky = [[16, 26, 64], [44, 58, 110]];
  // The sky darkens a little later than the ground, so dusk stays orange.
  const n = light.night * light.night;
  let top = mix(mix(day[0], dusk[0], light.warm * 0.9), nightSky[0], n);
  let bottom = mix(mix(day[1], dusk[1], light.warm * 0.9), nightSky[1], n);
  for (const { rgb, alpha } of worldTints(light).reverse()) {
    // Undo "over" blending: shown = drawn * (1 - a) + rgb * a.
    top = top.map((v, i) => (v - rgb[i] * alpha) / (1 - alpha));
    bottom = bottom.map((v, i) => (v - rgb[i] * alpha) / (1 - alpha));
  }
  return [css(top), css(bottom)];
}

// Hour to show: ?hour=22 for checking, else the clock.
export function currentHour(search = '', now = new Date()) {
  const forced = Number(new URLSearchParams(search).get('hour'));
  if (new URLSearchParams(search).has('hour') && Number.isFinite(forced)) return forced;
  return now.getHours() + now.getMinutes() / 60;
}
