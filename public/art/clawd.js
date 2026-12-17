// Our own pixel drawing of a Clawd-style mascot, dressed for its job.
// Fan art: Clawd is Anthropic's character. Swap this file to use a different mascot.
import { roundRect } from './buildings.js';
import { hash } from '../layout.js';

const BODY = '#d97757';
const BODY_DARK = '#b85f42';
const EYE = '#2b1a12';

// 12 x 8 body. X = body, E = eye. Legs are drawn separately so they can walk.
const SPRITE = [
  '..XXXXXXXX..',
  '..XXXXXXXX..',
  '..XEXXXXEX..',
  '..XEXXXXEX..',
  'XXXXXXXXXXXX',
  'XXXXXXXXXXXX',
  '..XXXXXXXX..',
  '..XXXXXXXX..',
];
const LEG_COLS = [2, 4, 7, 9];

// Outfits cover body rows 4-7 (the face stays bare). In `rows`, a letter from
// `pal` is cloth; anything else shows the Clawd's own orange.
// The main session Clawd wears nothing; helpers dress by type.
const OUTFITS = {
  main: {
    name: 'no outfit', hat: null, prop: null,
    pal: {},
    rows: ['............', '............', '............', '............'],
  },
  reviewer: {
    name: 'detective', hat: 'fedora', prop: 'magnifier',
    pal: { C: '#c9a46a', c: '#a07c45', L: '#6b4f2e', W: '#ffffff' },
    rows: ['CCCCLWWLCCCC', 'CCCCCLLCCCCC', '..LLLLLLLL..', '..CCCcCCCC..'],
  },
  explore: {
    name: 'explorer', hat: 'pith', prop: 'lantern',
    pal: { K: '#c8b27a', k: '#9c8550', O: '#6b7a3a' },
    rows: ['KKKKKKKKKKKK', 'KKkkKKKKkkKK', '..OOOOOOOO..', '..OOOOOOOO..'],
  },
  'general-purpose': {
    name: 'builder', hat: 'hardhat', prop: null,
    pal: { V: '#c8ec2c', S: '#d9e2e6', B: '#4a5a70' },
    rows: ['VVVV....VVVV', 'VVVV....VVVV', '..SSSSSSSS..', '..BBBBBBBB..'],
  },
  plan: {
    name: 'architect', hat: null, prop: 'scroll', glasses: true,
    pal: { N: '#2b3a5c', W: '#ffffff', R: '#d23434' },
    rows: ['NNNNWRRWNNNN', 'NNNNNRRNNNNN', '..NNNNNNNN..', '..NNNNNNNN..'],
  },
  'web-fetch': {
    name: 'courier', hat: 'postcap', prop: 'satchel',
    pal: { U: '#7fb2e5', M: '#6b4f2e', G: '#4a4f5a' },
    rows: ['UUUUUUUUMUUU', 'UUUUUUUMUUUU', '..GGGGMGGG..', '..GGGGGGGG..'],
  },
  'claude-code-guide': {
    name: 'tour guide', hat: 'bucket', prop: 'flag',
    pal: { G: '#3fae4a', W: '#ffffff', k: '#c8b27a' },
    rows: ['GGGG.WW.GGGG', 'GGGGGWWGGGGG', '..GGGGGGGG..', '..kkkkkkkk..'],
  },
};
OUTFITS.claude = OUTFITS['general-purpose'];

// Any other helper type: a plain uniform in a colour of its own, and a cap.
function uniformFor(key) {
  const hue = hash(key) % 360;
  return {
    name: 'uniform', hat: 'cap', prop: null, hue,
    pal: { T: `hsl(${hue},50%,46%)`, b: '#3b2a1c' },
    rows: ['TTTTTTTTTTTT', 'TTTTTTTTTTTT', '..bbbbbbbb..', '..TTTTTTTT..'],
  };
}

// type: null for a main session, otherwise the helper's agent type.
function outfitFor(type) {
  if (type === null || type === undefined) return OUTFITS.main;
  const key = String(type).toLowerCase();
  // hasOwn: a type named "constructor" or "__proto__" must not hit Object.prototype.
  return Object.hasOwn(OUTFITS, key) ? OUTFITS[key] : uniformFor(key);
}

