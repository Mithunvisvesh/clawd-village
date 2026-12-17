// Live data, Clawd movement, input and the info card.
import { buildMap, hash } from './layout.js';
import { Camera, drawScene, plotScreen, mapBounds } from './render.js';
import { clawdSize, drawClawd, outfitName, MAIN_PX, SUB_PX } from './art/clawd.js';
import { villagerSize } from './art/villager.js';
import { You, benchSpot, spotBeside, hallDoor, graveSpot } from './you.js';
import { Alerts } from './alerts.js';
import { loadView, saveView } from './view.js';
import { lightAt, skyColors, currentHour } from './daylight.js';
import { BURST_MS } from './art/fun.js';

// Clicking a notification jumps to that Clawd and opens its card.
const alerts = new Alerts(document.getElementById('btnAlerts'), (sessionId) => {
  const a = agents.get(`s:${sessionId}`);
  if (!a) return;
  if (cam.zoom < 1.1) cam.zoom = 1.3;
  camGoal = { x: a.x, y: a.y - 30 };
  selectedId = a.id;
  renderCard();
});

// Where You should stand right now: beside your Clawd, clear of every Clawd, or the bench.
function youSpot() {
  if (you.mode === 'mourn') return graveSpot();
  if (you.mode === 'inside') return hallDoor();
  const anchor = you.sessionId && agents.get(`s:${you.sessionId}`);
  if (!anchor || anchor.homeX === undefined) return benchSpot();
  const others = [];
  for (const a of agents.values()) {
    if (a.leaving || !a.data || a.homeX === undefined) continue;
    others.push({ x: a.homeX, y: a.homeY, kind: a.kind });
  }
  return spotBeside({ x: anchor.homeX, y: anchor.homeY }, others, cam.agentScale);
}

const you = new You();
let camGoal = null; // smooth pan target for "Find me"

const canvas = document.getElementById('world');
const ctx = canvas.getContext('2d');
const card = document.getElementById('card');
const conn = document.getElementById('conn');
const cam = new Camera();

let map = buildMap([]);
let mapKey = '';
let fitted = false;
let latest = { buildings: [], sessions: [] };
const agents = new Map(); // id -> agent
let selectedId = null;
let hoverId = null;
let dpr = 1;

const WALK_SPEED = 70; // world px per second

// ---------- data ----------
function applyState(state) {
  latest = state;
  const key = state.buildings.map((b) => b.id).join('|');
  if (key !== mapKey) {
    map = buildMap(state.buildings);
    mapKey = key;
    if (!fitted) {
      // Come back to where you were looking last time, if that still makes sense.
      const v = loadView(mapBounds(map));
      if (v) Object.assign(cam, v); else cam.fit(mapBounds(map));
      fitted = true;
    }
  }
  const plotById = new Map(map.plots.map((p) => [p.id, p]));
  const live = new Set();
  // group sessions by building so several Clawds can stand side by side
  const perPlot = new Map();
  for (const s of state.sessions) {
    const list = perPlot.get(s.place.id) || [];
    list.push(s);
    perPlot.set(s.place.id, list);
  }
  for (const [plotId, list] of perPlot) {
    const plot = plotById.get(plotId);
    if (!plot) continue;
    const base = plotScreen(plot);
    list.forEach((s, i) => {
      const tx = base.x + (i - (list.length - 1) / 2) * 44;
      const ty = base.y + 46;
      const id = `s:${s.id}`;
      live.add(id);
      let a = agents.get(id);
      if (!a) {
        a = { id, kind: 'main', x: tx, y: ty, alpha: 0, seed: (hash(id) % 1000) / 160 };
        agents.set(id, a);
      }
      Object.assign(a, { tx, ty, homeX: tx, homeY: ty, data: s, leaving: false });
      const subs = s.subagents || [];
      subs.forEach((sub, j) => {
        const sid = `a:${sub.id}`;
        live.add(sid);
        // Helpers line up on the path in front of their parent: right, left, right…
        const k = Math.floor(j / 2) % 2 + 1, side = j % 2 === 0 ? 1 : -1, row = Math.floor(j / 4);
        const sx = tx + side * (k * 34 + 4) + (row % 2) * 17, sy = ty + 8 + row * 26 + (k % 2) * 5;
        let b = agents.get(sid);
        if (!b) {
          b = { id: sid, kind: 'sub', x: tx, y: ty, alpha: 0, seed: (hash(sid) % 1000) / 160, wanderAt: 0 };
          agents.set(sid, b);
        }
        Object.assign(b, { homeX: sx, homeY: sy, parentId: id, data: { ...sub, project: s.place.building, parentTitle: s.title }, leaving: false });
        if (b.tx === undefined) { b.tx = sx; b.ty = sy; }
      });
    });
  }
  for (const a of agents.values()) {
    if (live.has(a.id) || a.leaving) continue;
    a.leaving = true;
    const parent = a.parentId && agents.get(a.parentId);
    if (parent && !parent.leaving) { a.tx = parent.x; a.ty = parent.y; }
  }
  trackDeath(state.usage);
  board = boardLines();
  you.update(state.sessions, agents, Date.now(), dead);
  trackCelebrations(state.sessions);
  updateCounts();
  alerts.update(state.sessions);
  updateLimits(state.usage, state.pace);
  updateLegend(state.sessions);
  renderCard();
}

