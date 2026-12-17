// Fun extras: confetti when a session finishes a long turn, and the "limit hit"
// scene (skeleton Clawds, a little ghost, a tombstone by the Town Hall).

const CONFETTI = ['#ff5a5a', '#ffd23f', '#3fae4a', '#4aa3ff', '#b46bff', '#ff8ad6'];
const SPARKLE = ['#fff6b0', '#ffe36b', '#ffffff', '#ffd23f'];
export const BURST_MS = 2200;

// A burst of paper bits that pop up and fall, fading out over BURST_MS.
// kind 'sparkle' is the gold "back to life" version.
export function drawConfetti(ctx, x, y, age, seed = 0, kind = 'confetti') {
  if (age < 0 || age > BURST_MS) return;
  const pal = kind === 'sparkle' ? SPARKLE : CONFETTI;
  const s = age / 1000;
  ctx.save();
  ctx.globalAlpha = Math.max(0, 1 - age / BURST_MS);
  for (let i = 0; i < 40; i++) {
    const r1 = frac(Math.sin(seed * 13.1 + i * 7.7) * 4375.85);
    const r2 = frac(Math.sin(seed * 3.7 + i * 1.9) * 2531.13);
    const ang = -Math.PI / 2 + (r1 - 0.5) * 2.2;
    const speed = 70 + r2 * 90;
    const px = x + Math.cos(ang) * speed * s;
    const py = y + Math.sin(ang) * speed * s + 140 * s * s; // gravity
    ctx.fillStyle = pal[i % pal.length];
    if (kind === 'sparkle') {
      const k = 2 + 2 * Math.abs(Math.sin(age / 90 + i));
      ctx.fillRect(px - k / 2, py - 0.5, k, 1.5);
      ctx.fillRect(px - 0.75, py - k / 2, 1.5, k);
    } else {
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(age / 160 + i);
      ctx.fillRect(-3.5, -2, 7, 4);
      ctx.restore();
    }
  }
  ctx.restore();
}

const frac = (v) => v - Math.floor(v);

// The Clawd, flipped on its back with its legs in the air, all bones.
const BONE = '#efe9dc';
const BONE_DARK = '#a89f8a';
const SOCKET = '#3a3030';
const SKELETON = [ // drawn upside down: row 0 is the bottom of the body
  '..BBBBBBBB..',
  '..BrBrBrBB..',
  'BBBrBrBrBBBB',
  'BBBBBBBBBBBB',
  '..BSBBBBSB..',
  '..BSBBBBSB..',
  '..BBBBBBBB..',
  '..BBBBBBBB..',
];
const LEGS = [2, 4, 7, 9];

export function drawSkeleton(ctx, x, y, { px, t, seed = 0, alpha = 1 }) {
  const w = 12 * px;
  const left = Math.round(x - w / 2);
  const twitch = Math.sin(t / 700 + seed) > 0.96 ? -px * 0.6 : 0; // a leg kicks now and then
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = 'rgba(0,0,0,0.2)';
  ctx.beginPath();
  ctx.ellipse(x, y, w * 0.5, px * 1.4, 0, 0, Math.PI * 2);
  ctx.fill();
  const bodyTop = Math.round(y - 8 * px);
  // legs sticking up, with knobbly ends
  LEGS.forEach((c, i) => {
    const lx = left + c * px;
    const up = 3 * px + (i === 1 ? twitch : 0);
    ctx.fillStyle = BONE_DARK;
    ctx.fillRect(lx, bodyTop - up, px, up + 1);
    ctx.fillStyle = BONE;
    ctx.fillRect(lx - px * 0.3, bodyTop - up - px * 0.6, px * 1.6, px * 0.8);
  });
  for (let r = 0; r < SKELETON.length; r++) {
    for (let c = 0; c < 12; c++) {
      const ch = SKELETON[r][c];
      if (ch === '.') continue;
      ctx.fillStyle = ch === 'S' ? SOCKET : ch === 'r' ? BONE_DARK : BONE;
      ctx.fillRect(left + c * px, bodyTop + r * px, Math.ceil(px), Math.ceil(px));
    }
  }
  // X eyes over the sockets
  ctx.strokeStyle = '#7a2b2b';
  ctx.lineWidth = Math.max(1, px * 0.45);
  for (const c of [3, 8]) {
    const ex = left + c * px + px / 2, ey = bodyTop + 5 * px;
    ctx.beginPath();
    ctx.moveTo(ex - px * 0.8, ey - px * 0.8); ctx.lineTo(ex + px * 0.8, ey + px * 0.8);
    ctx.moveTo(ex + px * 0.8, ey - px * 0.8); ctx.lineTo(ex - px * 0.8, ey + px * 0.8);
    ctx.stroke();
  }
  ctx.restore();
}

