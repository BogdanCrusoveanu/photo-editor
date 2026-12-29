// Runs every check and prints one line per passed check, and the end of the output of a failed one.
// `be` or `fe` checks one side only.

import { spawn } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';

const TAIL_LINES = 60;

const args = process.argv.slice(2);
if (args.length > 1 || args.some((arg) => arg !== 'be' && arg !== 'fe')) {
  console.error('usage: node scripts/check.mjs [be|fe]');
  process.exit(2);
}

// The drive letter as Windows has it. Some editors open a project as `d:\`, and Vitest then loads
// itself twice, under both spellings, and every test fails.
const root = fileURLToPath(new URL('../', import.meta.url)).replace(/^[a-z]:/, (drive) =>
  drive.toUpperCase(),
);
const backend = join(root, 'backend');
const frontend = join(root, 'frontend');
const generated = join(frontend, 'src/lib/api/generated');

// Colour codes would only make the output longer.
const env = { ...process.env, NO_COLOR: '1', CARGO_TERM_COLOR: 'never' };
delete env.FORCE_COLOR;

let failed = false;

function report(name, started, ok, output = '') {
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} (${seconds}s)`);
  if (ok) return;
  failed = true;
  const lines = stripVTControlCharacters(output).trimEnd().split(/\r?\n/);
  // One call, so that the output of checks running in parallel cannot mix.
  console.log(lines.slice(-TAIL_LINES).join('\n'));
}

/** Runs a command line through the shell, which finds `npm.cmd` on Windows. */
function execute(command, cwd) {
  return new Promise((resolve) => {
    const child = spawn(command, { cwd, env, shell: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8');
      stream.on('data', (text) => (output += text));
    }
    child.on('error', (error) => resolve({ ok: false, output: error.message }));
    child.on('close', (code) => resolve({ ok: code === 0, output }));
  });
}

async function step(name, command, cwd) {
  const started = Date.now();
  const { ok, output } = await execute(command, cwd);
  report(name, started, ok, output);
}

/** The content of every generated type, by file name. Line endings differ between checkouts. */
function readGenerated() {
  let names;
  try {
    names = readdirSync(generated, { recursive: true }).filter((name) => name.endsWith('.ts'));
  } catch (error) {
    if (error.code === 'ENOENT') return new Map();
    throw error;
  }
  return new Map(
    names.map((name) => [name, readFileSync(join(generated, name), 'utf8').replaceAll('\r\n', '\n')]),
  );
}

async function testBackend() {
  const before = readGenerated();
  await step('be test', 'cargo test', backend);

  const started = Date.now();
  const after = readGenerated();
  const changed = [...new Set([...before.keys(), ...after.keys()])].filter(
    (name) => before.get(name) !== after.get(name),
  );
  report(
    'be types',
    started,
    changed.length === 0,
    `cargo test changed these files in frontend/src/lib/api/generated, commit them:\n${changed.sort().join('\n')}`,
  );
}

// One after another: they share the build lock.
async function checkBackend() {
  await step('be fmt', 'cargo fmt --check', backend);
  await step('be clippy', 'cargo clippy --all-targets -- -D warnings', backend);
  await testBackend();
  await step('be sqlx', 'node ../scripts/db-prepare.mjs --check', backend);
}

async function checkFrontend() {
  await Promise.all([
    step('fe check', 'npm run check', frontend),
    step('fe lint', 'npm run lint', frontend),
    step('fe test', 'npm test', frontend),
  ]);
  // After `check`, because both write `.svelte-kit`.
  await step('fe build', 'npm run build', frontend);
}

const sides = { be: checkBackend, fe: checkFrontend };
await Promise.all((args.length ? args : Object.keys(sides)).map((side) => sides[side]()));

console.log(failed ? 'Some checks failed.' : 'All checks passed.');
process.exitCode = failed ? 1 : 0;