// ---------- celebration: confetti when a session finishes a long turn ----------
// Shorter in demo mode, so it shows up quickly.
const CELEBRATE_AFTER_MS = new URLSearchParams(location.search).has('demo') ? 20_000 : 60_000;
const workSince = new Map(); // session id -> { since, watched, last }
let bursts = []; // { id: agent id, start: performance.now(), kind }
let seenOnce = false;

function trackCelebrations(sessions) {
  const now = Date.now();
  const live = new Set();
  for (const s of sessions) {
    live.add(s.id);
    const w = workSince.get(s.id);
    if (s.state !== 'idle') {
      // watched: we saw the turn start (not already busy when the page loaded).
      if (!w) workSince.set(s.id, { since: now, watched: seenOnce, last: s.state });
      else w.last = s.state;
    } else if (w) {
      // Only a turn we watched from the start, that was working (not waiting on
      // you, or timing out) right before it finished.
      if (w.watched && w.last === 'working' && now - w.since >= CELEBRATE_AFTER_MS && !dead) {
        bursts.push({ id: `s:${s.id}`, start: performance.now(), kind: 'confetti' });
      }
      workSince.delete(s.id);
    }
  }
  for (const id of workSince.keys()) if (!live.has(id)) workSince.delete(id);
  seenOnce = true;
}

// ---------- limit hit: skeletons and a tombstone until the window resets ----------
let dead = null; // { lines, since } while the 5-hour or weekly limit is used up
let deathSeen = false;
function trackDeath(usage) {
  // No usage data in this update (e.g. a source hiccup): keep things as they are.
  if (!usage || (!usage.five_hour && !usage.seven_day)) return;
  const five = usage?.five_hour;
  const week = usage?.seven_day;
  const out = (w) => w && w.used_percentage >= 100;
  const next = out(week) ? { lines: ['weekly limit', `back ${resetText(week.resets_at, true) || 'soon'}`] }
    : out(five) ? { lines: ['5-hour limit', `back ${resetText(five.resets_at, false) || 'soon'}`] }
      : null;
  // since: when it ran out. On page load it's treated as old news (no tombstone visit).
  if (next) next.since = dead ? dead.since : deathSeen ? Date.now() : 0;
  deathSeen = true;
  if (dead && !next) {
    // Back to life: gold sparkles over every session Clawd.
    for (const a of agents.values()) if (a.kind === 'main') bursts.push({ id: a.id, start: performance.now(), kind: 'sparkle' });
  }
  dead = next;
}

// ---------- outfit legend: a tiny drawing of each outfit on screen ----------
const legend = document.getElementById('legend');
let legendKey = '';
function legendIcon(type) {
  const c = document.createElement('canvas');
  const r = window.devicePixelRatio || 1;
  c.width = 36 * r; c.height = 26 * r; // room for the flag, lantern, magnifier and hats
  c.className = 'legend__icon';
  const g = c.getContext('2d');
  g.scale(r, r);
  drawClawd(g, 16, 24, { px: 1.4, t: 0, walking: false, state: 'working', outfit: type, alpha: 1, seed: 0 });
  return c;
}
function updateLegend(sessions) {
  const types = [...new Set(sessions.flatMap((s) => (s.subagents || []).map((a) => a.type)))].sort();
  const key = sessions.length ? `main|${types.join('|')}` : '';
  if (key === legendKey) return;
  legendKey = key;
  legend.replaceChildren();
  legend.hidden = !sessions.length;
  for (const type of [null, ...types]) {
    const item = document.createElement('span');
    item.className = 'legend__item';
    const label = type === null ? 'session' : type;
    const text = type === null ? 'session' : `${label} · ${outfitName(type)}`;
    const span = document.createElement('span');
    span.className = 'legend__text';
    span.textContent = text;
    item.title = text; // narrow windows show icons only
    item.append(legendIcon(type), span);
    legend.append(item);
  }
}

