import { execSync } from 'node:child_process';
import { basename } from 'node:path';
import { config } from 'dotenv';
import pg from 'pg';

config({ path: '../../.env', quiet: true });

/** У каждого файла тестов своя база `*_test_<файл>`, поэтому файлы идут одновременно и не мешают друг другу. */
export function databaseFor(file: string) {
  const url = process.env.TEST_DATABASE_URL;
  if (!url || !/_test(\?|$)/.test(url)) throw new Error('TEST_DATABASE_URL должен указывать на базу с именем *_test');
  return url.replace(/_test(\?|$)/, `_test_${basename(file).split('.')[0]}$1`);
}

export default async function setup() {
  const admin = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
  await admin.connect();
  for (const file of ['api', 'notifications', 'ai', 'security', 'regressions']) {
    const url = databaseFor(file);
    const name = new URL(url).pathname.slice(1);
    if (!(await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [name])).rowCount) await admin.query(`CREATE DATABASE "${name}"`);
    execSync('npx prisma migrate deploy', { cwd: '../../packages/db', env: { ...process.env, DATABASE_URL: url }, stdio: 'pipe' });
  }
  await admin.end();
}
