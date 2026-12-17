// One-click start: opens the village in your browser, starting the server first if
// it isn't running yet. On Windows the server runs in a minimized window titled
// "clawd-village server": close that window to stop it.
//   node launch.mjs          (start-village.cmd and the desktop shortcut run this)
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.CLAWD_VILLAGE_PORT || 4321);
const PAGE = `http://localhost:${PORT}/`;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const WIN = process.platform === 'win32';

// 'ours' if clawd-village answers on the port, 'other' if something else does,
// 'slow' if something accepts the connection but doesn't answer in time (maybe us,
// busy), 'none' if nothing is listening. Reads only the start of the reply: our
// snapshot always begins with {"buildings":
export function probe(port = PORT, timeoutMs = 1500) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    const req = http.get({ host: '127.0.0.1', port, path: '/api/state', headers: { Host: `localhost:${port}` }, timeout: timeoutMs }, (res) => {
      if (res.statusCode !== 200) { res.destroy(); finish('other'); return; }
      let head = '';
      res.setEncoding('utf8');
      res.on('data', (c) => {
        head += c;
        if (head.length >= 14) { finish(head.startsWith('{"buildings":') ? 'ours' : 'other'); req.destroy(); }
      });
      res.on('end', () => finish(head.startsWith('{"buildings":') ? 'ours' : 'other'));
      res.on('error', () => finish('other'));
    });
    req.on('timeout', () => { finish('slow'); req.destroy(); });
    req.on('error', () => finish('none'));
  });
}

// Errors also go to a message box on Windows: the shortcut runs minimized, so a
// console message alone could go unseen.
function fail(lines) {
  for (const l of lines) console.error(l);
  if (WIN) {
    spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      "Add-Type -AssemblyName PresentationFramework; [void][System.Windows.MessageBox]::Show($env:CV_MSG, 'Clawd Village')"],
    { env: { ...process.env, CV_MSG: lines.join('\n') }, windowsHide: true });
  }
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const q = (s) => `"${s}"`; // for cmd.exe; our paths never contain quotes

function startServer() {
  if (WIN && !HERE.includes('%')) {
    // `start` gives the server its own minimized console window, so it outlives
    // this launcher and you can stop it by closing that window.
    spawn('cmd.exe', ['/d', '/c', 'start', q('clawd-village server'), '/min', q(process.execPath), q(path.join(HERE, 'server.js'))],
      { cwd: HERE, detached: true, stdio: 'ignore', windowsVerbatimArguments: true, windowsHide: true }).unref();
    return null;
  }
  if (WIN) {
    // cmd.exe would expand %…% in the folder path, so start node directly; Windows
    // gives it its own (not minimized) console window.
    spawn(process.execPath, [path.join(HERE, 'server.js')], { cwd: HERE, detached: true, stdio: 'ignore' }).unref();
    return null;
  }
  const log = path.join(os.tmpdir(), 'clawd-village.log');
  const fd = fs.openSync(log, 'a');
  spawn(process.execPath, [path.join(HERE, 'server.js')], { cwd: HERE, detached: true, stdio: ['ignore', fd, fd] }).unref();
  return log;
}

function openBrowser(url) {
  const [cmd, args, extra] = WIN
    ? ['cmd.exe', ['/d', '/c', 'start', '""', url], { windowsVerbatimArguments: true, windowsHide: true }]
    : process.platform === 'darwin' ? ['open', [url], {}] : ['xdg-open', [url], {}];
  spawn(cmd, args, { detached: true, stdio: 'ignore', ...extra }).unref();
}

const PORT_IN_USE = [`Port ${PORT} is in use by another program.`,
  'Close it, or pick another port: set CLAWD_VILLAGE_PORT=4322 (and use the same for npm start).'];

async function main() {
  if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) fail([`CLAWD_VILLAGE_PORT must be a port number (1-65535), not "${process.env.CLAWD_VILLAGE_PORT}".`]);
  let state = await probe();
  // A busy server can be slow to answer: give it a few more seconds before deciding.
  for (let i = 0; i < 4 && (state === 'slow' || state === 'other'); i++) {
    await sleep(1000);
    state = await probe();
  }
  if (state === 'other') fail(PORT_IN_USE);
  if (state === 'slow') fail([`Something on port ${PORT} accepts connections but doesn't answer.`, 'If it is a stuck clawd-village server, close its window and try again.']);
  if (state === 'none') {
    console.log('Starting the clawd-village server…');
    const log = startServer();
    const until = Date.now() + 20_000;
    while (state !== 'ours' && state !== 'other' && Date.now() < until) {
      await sleep(300);
      state = await probe();
    }
    if (state === 'other') fail(PORT_IN_USE); // something else grabbed the port first
    if (state !== 'ours') {
      fail(['The clawd-village server did not start within 20 seconds.',
        WIN ? 'Look for its window on the taskbar to see the error.' : `See ${log} for the error.`]);
    }
    if (log) console.log(`Server running in the background (log: ${log}). Stop it with: pkill -f clawd-village/server.js`);
  }
  openBrowser(PAGE);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