// ---------- plan limits (from the status line script) ----------
function resetText(sec, long) {
  if (!sec) return '';
  const d = new Date(sec * 1000);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (!long) return time;
  const days = (d - Date.now()) / 86_400_000;
  return days < 1 ? time : `${d.toLocaleDateString([], { weekday: 'short' })} ${time}`;
}

// Next to the bar: "11:00 PM" for the 5-hour window, "Wed, 23 Dec, 8:30 PM" for the week.
// The date part is its own span so narrow windows can drop it ("Wed 8:30 PM").
function setShortReset(elx, sec, withDate) {
  const d = new Date(sec * 1000);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (!withDate) { elx.textContent = `↻ ${time}`; return; }
  const day = d.toLocaleDateString([], { weekday: 'short' });
  const date = d.toLocaleDateString([], { day: 'numeric', month: 'short' });
  elx.replaceChildren(`↻ ${day}`, el('span', 'reset__date', `, ${date},`), ` ${time}`);
}

function ago(sec) {
  const m = Math.round((Date.now() / 1000 - sec) / 60);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
}

// One line about the forecast, for tooltips and cards.
function paceText(f, long) {
  if (!f) return '';
  if (f.hit) return 'Limit reached.';
  const how = f.method === 'recent' ? 'pace over the last hour' : 'average pace since the window started';
  if (f.fullAt) return `At this pace you'll run out around ${resetText(f.fullAt / 1000, long)} (${how}).`;
  return `On pace for about ${f.projected}% at reset (${how}).`;
}

function setLimit(el, name, w, usage, long, f = null) {
  const fill = el.querySelector('.limit__fill');
  const ghost = el.querySelector('.limit__ghost');
  const warn = el.querySelector('.limit__warn');
  ghost.style.width = w && f && !f.hit && f.projected > w.used_percentage ? `${Math.min(100, f.projected)}%` : '0';
  warn.hidden = !(w && f && f.fullAt && w.used_percentage < 100);
  warn.title = warn.hidden ? '' : paceText(f, long);
  const text = el.querySelector('.limit__text');
  const resetEl = el.querySelector('.limit__reset');
  if (!w) {
    fill.style.width = '0';
    text.textContent = '–';
    resetEl.textContent = '';
    el.title = `${name}: no data yet. Check the server log for a "usage API" message, or reply once in a Claude Code terminal session.`;
    el.classList.add('limit--stale');
    return;
  }
  const pct = Math.round(w.used_percentage);
  fill.style.width = `${Math.min(100, pct)}%`;
  fill.className = 'limit__fill' + (pct >= 80 ? ' limit__fill--high' : pct >= 50 ? ' limit__fill--mid' : '');
  text.textContent = pct >= 100 ? `💀 ${pct}%` : `${pct}%`;
  if (w.restarted) resetEl.textContent = 'reset';
  else if (w.resets_at) setShortReset(resetEl, w.resets_at, long);
  else resetEl.textContent = '';
  const reset = w.restarted ? 'window has reset since the last update'
    : w.resets_at ? `resets ${resetText(w.resets_at, long)}` : '';
  const stale = usage.updated_at && Date.now() / 1000 - usage.updated_at > 30 * 60;
  const from = usage.source === 'api' ? 'usage API' : 'status line';
  const pace = paceText(f, long);
  el.title = `${name}: ${pct}% used${reset ? ', ' + reset : ''}.${pace ? ' ' + pace : ''} Counts all Claude use (terminal, desktop, cloud, chat). Updated ${usage.updated_at ? ago(usage.updated_at) : 'at an unknown time'} from the ${from}.`;
  el.classList.toggle('limit--stale', !!stale);
}

function updateLimits(usage, pace) {
  setLimit(document.getElementById('lim5h'), '5-hour limit', usage?.five_hour, usage || {}, false, pace?.five);
  setLimit(document.getElementById('limWeek'), 'Weekly limit', usage?.seven_day, usage || {}, true, pace?.week);
  document.getElementById('lim5h').title += ' Click to see which projects used it.';
  document.getElementById('limWeek').title += ' Click to see which projects used it.';
}

function updateCounts() {
  const c = { working: 0, waiting: 0, idle: 0, helpers: 0 };
  for (const s of latest.sessions) {
    c[s.state] = (c[s.state] || 0) + 1;
    c.helpers += (s.subagents || []).length;
  }
  document.getElementById('nWorking').textContent = c.working;
  document.getElementById('nWaiting').textContent = c.waiting;
  document.getElementById('nIdle').textContent = c.idle;
  document.getElementById('nHelpers').textContent = c.helpers;
  return c;
}

