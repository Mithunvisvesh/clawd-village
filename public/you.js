// The "You" villager: stands beside the session you last typed into, walks there via
// the town square when you switch, and sits on the Town Hall bench when you've
// been away from every session for a while.
import { townHallScreen } from './render.js';
import { clawdSize, MAIN_PX, SUB_PX } from './art/clawd.js';
import { villagerSize } from './art/villager.js';

export const AWAY_MS = 20 * 60_000; // no prompt anywhere for this long: go sit on the bench
const SPEED = 120; // world px per second
const WAVE_MS = 2200;
const FINAL = { final: true }; // path marker: "wherever your spot is right now"

// Places to try around your Clawd, in order (world px at scale 1, from its feet):
// beside it, then a little in front, then further out.
const SPOTS = [[-52, -2], [52, -2], [-50, 30], [50, 30], [0, 60], [-92, 10], [92, 10], [0, 96]];

export function benchSpot() {
  const h = townHallScreen();
  return { x: h.x + 112, y: h.y + 54 };
}

function hallGate() {
  const h = townHallScreen();
  return { x: h.x + 30, y: h.y + 78 };
}

// Picks the session you typed into most recently (null if none recent).
export function pickTarget(sessions, now) {
  let best = null;
  for (const s of sessions) {
    if (!s.lastPromptTs || now - s.lastPromptTs > AWAY_MS) continue;
    if (!best || s.lastPromptTs > best.lastPromptTs) best = s;
  }
  return best;
}

function overlaps(a, b) {
  return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
}

// A spot next to `anchor` (a Clawd's home) where you don't cover any Clawd.
// `others`: [{x, y, kind}] home positions of every Clawd; `scale`: camera.agentScale.
export function spotBeside(anchor, others, scale = 1) {
  const pad = 4 * scale;
  const boxes = others.map((o) => {
    const { w, h } = clawdSize(o.kind === 'main' ? MAIN_PX : SUB_PX);
    const bw = w * scale, bh = (h + 4) * scale;
    return { x0: o.x - bw / 2 - pad, x1: o.x + bw / 2 + pad, y0: o.y - bh - pad, y1: o.y + pad };
  });
  const v = villagerSize();
  const vw = v.w * scale, vh = v.h * scale;
  let first = null;
  for (const [dx, dy] of SPOTS) {
    const x = anchor.x + dx * scale, y = anchor.y + dy * scale;
    const me = { x0: x - vw / 2, x1: x + vw / 2, y0: y - vh, y1: y };
    first ??= { x, y };
    if (!boxes.some((b) => overlaps(me, b))) return { x, y };
  }
  return first;
}

export class You {
  constructor() {
    this.x = null; this.y = null;
    this.path = [];
    this.pose = 'stand';
    this.facing = 1;
    this.sessionId = null; // null = on the bench
    this.district = null;
    this.arrivedAt = 0;
    this.session = null;
    this.snap = false;
  }

  // Called on each data update. agents: Map of Clawds from app.js.
  update(sessions, agents, now) {
    const s = pickTarget(sessions, now);
    const a = s && agents.get(`s:${s.id}`);
    const sessionId = a ? s.id : null;
    const district = a ? s.place.district : 'hall';
    this.session = a ? s : null;
    if (this.x === null) { // first update: appear in place on the next step
      Object.assign(this, { sessionId, district, path: [], snap: true, pose: a ? 'stand' : 'sit' });
      return;
    }
    if (sessionId === this.sessionId) return;
    this.path = district !== this.district ? [hallGate(), FINAL] : [FINAL];
    this.sessionId = sessionId;
    this.district = district;
  }

  // spot: where you should end up right now ({x, y}).
  // scale: camera.agentScale; when zoom alone moves your spot, jump rather than walk.
  step(dt, now, spot, scale = 1) {
    if (!spot) return;
    const rescaled = this.lastScale !== undefined && scale !== this.lastScale;
    this.lastScale = scale;
    if (rescaled && !this.path.length && this.pose !== 'walk') this.snap = true;
    if (this.snap) {
      Object.assign(this, { x: spot.x, y: spot.y, path: [], snap: false });
      return;
    }
    if (this.x === null) return;
    if (!this.path.length) {
      // keep to your spot (e.g. a helper arrived and took it)
      if (Math.hypot(spot.x - this.x, spot.y - this.y) > 3) this.path = [FINAL];
      else {
        if (this.pose === 'walk') { this.pose = this.sessionId ? 'stand' : 'sit'; this.arrivedAt = now; }
        return;
      }
    }
    const p = this.path[0].final ? spot : this.path[0];
    const dx = p.x - this.x, dy = p.y - this.y;
    const d = Math.hypot(dx, dy);
    const move = SPEED * dt;
    this.pose = 'walk';
    if (Math.abs(dx) > 0.5) this.facing = dx >= 0 ? 1 : -1;
    if (d <= move) {
      this.x = p.x; this.y = p.y;
      this.path.shift();
    } else {
      this.x += (dx / d) * move;
      this.y += (dy / d) * move;
    }
  }

  waving(now) {
    return this.pose === 'stand' && now - this.arrivedAt < WAVE_MS;
  }
}
