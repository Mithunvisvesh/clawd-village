// "You": a small human villager in a red cap, drawn in pixels. Plus the bench
// they sit on at the Town Hall when you haven't typed anywhere for a while.
import { roundRect } from './buildings.js';

const C = {
  R: '#d23434', // cap
  r: '#8f1f1f', // cap brim
  H: '#4a2c18', // hair
  S: '#f2c9a0', // skin
  E: '#2b1a12', // eyes
  B: '#3d7fd9', // shirt
  b: '#2c5fa8', // shirt shade
  P: '#6b4a2b', // trousers
  F: '#3b2a1c', // shoes
};

// 9 wide. Legs (rows 13-15) are drawn separately so they can walk or sit.
// A red cap with its brim pointing the way you face, dark hair at the sides.
const BODY = [
  '..RRRRR..',
  '.RRRRRRR.',
  '.RRRRRRrr',
  '.HSSSSS..',
  '.HSESESS.',
  '.HSSSSS..',
  '...SSS...',
  '.BBBBBBB.',
  'SBBBBBBBS',
  'SBBbBbBBS',
  '.BBBBBBB.',
  '.PPPPPPP.',
  '.PPP.PPP.',
];

export const YOU_PX = 3.4;

export function villagerSize(px = YOU_PX) {
  return { w: 9 * px, h: 16 * px };
}

function cell(ctx, x, y, px, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, Math.ceil(px), Math.ceil(px));
}

// Draws the villager with feet at (x, y). pose: 'stand' | 'walk' | 'sit'.
export function drawVillager(ctx, x, y, { px = YOU_PX, pose = 'stand', t = 0, facing = 1, highlight = false, wave = false } = {}) {
  const { w, h } = villagerSize(px);
  const sit = pose === 'sit';
  const phase = t / 1000 * 10;
  const bob = pose === 'walk' ? -Math.abs(Math.sin(phase)) * px * 0.6 : 0;
  const top = Math.round(y - h + bob + (sit ? 2.5 * px : 0));
  const left = Math.round(x - w / 2);

  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath();
  ctx.ellipse(x, y, w * 0.55, px * 1.3, 0, 0, Math.PI * 2);
  ctx.fill();
  if (highlight) {
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(x, y, w * 0.75, px * 2.2, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // legs
  const legTop = top + 13 * px;
  if (sit) { // legs forward over the bench edge
    cell(ctx, left + 2 * px, legTop - px, px, C.P); cell(ctx, left + 3 * px, legTop - px, px, C.P);
    cell(ctx, left + 5 * px, legTop - px, px, C.P); cell(ctx, left + 6 * px, legTop - px, px, C.P);
    cell(ctx, left + 2 * px, legTop, px, C.F); cell(ctx, left + 6 * px, legTop, px, C.F);
  } else {
    const swing = pose === 'walk' ? Math.sin(phase) : 0;
    const l1 = swing > 0 ? px : 0, l2 = swing < 0 ? px : 0;
    ctx.fillStyle = C.P;
    ctx.fillRect(left + 2 * px, legTop, px * 2, px * 2 - l1);
    ctx.fillRect(left + 5 * px, legTop, px * 2, px * 2 - l2);
    ctx.fillStyle = C.F;
    ctx.fillRect(left + 2 * px - (facing < 0 ? px * 0.5 : 0), legTop + px * 2 - l1, px * 2.5, px);
    ctx.fillRect(left + 5 * px - (facing < 0 ? px * 0.5 : 0), legTop + px * 2 - l2, px * 2.5, px);
  }

  // body (mirrored when facing left)
  for (let r = 0; r < BODY.length; r++) {
    for (let c = 0; c < 9; c++) {
      const ch = BODY[r][facing < 0 ? 8 - c : c];
      if (ch === '.') continue;
      cell(ctx, left + c * px, top + r * px, px, C[ch]);
    }
  }
  // waving hand when you've just arrived
  if (wave) {
    const a = Math.sin(t / 120) * 0.5;
    ctx.save();
    ctx.translate(left + 9 * px, top + 8 * px);
    ctx.rotate(-1.2 + a);
    ctx.fillStyle = C.B;
    ctx.fillRect(0, -px * 0.5, px * 3, px);
    ctx.fillStyle = C.S;
    ctx.fillRect(px * 3, -px * 0.7, px * 1.4, px * 1.4);
    ctx.restore();
  }
  ctx.restore();
}

// The "You" name tag above the hat.
export function drawYouTag(ctx, x, y) {
  ctx.save();
  ctx.font = "900 11px 'Trebuchet MS', sans-serif";
  const text = 'You';
  const tw = ctx.measureText(text).width;
  const pw = tw + 14, ph = 17;
  roundRect(ctx, x - pw / 2, y - ph, pw, ph, 8);
  ctx.fillStyle = '#3fae4a';
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x - 4, y - 1); ctx.lineTo(x + 4, y - 1); ctx.lineTo(x, y + 4);
  ctx.closePath();
  ctx.fillStyle = '#3fae4a';
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y - ph / 2 + 1);
  ctx.restore();
}

// A wooden bench; (x, y) is the middle of its front edge.
export function drawBench(ctx, x, y) {
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.beginPath();
  ctx.ellipse(x, y + 2, 26, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#7a4a24';
  for (const dx of [-18, 16]) ctx.fillRect(x + dx, y - 10, 3, 10);
  ctx.fillStyle = '#b07a43';
  ctx.fillRect(x - 22, y - 13, 44, 5);
  ctx.fillStyle = '#9a6634';
  ctx.fillRect(x - 22, y - 26, 44, 4);
  ctx.fillRect(x - 22, y - 20, 44, 3);
  ctx.fillStyle = '#7a4a24';
  for (const dx of [-20, 18]) ctx.fillRect(x + dx, y - 27, 3, 15);
  ctx.restore();
}

// Dotted trail from you to a session that's waiting for you.
export function drawTrail(ctx, from, to, t) {
  ctx.save();
  ctx.setLineDash([6, 8]);
  ctx.lineDashOffset = -t / 40;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(226,59,59,0.75)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  const mx = (from.x + to.x) / 2, my = Math.min(from.y, to.y) - 40;
  ctx.quadraticCurveTo(mx, my, to.x, to.y);
  ctx.stroke();
  ctx.restore();
}