// ?demo shows made-up sessions and every helper type, to preview the art.
const DEMO = new URLSearchParams(location.search).has('demo');
// ?demo&away: your last prompt said you'd be away, so you wait inside the Town Hall.
const DEMO_AWAY = new URLSearchParams(location.search).has('away');
function demoSessions(buildings) {
  const pick = (district, i) => buildings.filter((b) => b.district === district)[i] || buildings[0];
  const sub = (id, type, bubble) => ({ id, type, state: 'working', bubble, actions: [bubble], description: `Demo ${type}` });
  // "You" hops between demo1 and demo3 every 12 s, so you can watch the walk.
  const now = Date.now();
  const at = Math.floor(now / 12_000) % 2 === 0 ? 'demo1' : 'demo3';
  const mk = (id, place, state, bubble, title, subagents = []) => ({
    id, cwd: place.building, title, state, bubble: state === 'idle' ? null : bubble, actions: [bubble], place, subagents,
    lastPromptTs: id === at ? now + 60_000 : now - 5 * 60_000,
    away: DEMO_AWAY,
  });
  return [
    mk('demo1', pick('coding', 3), 'working', 'Editing server.js', 'Demo: fix the build', [
      sub('d1', 'reviewer', "Searching 'TODO'"), sub('d2', 'Explore', 'Reading app.js'),
      sub('d3', 'general-purpose', 'Running npm test'), sub('d4', 'Plan', 'Thinking…'),
      sub('d5', 'web-fetch', 'Browsing the web'), sub('d6', 'my-custom-agent', 'Using github'),
    ]),
    // Every 20 s: asks you something, works, maybe stuck on a permission prompt, works.
    // So the waiting alert and both marks can be tried in demo mode.
    demo2(pick('research', 1), Math.floor(now / 20_000) % 4, mk),
    // Works for 30 s, then finishes its turn (confetti), every minute.
    mk('demo3', pick('content', 0), Math.floor(now / 30_000) % 2 === 0 ? 'working' : 'idle', 'Writing a reply', 'Demo: drafts'),
  ];
}

function demo2(place, phase, mk) {
  const title = 'Demo: paper review';
  if (phase === 0) return { ...mk('demo2', place, 'waiting', 'Asking you something', title), waitKind: 'question' };
  if (phase === 2) return { ...mk('demo2', place, 'waiting', 'Needs your OK?', title), waitKind: 'approval', waitTool: 'Edit' };
  return mk('demo2', place, 'working', 'Reading draft.tex', title);
}

function demoSpend(buildings, nowSec) {
  const pick = (district, i) => buildings.filter((b) => b.district === district)[i];
  const list = (rows) => rows.filter(([b]) => b).map(([b, share]) => ({ id: b.id, building: b.building, district: b.district, share }));
  return {
    five: { from: (nowSec - 3 * 3600) * 1000, mode: 'window', total: 0,
      projects: list([[pick('coding', 3), 0.48], [pick('research', 1), 0.31], [pick('content', 0), 0.14], [pick('coding', 0), 0.07]]) },
    week: { from: (nowSec - 4 * 86400) * 1000, mode: 'window', total: 0,
      projects: list([[pick('research', 1), 0.36], [pick('coding', 3), 0.27], [pick('coding', 1), 0.18], [pick('content', 0), 0.12], [pick('research', 0), 0.07]]) },
    partial: false,
  };
}

function connect() {
  const es = new EventSource('/events');
  if (DEMO) {
    const inner = applyState;
    // ?demo&dead=5h or ?demo&dead=week: show the "limit hit" scene.
    // ?dead=5h|week: the limit runs out 5 s after the page loads, so you see it happen.
    const deadParam = new URLSearchParams(location.search).get('dead');
    const now = Math.floor(Date.now() / 1000);
    let raw = null;
    applyState = (state) => {
      raw = state;
      const demoDead = performance.now() > 5000 && deadParam;
      inner({
        ...state,
        sessions: [...state.sessions, ...demoSessions(state.buildings)],
        usage: demoDead ? {
          five_hour: { used_percentage: demoDead === '5h' ? 100 : 71, resets_at: now + 95 * 60 },
          seven_day: { used_percentage: demoDead === 'week' ? 100 : 64, resets_at: now + 2 * 86400 + 4 * 3600 },
          updated_at: now - 60,
        } : state.usage || {
          five_hour: { used_percentage: 62, resets_at: now + 2 * 3600 },
          seven_day: { used_percentage: 87, resets_at: now + 3 * 86400 },
          updated_at: now - 120,
        },
        spend: state.spend?.five?.projects.length ? state.spend : demoSpend(state.buildings, now),
        pace: state.usage ? state.pace : {
          five: { projected: 88, fullAt: null, rate: 13, method: 'recent' },
          week: { projected: 118, fullAt: (now + 2 * 86400) * 1000, rate: 1.1, method: 'average' },
        },
      });
    };
    // The server only sends when real sessions change, so re-run the demo on a timer.
    setInterval(() => { if (raw) applyState(raw); }, 1000);
  }
  es.onopen = () => { conn.textContent = 'live'; conn.className = 'conn conn--on'; };
  es.onerror = () => { conn.textContent = 'reconnecting…'; conn.className = 'conn conn--off'; };
  es.onmessage = (ev) => {
    if (!ev.data) return;
    try { applyState(JSON.parse(ev.data)); } catch { /* ignore a bad frame */ }
  };
}

