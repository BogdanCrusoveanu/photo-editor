// Refreshes `backend/.sqlx`, which lets sqlx check queries without a database.
// With `--check`, changes nothing and fails if `backend/.sqlx` is out of date.

import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
if (args.some((arg) => arg !== '--check')) {
  console.error('usage: node scripts/db-prepare.mjs [--check]');
  process.exit(2);
}
const check = args.length > 0;

const backend = fileURLToPath(new URL('../backend/', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'photo-editor-db-'));
// The URL is percent-decoded, so a literal `%` or `?` in the path has to be encoded.
const path = join(dir, 'app.db').replaceAll('%', '%25').replaceAll('?', '%3F');
const env = { ...process.env, DATABASE_URL: `sqlite:${path}` };

/** Runs `cargo sqlx`, shows its output and returns it. Throws if the command fails. */
function sqlx(...command) {
  const result = spawnSync('cargo', ['sqlx', ...command], {
    cwd: backend,
    env,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  process.stdout.write(result.stdout);
  process.stderr.write(result.stderr);
  if (result.status !== 0) throw new Error(`cargo sqlx ${command.join(' ')} failed`);
  return result.stdout + result.stderr;
}

try {
  sqlx('database', 'setup');
  const output = sqlx('prepare', ...(check ? ['--check'] : []), '--', '--all-targets');
  // sqlx only warns about files of queries that no longer exist.
  if (check && output.includes('potentially unused queries')) {
    throw new Error('.sqlx has unused queries: run node scripts/db-prepare.mjs');
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
