import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PlannerService, SenderService, start, type Harness } from './helpers.js';

let t: Harness;
beforeAll(async () => { t = await start(); });
afterAll(() => t.close());
const daily = { type: 'daily' };
const tick = () => t.app.get(SenderService, { strict: false }).tick();
type User = Awaited<ReturnType<Harness['user']>>;
const inbox = async (u: User) => (await u.get('/notifications')).body.items.map((n: { title: string }) => n.title);
const habit = async (u: User, body: object) => (await u.post('/habits', { title: 'Run', schedule: daily, ...body })).body;
const row = async (u: User, query = '') => (await u.get(`/analytics${query}`)).body.habits[0];

/** 2026-12-07 это понедельник. */
describe('напоминания', () => {
  const quiet = { morningTime: null, eveningTime: null, quietStart: '22:30', quietEnd: '07:30' };
  it('отложенное тихими часами переживает пересчёт очереди', async () => {
    t.at('2026-12-07T05:00');
    const u = await t.user();
    await u.patch('/me/notifications', quiet);
    await u.post('/tasks', { title: 'Passport', remindAt: '2026-12-07T06:00' });
    t.at('2026-12-07T06:00'); await tick();
    t.at('2026-12-07T06:30'); await t.app.get(PlannerService, { strict: false }).replan(u.id);
    t.at('2026-12-07T07:31'); await tick();
    expect(await inbox(u)).toEqual(['Passport']);
  });
  it('после отмены отметки напоминание возвращается', async () => {
    t.at('2026-12-07T08:00');
    const u = await t.user();
    await u.patch('/me/notifications', quiet);
    const h = await habit(u, { reminderTime: '19:00' });
    await u.put(`/habits/${h.id}/logs/2026-12-07`, { status: 'completed' });
    await u.del(`/habits/${h.id}/logs/2026-12-07`);
    t.at('2026-12-07T19:01'); await tick();
    expect(await inbox(u)).toEqual(['Run']);
  });
  it('перенесённое занятие напоминает в новый день и не считается раньше', async () => {
    t.at('2026-12-07T08:00');
    const u = await t.user();
    await u.patch('/me/notifications', { ...quiet, morningTime: '09:00' });
    const h = await habit(u, { schedule: { type: 'weekdays', weekdays: [1] }, reminderTime: '19:00' });
    await u.put(`/habits/${h.id}/logs/2026-12-07`, { status: 'postponed', postponedTo: '2026-12-10' });
    t.at('2026-12-08T09:01'); await tick();
    expect(await inbox(u)).toEqual([]);
    for (const at of ['2026-12-09T12:00', '2026-12-10T19:01']) { t.at(at); await t.app.get(PlannerService, { strict: false }).replan(u.id); await tick(); }
    expect(await inbox(u)).toContain('Run');
  });
});