// ---------- movement ----------
function step(dt, now) {
  for (const a of [...agents.values()]) {
    if (a.kind === 'sub' && !a.leaving && a.data.state === 'working' && now > a.wanderAt) {
      // small wander around its spot while it works
      a.tx = a.homeX + (Math.random() - 0.5) * 10;
      a.ty = a.homeY + (Math.random() - 0.5) * 6;
      a.wanderAt = now + 2500 + Math.random() * 3000;
    } else if (a.kind === 'main' && !a.leaving) {
      a.tx = a.homeX; a.ty = a.homeY;
    }
    const dx = a.tx - a.x, dy = a.ty - a.y;
    const dist = Math.hypot(dx, dy);
    const move = WALK_SPEED * dt;
    if (dist > 0.5) {
      const k = Math.min(1, move / dist);
      a.x += dx * k; a.y += dy * k;
      a.walking = dist > 2;
    } else {
      a.walking = false;
    }
    if (a.leaving) {
      a.alpha -= dt * (a.kind === 'sub' && dist > 4 ? 0.35 : 1.2);
      if (a.alpha <= 0) {
        agents.delete(a.id);
        if (selectedId === a.id) { selectedId = null; renderCard(); }
      }
    } else {
      a.alpha = Math.min(1, a.alpha + dt * 2);
    }
  }
}

// ---------- drawing loop ----------
function resize() {
  dpr = window.devicePixelRatio || 1;
  const r = canvas.getBoundingClientRect();
  cam.w = r.width; cam.h = r.height;
  canvas.width = Math.round(r.width * dpr);
  canvas.height = Math.round(r.height * dpr);
}

let last = performance.now();
let lastViewSave = 0;
let lightAt0 = -Infinity;
let light = { night: 0, warm: 0 };
let sky = ['#8fd3ff', '#c9ecff'];

// Twinkling stars in screen space; the village is drawn over them.
const STARS = Array.from({ length: 90 }, (_, i) => ({ x: hash(`sx${i}`) % 1000 / 1000, y: hash(`sy${i}`) % 1000 / 1000, p: hash(`sp${i}`) % 628 / 100 }));
function drawStars(now, night) {
  for (const s of STARS) {
    const a = night * (0.55 + 0.45 * Math.sin(now / 900 + s.p));
    ctx.fillStyle = `rgba(255,255,240,${a.toFixed(2)})`;
    const size = s.p > 5 ? 2.5 * dpr : 1.5 * dpr;
    ctx.fillRect(s.x * canvas.width, s.y * canvas.height * 0.85, size, size);
  }
}

