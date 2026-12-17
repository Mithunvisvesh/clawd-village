// Buildings, tents, trees and ground tiles, all drawn with shapes (no image files).
// Swap this file to change the look of the village.
import { TILE_W, TILE_H } from '../layout.js';

export function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, ((n >> 16) & 255) + amt));
  const g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amt));
  const b = Math.max(0, Math.min(255, (n & 255) + amt));
  return `rgb(${r},${g},${b})`;
}

function poly(ctx, pts, fill, stroke = 'rgba(60,40,20,0.55)', lw = 1.5) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.stroke();
  }
}

export function drawTile(ctx, x, y, color) {
  const w = TILE_W / 2, h = TILE_H / 2;
  poly(ctx, [[x, y - h], [x + w, y], [x, y + h], [x - w, y]], color, null);
}

export function drawTree(ctx, x, y, size, tone) {
  const s = size;
  ctx.fillStyle = 'rgba(0,0,0,0.15)';
  ctx.beginPath();
  ctx.ellipse(x, y + 2, 14 * s, 6 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#8a5a2b';
  ctx.fillRect(x - 3 * s, y - 14 * s, 6 * s, 14 * s);
  const greens = ['#3f9e3a', '#4fb446', '#2f8a34'];
  const g = greens[Math.floor(tone * greens.length) % greens.length];
  ctx.fillStyle = g;
  ctx.strokeStyle = 'rgba(20,60,20,0.5)';
  ctx.lineWidth = 1.5;
  for (const [dx, dy, r] of [[0, -30, 13], [-8, -22, 10], [8, -22, 10]]) {
    ctx.beginPath();
    ctx.arc(x + dx * s, y + dy * s, r * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.beginPath();
  ctx.arc(x - 4 * s, y - 34 * s, 4 * s, 0, Math.PI * 2);
  ctx.fill();
}

// A 2x2-tile house. (x, y) is the screen point of the footprint's centre.
export function drawHouse(ctx, x, y, { roof, wall, active, dim, t }) {
  const w = TILE_W * 0.82, h = TILE_H * 0.82, H = 30;
  ctx.save();
  if (dim) ctx.globalAlpha = 0.78;
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.beginPath();
  ctx.ellipse(x + 6, y + 4, w + 6, h + 4, 0, 0, Math.PI * 2);
  ctx.fill();
  const top = y - H;
  // walls
  poly(ctx, [[x - w, y], [x, y + h], [x, top + h], [x - w, top]], shade(wall, -28));
  poly(ctx, [[x, y + h], [x + w, y], [x + w, top], [x, top + h]], wall);
  // door
  ctx.fillStyle = '#7a4a24';
  ctx.beginPath();
  ctx.moveTo(x + w * 0.35, y + h * 0.65);
  ctx.lineTo(x + w * 0.55, y + h * 0.45);
  ctx.lineTo(x + w * 0.55, y + h * 0.45 - 16);
  ctx.lineTo(x + w * 0.35, y + h * 0.65 - 16);
  ctx.closePath();
  ctx.fill();
  // windows (glow when someone is working inside)
  const glow = active ? '#ffe36b' : '#9fc6e6';
  for (const f of [0.3, 0.7]) {
    const wx = x - w * f, wy = y + h * (1 - f) - 18;
    poly(ctx, [[wx - 6, wy - 3], [wx + 3, wy + 1.5], [wx + 3, wy + 11.5], [wx - 6, wy + 7]], glow, 'rgba(60,40,20,0.6)', 1);
  }
  const wx = x + w * 0.8, wy = y + h * 0.2 - 20;
  poly(ctx, [[wx - 5, wy + 2.5], [wx + 4, wy - 2], [wx + 4, wy + 8], [wx - 5, wy + 12.5]], glow, 'rgba(60,40,20,0.6)', 1);
  // roof (pyramid with overhang)
  const o = 6, peak = top - 30;
  const L = [x - w - o, top], R = [x + w + o, top], F = [x, top + h + o / 2], B = [x, top - h - o / 2];
  const P = [x, peak];
  poly(ctx, [B, L, P], shade(roof, -10));
  poly(ctx, [B, R, P], shade(roof, 15));
  poly(ctx, [L, F, P], shade(roof, -35));
  poly(ctx, [F, R, P], roof);
  // chimney and smoke
  const cx = x + w * 0.45, cy = top - 14;
  poly(ctx, [[cx - 5, cy], [cx + 5, cy - 3], [cx + 5, cy - 18], [cx - 5, cy - 15]], '#9b6b4a');
  if (active) {
    for (let i = 0; i < 3; i++) {
      const p = ((t / 1600) + i / 3) % 1;
      ctx.fillStyle = `rgba(255,255,255,${0.75 * (1 - p)})`;
      ctx.beginPath();
      ctx.arc(cx + Math.sin(p * 6 + i) * 4, cy - 20 - p * 28, 4 + p * 6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

// A small tent for sessions outside the Villages workspace.
// Night: the same windows as drawHouse, lit warm yellow with a soft halo, drawn
// over the night tint. Brighter where a session is working.
export function drawHouseLights(ctx, x, y, { active, alpha }) {
  if (alpha <= 0) return;
  const w = TILE_W * 0.82, h = TILE_H * 0.82;
  ctx.save();
  ctx.globalAlpha = alpha;
  const lit = active ? '#ffe680' : '#f5c65a';
  const halo = (hx, hy) => {
    const g = ctx.createRadialGradient(hx, hy, 1, hx, hy, active ? 22 : 14);
    g.addColorStop(0, active ? 'rgba(255,214,90,0.55)' : 'rgba(255,200,90,0.3)');
    g.addColorStop(1, 'rgba(255,200,90,0)');
    ctx.fillStyle = g;
    ctx.fillRect(hx - 24, hy - 24, 48, 48);
  };
  for (const f of [0.3, 0.7]) {
    const wx = x - w * f, wy = y + h * (1 - f) - 18;
    halo(wx - 1.5, wy + 4);
    poly(ctx, [[wx - 6, wy - 3], [wx + 3, wy + 1.5], [wx + 3, wy + 11.5], [wx - 6, wy + 7]], lit);
  }
  const wx = x + w * 0.8, wy = y + h * 0.2 - 20;
  halo(wx - 0.5, wy + 5);
  poly(ctx, [[wx - 5, wy + 2.5], [wx + 4, wy - 2], [wx + 4, wy + 8], [wx - 5, wy + 12.5]], lit);
  ctx.restore();
}

// Night: a little lantern glow at a tent's door.
export function drawTentLight(ctx, x, y, { active, alpha }) {
  if (alpha <= 0) return;
  const w = TILE_W * 0.6, h = TILE_H * 0.6;
  const lx = x + w * 0.62, ly = y + h * 0.1 - 8;
  ctx.save();
  ctx.globalAlpha = alpha;
  const g = ctx.createRadialGradient(lx, ly, 1, lx, ly, active ? 20 : 12);
  g.addColorStop(0, 'rgba(255,214,90,0.6)');
  g.addColorStop(1, 'rgba(255,200,90,0)');
  ctx.fillStyle = g;
  ctx.fillRect(lx - 22, ly - 22, 44, 44);
  ctx.fillStyle = '#ffe680';
  ctx.fillRect(lx - 2, ly - 3, 4, 5);
  ctx.restore();
}

export function drawTent(ctx, x, y, { roof, active, t }) {
  const w = TILE_W * 0.6, h = TILE_H * 0.6;
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  ctx.beginPath();
  ctx.ellipse(x + 4, y + 3, w + 4, h + 3, 0, 0, Math.PI * 2);
  ctx.fill();
  const peakL = [x - w * 0.5, y - h * 0.5 - 34], peakR = [x + w * 0.5, y + h * 0.5 - 34];
  poly(ctx, [[x - w, y], [x, y + h], peakR, peakL], shade(roof, -25));
  poly(ctx, [[x, y + h], [x + w, y], peakR], shade(roof, 10));
  ctx.fillStyle = '#4a2f18';
  ctx.beginPath();
  ctx.moveTo(x + w * 0.5, y + h * 0.5);
  ctx.lineTo(x + w * 0.75, y + h * 0.25);
  ctx.lineTo(peakR[0], peakR[1] + 14);
  ctx.closePath();
  ctx.fill();
  if (active) { // little campfire
    const fx = x + w + 10, fy = y + 10;
    ctx.fillStyle = '#7a4a24';
    ctx.fillRect(fx - 7, fy - 2, 14, 4);
    const f = 1 + Math.sin(t / 120) * 0.15;
    ctx.fillStyle = '#ff9a2e';
    ctx.beginPath();
    ctx.ellipse(fx, fy - 7 * f, 5, 8 * f, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffe36b';
    ctx.beginPath();
    ctx.ellipse(fx, fy - 5 * f, 2.5, 4.5 * f, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

// The town hall: big, with a flag. Counts go on its banner.
export function drawTownHall(ctx, x, y, { counts, t }) {
  const w = TILE_W * 1.35, h = TILE_H * 1.35, H = 56;
  ctx.fillStyle = 'rgba(0,0,0,0.2)';
  ctx.beginPath();
  ctx.ellipse(x + 8, y + 6, w + 10, h + 6, 0, 0, Math.PI * 2);
  ctx.fill();
  const top = y - H;
  const stone = '#d8cbb3';
  poly(ctx, [[x - w, y], [x, y + h], [x, top + h], [x - w, top]], shade(stone, -30));
  poly(ctx, [[x, y + h], [x + w, y], [x + w, top], [x, top + h]], stone);
  // stone lines
  ctx.strokeStyle = 'rgba(90,70,50,0.25)';
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    const yy = (H / 4) * i;
    ctx.beginPath();
    ctx.moveTo(x - w, y - yy); ctx.lineTo(x, y + h - yy); ctx.lineTo(x + w, y - yy);
    ctx.stroke();
  }
  // gate
  ctx.fillStyle = '#6b3f1d';
  ctx.beginPath();
  ctx.moveTo(x + w * 0.3, y + h * 0.7);
  ctx.lineTo(x + w * 0.6, y + h * 0.4);
  ctx.lineTo(x + w * 0.6, y + h * 0.4 - 26);
  ctx.quadraticCurveTo(x + w * 0.45, y + h * 0.55 - 40, x + w * 0.3, y + h * 0.7 - 26);
  ctx.closePath();
  ctx.fill();
  // roof
  const o = 10, peak = top - 52;
  const L = [x - w - o, top], R = [x + w + o, top], F = [x, top + h + o / 2], B = [x, top - h - o / 2];
  const P = [x, peak];
  const roof = '#d9534f';
  poly(ctx, [B, L, P], shade(roof, -10));
  poly(ctx, [B, R, P], shade(roof, 15));
  poly(ctx, [L, F, P], shade(roof, -35));
  poly(ctx, [F, R, P], roof);
  // flag pole and waving flag
  ctx.strokeStyle = '#5a4a3a';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x, peak);
  ctx.lineTo(x, peak - 34);
  ctx.stroke();
  ctx.fillStyle = '#d97757';
  ctx.beginPath();
  ctx.moveTo(x, peak - 34);
  for (let i = 0; i <= 8; i++) ctx.lineTo(x + i * 3.5, peak - 34 + Math.sin(t / 250 + i * 0.7) * 2.5);
  for (let i = 8; i >= 0; i--) ctx.lineTo(x + i * 3.5, peak - 20 + Math.sin(t / 250 + i * 0.7) * 2.5);
  ctx.closePath();
  ctx.fill();
  // banner with counts
  const text = `${counts.working} working · ${counts.waiting} waiting · ${counts.idle} idle`;
  drawLabel(ctx, x, y + h + 22, text, { bg: '#fff7df', border: '#b9792a', size: 13, bold: true });
  drawLabel(ctx, x, y + h + 2, 'Town Hall', { bg: '#d9534f', border: '#8e2b28', color: '#fff', size: 13, bold: true });
}

export function drawLabel(ctx, x, y, text, { bg = 'rgba(255,247,223,0.92)', border = '#b9792a', color = '#2b2118', size = 11, bold = false } = {}) {
  ctx.font = `${bold ? '800' : '700'} ${size}px 'Trebuchet MS', 'Segoe UI', sans-serif`;
  const tw = ctx.measureText(text).width;
  const pw = tw + 12, ph = size + 8;
  roundRect(ctx, x - pw / 2, y - ph / 2, pw, ph, ph / 2);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 1);
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// A banner on a pole by the Town Hall: a few short lines (limits, busiest project).
// Feet of the pole at (x, y); the banner hangs to the left of it, clear of the hall.
export function drawBoard(ctx, x, y, { lines, t }) {
  ctx.save();
  ctx.font = "800 11px 'Trebuchet MS', 'Segoe UI', sans-serif";
  const tw = Math.max(60, ...lines.map((l) => ctx.measureText(l.text).width));
  const bw = tw + 20, lh = 14, bh = 22 + lines.length * lh;
  const top = y - 58 - bh; // top of the banner
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.2)';
  ctx.beginPath();
  ctx.ellipse(x - bw * 0.4, y + 2, bw * 0.45, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  // pole and arm
  ctx.strokeStyle = '#5a4a3a';
  ctx.lineCap = 'round';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(x, y); ctx.lineTo(x, top - 12);
  ctx.moveTo(x, top - 6); ctx.lineTo(x - bw - 12, top - 6);
  ctx.stroke();
  ctx.fillStyle = '#d97757';
  ctx.beginPath();
  ctx.arc(x, top - 14, 4, 0, Math.PI * 2);
  ctx.fill();
  // cloth, gently swaying, with a swallowtail bottom
  const sway = Math.sin(t / 900) * 1.5;
  const R = x - 6, L = R - bw, B = top + bh;
  ctx.beginPath();
  ctx.moveTo(L, top - 4);
  ctx.lineTo(R, top - 4);
  ctx.lineTo(R + sway, B);
  ctx.lineTo((L + R) / 2 + sway, B - 8);
  ctx.lineTo(L + sway, B);
  ctx.closePath();
  ctx.fillStyle = '#fff7df';
  ctx.fill();
  ctx.strokeStyle = '#b9792a';
  ctx.lineWidth = 2;
  ctx.stroke();
  // text
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  lines.forEach((l, i) => {
    ctx.fillStyle = l.color || '#2b2118';
    ctx.font = `${l.bold ? '900' : '800'} 11px 'Trebuchet MS', 'Segoe UI', sans-serif`;
    ctx.fillText(l.text, L + 10 + sway * (i + 1) / (lines.length + 1), top + 8 + i * lh);
  });
  ctx.restore();
}
