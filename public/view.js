// Remembers the camera (pan and zoom) between visits, in this browser only.
const KEY = 'clawd-village.camera';

// Returns { x, y, zoom } if `saved` is a usable view of a map with these bounds,
// else null (missing, garbled, or looking at empty space after the map changed).
// Pure, for tests.
export function usableView(saved, bounds) {
  if (!saved || typeof saved !== 'object') return null;
  const { x, y, zoom } = saved;
  if (![x, y, zoom].every(Number.isFinite)) return null;
  if (zoom < 0.3 || zoom > 2.5) return null;
  const padX = (bounds.x1 - bounds.x0) * 0.1;
  const padY = (bounds.y1 - bounds.y0) * 0.1;
  if (x < bounds.x0 - padX || x > bounds.x1 + padX || y < bounds.y0 - padY || y > bounds.y1 + padY) return null;
  return { x, y, zoom };
}

export function loadView(bounds) {
  try { return usableView(JSON.parse(localStorage.getItem(KEY)), bounds); } catch { return null; }
}

let lastSaved = '';
export function saveView(cam) {
  const v = JSON.stringify({ x: Math.round(cam.x), y: Math.round(cam.y), zoom: Math.round(cam.zoom * 1000) / 1000 });
  if (v === lastSaved) return;
  lastSaved = v;
  try { localStorage.setItem(KEY, v); } catch {}
}
