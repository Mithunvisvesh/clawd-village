// Makes a "Clawd Village" shortcut on your Windows desktop that runs
// start-village.cmd (minimized, with the Clawd icon). Run it once:
//   npm run shortcut                 (or: node scripts/make-shortcut.mjs [folder])
// The optional folder puts the shortcut somewhere other than the desktop.
// To remove it, delete the shortcut; nothing else is installed.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

if (process.platform !== 'win32') {
  console.error('The desktop shortcut is for Windows. Elsewhere, run: node launch.mjs');
  process.exit(1);
}

// Paths go in through environment variables, so nothing needs quoting.
const ps = `
$ErrorActionPreference = 'Stop'
$dir = if ($env:CV_DIR) { $env:CV_DIR } else { [Environment]::GetFolderPath('Desktop') }
$lnk = Join-Path $dir 'Clawd Village.lnk'
$s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
$s.TargetPath = $env:CV_TARGET
$s.WorkingDirectory = $env:CV_ROOT
$s.IconLocation = $env:CV_ICON + ',0'
$s.WindowStyle = 7
$s.Description = 'Open Clawd Village (starts its server if needed)'
$s.Save()
Write-Output $lnk
`;
const icon = path.join(ROOT, 'public', 'favicon.ico');
if (!fs.existsSync(icon)) {
  console.error('public/favicon.ico is missing: run node scripts/make-icon.mjs first.');
  process.exit(1);
}
const res = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
  encoding: 'utf8',
  env: { ...process.env, CV_DIR: process.argv[2] ? path.resolve(process.argv[2]) : '', CV_TARGET: path.join(ROOT, 'start-village.cmd'), CV_ROOT: ROOT, CV_ICON: icon },
});
if (res.status !== 0) {
  console.error('Could not make the shortcut:', (res.stderr || res.error?.message || '').trim());
  process.exit(1);
}
console.log(`Made ${res.stdout.trim()}. Double-click it to open the village.`);