function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  step(dt, now);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (now - lightAt0 > 10_000) { lightAt0 = now; light = lightAt(currentHour(location.search)); sky = skyColors(light); }
  const g = ctx.createLinearGradient(0, 0, 0, canvas.height);
  g.addColorStop(0, sky[0]);
  g.addColorStop(1, sky[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (light.night > 0.2) drawStars(now, light.night);
  cam.apply(ctx, dpr);
  const activePlots = new Set(latest.sessions.filter((s) => s.state !== 'idle').map((s) => s.place.id));
  const counts = { working: 0, waiting: 0, idle: 0 };
  for (const s of latest.sessions) counts[s.state] = (counts[s.state] || 0) + 1;
  const list = [...agents.values()].filter((a) => a.data);
  you.step(dt, now, youSpot(), cam.agentScale);
  if (camGoal) { // smooth pan for "Find me"
    cam.x += (camGoal.x - cam.x) * Math.min(1, dt * 5);
    cam.y += (camGoal.y - cam.y) * Math.min(1, dt * 5);
    if (Math.hypot(camGoal.x - cam.x, camGoal.y - cam.y) < 1) camGoal = null;
  }
  bursts = bursts.filter((b) => now - b.start < BURST_MS);
  for (const a of agents.values()) a.hop = 0;
  for (const b of bursts) {
    const a = agents.get(b.id);
    if (a && b.kind === 'confetti') a.hop = Math.abs(Math.sin((now - b.start) / 140)) * 12 * (1 - (now - b.start) / BURST_MS);
  }
  const trails = latest.sessions
    .filter((s) => s.state === 'waiting' && s.id !== you.sessionId && you.pose !== 'inside')
    .map((s) => agents.get(`s:${s.id}`))
    .filter((a) => a && !a.leaving)
    .map((a) => ({ x: a.x, y: a.y - 6 }));
  drawScene(ctx, cam, map, list, activePlots, counts, selectedId, hoverId, now,
    { you, bench: benchSpot(), trails, youFocus: selectedId === 'you' || hoverId === 'you', shares: spendShares(), light, dead, bursts, board });
  if (fitted && now - lastViewSave > 1000) { lastViewSave = now; saveView(cam); }
  requestAnimationFrame(frame);
}

// ---------- input ----------
function agentAt(sx, sy) {
  const w = cam.toWorld(sx, sy);
  let best = null;
  if (you.x !== null) {
    const vs = villagerSize();
    const vw = vs.w * cam.agentScale, vh = vs.h * cam.agentScale;
    if (Math.abs(w.x - you.x) <= vw / 2 + 4 && w.y <= you.y + 4 && w.y >= you.y - vh - 4) {
      best = { id: 'you', y: you.y };
    }
  }
  for (const a of agents.values()) {
    if (a.leaving || !a.data) continue;
    const size = clawdSize(a.kind === 'main' ? MAIN_PX : SUB_PX);
    const aw = size.w * cam.agentScale, ah = size.h * cam.agentScale;
    if (Math.abs(w.x - a.x) <= aw / 2 + 4 && w.y <= a.y + 4 && w.y >= a.y - ah - 4) {
      if (!best || a.y > best.y) best = a;
    }
  }
  return best;
}

let drag = null;
canvas.addEventListener('pointerdown', (e) => {
  drag = { x: e.clientX, y: e.clientY, camX: cam.x, camY: cam.y, moved: false };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  const r = canvas.getBoundingClientRect();
  if (drag) {
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
    if (drag.moved) {
      canvas.classList.add('dragging');
      camGoal = null;
      cam.x = drag.camX - dx / cam.zoom;
      cam.y = drag.camY - dy / cam.zoom;
    }
    return;
  }
  const a = agentAt(e.clientX - r.left, e.clientY - r.top);
  hoverId = a ? a.id : null;
  canvas.classList.toggle('pointing', !!a);
});
canvas.addEventListener('pointerup', (e) => {
  canvas.classList.remove('dragging');
  if (drag && !drag.moved) {
    const r = canvas.getBoundingClientRect();
    const a = agentAt(e.clientX - r.left, e.clientY - r.top);
    selectedId = a ? a.id : null;
    renderCard();
  }
  drag = null;
});
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const r = canvas.getBoundingClientRect();
  const sx = e.clientX - r.left, sy = e.clientY - r.top;
  const before = cam.toWorld(sx, sy);
  cam.zoom = Math.max(0.3, Math.min(2.5, cam.zoom * Math.exp(-e.deltaY * 0.0015)));
  const after = cam.toWorld(sx, sy);
  cam.x += before.x - after.x;
  cam.y += before.y - after.y;
}, { passive: false });
document.getElementById('btnFit').addEventListener('click', () => { camGoal = null; cam.fit(mapBounds(map)); });
document.getElementById('btnFindMe').addEventListener('click', () => {
  if (you.x === null) return;
  if (cam.zoom < 1.1) cam.zoom = 1.3;
  camGoal = { x: you.x, y: you.y - 30 };
  selectedId = 'you';
  renderCard();
});

// "waiting" says why: a question for you, or maybe a permission prompt (a guess).
function stateHtml(d) {
  if (d.state === 'waiting' && d.waitKind === 'approval') {
    return `<span class="state state--approval">maybe waiting for your OK</span>${d.waitTool ? ` on <b>${esc(d.waitTool)}</b>` : ''}
      <br><span class="muted">It has been quiet mid-step for longer than this tool usually takes. Permission prompts aren't written to transcripts, so this is a guess: it might just be slow.</span>`;
  }
  if (d.state === 'waiting' && d.waitKind === 'question') return '<span class="state state--waiting">waiting: it asked you something</span>';
  return `<span class="state state--${esc(d.state)}">${esc(d.state)}</span>`;
}

