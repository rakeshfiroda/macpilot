// Starts a throwaway PostgreSQL with the local Supabase shim + all migrations for
// integration tests, and exposes its URL as TEST_DATABASE_URL.
import { execFileSync } from 'node:child_process';
import { chownSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

const root = resolve(here, '../../../..');

function pgBin(): string {
  for (const c of [process.env.PGBIN, '/usr/lib/postgresql/16/bin', '/usr/lib/postgresql/17/bin']) {
    if (c && existsSync(join(c, 'initdb'))) return c;
  }
  return execFileSync('pg_config', ['--bindir']).toString().trim();
}

export default function setup() {
  const bin = pgBin();
  const dir = mkdtempSync(join(tmpdir(), 'macpilot-pg-'));
  const port = String(55000 + Math.floor(Math.random() * 5000));
  const asRoot = process.getuid?.() === 0;
  const run = (cmd: string, args: string[]) => {
    if (asRoot) execFileSync('runuser', ['-u', 'postgres', '--', cmd, ...args], { stdio: 'pipe' });
    else execFileSync(cmd, args, { stdio: 'pipe' });
  };
  if (asRoot) {
    try {
      execFileSync('id', ['postgres'], { stdio: 'pipe' });
    } catch {
      execFileSync('useradd', ['-r', 'postgres']);
    }
    const uid = Number(execFileSync('id', ['-u', 'postgres']).toString());
    chownSync(dir, uid, uid);
  }
  run(join(bin, 'initdb'), ['-D', join(dir, 'data'), '-U', 'postgres', '-A', 'trust']);
  run(join(bin, 'pg_ctl'), [
    '-D',
    join(dir, 'data'),
    '-o',
    `-p ${port} -k ${dir} -c listen_addresses=127.0.0.1`,
    '-l',
    join(dir, 'log'),
    '-w',
    'start',
  ]);
  const psql = (file: string) =>
    execFileSync(
      'psql',
      [
        '-h',
        '127.0.0.1',
        '-p',
        port,
        '-U',
        'postgres',
        '-d',
        'postgres',
        '-v',
        'ON_ERROR_STOP=1',
        '-q',
        '-f',
        file,
      ],
      { stdio: 'pipe' },
    );
  psql(join(root, 'supabase/tests/00_local_supabase_shim.sql'));
  for (const f of readdirSync(join(root, 'supabase/migrations')).sort())
    psql(join(root, 'supabase/migrations', f));
  process.env.TEST_DATABASE_URL = `postgres://postgres@127.0.0.1:${port}/postgres`;
  return () => {
    try {
      run(join(bin, 'pg_ctl'), ['-D', join(dir, 'data'), '-m', 'immediate', 'stop']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
}
