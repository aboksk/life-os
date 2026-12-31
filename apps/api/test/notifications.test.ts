import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { CONFIG, PlannerService, SenderService, start, TelegramBot, type Harness, type Json } from './helpers.js';

let t: Harness;
let sender: Json, planner: Json, bot: Json, config: Json;
const realFetch = globalThis.fetch;
beforeAll(async () => {
  t = await start();
  sender = t.app.get(SenderService, { strict: false });
  planner = t.app.get(PlannerService, { strict: false });
  bot = t.app.get(TelegramBot, { strict: false });
  config = t.app.get(CONFIG);
});
afterAll(() => t.close());
beforeEach(async () => { await t.db.user.deleteMany(); t.at('2026-12-07T07:45'); });
afterEach(() => { globalThis.fetch = realFetch; vi.restoreAllMocks(); });

const quiet = { morningTime: null, eveningTime: null, weeklyReport: false };
const sent = (kind?: string) => t.db.notification.findMany({ where: { status: 'sent', ...(kind && { kind }) }, orderBy: { sentAt: 'asc' } });
const habit = (u: Json, extra: object = {}) => u.post('/habits', { title: 'Code', targetMinutes: 60, reminderTime: '19:00', schedule: { type: 'daily' }, ...extra }).then((r: Json) => r.body);

/** Подменяет внешние адреса, не трогая запросы тестов к самому API. */
function external(reply: (url: string, body: Json) => Response | Promise<Response>) {
  const calls: { url: string; body: Json }[] = [];
  globalThis.fetch = ((url: string, init: RequestInit) => {
    if (String(url).startsWith('http://127.0.0.1')) return realFetch(url, init);
    const body = JSON.parse(String(init.body));
    calls.push({ url: String(url), body });
    return Promise.resolve(reply(String(url), body));
  }) as typeof fetch;
  return calls;
}