// A little ghost that drifts up from a skeleton, fades, and starts again.
export function drawGhost(ctx, x, y, t, seed = 0) {
  const p = ((t / 4200) + (seed % 1)) % 1;
  const gx = x + Math.sin(p * Math.PI * 4) * 6;
  const gy = y - 10 - p * 46;
  ctx.save();
  ctx.globalAlpha = 0.75 * Math.sin(p * Math.PI);
  ctx.fillStyle = '#f4f7ff';
  ctx.beginPath();
  ctx.arc(gx, gy, 9, Math.PI, 0);
  ctx.lineTo(gx + 9, gy + 10);
  for (let i = 0; i < 4; i++) ctx.lineTo(gx + 9 - (i + 0.5) * 4.5, gy + (i % 2 ? 10 : 6));
  ctx.lineTo(gx - 9, gy + 10);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#2b2b3a';
  ctx.fillRect(gx - 4, gy - 2, 2, 3);
  ctx.fillRect(gx + 2, gy - 2, 2, 3);
  ctx.restore();
}

// Tombstone by the Town Hall: "RIP", what ran out, and when it comes back.
export function drawTombstone(ctx, x, y, { lines, t }) {
  const w = 74, h = 70;
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath();
  ctx.ellipse(x + 4, y + 2, w * 0.6, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  // dirt mound
  ctx.fillStyle = '#8a5a2b';
  ctx.beginPath();
  ctx.ellipse(x, y, w * 0.55, 7, 0, Math.PI, 0);
  ctx.fill();
  // stone
  ctx.fillStyle = '#9aa1ab';
  archPath(ctx, x, y, w, h);
  ctx.fill();
  ctx.fillStyle = '#b8bec7';
  archPath(ctx, x, y - 4, w - 8, h - 8);
  ctx.fill();
  ctx.fillStyle = '#3d4450';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = "900 15px 'Trebuchet MS', sans-serif";
  ctx.fillText('RIP', x, y - h + 24);
  ctx.font = "700 9px 'Trebuchet MS', sans-serif";
  lines.forEach((l, i) => ctx.fillText(l, x, y - h + 41 + i * 11));
  // candle
  const cx = x + w / 2 + 8, cy = y - 2;
  ctx.fillStyle = '#fff3d6';
  ctx.fillRect(cx - 2, cy - 10, 4, 10);
  const f = 1 + Math.sin(t / 120) * 0.15;
  ctx.fillStyle = '#ffb02e';
  ctx.beginPath();
  ctx.ellipse(cx, cy - 13, 2.2 * f, 3.6 * f, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// A stone with a rounded top: w wide, h tall, standing on (x, y).
function archPath(ctx, x, y, w, h) {
  const r = w / 2;
  ctx.beginPath();
  ctx.moveTo(x - r, y);
  ctx.lineTo(x - r, y - h + r);
  ctx.arc(x, y - h + r, r, Math.PI, 0);
  ctx.lineTo(x + r, y);
  ctx.closePath();
}
