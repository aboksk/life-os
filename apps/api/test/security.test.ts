import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CONFIG, SenderService, start, TelegramBot, type Harness } from './helpers.js';

let t: Harness;
let config: Record<string, unknown>;
beforeAll(async () => { t = await start(); config = t.app.get(CONFIG); });
afterAll(() => t.close());

describe('находки аудита безопасности', () => {
  it('даты за краем календаря отклоняются, а не вешают сервер', async () => {
    const u = await t.user();
    for (const date of ['9999-12-31', '0000-01-01', '1999-12-31', '2101-01-01']) expect((await u.get(`/analytics?period=month&date=${date}`)).status).toBe(400);
    expect((await u.get('/analytics?period=month&date=2100-12-31')).status).toBe(200);
  });

  it('с кодом приглашения чужие не регистрируются', async () => {
    config.INVITE_CODE = 'sea-chart';
    const body = { email: 'friend@example.test', password: 'correct horse battery', timezone: 'UTC' };
    expect((await t.client().get('/auth/options')).body).toEqual({ inviteRequired: true });
    expect((await t.client().post('/auth/register', body)).body.error.code).toBe('invite_required');
    expect((await t.client().post('/auth/register', { ...body, invite: 'nope' })).status).toBe(403);
    expect((await t.client().post('/auth/register', { ...body, invite: 'sea-chart' })).status).toBe(201);
    config.INVITE_CODE = '';
  });

  it('на https без кода и без явного разрешения регистрация закрыта', async () => {
    config.WEB_ORIGIN = 'https://life.example';
    expect((await t.client().post('/auth/register', { email: 'x@example.test', password: 'correct horse battery' })).status).toBe(403);
    config.OPEN_REGISTRATION = true;
    expect((await t.client().post('/auth/register', { email: 'x@example.test', password: 'correct horse battery' })).status).toBe(201);
    Object.assign(config, { WEB_ORIGIN: 'http://localhost:3000', OPEN_REGISTRATION: false });
  });

  it('перебор пароля с чужого адреса не закрывает вход владельцу', async () => {
    const u = await t.user();
    const attempt = (password: string, ip: string) => t.client().request('POST', '/auth/login', { email: u.email, password }, { 'X-Forwarded-For': ip });
    for (let i = 0; i < 10; i++) expect((await attempt('wrong password', '203.0.113.7')).status).toBe(401);
    expect((await attempt('wrong password', '203.0.113.7')).status).toBe(429);
    expect((await attempt('correct horse battery', '198.51.100.2')).status).toBe(200);
  });

  it('дневной предел уведомлений не обойти датами задач', async () => {
    t.at('2026-12-07T10:00');
    const u = await t.user();
    await u.patch('/me/notifications', { dailyLimit: 2, morningTime: null, eveningTime: null });
    for (let i = 1; i <= 4; i++) await u.post('/tasks', { title: `T${i}`, dueDate: `2026-12-1${i}`, remindAt: `2026-12-07T11:0${i}` });
    t.at('2026-12-07T11:10');
    await t.app.get(SenderService, { strict: false }).tick();
    expect((await u.get('/notifications')).body.items).toHaveLength(2);
  });

  it('чужая ссылка не перехватывает подключённый чат', async () => {
    const [owner, stranger] = [await t.user(), await t.user()];
    Object.assign(config, { TELEGRAM_BOT_TOKEN: 'x', TELEGRAM_BOT_USERNAME: 'bot' });
    const bot = t.app.get(TelegramBot, { strict: false });
    const start = async (u: typeof owner) => `/start ${/[a-f0-9]{24}/.exec(JSON.stringify((await u.post('/notifications/channels/telegram/link')).body))![0]}`;
    expect(await bot.handle('42', await start(owner))).toContain(owner.email);
    expect(await bot.handle('42', await start(stranger))).toContain('/stop');
    expect((await t.db.userChannel.findFirst({ where: { address: '42' } }))!.userId).toBe(owner.id);
  });
});
