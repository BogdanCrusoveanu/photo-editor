// Stops a backend and Vite of this project that are still running, then starts them again.
// A port held by any other program is left alone.

import { execFileSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const PORTS = [3000, 5173];
const WAIT_MS = 5000;

const windows = process.platform === 'win32';

/** Paths are compared with one kind of slash, and on Windows without regard to capitals. */
const plain = (text) => (windows ? text.toLowerCase() : text).replaceAll('\\', '/');
const root = plain(fileURLToPath(new URL('../', import.meta.url)));

const run = (command, args) => execFileSync(command, args, { encoding: 'utf8' }).trim();

/** The ids of the processes that listen on the port. */
function listeners(port) {
  let output;
  try {
    output = windows
      ? run('powershell', [
          '-NoProfile',
          '-Command',
          `Get-NetTCPConnection -State Listen -LocalPort ${port} -ErrorAction SilentlyContinue | ForEach-Object OwningProcess; exit 0`,
        ])
      : run('lsof', ['-t', `-iTCP:${port}`, '-sTCP:LISTEN']);
  } catch (error) {
    // lsof ends with 1 when it finds nothing.
    if (!windows && error.status === 1) return [];
    throw error;
  }
  return [...new Set(output.split(/\s+/).filter(Boolean).map(Number))];
}

/** The program file and the command line of a process. */
function describe(pid) {
  if (!windows) return run('ps', ['-o', 'command=', '-p', String(pid)]);
  return run('powershell', [
    '-NoProfile',
    '-Command',
    `$p = Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}'; "$($p.ExecutablePath) $($p.CommandLine)"`,
  ]);
}

const found = PORTS.flatMap((port) =>
  listeners(port).map((pid) => ({ port, pid, command: describe(pid) })),
);
const others = found.filter(({ command }) => !plain(command).includes(root));
if (others.length > 0) {
  for (const { port, pid, command } of others) {
    console.error(`Port ${port} is used by another program (process ${pid}): ${command}`);
  }
  console.error('Nothing was stopped. Close that program, then try again.');
  process.exit(1);
}

for (const { port, pid } of found) {
  console.log(`Stopping process ${pid} on port ${port}`);
  try {
    process.kill(pid);
  } catch (error) {
    // It ended in the meantime.
    if (error.code !== 'ESRCH') throw error;
  }
}

const deadline = Date.now() + WAIT_MS;
while (PORTS.some((port) => listeners(port).length > 0)) {
  if (Date.now() > deadline) {
    console.error('The ports did not become free.');
    process.exit(1);
  }
  await sleep(200);
}

await import('./dev.mjs');
