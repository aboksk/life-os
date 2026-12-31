import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { start, type Harness, type Json } from './helpers.js';

let t: Harness;
beforeAll(async () => { t = await start(); });
afterAll(() => t.close());
beforeEach(() => t.at('2026-12-07T10:00')); // понедельник

const daily = { type: 'daily' };
const gym = { type: 'weekly_quota', quota: 3 };

describe('аккаунт', () => {
  it('регистрация, вход, выход', async () => {
    const u = await t.user();
    expect((await u.get('/me')).body).toMatchObject({ email: u.email, today: '2026-12-07', onboarded: false, settings: { timezone: 'Asia/Almaty' } });
    expect((await u.get('/categories')).body).toHaveLength(5);
    await u.post('/auth/logout');
    expect((await u.get('/me')).status).toBe(401);
    expect((await u.post('/auth/login', { email: u.email.toUpperCase(), password: 'correct horse battery' })).status).toBe(200);
    expect((await u.get('/me')).status).toBe(200);
  });
  it('ошибки входа не раскрывают, есть ли почта', async () => {
    const u = await t.user();
    const wrong = await t.client().post('/auth/login', { email: u.email, password: 'nope nope nope' });
    const missing = await t.client().post('/auth/login', { email: 'nobody@example.test', password: 'nope nope nope' });
    expect([wrong.status, wrong.body]).toEqual([missing.status, missing.body]);
    expect((await t.client().post('/auth/register', { email: u.email, password: 'correct horse battery' })).body.error.code).toBe('email_taken');
    expect((await t.client().post('/auth/register', { email: 'a@b.test', password: 'short' })).body.error.code).toBe('validation');
  });
  it('перебор пароля останавливается', async () => {
    const u = await t.user();
    const codes: number[] = [];
    for (let i = 0; i < 11; i++) codes.push((await t.client().post('/auth/login', { email: u.email, password: `wrong ${i}` })).status);
    expect(codes.slice(0, 10).every((c) => c === 401)).toBe(true);
    expect(codes[10]).toBe(429);
  });
  it('cookie недоступна скриптам, чужой источник отклоняется', async () => {
    const res = await t.client().post('/auth/register', { email: 'cookie@example.test', password: 'correct horse battery' });
    expect(res.headers.get('set-cookie')).toMatch(/HttpOnly/i);
    expect(res.headers.get('set-cookie')).toMatch(/SameSite=Lax/i);
    const u = await t.user();
    expect((await u.request('POST', '/tasks', { title: 'x' }, { origin: 'https://evil.example' })).status).toBe(403);
  });
  it('смена пароля завершает другие сессии', async () => {
    const u = await t.user();
    const other = t.client();
    await other.post('/auth/login', { email: u.email, password: 'correct horse battery' });
    expect((await u.post('/auth/password', { current: 'wrong password', next: 'another long password' })).status).toBe(403);
    expect((await u.post('/auth/password', { current: 'correct horse battery', next: 'another long password' })).status).toBe(204);
    expect((await other.get('/me')).status).toBe(401);
    expect((await u.get('/me')).status).toBe(200);
  });
  it('онбординг создаёт всё один раз', async () => {
    const u = await t.user();
    const body = { goals: ['Speak English'], habits: [{ title: 'Read', minutes: 30, sessionsPerWeek: 7 }, { title: 'Gym', minutes: 60, sessionsPerWeek: 3 }], settings: { minutesPerDay: 90 } };
    await u.post('/me/onboarding', body);
    expect((await u.post('/me/onboarding', body)).body).toMatchObject({ onboarded: true, settings: { minutesPerDay: 90 } });
    expect((await u.get('/habits')).body.map((h: Json) => h.schedule.type)).toEqual(['daily', 'weekly_quota']);
    expect((await u.get('/goals')).body).toHaveLength(1);
  });
  it('выгрузка и удаление аккаунта со всей историей', async () => {
    const u = await t.user();
    const h = (await u.post('/habits', { title: 'Read', schedule: daily })).body;
    await u.put(`/habits/${h.id}/logs/2026-12-07`, { status: 'completed' });
    const dump = (await u.get('/me/export')).body;
    expect(dump.habits[0].logs).toHaveLength(1);
    expect(JSON.stringify(dump)).not.toContain('scrypt');
    expect((await u.del('/me', { password: 'wrong' })).status).toBe(403);
    expect((await u.del('/me', { password: 'correct horse battery' })).status).toBe(204);
    expect(await t.db.habitLog.count({ where: { userId: u.id } })).toBe(0);
  });
});

