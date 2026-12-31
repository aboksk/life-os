import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

// scrypt из Node: без нативной сборки. Параметры по рекомендации OWASP (64 МБ, p = 2).
const N = 2 ** 16, r = 8, p = 2, KEY = 32;

const derive = (password: string, salt: Buffer, n: number, rr: number, pp: number) =>
  new Promise<Buffer>((resolve, reject) => {
    scrypt(password.normalize('NFKC'), salt, KEY, { N: n, r: rr, p: pp, maxmem: 256 * n * rr }, (e, k) => (e ? reject(e) : resolve(k)));
  });

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await derive(password, salt, N, r, p);
  return ['scrypt', N, r, p, salt.toString('base64'), key.toString('base64')].join('$');
}

export async function verifyPassword(password: string, stored: string) {
  const [, n, rr, pp, salt, key] = stored.split('$');
  if (!n || !rr || !pp || !salt || !key) return false;
  const expected = Buffer.from(key, 'base64');
  const actual = await derive(password, Buffer.from(salt, 'base64'), +n, +rr, +pp);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
