// Maps a session's working folder to a district and building in the village.
import fs from 'node:fs';
import path from 'node:path';

export const DISTRICTS = ['coding', 'research', 'content', 'outskirts'];

function split(p) {
  return String(p || '').split(/[\\/]+/).filter(Boolean);
}

function norm(p) {
  return split(p).join('/').toLowerCase();
}

// Returns { district, building, id } for a cwd.
export function placeFor(cwd, villagesRoot) {
  const rootParts = split(villagesRoot);
  const parts = split(cwd);
  const lowerParts = parts.map((s) => s.toLowerCase());
  const lowerRoot = rootParts.map((s) => s.toLowerCase());
  const inRoot = lowerRoot.length > 0 && lowerRoot.every((seg, i) => lowerParts[i] === seg);
  if (inRoot) {
    const rest = parts.slice(rootParts.length);
    const area = (rest[0] || '').toLowerCase();
    if (area === 'coding-village' && rest.length >= 3) {
      return { district: 'coding', building: rest[2], id: `coding/${rest[2].toLowerCase()}` };
    }
    if (area === 'research-village' && rest.length >= 2) {
      return { district: 'research', building: rest[1], id: `research/${rest[1].toLowerCase()}` };
    }
    if (area === 'content-village' && rest.length >= 2) {
      return { district: 'content', building: rest[1], id: `content/${rest[1].toLowerCase()}` };
    }
  }
  const name = parts.length ? parts[parts.length - 1] : 'unknown';
  const label = parts.length === 1 ? `${name} (root)` : name;
  return { district: 'outskirts', building: label, id: `outskirts/${norm(cwd) || 'unknown'}` };
}

function dirs(p) {
  try {
    return fs.readdirSync(p, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('_') && !d.name.startsWith('.'))
      .map((d) => d.name);
  } catch {
    return [];
  }
}

// Lists every Villages project so each one has a building, even with no session.
export function listVillageBuildings(villagesRoot) {
  const out = [];
  for (const group of dirs(path.join(villagesRoot, 'coding-village'))) {
    for (const proj of dirs(path.join(villagesRoot, 'coding-village', group))) {
      out.push({ district: 'coding', building: proj, id: `coding/${proj.toLowerCase()}` });
    }
  }
  for (const paper of dirs(path.join(villagesRoot, 'research-village'))) {
    out.push({ district: 'research', building: paper, id: `research/${paper.toLowerCase()}` });
  }
  for (const page of dirs(path.join(villagesRoot, 'content-village'))) {
    out.push({ district: 'content', building: page, id: `content/${page.toLowerCase()}` });
  }
  out.sort((a, b) => a.id.localeCompare(b.id));
  return out;
}
