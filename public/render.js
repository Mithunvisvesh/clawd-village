// Camera and scene drawing: ground, then depth-sorted objects, then bubbles on top.
import { toScreen, TOWN_HALL, DISTRICTS } from './layout.js';
import { drawTile, drawTree, drawHouse, drawTent, drawTownHall, drawLabel, shade, drawHouseLights, drawTentLight, drawBoard } from './art/buildings.js';
import { worldTints } from './daylight.js';
import { drawConfetti, drawSkeleton, drawGhost, drawTombstone } from './art/fun.js';
import { drawClawd, drawThought, drawMood, clawdSize, MAIN_PX, SUB_PX } from './art/clawd.js';
import { drawVillager, drawYouTag, drawBench, drawTrail, villagerSize } from './art/villager.js';

export class Camera {
  constructor() { this.x = 0; this.y = 0; this.zoom = 1; this.w = 1; this.h = 1; }
  // Clawds and bubbles grow when zoomed out so they stay readable.
  get agentScale() { return Math.min(2.2, Math.max(1, 0.9 / this.zoom)); }
  toWorld(sx, sy) {
    return { x: (sx - this.w / 2) / this.zoom + this.x, y: (sy - this.h / 2) / this.zoom + this.y };
  }
  apply(ctx, dpr) {
    ctx.setTransform(dpr * this.zoom, 0, 0, dpr * this.zoom,
      dpr * (this.w / 2 - this.x * this.zoom), dpr * (this.h / 2 - this.y * this.zoom));
  }
  fit(bounds) {
    const bw = bounds.x1 - bounds.x0, bh = bounds.y1 - bounds.y0;
    this.zoom = Math.max(0.3, Math.min(1.6, Math.min(this.w / bw, this.h / bh) * 0.95));
    this.x = (bounds.x0 + bounds.x1) / 2;
    this.y = (bounds.y0 + bounds.y1) / 2;
  }
}

export function plotScreen(plot) {
  // Houses take 2x2 tiles; the centre of the footprint is one tile in.
  return toScreen(plot.gx + 0.5, plot.gy + 0.5);
}

export function townHallScreen() {
  return toScreen(TOWN_HALL.gx + 1, TOWN_HALL.gy + 1);
}

// Where the tombstone stands when a limit runs out: in front of the bench, clear of it.
export function graveScreen() {
  const h = townHallScreen();
  return { x: h.x + 178, y: h.y + 96 };
}

// Screen-space bounds of the ground, for "Fit".
export function mapBounds(map) {
  const { x0, y0, x1, y1 } = map.grid;
  const pts = [toScreen(x0, y0), toScreen(x1, y0), toScreen(x0, y1), toScreen(x1, y1)];
  return {
    x0: Math.min(...pts.map((p) => p.x)), x1: Math.max(...pts.map((p) => p.x)),
    y0: Math.min(...pts.map((p) => p.y)) - 60, y1: Math.max(...pts.map((p) => p.y)),
  };
}

function visible(cam, x, y, pad = 120) {
  const hw = cam.w / 2 / cam.zoom + pad, hh = cam.h / 2 / cam.zoom + pad;
  return Math.abs(x - cam.x) < hw && Math.abs(y - cam.y) < hh;
}