describe('привычки', () => {
  it('отметка, отмена и заметка', async () => {
    const u = await t.user();
    const h = (await u.post('/habits', { title: 'Code', targetMinutes: 60, schedule: daily })).body;
    await u.put(`/habits/${h.id}/logs/2026-12-07`, { status: 'completed', minutes: 45, note: 'arrays' });
    let today = (await u.get('/today')).body;
    expect(today.progress).toEqual({ done: 1, total: 1, percent: 100 });
    expect(today.activities[0]).toMatchObject({ state: 'completed', minutes: 45, note: 'arrays' });
    await u.del(`/habits/${h.id}/logs/2026-12-07`);
    today = (await u.get('/today')).body;
    expect(today.progress.percent).toBe(0);
  });
  it('норма 3 в неделю закрывается тремя днями и не требует ежедневных отметок', async () => {
    const u = await t.user();
    const h = (await u.post('/habits', { title: 'Gym', schedule: gym })).body;
    expect((await u.get('/today')).body).toMatchObject({ activities: [], progress: { total: 0, percent: null }, targets: [{ period: { target: 3, done: 0 } }] });
    for (const d of ['07', '09', '11']) {
      t.at(`2026-12-${d}T19:00`);
      expect((await u.put(`/habits/${h.id}/logs/2026-12-${d}`, { status: 'completed' })).status).toBe(200);
    }
    expect((await u.put(`/habits/${h.id}/logs/2026-12-10`, { status: 'skipped' })).body.error.code).toBe('quota_only_completed');
    t.at('2026-12-14T09:00');
    const a = (await u.get('/analytics?period=week&date=2026-12-09')).body;
    expect(a.groups.targets).toMatchObject({ completed: 3, total: 3, rate: 1 });
    expect(a.groups.mandatory.rate).toBeNull();
  });
  it('норма, созданная в конце недели, видна сразу, но за огрызок недели не спрашивает', async () => {
    const u = await t.user();
    t.at('2026-12-13T10:00');
    const h = (await u.post('/habits', { title: 'Gym', schedule: gym })).body;
    expect((await u.get('/today')).body.targets).toMatchObject([{ habitId: h.id, period: { target: 0, done: 0 } }]);
    expect((await u.put(`/habits/${h.id}/logs/2026-12-13`, { status: 'completed' })).status).toBe(200);
    t.at('2026-12-14T10:00');
    expect((await u.get('/today')).body.targets[0].period).toMatchObject({ target: 3, done: 0 });
    expect((await u.get('/analytics?period=week&date=2026-12-13')).body.groups.targets.rate).toBeNull();
  });
  it('правка расписания не меняет прошлые проценты', async () => {
    const u = await t.user();
    const h = (await u.post('/habits', { title: 'Read', schedule: daily })).body;
    for (const d of ['07', '08']) { t.at(`2026-12-${d}T12:00`); await u.put(`/habits/${h.id}/logs/2026-12-${d}`, { status: 'completed' }); }
    t.at('2026-12-11T12:00');
    const before = (await u.get('/analytics?period=week')).body.groups.mandatory;
    expect(before).toMatchObject({ completed: 2, total: 4 });
    expect((await u.put(`/habits/${h.id}/schedule`, { type: 'weekdays', weekdays: [7] })).body.schedule).toMatchObject({ type: 'weekdays', effectiveFrom: '2026-12-11' });
    expect((await u.get('/analytics?period=week')).body.groups.mandatory).toEqual(before);
    expect((await u.get('/today')).body.activities).toEqual([]);
  });
  it('норму нельзя снизить задним числом', async () => {
    const u = await t.user();
    const h = (await u.post('/habits', { title: 'Gym', schedule: gym })).body;
    await u.put(`/habits/${h.id}/logs/2026-12-07`, { status: 'completed' });
    t.at('2026-12-13T20:00');
    const changed = (await u.put(`/habits/${h.id}/schedule`, { type: 'weekly_quota', quota: 1 })).body;
    expect(changed).toMatchObject({ schedule: { quota: 3 }, nextSchedule: { quota: 1, effectiveFrom: '2026-12-14' } });
    // Повторная правка заменяет ожидающую, а не накладывается на неё.
    expect((await u.put(`/habits/${h.id}/schedule`, { type: 'weekly_quota', quota: 2 })).body.nextSchedule.quota).toBe(2);
    t.at('2026-12-14T09:00');
    expect((await u.get('/analytics?period=week&date=2026-12-10')).body.groups.targets).toMatchObject({ completed: 1, total: 3 });
  });
  it('удаление сохраняет историю', async () => {
    const u = await t.user();
    const h = (await u.post('/habits', { title: 'Chess', schedule: daily })).body;
    await u.put(`/habits/${h.id}/logs/2026-12-07`, { status: 'completed' });
    t.at('2026-12-09T09:00');
    expect((await u.del(`/habits/${h.id}`)).status).toBe(204);
    expect((await u.get('/habits')).body).toEqual([]);
    t.at('2026-12-20T09:00');
    const a = (await u.get('/analytics?period=month')).body;
    expect(a.groups.mandatory).toMatchObject({ completed: 1, total: 2 });
    expect(a.habits[0]).toMatchObject({ title: 'Chess', deleted: true, completed: 1 });
  });
  it('перенос ограничен следующим занятием', async () => {
    const u = await t.user();
    const h = (await u.post('/habits', { title: 'Run', schedule: { type: 'weekdays', weekdays: [1, 4] } })).body;
    const move = (postponedTo: string) => u.put(`/habits/${h.id}/logs/2026-12-07`, { status: 'postponed', postponedTo });
    expect((await move('2026-12-10')).body.error).toMatchObject({ code: 'postpone_after_next', details: { latest: '2026-12-09' } });
    expect((await move('2026-12-08')).status).toBe(200);
    expect((await u.get('/today')).body.progress.total).toBe(0);
    t.at('2026-12-08T09:00');
    expect((await u.get('/today')).body.activities[0]).toMatchObject({ date: '2026-12-07', carried: true, state: 'pending' });
    t.at('2026-12-09T09:00');
    expect((await u.get('/today')).body.activities).toEqual([]);
  });
  it('пауза, будущие и непредусмотренные даты', async () => {
    const u = await t.user();
    const h = (await u.post('/habits', { title: 'Run', schedule: { type: 'weekdays', weekdays: [1] } })).body;
    expect((await u.put(`/habits/${h.id}/logs/2026-12-14`, { status: 'completed' })).body.error.code).toBe('date_in_future');
    t.at('2026-12-08T09:00');
    expect((await u.put(`/habits/${h.id}/logs/2026-12-08`, { status: 'completed' })).body.error.code).toBe('not_scheduled');
    expect((await u.post(`/habits/${h.id}/pause`, {})).body.paused).toEqual({ from: '2026-12-08', to: null });
    t.at('2026-12-14T09:00');
    expect((await u.get('/today')).body.activities).toEqual([]);
    expect((await u.post(`/habits/${h.id}/resume`)).body.paused).toBeNull();
    expect((await u.get('/today')).body.activities).toHaveLength(1);
  });
  it('пауза после сегодняшней отметки начинается завтра и видна сразу', async () => {
    const u = await t.user();
    const h = (await u.post('/habits', { title: 'Run', schedule: daily })).body;
    await u.put(`/habits/${h.id}/logs/2026-12-07`, { status: 'completed' });
    expect((await u.post(`/habits/${h.id}/pause`, {})).body.paused).toEqual({ from: '2026-12-08', to: null });
    expect((await u.get('/today')).body.progress).toMatchObject({ done: 1, total: 1 });
    expect((await u.post(`/habits/${h.id}/resume`)).body.paused).toBeNull();
  });
  it('день заканчивается в rolloverHour', async () => {
    const u = await t.user();
    await u.patch('/me/settings', { rolloverHour: 3 });
    t.at('2026-12-08T01:30');
    expect((await u.get('/me')).body.today).toBe('2026-12-07');
  });
  it('одновременные правки не ломают версии расписания', async () => {
    const u = await t.user();
    const h = (await u.post('/habits', { title: 'Read', schedule: daily })).body;
    await u.put(`/habits/${h.id}/logs/2026-12-07`, { status: 'completed' });
    t.at('2026-12-09T09:00');
    const codes = await Promise.all([2, 3, 4, 5].map((n) => u.put(`/habits/${h.id}/schedule`, { type: 'interval', intervalDays: n }).then((r) => r.status)));
    expect(codes).toEqual([200, 200, 200, 200]);
    expect(await t.db.habitSchedule.count({ where: { habitId: h.id } })).toBe(2);
  });
  it('после перерыва предлагает короткий перезапуск', async () => {
    const u = await t.user();
    const h = (await u.post('/habits', { title: 'Code', targetMinutes: 60, schedule: daily })).body;
    await u.put(`/habits/${h.id}/logs/2026-12-07`, { status: 'completed' });
    t.at('2026-12-12T09:00');
    expect((await u.get('/today')).body.comeback).toMatchObject({ days: 4, title: 'Code', minutes: 20 });
  });
});