describe('прошлое не переписывается', () => {
  it('смена обязательности действует с сегодняшнего дня', async () => {
    t.at('2026-12-07T10:00');
    const u = await t.user();
    const h = await habit(u, {});
    for (const d of ['07', '08']) { t.at(`2026-12-${d}T10:00`); await u.put(`/habits/${h.id}/logs/2026-12-${d}`, { status: 'completed' }); }
    t.at('2026-12-15T10:00');
    const last = async () => (await u.get('/analytics?period=week&date=2026-12-07')).body.groups;
    expect((await last()).mandatory).toMatchObject({ completed: 2, total: 7 });
    await u.patch(`/habits/${h.id}`, { isMandatory: false });
    expect((await last()).mandatory).toMatchObject({ completed: 2, total: 7 });
    expect((await last()).optional.total).toBe(0);
    expect((await u.get('/today')).body.activities[0].isMandatory).toBe(false);
  });
  it('замена нетронутой нормы не создаёт пропусков', async () => {
    t.at('2026-12-01T10:00');
    const u = await t.user();
    const h = await habit(u, { schedule: { type: 'monthly_quota', quota: 4 } });
    t.at('2026-12-22T10:00');
    expect((await u.put(`/habits/${h.id}/schedule`, daily)).body.schedule).toMatchObject({ type: 'daily', effectiveFrom: '2026-12-22' });
    t.at('2026-12-23T10:00');
    expect((await row(u, '?period=month')).rate.total).toBe(1);
  });
  it('возобновление законченной привычки не превращает перерыв в пропуски', async () => {
    t.at('2026-12-01T10:00');
    const u = await t.user();
    const h = await habit(u, { endDate: '2026-12-02' });
    for (const d of ['01', '02']) { t.at(`2026-12-${d}T10:00`); await u.put(`/habits/${h.id}/logs/2026-12-${d}`, { status: 'completed' }); }
    t.at('2026-12-22T10:00');
    expect((await u.patch(`/habits/${h.id}`, { endDate: null })).body.ended).toBe(false);
    expect((await row(u, '?period=month')).rate).toMatchObject({ completed: 2, total: 2 });
  });
  it('дату окончания можно поставить раньше будущей правки', async () => {
    t.at('2026-12-07T10:00');
    const u = await t.user();
    const h = await habit(u, { schedule: { type: 'weekly_quota', quota: 3 } });
    await u.put(`/habits/${h.id}/logs/2026-12-07`, { status: 'completed' });
    expect((await u.put(`/habits/${h.id}/schedule`, daily)).body.nextSchedule).not.toBeNull();
    const res = await u.patch(`/habits/${h.id}`, { endDate: '2026-12-10' });
    expect(res.body).toMatchObject({ endDate: '2026-12-10', nextSchedule: null });
  });
  it('исправление дня сохраняет заметку и минуты', async () => {
    t.at('2026-12-07T10:00');
    const u = await t.user();
    const h = await habit(u, {});
    await u.put(`/habits/${h.id}/logs/2026-12-07`, { status: 'completed', minutes: 40, note: 'hello' });
    await u.put(`/habits/${h.id}/logs/2026-12-07`, { status: 'skipped' });
    expect((await u.get(`/habits/${h.id}`)).body.logs[0]).toMatchObject({ status: 'skipped', minutes: 40, note: 'hello' });
  });
  it('другое начало недели не сдвигает «раз в две недели»', async () => {
    t.at('2026-12-14T10:00');
    const u = await t.user();
    const h = await habit(u, { schedule: { type: 'custom', customRule: { kind: 'every_n_weeks', weeks: 2, weekdays: [1] } } });
    await u.patch('/me/settings', { weekStart: 7 });
    t.at('2026-12-28T10:00');
    expect((await u.get('/today')).body.activities.filter((a: { date: string }) => a.date === '2026-12-28')).toHaveLength(1);
    expect((await u.get(`/habits/${h.id}`)).body.occurrences.map((o: { date: string }) => o.date)).toEqual(['2026-12-14', '2026-12-28']);
  });
});

describe('экран «Сегодня» и отчёт согласованы', () => {
  it('перенесённое занятие засчитывается в день выполнения', async () => {
    t.at('2026-12-07T10:00');
    const u = await t.user();
    const h = await habit(u, { schedule: { type: 'weekdays', weekdays: [1] } });
    await habit(u, { title: 'Read' });
    await u.put(`/habits/${h.id}/logs/2026-12-07`, { status: 'postponed', postponedTo: '2026-12-08' });
    t.at('2026-12-08T10:00');
    const progress = async () => (await u.get('/today')).body.progress;
    expect(await progress()).toMatchObject({ done: 0, total: 2 });
    const done = await u.put(`/habits/${h.id}/logs/2026-12-07`, { status: 'completed' });
    expect(done.body).toMatchObject({ id: h.id });
    expect(await progress()).toMatchObject({ done: 1, total: 2 });
    await u.del(`/habits/${h.id}/logs/2026-12-07`);
    expect(await progress()).toMatchObject({ done: 0, total: 2 });
  });
  it('норма на паузе не предлагается', async () => {
    t.at('2026-12-07T10:00');
    const u = await t.user();
    const h = await habit(u, { schedule: { type: 'weekly_quota', quota: 3 } });
    await u.post(`/habits/${h.id}/pause`, {});
    expect((await u.get('/today')).body).toMatchObject({ targets: [], next: null });
  });
  it('строка привычки и сводка считают одинаково', async () => {
    t.at('2026-12-07T10:00');
    const u = await t.user();
    const h = await habit(u, {});
    t.at('2026-12-08T10:00');
    await u.put(`/habits/${h.id}/logs/2026-12-08`, { status: 'completed' });
    const a = (await u.get('/analytics')).body;
    expect(a.habits[0]).toMatchObject({ completed: 1, rate: { completed: 0, total: 1 } });
    expect(a.groups.mandatory).toMatchObject({ completed: 0, total: 1 });
  });
});

it('нулевой символ отклоняется, цвет категории не сбрасывается', async () => {
  const u = await t.user();
  expect((await u.post('/tasks', { title: 'a\u0000b' })).status).toBe(400);
  const c = (await u.post('/categories', { name: 'Sport', color: 'teal' })).body;
  await u.patch(`/categories/${c.id}`, { name: 'Sports' });
  expect((await u.get('/categories')).body.find((x: { id: string }) => x.id === c.id)).toMatchObject({ name: 'Sports', color: 'teal' });
});