describe('очередь', () => {
  it('два процесса и повторный план дают ровно одно напоминание', async () => {
    const u = await t.user();
    await u.patch('/me/notifications', quiet);
    await habit(u);
    await Promise.all([planner.replan(u.id), planner.replan(u.id), planner.replan(u.id)]);
    t.at('2026-12-07T19:00');
    await Promise.all([sender.tick(), sender.tick(), sender.tick()]);
    await planner.replan(u.id);
    await sender.tick();
    expect(await sent()).toHaveLength(1);
    const inbox = (await u.get('/notifications')).body;
    expect(inbox).toMatchObject({ unread: 1, items: [{ title: 'Code', body: '60 min planned. Just start with 15 minutes.' }] });
    await u.post('/notifications/read');
    expect((await u.get('/notifications')).body.unread).toBe(0);
  });
  it('отмеченное дело не напоминает о себе', async () => {
    const u = await t.user();
    await u.patch('/me/notifications', quiet);
    const h = await habit(u);
    await u.put(`/habits/${h.id}/logs/2026-12-07`, { status: 'completed' });
    t.at('2026-12-07T19:00');
    await sender.tick();
    expect(await sent()).toEqual([]);
  });
  it('утро, вечер и недельный отчёт', async () => {
    const u = await t.user();
    const h = await habit(u, { reminderTime: null });
    t.at('2026-12-07T08:30');
    await sender.tick();
    t.at('2026-12-07T20:00');
    await u.put(`/habits/${h.id}/logs/2026-12-07`, { status: 'completed' });
    t.at('2026-12-07T21:00');
    await sender.tick();
    expect((await sent()).map((n: Json) => [n.kind, n.body])).toEqual([
      ['morning', '1 activity planned today. Start with the most important one: Code.'], ['evening', '1 of 1 done. Today’s plan is complete.'],
    ]);
    t.at('2026-12-13T12:00');
    await planner.replan(u.id);
    t.at('2026-12-14T08:36');
    await sender.tick();
    expect((await sent('weekly'))[0].body).toBe('You completed 1 of 7 planned activities last week.');
  });
  it('тихие часы откладывают задачу до утра, а привычку вчерашнего дня гасят', async () => {
    const u = await t.user();
    await u.patch('/me/notifications', { ...quiet, quietStart: '18:00', quietEnd: '08:00' });
    await habit(u);
    await u.post('/tasks', { title: 'Pay rent', remindAt: '2026-12-07T19:30' });
    t.at('2026-12-07T19:31');
    await sender.tick();
    expect(await sent()).toEqual([]);
    expect(await t.db.notification.findFirst({ where: { kind: 'habit', occurrenceDate: new Date('2026-12-07') } })).toMatchObject({ status: 'suppressed', reason: 'quiet_hours' });
    t.at('2026-12-08T08:00');
    await sender.tick();
    expect((await sent()).map((n: Json) => n.title)).toEqual(['Pay rent']);
  });
  it('дневной лимит и просроченные напоминания', async () => {
    const u = await t.user();
    await u.patch('/me/notifications', { ...quiet, dailyLimit: 1 });
    await habit(u, { title: 'A' });
    await habit(u, { title: 'B' });
    t.at('2026-12-07T19:00');
    await sender.tick();
    expect(await sent()).toHaveLength(1);
    t.at('2026-12-08T22:00');
    await sender.tick();
    expect(await t.db.notification.count({ where: { reason: 'expired' } })).toBe(2);
  });
  it('повтор один, только по желанию, и умолкает после трёх игнорирований', async () => {
    const u = await t.user();
    await u.patch('/me/notifications', { ...quiet, followUps: true, followUpMinutes: 60 });
    await habit(u);
    for (let d = 7; d <= 10; d++) {
      const day = `2026-12-${String(d).padStart(2, '0')}`;
      t.at(`${day}T12:00`); await planner.replan(u.id);
      t.at(`${day}T19:00`); await sender.tick();
      t.at(`${day}T20:00`); await sender.tick(); await sender.tick();
    }
    expect(await sent('followup')).toHaveLength(3);
    expect(await t.db.notification.count({ where: { reason: 'follow_ups_ignored' } })).toBe(1);
  });
  it('систематически игнорируемое напоминание предлагается сменить', async () => {
    const u = await t.user();
    await u.patch('/me/notifications', quiet);
    const h = await habit(u);
    for (let d = 7; d <= 11; d++) { t.at(`2026-12-${String(d).padStart(2, '0')}T12:00`); await planner.replan(u.id); t.at(`2026-12-${String(d).padStart(2, '0')}T19:00`); await sender.tick(); }
    t.at('2026-12-12T09:00');
    expect((await u.get('/today')).body.ignoredReminders).toEqual([{ habitId: h.id, title: 'Code', sent: 5, acted: 0 }]);
  });
  it('упавший процесс: своё восстанавливается, внешнее не дублируется', async () => {
    const u = await t.user();
    await u.patch('/me/notifications', quiet);
    await habit(u);
    const row = await t.db.notification.findFirstOrThrow({ where: { userId: u.id } });
    const { id: _, ...copy } = row;
    await t.db.notification.create({ data: { ...copy, channel: 'telegram', dedupeKey: 'x' } });
    await t.db.notification.updateMany({ where: { occurrenceDate: row.occurrenceDate }, data: { status: 'sending', leaseUntil: new Date('2026-12-07T14:02:00Z'), attemptCount: 1 } });
    t.at('2026-12-07T19:03');
    await sender.tick();
    expect((await t.db.notification.findMany({ where: { occurrenceDate: row.occurrenceDate }, orderBy: { channel: 'asc' } })).map((n: Json) => n.status)).toEqual(['sent', 'unknown']);
  });
  it('смена часового пояса переносит напоминания', async () => {
    const u = await t.user();
    await u.patch('/me/notifications', quiet);
    await habit(u);
    await u.patch('/me/settings', { timezone: 'Europe/Berlin' });
    const first = await t.db.notification.findFirstOrThrow({ where: { userId: u.id }, orderBy: { scheduledAt: 'asc' } });
    expect(first.scheduledAt.toISOString()).toBe('2026-12-07T18:00:00.000Z');
  });
});