function youCardHtml() {
  const s = you.session;
  const waiting = latest.sessions.filter((x) => x.state === 'waiting' && x.id !== you.sessionId);
  let html = '<button class="close" id="cardClose" title="Close">×</button><h3>You</h3>';
  if (you.mode === 'inside') {
    const l = you.last;
    html += `<p>Inside the Town Hall: your last prompt${l ? ` (in <b>${esc(l.title || 'a session')}</b>, ${esc(ago(l.lastPromptTs / 1000))})` : ''} said you'd be away. You'll come out when you type in any session.</p>`;
  } else if (you.mode === 'mourn' || you.mode === 'bench') {
    html += `<p>Your Clawds ran out of ${esc(dead?.lines[0] || 'limit')}. You paid your respects at the tombstone and are waiting on the bench until they're ${esc(dead?.lines[1] || 'back')}.</p>`;
  } else if (s) {
    html += `<p>Last typed in <b>${esc(s.title || 'a session')}</b><br><span class="muted">${esc(s.place.building)} · ${esc(s.place.district)} · ${esc(ago(s.lastPromptTs / 1000))}</span></p>`;
  } else {
    html += '<p class="muted">Resting on the Town Hall bench: you haven\'t typed in any session for 20 minutes.</p>';
  }
  if (waiting.length) {
    html += `<div><b>Waiting for you</b> (red trails)</div><ul>${waiting.map((w) => `<li>${esc(w.title || 'a session')} <span class="muted">· ${esc(w.place.building)}${w.waitKind === 'approval' ? ' · maybe a permission prompt' : ''}</span></li>`).join('')}</ul>`;
  }
  html += '<p class="muted">Follows the session you last typed into. It can\'t see which window you\'re looking at, and cloud sessions aren\'t on this PC.</p>';
  return html;
}
window.addEventListener('resize', resize);

// ---------- info card ----------
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// ---------- where your 5 hours / your week went ----------
const SPEND_KINDS = {
  five: { title: 'Where your 5 hours went', usageKey: 'five_hour', last: 'Last 5 hours', withDate: false },
  week: { title: 'Where your week went', usageKey: 'seven_day', last: 'Last 7 days', withDate: true },
};

// The banner by the Town Hall: the limits in words, and where the 5 hours went.
// Worked out on each update, not each frame.
let board = null;
function boardLines() {
  const usage = latest.usage, pace = latest.pace || {};
  const line = (name, w, f, long) => {
    if (!w) return { text: `${name}: no data yet`, color: '#8a7a66' };
    const pct = Math.round(w.used_percentage);
    const back = w.resets_at ? resetText(w.resets_at, long) : '';
    if (pct >= 100) return { text: `${name} used up · back ${back || 'soon'}`, color: '#b3261e', bold: true };
    if (f?.fullAt) return { text: `${name} ${pct}% · runs out ~${resetText(f.fullAt / 1000, long)}`, color: '#b45f00' };
    if (f && f.projected > pct) return { text: `${name} ${pct}% · ~${f.projected}% by ${back}` };
    return { text: `${name} ${pct}%${back ? ` · resets ${back}` : ''}` };
  };
  const lines = [{ text: 'Village board', color: '#d9534f', bold: true },
    line('5h', usage?.five_hour, pace.five, false), line('Week', usage?.seven_day, pace.week, true)];
  const top = latest.spend?.five?.projects?.[0];
  if (top && top.share >= 0.05) lines.push({ text: `Busiest (5h): ${top.building} · ${Math.round(top.share * 100)}%` });
  return lines;
}

