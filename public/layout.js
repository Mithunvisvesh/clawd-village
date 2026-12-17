// Places districts, buildings and decorations on the isometric grid.
export const TILE_W = 64;
export const TILE_H = 32;

export function toScreen(gx, gy) {
  return { x: (gx - gy) * (TILE_W / 2), y: (gx + gy) * (TILE_H / 2) };
}

// Each district is a block of plots: origin (gx, gy), columns, spacing in tiles.
export const DISTRICTS = {
  coding: { name: 'Coding', gx: -28, gy: -4, cols: 6, step: 4, roof: '#3d7fd9', wall: '#f3e2c0', plaza: '#e6c98f' },
  research: { name: 'Research', gx: 7, gy: -12, cols: 3, step: 4, roof: '#3fa65a', wall: '#f1e6cf', plaza: '#e3cf9b' },
  content: { name: 'Content', gx: 6, gy: 7, cols: 3, step: 4, roof: '#e0609a', wall: '#fbe7ee', plaza: '#efd0a8' },
  outskirts: { name: 'Outskirts', gx: -10, gy: -17, cols: 4, step: 4, roof: '#c98b3c', wall: '#e8d2a8', plaza: '#d9c088' },
};

export const TOWN_HALL = { gx: -1, gy: -1, size: 3 };

// Seeded random so trees stay put between reloads.
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// Builds the static map for a list of buildings: plots, plaza tiles, trees, bounds.
export function buildMap(buildings) {
  const plots = [];
  const groups = { coding: [], research: [], content: [], outskirts: [] };
  for (const b of buildings) (groups[b.district] || groups.outskirts).push(b);
  const plaza = new Map(); // "gx,gy" -> color
  const districtBoxes = [];
  for (const [key, list] of Object.entries(groups)) {
    const d = DISTRICTS[key];
    const rows = Math.max(1, Math.ceil(list.length / d.cols));
    const cols = Math.max(1, Math.min(d.cols, list.length));
    list.forEach((b, i) => {
      const gx = d.gx + (i % d.cols) * d.step;
      const gy = d.gy + Math.floor(i / d.cols) * d.step;
      plots.push({ ...b, gx, gy, kind: key === 'outskirts' ? 'tent' : 'house' });
    });
    if (!list.length && key === 'outskirts') continue;
    const x0 = d.gx - 1, y0 = d.gy - 1;
    const x1 = d.gx + (cols - 1) * d.step + 2, y1 = d.gy + (rows - 1) * d.step + 3;
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) plaza.set(`${x},${y}`, d.plaza);
    districtBoxes.push({ key, name: d.name, x0, y0, x1, y1 });
  }
  // Town square around the hall.
  for (let x = TOWN_HALL.gx - 2; x <= TOWN_HALL.gx + TOWN_HALL.size + 1; x++) {
    for (let y = TOWN_HALL.gy - 2; y <= TOWN_HALL.gy + TOWN_HALL.size + 1; y++) plaza.set(`${x},${y}`, '#e9d2a0');
  }
  // Roads from the town square to each district (L-shaped dirt paths).
  const cx = TOWN_HALL.gx + 1, cy = TOWN_HALL.gy + 1;
  for (const box of districtBoxes) {
    const tx = Math.round((box.x0 + box.x1) / 2), ty = Math.round((box.y0 + box.y1) / 2);
    for (let x = Math.min(cx, tx); x <= Math.max(cx, tx); x++) if (!plaza.has(`${x},${cy}`)) plaza.set(`${x},${cy}`, '#d9b878');
    for (let y = Math.min(cy, ty); y <= Math.max(cy, ty); y++) if (!plaza.has(`${tx},${y}`)) plaza.set(`${tx},${y}`, '#d9b878');
  }
  // Bounds of everything, plus a grass margin.
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const k of plaza.keys()) {
    const [x, y] = k.split(',').map(Number);
    minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
  }
  const M = 4;
  const grid = { x0: minX - M, y0: minY - M, x1: maxX + M, y1: maxY + M };
  // Trees on free grass.
  const rand = rng(7);
  const trees = [];
  for (let x = grid.x0; x <= grid.x1; x++) {
    for (let y = grid.y0; y <= grid.y1; y++) {
      if (plaza.has(`${x},${y}`)) continue;
      const edge = x < grid.x0 + 2 || x > grid.x1 - 2 || y < grid.y0 + 2 || y > grid.y1 - 2;
      if (rand() < (edge ? 0.45 : 0.06)) trees.push({ gx: x, gy: y, size: 0.8 + rand() * 0.5, tone: rand() });
    }
  }
  return { plots, plaza, trees, grid, districtBoxes };
}
