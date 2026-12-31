// Отдельный кластер PostgreSQL в .pgdata для разработки без Docker.
// Использует установленные программы PostgreSQL и не трогает системную базу.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const action = process.argv[2] ?? 'start';
const data = resolve('.pgdata');
const port = process.env.PG_LOCAL_PORT ?? '5433';

function findBin() {
  if (process.env.PG_BIN) return process.env.PG_BIN;
  const roots = ['C:/Program Files/PostgreSQL', '/usr/lib/postgresql'];
  for (const root of roots) {
    if (!existsSync(root)) continue;
    const versions = readdirSync(root).filter((v) => Number(v) >= 15).sort((a, b) => Number(b) - Number(a));
    if (versions[0]) return join(root, versions[0], 'bin');
  }
  return '';
}

const bin = findBin();
const run = (name, args, opts = {}) => {
  const result = spawnSync(bin ? join(bin, name) : name, args, { stdio: 'inherit', ...opts });
  if (result.error) throw result.error;
  return result.status ?? 1;
};

if (action === 'stop') process.exit(run('pg_ctl', ['-D', data, '-m', 'fast', 'stop']));

if (!existsSync(join(data, 'PG_VERSION'))) {
  const pw = resolve('.pgpass.tmp');
  writeFileSync(pw, 'lifeos');
  const code = run('initdb', ['-D', data, '-U', 'lifeos', '-A', 'scram-sha-256', `--pwfile=${pw}`, '-E', 'UTF8', '--locale=C']);
  rmSync(pw);
  if (code) process.exit(code);
}
if (run('pg_ctl', ['-D', data, 'status'], { stdio: 'ignore' }) !== 0) {
  const code = run('pg_ctl', ['-D', data, '-l', join(data, 'server.log'), '-o', `-p ${port} -c listen_addresses=localhost`, '-w', 'start'], { stdio: 'ignore' });
  if (code) process.exit(code);
}
const env = { ...process.env, PGPASSWORD: 'lifeos' };
for (const db of ['lifeos', 'lifeos_test']) {
  run('createdb', ['-h', 'localhost', '-p', port, '-U', 'lifeos', db], { env, stdio: 'ignore' });
}
console.log(`PostgreSQL: localhost:${port}, базы lifeos и lifeos_test`);
