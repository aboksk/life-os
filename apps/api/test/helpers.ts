import { config } from 'dotenv';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';

import { expect } from 'vitest';
import { databaseFor } from './setup.js';

config({ path: '../../.env', quiet: true });
process.env.DATABASE_URL = databaseFor(expect.getState().testPath!);
process.env.NODE_ENV = 'test';
for (const k of ['ANTHROPIC_API_KEY', 'TELEGRAM_BOT_TOKEN', 'TELEGRAM_BOT_USERNAME', 'WHATSAPP_TOKEN', 'WHATSAPP_APP_SECRET']) process.env[k] = '';

const { createApp } = await import('../dist/app.js');
const common = await import('../dist/common/common.module.js');
export const { CONFIG } = await import('../dist/common/config.js');
export const { AiProvider } = await import('../dist/ai/provider.js');
export const { SenderService } = await import('../dist/notifications/sender.js');
export const { PlannerService } = await import('../dist/notifications/planner.js');
export const { TelegramBot } = await import('../dist/notifications/notifications.js');

export type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export async function start() {
  const app: INestApplication = await createApp({ logger: false });
  await app.listen(0);
  const base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/api/v1`;
  const clock = app.get(common.Clock);
  const db = app.get(common.DB);
  await db.user.deleteMany();

  const client = (cookie = '') => {
    const request = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
      const res = await fetch(base + path, {
        method, headers: { ...(cookie && { cookie }), ...(body !== undefined && { 'Content-Type': 'application/json' }), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      const set = res.headers.getSetCookie()[0];
      if (set) cookie = set.split(';')[0]!;
      return { status: res.status, headers: res.headers, body: (text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text) as Json };
    };
    return {
      request, get: (p: string) => request('GET', p), post: (p: string, b?: unknown) => request('POST', p, b), put: (p: string, b?: unknown) => request('PUT', p, b),
      patch: (p: string, b?: unknown) => request('PATCH', p, b), del: (p: string, b?: unknown) => request('DELETE', p, b),
    };
  };
  let n = 0;
  const user = async (extra: object = {}) => {
    const c = client();
    const res = await c.post('/auth/register', { email: `u${++n}@example.test`, password: 'correct horse battery', timezone: 'Asia/Almaty', locale: 'en', ...extra });
    if (res.status !== 201) throw new Error(JSON.stringify(res.body));
    return { ...c, id: res.body.id as string, email: res.body.email as string };
  };
  /** Время задаём местное для Алматы (UTC+5). */
  const at = (local: string) => { clock.now = () => new Date(`${local}:00+05:00`); };
  return { app, base, clock, db, client, user, at, close: () => app.close() };
}
export type Harness = Awaited<ReturnType<typeof start>>;