export function outfitName(type) {
  return outfitFor(type).name;
}

// Size in pixels of one sprite pixel.
export const MAIN_PX = 4;
export const SUB_PX = 2.6;

export function clawdSize(px) {
  return { w: 12 * px, h: 10 * px };
}

// Draws a Clawd with its feet at (x, y).
// opts: px, walking, t, state, outfit (null = main session, else agent type),
// tool (current bubble text), alpha, highlight, seed
export function drawClawd(ctx, x, y, opts) {
  const { px, t, walking, state, tool, alpha = 1, highlight = false, seed = 0 } = opts;
  const outfit = outfitFor(opts.outfit);
  ctx.save();
  ctx.globalAlpha = alpha;
  const phase = (t / 1000) * (walking ? 10 : 4) + seed;
  const bob = state === 'idle' && !walking ? Math.sin(phase * 0.5) * px * 0.3 : Math.abs(Math.sin(phase)) * -px * 0.8;
  const { w, h } = clawdSize(px);
  const left = Math.round(x - w / 2);
  const legH = 2 * px;
  const bodyTop = Math.round(y - h + bob);

  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.2)';
  ctx.beginPath();
  ctx.ellipse(x, y, w * 0.45, px * 1.4, 0, 0, Math.PI * 2);
  ctx.fill();

  if (highlight) {
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(x, y, w * 0.6, px * 2.2, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (outfit.prop === 'satchel') drawProp(ctx, 'satchel', left, bodyTop, px, t, seed); // behind the body

  // legs (alternate when walking)
  ctx.fillStyle = BODY_DARK;
  LEG_COLS.forEach((c, i) => {
    const lift = walking && (i % 2 === (Math.sin(phase) > 0 ? 0 : 1)) ? px * 0.8 : 0;
    ctx.fillRect(left + c * px, bodyTop + 8 * px, px, legH - lift + 1);
  });

  // body, with the outfit over rows 4-7
  for (let r = 0; r < SPRITE.length; r++) {
    for (let c = 0; c < 12; c++) {
      const ch = SPRITE[r][c];
      if (ch === '.') continue;
      const cloth = r >= 4 ? outfit.pal[outfit.rows[r - 4][c]] : null;
      ctx.fillStyle = ch === 'E' ? EYE : cloth || (r === 7 || (r >= 4 && (c === 0 || c === 11)) ? BODY_DARK : BODY);
      ctx.fillRect(left + c * px, bodyTop + r * px, Math.ceil(px), Math.ceil(px));
    }
  }
  // blink
  if (Math.sin((t / 1000) * 0.9 + seed * 3) > 0.985) {
    ctx.fillStyle = BODY;
    ctx.fillRect(left + 3 * px, bodyTop + 2 * px, px, px * 2);
    ctx.fillRect(left + 8 * px, bodyTop + 2 * px, px, px * 2);
  }
  if (outfit.glasses) drawGlasses(ctx, left, bodyTop, px);
  if (outfit.hat) drawHat(ctx, outfit, left, bodyTop, px);
  if (outfit.prop && outfit.prop !== 'satchel') drawProp(ctx, outfit.prop, left, bodyTop, px, t, seed);
  if (tool && /^(Editing|Writing) /.test(tool) && state !== 'idle') drawHammer(ctx, left + 12 * px, bodyTop + 4 * px, px, t + seed * 400);
  ctx.restore();
}

function drawGlasses(ctx, left, top, px) {
  ctx.strokeStyle = '#1d1d1d';
  ctx.lineWidth = Math.max(1, px * 0.35);
  ctx.strokeRect(left + 2.6 * px, top + 1.7 * px, 1.8 * px, 2.5 * px);
  ctx.strokeRect(left + 7.6 * px, top + 1.7 * px, 1.8 * px, 2.5 * px);
  ctx.beginPath();
  ctx.moveTo(left + 4.4 * px, top + 2.6 * px);
  ctx.lineTo(left + 7.6 * px, top + 2.6 * px);
  ctx.stroke();
}

function drawHat(ctx, outfit, left, top, px) {
  const cx = left + 6 * px;
  switch (outfit.hat) {
    case 'fedora':
      ctx.fillStyle = '#5a3d26';
      ctx.fillRect(left + 0.5 * px, top - 0.4 * px, 11 * px, px);
      ctx.fillRect(left + 3 * px, top - 3 * px, 6 * px, 2.8 * px);
      ctx.fillStyle = '#1d1d1d';
      ctx.fillRect(left + 3 * px, top - 1.3 * px, 6 * px, 0.8 * px);
      break;
    case 'pith':
      ctx.fillStyle = '#e8dcb5';
      ctx.beginPath();
      ctx.ellipse(cx, top + 0.2 * px, 4 * px, 3.2 * px, 0, Math.PI, 0);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(cx, top + 0.3 * px, 5.6 * px, 1 * px, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#8a7a50';
      ctx.fillRect(cx - 4 * px, top - 0.9 * px, 8 * px, 0.7 * px);
      break;
    case 'hardhat':
      ctx.fillStyle = '#ffc928';
      ctx.beginPath();
      ctx.ellipse(cx, top + 0.2 * px, 4.2 * px, 2.4 * px, 0, Math.PI, 0);
      ctx.fill();
      ctx.fillRect(left + 1 * px, top, 10 * px, px * 0.8);
      ctx.strokeStyle = '#b8860b';
      ctx.lineWidth = 1;
      ctx.strokeRect(left + 1 * px, top, 10 * px, px * 0.8);
      break;
    case 'postcap':
      ctx.fillStyle = '#2b3a5c';
      ctx.fillRect(left + 2.5 * px, top - 2.2 * px, 7 * px, 2.4 * px);
      ctx.fillStyle = '#1d1d1d';
      ctx.fillRect(left + 5 * px, top - 0.1 * px, 6.5 * px, 0.8 * px);
      ctx.fillStyle = '#f2c94c';
      ctx.fillRect(cx - 0.6 * px, top - 1.7 * px, 1.2 * px, 1.2 * px);
      break;
    case 'bucket':
      ctx.fillStyle = '#2f8a3a';
      ctx.fillRect(left + 3 * px, top - 2.2 * px, 6 * px, 2.2 * px);
      ctx.fillRect(left + 1.5 * px, top - 0.3 * px, 9 * px, 0.9 * px);
      break;
    case 'cap':
      ctx.fillStyle = `hsl(${outfit.hue},60%,38%)`;
      ctx.beginPath();
      ctx.ellipse(cx, top + 0.3 * px, 4 * px, 2 * px, 0, Math.PI, 0);
      ctx.fill();
      ctx.fillRect(cx, top - px * 0.1, 5.5 * px, px * 0.7);
      break;
  }
}

function drawProp(ctx, prop, left, top, px, t, seed) {
  if (prop === 'magnifier') {
    const cx = left + 13.5 * px, cy = top + 3 * px;
    ctx.strokeStyle = '#5a4030';
    ctx.lineWidth = px * 0.8;
    ctx.beginPath();
    ctx.moveTo(cx - px * 1.2, cy + px * 1.5);
    ctx.lineTo(left + 11.5 * px, top + 5.5 * px);
    ctx.stroke();
    ctx.fillStyle = 'rgba(190,230,255,0.7)';
    ctx.strokeStyle = '#3b3b3b';
    ctx.lineWidth = px * 0.6;
    ctx.beginPath();
    ctx.arc(cx, cy, px * 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (prop === 'lantern') {
    const lx = left - 2 * px, ly = top + 3 * px;
    const glow = 0.35 + Math.sin(t / 200 + seed) * 0.1;
    ctx.fillStyle = `rgba(255,220,90,${glow})`;
    ctx.beginPath();
    ctx.arc(lx + px, ly + 1.5 * px, px * 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#5a4030';
    ctx.fillRect(lx, ly - px, 2 * px, px * 0.6);
    ctx.fillStyle = '#ffd84a';
    ctx.fillRect(lx, ly, 2 * px, 3 * px);
    ctx.strokeStyle = '#5a4030';
    ctx.lineWidth = 1;
    ctx.strokeRect(lx, ly, 2 * px, 3 * px);
  } else if (prop === 'scroll') { // a rolled blueprint
    ctx.fillStyle = '#cfe3ff';
    ctx.fillRect(left + 11.5 * px, top + 2 * px, 3 * px, 4 * px);
    ctx.fillStyle = '#4f7fc0';
    ctx.fillRect(left + 11.2 * px, top + 1.6 * px, 3.6 * px, px * 0.8);
    ctx.fillRect(left + 11.2 * px, top + 5.6 * px, 3.6 * px, px * 0.8);
  } else if (prop === 'satchel') {
    ctx.fillStyle = '#7a4a24';
    ctx.fillRect(left - 1.5 * px, top + 5 * px, 3.5 * px, 3 * px);
    ctx.fillStyle = '#5a3418';
    ctx.fillRect(left - 1.5 * px, top + 5 * px, 3.5 * px, 1 * px);
  } else if (prop === 'flag') {
    ctx.strokeStyle = '#5a4030';
    ctx.lineWidth = px * 0.5;
    ctx.beginPath();
    ctx.moveTo(left + 12.5 * px, top + 6 * px);
    ctx.lineTo(left + 12.5 * px, top - 2.5 * px);
    ctx.stroke();
    const wave = Math.sin(t / 180 + seed) * px * 0.4;
    ctx.fillStyle = '#f2c94c';
    ctx.beginPath();
    ctx.moveTo(left + 12.5 * px, top - 2.5 * px);
    ctx.lineTo(left + 16 * px, top - 1.6 * px + wave);
    ctx.lineTo(left + 12.5 * px, top - 0.6 * px);
    ctx.closePath();
    ctx.fill();
  }
}

function drawHammer(ctx, x, y, px, t) {
  const a = -0.9 + Math.abs(Math.sin(t / 160)) * 1.3;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(a);
  ctx.fillStyle = '#8a5a2b';
  ctx.fillRect(-px * 0.4, -px * 4, px * 0.8, px * 4);
  ctx.fillStyle = '#7d7d7d';
  ctx.fillRect(-px * 1.6, -px * 5, px * 3.2, px * 1.5);
  ctx.restore();
}

// Thought bubble above a Clawd's head. (x, y) is the top of the head.
export function drawThought(ctx, x, y, text, { alpha = 1, small = false } = {}) {
  if (!text) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  const size = small ? 10 : 11.5;
  ctx.font = `700 ${size}px 'Trebuchet MS', 'Segoe UI', sans-serif`;
  const tw = ctx.measureText(text).width;
  const pw = tw + 16, ph = size + 12;
  const bx = x - pw / 2 + 10, by = y - ph - 14;
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = '#5a4030';
  ctx.lineWidth = 1.8;
  // trailing dots
  for (const [dx, dy, r] of [[2, -4, 2.2], [5, -10, 3.2]]) {
    ctx.beginPath();
    ctx.arc(x + dx, y + dy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  roundRect(ctx, bx, by, pw, ph, ph / 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#2b2118';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, bx + pw / 2, by + ph / 2 + 1);
  ctx.restore();
}

// "zzz" for idle, a bouncing "!" for waiting (it asked you something), or an orange
// "?" for maybe waiting on a permission prompt (a guess, so it bounces more gently).
export function drawMood(ctx, x, y, state, t, seed = 0, waitKind = null) {
  if (state === 'idle') {
    ctx.save();
    ctx.font = "800 12px 'Trebuchet MS', sans-serif";
    ctx.fillStyle = '#5a6b8a';
    for (let i = 0; i < 3; i++) {
      const p = ((t / 2400) + i / 3 + seed) % 1;
      ctx.globalAlpha = Math.sin(p * Math.PI);
      ctx.fillText('z', x + 6 + p * 14, y - 4 - p * 22);
    }
    ctx.restore();
  } else if (state === 'waiting') {
    const guess = waitKind === 'approval';
    const b = Math.abs(Math.sin(t / (guess ? 420 : 220))) * 6;
    ctx.save();
    ctx.fillStyle = guess ? '#f08a1c' : '#e23b3b';
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(x, y - 16 - b, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = "900 14px 'Trebuchet MS', sans-serif";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(guess ? '?' : '!', x, y - 15 - b);
    ctx.restore();
  }
}
