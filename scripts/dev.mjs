import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function localCli(packageName) {
  const directory = resolve(projectRoot, 'node_modules', packageName);
  const manifest = JSON.parse(readFileSync(resolve(directory, 'package.json'), 'utf8'));
  const executable = typeof manifest.bin === 'string'
    ? manifest.bin : manifest.bin?.[packageName];
  if (!executable) throw new Error('Missing local CLI: ' + packageName);
  const filename = resolve(directory, executable);
  if (!existsSync(filename)) throw new Error('CLI file missing: ' + packageName);
  return filename;
}

import { spawn } from 'node:child_process';

const procs = [
  spawn(process.execPath, [localCli('tsx'), 'watch', 'server/index.ts'], { stdio: 'inherit', cwd: projectRoot, env: { ...process.env, NODE_ENV: 'development' } }),
  spawn(process.execPath, [localCli('vite'), '--host', '127.0.0.1'], { stdio: 'inherit', cwd: projectRoot, env: { ...process.env, NODE_ENV: 'development' } })
];
const stop = () => { for (const p of procs) { try { p.kill('SIGTERM'); } catch {} } process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const p of procs) p.on('exit', (code) => { if (code !== 0 && code !== null) { stop(); process.exitCode = code; } });