// House labels show the 5-hour share.
function spendShares(kind = 'five') {
  return new Map((latest.spend?.[kind]?.projects || []).map((p) => [p.id, p.share]));
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// Built with DOM calls (not innerHTML) so the bar widths can be set as styles under the CSP.
function renderSpendCard(kind) {
  const k = SPEND_KINDS[kind];
  const sp = latest.spend?.[kind];
  const close = el('button', 'close', '×');
  close.id = 'cardClose';
  close.title = 'Close';
  const nodes = [close, el('h3', '', k.title)];
  const d = sp ? new Date(sp.from) : null;
  const since = d ? (k.withDate
    ? d.toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
    : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })) : '';
  const lim = latest.usage?.[k.usageKey];
  nodes.push(el('div', 'muted', sp
    ? `${sp.mode === 'window' ? 'This window, since' : `${k.last}, since`} ${since}${lim ? ` · limit ${Math.round(lim.used_percentage)}% used` : ''}`
    : 'Counting… (the first read of your transcripts takes a few seconds)'));
  const pace = paceText(latest.pace?.[kind], k.withDate);
  if (pace) nodes.push(el('p', latest.pace[kind].fullAt ? 'spend__pace spend__pace--warn' : 'spend__pace', pace));
  if (latest.spend?.partial) nodes.push(el('p', 'spend__partial', 'Still reading older transcripts, so these numbers will shift a little.'));
  if (sp && sp.projects.length) {
    const list = el('ol', 'spend');
    for (const p of sp.projects) {
      const li = el('li', 'spend__row');
      li.title = `${p.building} (${p.district}): ${Math.round(p.share * 100)}%`;
      const name = el('span', 'spend__name', p.building);
      const bar = el('span', 'spend__bar');
      const fill = el('i');
      fill.style.width = `${Math.max(2, Math.round(p.share * 100))}%`;
      bar.append(fill);
      li.append(name, bar, el('b', 'spend__pct', `${Math.round(p.share * 100)}%`));
      list.append(li);
    }
    nodes.push(list);
  } else if (sp) {
    nodes.push(el('p', 'muted', 'No Claude Code replies on this PC in this window yet.'));
  }
  nodes.push(el('p', 'muted spend__note',
    'Estimated from the token counts in this PC\'s Claude Code transcripts, weighted roughly like API prices '
    + '(cache reads count less, output more; Sonnet and Haiku less than Opus). Shares are of Claude Code use here: '
    + 'claude.ai chat and cloud sessions also use your limit but aren\'t counted.'));
  card.replaceChildren(...nodes);
  card.hidden = false;
  close.onclick = () => { selectedId = null; renderCard(); };
}

for (const [id, kind] of [['lim5h', 'five'], ['limWeek', 'week']]) {
  const bar = document.getElementById(id);
  const open = () => { selectedId = selectedId === `spend:${kind}` ? null : `spend:${kind}`; renderCard(); };
  bar.addEventListener('click', open);
  bar.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
}

function renderCard() {
  if (selectedId === 'spend:five' || selectedId === 'spend:week') return renderSpendCard(selectedId.slice(6));
  if (selectedId === 'you') {
    card.innerHTML = youCardHtml();
    card.hidden = false;
    document.getElementById('cardClose').onclick = () => { selectedId = null; renderCard(); };
    return;
  }
  const a = selectedId && agents.get(selectedId);
  if (!a || !a.data) { card.hidden = true; return; }
  const d = a.data;
  const actions = (d.actions || []).slice().reverse().map((x) => `<li>${esc(x)}</li>`).join('') || '<li class="muted">nothing yet</li>';
  let html = '<button class="close" id="cardClose" title="Close">×</button>';
  if (a.kind === 'main') {
    const subs = (d.subagents || []).map((s) => `<li><b>${esc(s.type)}</b>: ${esc(s.bubble)}${s.waitKind === 'approval' ? ` <span class="state--approval">(${esc(s.waitTool)})</span>` : ''}</li>`).join('');
    const share = spendShares('five').get(d.place.id);
    const weekShare = spendShares('week').get(d.place.id);
    const pct = (x) => `<b>${Math.round(x * 100)}%</b>`;
    const parts = [share && `${pct(share)} of the 5-hour window`, weekShare && `${pct(weekShare)} of the week`].filter(Boolean);
    html += `<h3>${esc(d.title || 'Untitled session')}</h3>
      <div class="muted">${esc(d.place.building)} · ${esc(d.place.district)}</div>
      ${parts.length ? `<p>This project's Claude Code use: ${parts.join(', ')} <span class="muted">(click a limit bar for all)</span></p>` : ''}
      <p>State: ${stateHtml(d)}</p>
      <div><b>Recent actions</b> (newest first)</div><ol>${actions}</ol>
      ${subs ? `<div><b>Helpers</b></div><ul>${subs}</ul>` : ''}
      <div class="muted">${esc(d.cwd)}</div>`;
  } else {
    html += `<h3>${esc(d.type)} helper</h3>
      <div class="muted">for ${esc(d.parentTitle || 'a session')} · ${esc(d.project)}</div>
      ${d.description ? `<p>${esc(d.description)}</p>` : ''}
      <p>State: ${stateHtml(d)}</p>
      <div><b>Recent actions</b> (newest first)</div><ol>${actions}</ol>`;
  }
  card.innerHTML = html;
  card.hidden = false;
  document.getElementById('cardClose').onclick = () => { selectedId = null; renderCard(); };
}

resize();
connect();
requestAnimationFrame(frame);