describe('внешние каналы', () => {
  it('ненастроенный канал нельзя ни привязать, ни выбрать', async () => {
    const u = await t.user();
    expect((await u.post('/notifications/channels/telegram/link')).body.error.code).toBe('channel_not_configured');
    expect((await u.patch('/me/notifications', { channel: 'whatsapp' })).body.error.code).toBe('channel_not_linked');
    expect((await u.get('/notifications/channels')).body.channels.find((c: Json) => c.channel === 'whatsapp')).toMatchObject({ configured: false, linked: false });
  });
  it('Telegram: привязка кодом, отправка, повтор после 429, /stop', async () => {
    Object.assign(config, { TELEGRAM_BOT_TOKEN: 'test', TELEGRAM_BOT_USERNAME: 'lifeos_bot' });
    const u = await t.user();
    await u.patch('/me/notifications', quiet);
    await habit(u);
    const { url } = (await u.post('/notifications/channels/telegram/link')).body;
    const code = new URL(url).searchParams.get('start')!;
    expect(await bot.handle('42', `/start ${code}`)).toContain('Done');
    expect(await bot.handle('43', `/start ${code}`)).toContain('expired');
    expect((await u.get('/me')).body.notifications.channel).toBe('telegram');
    let first = true;
    const calls = external(() => {
      const res = first ? Response.json({ ok: false, description: 'slow down' }, { status: 429 }) : Response.json({ ok: true, result: { message_id: 7 } });
      first = false;
      return res;
    });
    t.at('2026-12-07T19:00'); await sender.tick();
    t.at('2026-12-07T19:02'); await sender.tick(); await sender.tick();
    expect(calls).toHaveLength(2);
    expect(calls[1]!.body).toMatchObject({ chat_id: '42', text: expect.stringContaining('Code') });
    expect(await t.db.notification.findFirst({ where: { channel: 'telegram', status: 'sent' } })).not.toBeNull();
    await bot.handle('42', '/stop');
    expect((await u.get('/me')).body.notifications.channel).toBe('in_app');
  });
  it('обрыв ответа не приводит к дублю', async () => {
    Object.assign(config, { TELEGRAM_BOT_TOKEN: 'test', TELEGRAM_BOT_USERNAME: 'lifeos_bot' });
    const u = await t.user();
    await u.patch('/me/notifications', quiet);
    await habit(u);
    await t.db.userChannel.create({ data: { userId: u.id, channel: 'telegram', address: '9' } });
    await u.patch('/me/notifications', { channel: 'telegram' });
    const calls = external(() => { throw new TypeError('socket hang up'); });
    t.at('2026-12-07T19:00'); await sender.tick();
    t.at('2026-12-07T19:30'); await sender.tick();
    expect(calls).toHaveLength(1);
    expect(await t.db.notification.findFirst({ where: { channel: 'telegram', status: 'unknown' } })).not.toBeNull();
  });
  it('WhatsApp: согласие через подписанный webhook и отправка шаблона', async () => {
    Object.assign(config, { WHATSAPP_TOKEN: 'tok', WHATSAPP_PHONE_NUMBER_ID: '1', WHATSAPP_PHONE_NUMBER: '+7 700 000 00 00', WHATSAPP_APP_SECRET: 'secret', WHATSAPP_VERIFY_TOKEN: 'v' });
    const u = await t.user();
    await u.patch('/me/notifications', quiet);
    await habit(u);
    const { url } = (await u.post('/notifications/channels/whatsapp/link')).body;
    const event = (body: string) => ({ entry: [{ changes: [{ value: { messages: [{ from: '77001112233', text: { body } }] } }] }] });
    const hook = (payload: object, secret: string) => t.client().request('POST', '/webhooks/whatsapp', payload, { 'x-hub-signature-256': `sha256=${createHmac('sha256', secret).update(JSON.stringify(payload)).digest('hex')}` });
    const link = event(new URL(url).searchParams.get('text')!);
    expect((await hook(link, 'wrong')).status).toBe(403);
    expect((await hook(link, 'secret')).status).toBe(200);
    expect((await u.get('/me')).body.notifications.channel).toBe('whatsapp');
    const calls = external(() => Response.json({ messages: [{ id: 'wamid.1' }] }));
    t.at('2026-12-07T19:00'); await sender.tick();
    expect(calls[0]!.body).toMatchObject({ to: '77001112233', type: 'template', template: { name: 'lifeos_reminder', language: { code: 'en' } } });
    await hook(event('STOP'), 'secret');
    expect((await u.get('/me')).body.notifications.channel).toBe('in_app');
  });
  it('push принимает только адреса известных сервисов', async () => {
    const u = await t.user();
    const sub = (endpoint: string) => u.post('/notifications/push', { endpoint, keys: { p256dh: 'a', auth: 'b' } }).then((r: Json) => r.status);
    expect(await sub('https://169.254.169.254/latest')).toBe(400);
    expect(await sub('https://fcm.googleapis.com.evil.test/x')).toBe(400);
    expect(await sub('https://fcm.googleapis.com/fcm/send/abc')).toBe(204);
  });
});
