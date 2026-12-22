// Runs the backend and Vite together. Ctrl+C stops both, and so does either one exiting.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const GRACE_MS = 3000;

const windows = process.platform === 'win32';
const root = fileURLToPath(new URL('../', import.meta.url));
const frontend = join(root, 'frontend');
const vite = join(frontend, 'node_modules/vite/bin/vite.js');

if (!existsSync(vite)) {
  console.error('Vite is not installed: run `npm ci` in frontend/ first.');
  process.exit(1);
}

// The output is piped, so the tools cannot see by themselves whether a terminal shows it.
const colour = process.stdout.isTTY && !process.env.NO_COLOR;
const env = {
  ...process.env,
  ...(colour ? { FORCE_COLOR: '1', CARGO_TERM_COLOR: 'always' } : { NO_COLOR: '1' }),
};

const children = [];
let stopping = false;

function start(name, command, args, cwd, extraEnv = {}) {
  const child = spawn(command, args, {
    cwd,
    env: { ...env, ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe'],
    // A process group of its own, so that everything it started can be signalled at once.
    // Windows has no groups; there, Ctrl+C reaches every process of the console by itself.
    detached: !windows,
  });
  for (const stream of [child.stdout, child.stderr]) {
    createInterface({ input: stream }).on('line', (line) => console.log(`[${name}] ${line}`));
  }
  child.on('error', (error) => {
    console.error(`[${name}] ${error.message}`);
    stop(1);
  });
  child.on('exit', (code, signal) => {
    if (stopping) return;
    console.log(`[${name}] exited with ${signal ?? code}, stopping`);
    stop(code || 1);
  });
  children.push(child);
}

const running = (child) => child.exitCode === null && child.signalCode === null;

/** Whether anything the child started is still alive. */
function alive(child) {
  if (child.pid === undefined) return false;
  if (windows) return running(child);
  try {
    process.kill(-child.pid, 0);
    return true;
  } catch {
    return false;
  }
}

function signalGroup(child, signal) {
  try {
    process.kill(-child.pid, signal);
  } catch (error) {
    // The group ended in the meantime.
    if (error.code !== 'ESRCH') throw error;
  }
}

function kill(child) {
  if (!alive(child)) return;
  if (windows) spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' });
  else signalGroup(child, 'SIGKILL');
}

/** Asks both to stop, and kills what is still running after a moment. */
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;

  if (!windows) for (const child of children) if (alive(child)) signalGroup(child, 'SIGINT');

  const deadline = Date.now() + GRACE_MS;
  const timer = setInterval(() => {
    if (children.some(alive) && Date.now() < deadline) return;
    clearInterval(timer);
    children.forEach(kill);
  }, 100);
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
  process.on(signal, () => stop(0));
}

start('be', 'cargo', ['run'], join(root, 'backend'), {
  APP_COOKIE_SECURE: 'false',
  // The default is relative to the working directory, which would be backend/.
  APP_DATA_DIR: process.env.APP_DATA_DIR || join(root, 'data'),
});
start('fe', process.execPath, [vite], frontend);