// extra: { you, bench, trails: [{x,y}], youFocus }
export function drawScene(ctx, cam, map, agents, activePlots, counts, selectedId, hoverId, t, extra = {}) {
  // ground
  const { x0, y0, x1, y1 } = map.grid;
  for (let gx = x0; gx <= x1; gx++) {
    for (let gy = y0; gy <= y1; gy++) {
      const p = toScreen(gx, gy);
      if (!visible(cam, p.x, p.y, 40)) continue;
      const plaza = map.plaza.get(`${gx},${gy}`);
      drawTile(ctx, p.x, p.y, plaza || ((gx + gy) % 2 === 0 ? '#7cc954' : '#72bf4b'));
    }
  }
  // district names painted on the ground
  for (const box of map.districtBoxes) {
    const p = toScreen(box.x0 - 0.2, (box.y0 + box.y1) / 2);
    ctx.save();
    ctx.font = "900 22px 'Trebuchet MS', sans-serif";
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.textAlign = 'center';
    ctx.fillText(box.name.toUpperCase(), p.x - 30, p.y);
    ctx.restore();
  }

  // depth-sorted objects
  const objs = [];
  for (const tr of map.trees) {
    const p = toScreen(tr.gx, tr.gy);
    if (visible(cam, p.x, p.y)) objs.push({ y: p.y, draw: () => drawTree(ctx, p.x, p.y, tr.size, tr.tone) });
  }
  const hall = townHallScreen();
  objs.push({ y: hall.y, draw: () => drawTownHall(ctx, hall.x, hall.y, { counts, t }) });
  const labels = [];
  const lights = [];
  const light = extra.light || { night: 0, warm: 0 };
  for (const plot of map.plots) {
    const p = plotScreen(plot);
    if (!visible(cam, p.x, p.y)) continue;
    const d = DISTRICTS[plot.district] || DISTRICTS.outskirts;
    const active = activePlots.has(plot.id);
    if (plot.kind === 'tent') objs.push({ y: p.y, draw: () => drawTent(ctx, p.x, p.y, { roof: d.roof, active, t }) });
    else objs.push({ y: p.y, draw: () => drawHouse(ctx, p.x, p.y, { roof: d.roof, wall: d.wall, active, dim: !active, t }) });
    if (light.night > 0.15) {
      const alpha = Math.min(1, (light.night - 0.15) / 0.5);
      lights.push(plot.kind === 'tent'
        ? () => drawTentLight(ctx, p.x, p.y, { active, alpha })
        : () => drawHouseLights(ctx, p.x, p.y, { active, alpha }));
    }
    const share = (extra.shares && extra.shares.get(plot.id)) || 0;
    if (active || cam.zoom >= 1.1 || share >= 0.05) {
      let name = plot.building.length > 22 ? plot.building.slice(0, 21) + '…' : plot.building;
      if (share >= 0.01) name += ` · ${Math.round(share * 100)}%`; // its share of your 5h use
      labels.push(() => drawLabel(ctx, p.x, p.y - (plot.kind === 'tent' ? 50 : 72), name,
        active || share >= 0.05 ? { bg: '#fff7df', border: shade(d.roof, -40), size: 11, bold: true }
          : { size: 9, bg: 'rgba(255,247,223,0.75)', border: 'rgba(185,121,42,0.6)' }));
    }
  }
  const s = cam.agentScale;
  const scaled = (a, fn) => () => {
    ctx.save();
    ctx.translate(a.x, a.y); ctx.scale(s, s); ctx.translate(-a.x, -a.y);
    fn();
    ctx.restore();
  };
  const { you, bench, trails = [], youFocus = false, board = null } = extra;
  if (board) objs.push({ y: hall.y + 34, draw: () => drawBoard(ctx, hall.x - 112, hall.y + 34, { lines: board, t }) });
  if (bench) objs.push({ y: bench.y - 2, draw: () => drawBench(ctx, bench.x, bench.y) });
  // Buildings and trees first, then names, then Clawds, so Clawds are never hidden.
  objs.sort((a, b) => a.y - b.y);
  for (const o of objs) o.draw();
  // Dusk and night: tint the village, then light the windows on top.
  const tints = worldTints(light);
  if (tints.length) {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    for (const { rgb, alpha } of tints) {
      ctx.fillStyle = `rgba(${rgb.join(',')},${alpha})`;
      ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    }
    ctx.restore();
  }
  for (const l of lights) l();
  for (const l of labels) l();
  // Dotted trails from you to sessions waiting for you, under the characters.
  if (you && you.x !== null) for (const to of trails) drawTrail(ctx, { x: you.x, y: you.y - 4 }, to, t);
  objs.length = 0;
  const { dead = null, bursts = [] } = extra;
  if (dead) {
    // A limit ran out: everyone keels over, and a tombstone says when they're back.
    const g = graveScreen();
    objs.push({ y: g.y, draw: () => drawTombstone(ctx, g.x, g.y, { lines: dead.lines, t }) });
  }
  for (const a of agents) {
    if (dead) {
      objs.push({ y: a.y + 1, draw: scaled(a, () => drawSkeleton(ctx, a.x, a.y, {
        px: a.kind === 'main' ? MAIN_PX : SUB_PX, t, seed: a.seed, alpha: a.alpha,
      })) });
      continue;
    }
    objs.push({ y: a.y + 1, draw: scaled(a, () => drawClawd(ctx, a.x, a.y - (a.hop || 0), {
      px: a.kind === 'main' ? MAIN_PX : SUB_PX,
      t,
      walking: a.walking,
      state: a.data.state,
      outfit: a.kind === 'sub' ? a.data.type : null,
      tool: a.data.bubble,
      alpha: a.alpha,
      highlight: a.id === selectedId || a.id === hoverId,
      seed: a.seed,
    })) });
  }
  if (you && you.x !== null && you.pose !== 'inside') {
    objs.push({ y: you.y + 2, draw: scaled(you, () => drawVillager(ctx, you.x, you.y, {
      pose: you.pose, t, facing: you.facing, highlight: youFocus, wave: you.waving(t),
    })) });
  }
  objs.sort((a, b) => a.y - b.y);
  for (const o of objs) o.draw();

  // Bubbles and moods on top of everything. Helpers of one session take turns
  // showing their bubble, so they don't pile up; hovered/selected always show.
  const turn = Math.floor(t / 2500);
  const subsByParent = new Map();
  for (const a of agents) {
    if (a.kind !== 'sub' || a.leaving) continue;
    const l = subsByParent.get(a.parentId) || [];
    l.push(a);
    subsByParent.set(a.parentId, l);
  }
  const speaking = new Set();
  for (const l of subsByParent.values()) {
    l.sort((x, y) => x.id.localeCompare(y.id));
    speaking.add(l[turn % l.length].id);
  }
  const ordered = [...agents].sort((x, y) => (x.kind === 'sub') - (y.kind === 'sub') || x.y - y.y);
  for (const a of ordered) {
    const px = a.kind === 'main' ? MAIN_PX : SUB_PX;
    const head = a.y - clawdSize(px).h - 4;
    const focus = a.id === selectedId || a.id === hoverId;
    if (dead) {
      if (a.kind === 'main') scaled(a, () => drawGhost(ctx, a.x, a.y - 8 * px, t, a.seed))();
      continue;
    }
    scaled(a, () => {
      drawMood(ctx, a.x, head, a.data.state, t, a.seed, a.data.waitKind);
      const show = a.kind === 'main' || speaking.has(a.id) || focus;
      if (show && a.data.state !== 'idle' && a.data.bubble && a.alpha > 0.3) {
        drawThought(ctx, a.x, head - (a.data.state === 'waiting' ? 22 : 0) - (a.kind === 'sub' ? 4 : 0),
          a.data.bubble, { alpha: a.alpha, small: a.kind === 'sub' });
      }
    })();
  }
  // Confetti for a finished turn, gold sparkles when the Clawds come back to life.
  for (const b of bursts) {
    const a = agents.find((x) => x.id === b.id);
    if (!a) continue;
    const px = a.kind === 'main' ? MAIN_PX : SUB_PX;
    scaled(a, () => drawConfetti(ctx, a.x, a.y - clawdSize(px).h, t - b.start, a.seed, b.kind))();
  }
  if (you && you.x !== null) {
    // Inside the Town Hall, only your tag shows, over the door.
    const drop = you.pose === 'sit' ? 8 : you.pose === 'inside' ? 18 : 0;
    scaled(you, () => drawYouTag(ctx, you.x, you.y - villagerSize().h - 6 + drop, you.pose === 'inside' ? 'You · inside' : 'You'))();
  }
}