describe('задачи и цели', () => {
  it('перенос срока не делает задачу выполненной вовремя', async () => {
    const u = await t.user();
    const a = (await u.post('/tasks', { title: 'Report', dueDate: '2026-12-08' })).body;
    const b = (await u.post('/tasks', { title: 'Call', dueDate: '2026-12-08' })).body;
    await u.patch(`/tasks/${b.id}`, { status: 'completed' });
    t.at('2026-12-09T09:00');
    expect((await u.get('/today')).body.overdue.map((x: Json) => x.title)).toEqual(['Report']);
    await u.patch(`/tasks/${a.id}`, { dueDate: '2026-12-09' });
    await u.patch(`/tasks/${a.id}`, { status: 'completed' });
    expect((await u.get('/analytics?period=week')).body.groups.tasks).toMatchObject({ completed: 1, total: 2, late: 1 });
  });
  it('прогресс цели считается из связанных дел', async () => {
    const u = await t.user();
    const h = (await u.post('/habits', { title: 'Code', schedule: daily })).body;
    const task = (await u.post('/tasks', { title: 'Install Node' })).body;
    const goal = (await u.post('/goals', { title: 'Developer', motivation: 'Freedom', milestones: [
      { title: 'JS', taskIds: [task.id], habits: [{ habitId: h.id, targetCount: 2 }] }, { title: 'React' }, { title: 'API' },
    ] })).body;
    expect(goal.progress).toBe(0);
    await u.patch(`/tasks/${task.id}`, { status: 'completed' });
    await u.put(`/habits/${h.id}/logs/2026-12-07`, { status: 'completed' });
    const next = (await u.get(`/goals/${goal.id}`)).body;
    expect(next.milestones[0].progress).toBe(75);
    expect(next.progress).toBe(25);
    const ids = next.milestones.map((m: Json) => m.id);
    expect((await u.put(`/goals/${goal.id}/milestones/order`, { ids: [ids[2], ids[0], ids[1]] })).body.milestones.map((m: Json) => m.title)).toEqual(['API', 'JS', 'React']);
    expect((await u.put(`/goals/${goal.id}/milestones/order`, { ids: ids.slice(1) })).status).toBe(409);
    expect((await u.post(`/goals/${goal.id}/milestones`, { title: 'Portfolio' })).body.milestones).toHaveLength(4);
    expect((await u.patch(`/milestones/${ids[1]}`, { completed: true })).body.milestones.find((m: Json) => m.id === ids[1]).progress).toBe(100);
    expect((await u.del(`/milestones/${ids[2]}`)).body.milestones).toHaveLength(3);
  });
});

describe('чужие данные', () => {
  it('недоступны ни через один маршрут с id', async () => {
    const owner = await t.user();
    const thief = await t.user();
    const h = (await owner.post('/habits', { title: 'Mine', schedule: daily })).body;
    const task = (await owner.post('/tasks', { title: 'Mine' })).body;
    const goal = (await owner.post('/goals', { title: 'Mine', milestones: [{ title: 'Step' }] })).body;
    const category = (await owner.get('/categories')).body[0];
    const step = goal.milestones[0].id;
    const attempts = await Promise.all([
      thief.get(`/habits/${h.id}`), thief.patch(`/habits/${h.id}`, { title: 'x' }), thief.put(`/habits/${h.id}/schedule`, gym), thief.del(`/habits/${h.id}`),
      thief.post(`/habits/${h.id}/pause`, {}), thief.post(`/habits/${h.id}/resume`), thief.put(`/habits/${h.id}/logs/2026-12-07`, { status: 'completed' }), thief.del(`/habits/${h.id}/logs/2026-12-07`),
      thief.patch(`/tasks/${task.id}`, { title: 'x' }), thief.del(`/tasks/${task.id}`),
      thief.get(`/goals/${goal.id}`), thief.patch(`/goals/${goal.id}`, { title: 'x' }), thief.del(`/goals/${goal.id}`), thief.post(`/goals/${goal.id}/milestones`, { title: 'x' }),
      thief.put(`/goals/${goal.id}/milestones/order`, { ids: [step] }), thief.patch(`/milestones/${step}`, { title: 'x' }), thief.del(`/milestones/${step}`),
      thief.patch(`/categories/${category.id}`, { name: 'x' }), thief.del(`/categories/${category.id}`),
    ]);
    expect(attempts.map((r) => r.status)).toEqual(attempts.map(() => 404));
    const links = await Promise.all([
      thief.post('/goals', { title: 'x', milestones: [{ title: 'x', taskIds: [task.id] }] }), thief.post('/goals', { title: 'x', milestones: [{ title: 'x', habits: [{ habitId: h.id, targetCount: 1 }] }] }),
      thief.post('/tasks', { title: 'x', categoryId: category.id }), thief.post('/habits', { title: 'x', categoryId: category.id, schedule: daily }),
    ]);
    expect(links.map((r) => r.status)).toEqual([400, 400, 400, 400]);
    expect((await thief.get('/goals')).body).toEqual([]);
  });
  it('без входа закрыто всё, кроме входа и health', async () => {
    const c = t.client();
    for (const p of ['/me', '/today', '/habits', '/tasks', '/goals', '/analytics', '/notifications', '/ai/status', '/me/export']) expect((await c.get(p)).status).toBe(401);
    expect((await c.get('/health')).body).toEqual({ status: 'ok' });
  });
});
