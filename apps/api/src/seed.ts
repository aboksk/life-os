/** Демо-аккаунт с историей за 12 недель. Повторный запуск пересоздаёт только его. */
import { addDays, diffDays, logicalDate, weekday, type ScheduleInput } from '@lifeos/core';
import { createDb, toDbDate } from '@lifeos/db';
import { hashPassword } from './auth/password.js';
import { loadConfig } from './common/config.js';

const DEMO = { email: 'demo@lifeos.test', password: 'demo-password' };
const timezone = 'Asia/Almaty';

const config = loadConfig();
if (config.NODE_ENV === 'production' || config.WEB_ORIGIN.startsWith('https:')) throw new Error('Демо-данные нельзя загружать в production: пароль демо-аккаунта известен всем');

const db = createDb(config.DATABASE_URL);
const today = logicalDate(new Date(), timezone, 0);
const start = addDays(today, -83);
const at = (d: string) => new Date(`${d}T07:00:00Z`);
/** Псевдослучайность без Math.random: данные одинаковы при каждом запуске. */
const chance = (day: number, salt: number) => ((day * 7919 + salt * 104729) % 97) / 97;

await db.user.deleteMany({ where: { email: DEMO.email } });
const user = await db.user.create({
  data: {
    email: DEMO.email, passwordHash: await hashPassword(DEMO.password), name: 'Алекс', onboardedAt: at(start), createdAt: at(start),
    settings: { create: { timezone, locale: 'ru', minutesPerDay: 180, workStart: '09:00', workEnd: '18:00' } }, notifications: { create: {} },
    categories: { create: [{ name: 'Учёба', color: 'blue' }, { name: 'Здоровье', color: 'green' }, { name: 'Карьера', color: 'orange' }] },
  },
  include: { categories: true },
});
const category = (name: string) => user.categories.find((c) => c.name === name)!;

type Plan = { title: string; category: string; minutes: number; reminderTime?: string; preferredTime?: string; optional?: boolean; schedule: Partial<ScheduleInput> & Pick<ScheduleInput, 'type'>; done: (day: number, d: string) => boolean };
const plans: Plan[] = [
  { title: 'Программирование', category: 'Карьера', minutes: 60, preferredTime: '19:00', reminderTime: '19:00', schedule: { type: 'daily' }, done: (n) => chance(n, 3) < 0.55 + n / 280 },
  { title: 'Английский', category: 'Учёба', minutes: 30, preferredTime: '08:00', reminderTime: '08:00', schedule: { type: 'weekdays', weekdays: [1, 2, 3, 4, 5] }, done: (n) => chance(n, 11) < 0.78 },
  { title: 'Тренировка', category: 'Здоровье', minutes: 60, schedule: { type: 'weekly_quota', quota: 3 }, done: (n, d) => [1, 3, 6].includes(weekday(d)) && chance(n, 5) < 0.85 },
  { title: 'Чтение', category: 'Учёба', minutes: 20, optional: true, preferredTime: '22:00', schedule: { type: 'daily' }, done: (n) => chance(n, 17) < 0.5 },
  { title: 'Разбор финансов', category: 'Карьера', minutes: 45, schedule: { type: 'monthly_quota', quota: 1 }, done: (_, d) => d.endsWith('-12') },
];

const habits: Record<string, { id: string; done: number }> = {};
for (const p of plans) {
  const c = category(p.category);
  const base = { title: p.title, targetMinutes: p.minutes, isMandatory: !p.optional };
  const habit = await db.habit.create({ data: {
    ...base, userId: user.id, categoryId: c.id, preferredTime: p.preferredTime, reminderTime: p.reminderTime, createdAt: at(start),
    schedules: { create: { isMandatory: base.isMandatory, type: p.schedule.type, weekdays: p.schedule.weekdays ?? [], quota: p.schedule.quota, anchorDate: toDbDate(start), effectiveFrom: toDbDate(start) } },
  } });
  const days = Array.from({ length: diffDays(start, today) }, (_, n) => ({ n, d: addDays(start, n) }))
    .filter(({ n, d }) => p.done(n, d) && (!p.schedule.weekdays || p.schedule.weekdays.includes(weekday(d))));
  await db.habitLog.createMany({ data: days.map(({ n, d }) => ({
    userId: user.id, habitId: habit.id, occurrenceDate: toDbDate(d), status: 'completed' as const, minutes: p.minutes - (n % 3) * 5, timezone, recordedAt: at(d),
    habitTitle: p.title, categoryName: c.name, scheduleType: p.schedule.type, isMandatory: base.isMandatory, targetMinutes: p.minutes, note: n === 80 ? 'Разобрал замыкания' : '',
  })) });
  habits[p.title] = { id: habit.id, done: days.length };
}

const task = (title: string, due: string | null, extra: { completedOn?: string; estimateMinutes?: number; priority?: 'high' } = {}) => db.task.create({ data: {
  userId: user.id, title, dueDate: due && toDbDate(due), originalDueDate: due && toDbDate(due), createdAt: at(addDays(today, -20)), priority: extra.priority ?? 'medium', estimateMinutes: extra.estimateMinutes,
  ...(extra.completedOn && { status: 'completed' as const, completedOn: toDbDate(extra.completedOn) }),
} });
await task('Отправить документы на стажировку', addDays(today, -1), { estimateMinutes: 30, priority: 'high' });
await task('Подготовить презентацию по базам данных', today, { estimateMinutes: 45 });
await task('Записаться к стоматологу', addDays(today, 3));
await task('Продлить подписку на библиотеку', addDays(today, -6), { completedOn: addDays(today, -6) });
await task('Сдать лабораторную по сетям', addDays(today, -9), { completedOn: addDays(today, -7) });
await task('Выбрать подарок маме', null);
const deploy = await task('Выложить первый проект на GitHub', addDays(today, 12));
const setup = await task('Настроить окружение', addDays(today, -70), { completedOn: addDays(today, -71) });

await db.goal.create({ data: {
  userId: user.id, categoryId: category('Карьера').id, title: 'Стать full-stack разработчиком', priority: 'high', createdAt: at(start), targetDate: toDbDate(addDays(today, 150)),
  outcome: 'Три законченных проекта в портфолио и первое собеседование', motivation: 'Хочу сам делать продукты от идеи до запуска',
  milestones: { create: [
    { title: 'Основы JavaScript', position: 0, deadline: toDbDate(addDays(today, -40)), completedAt: at(addDays(today, -42)), tasks: { create: { taskId: setup.id } } },
    { title: 'React и первый интерфейс', position: 1, deadline: toDbDate(addDays(today, 20)), tasks: { create: { taskId: deploy.id } }, habits: { create: { habitId: habits['Программирование']!.id, targetCount: 45, countFrom: toDbDate(addDays(today, -41)) } } },
    { title: 'Серверная часть и база данных', position: 2, deadline: toDbDate(addDays(today, 70)) },
    { title: 'Портфолио из трёх проектов', position: 3, deadline: toDbDate(addDays(today, 120)) },
    { title: 'Собеседования', position: 4, deadline: toDbDate(addDays(today, 150)) },
  ] },
} });
await db.goal.create({ data: {
  userId: user.id, categoryId: category('Учёба').id, title: 'IELTS 7.0', createdAt: at(start), targetDate: toDbDate(addDays(today, 90)), outcome: 'Сертификат с баллом 7.0 или выше',
  milestones: { create: [
    { title: 'Пробный тест и слабые места', position: 0, completedAt: at(addDays(today, -60)) },
    { title: 'Письмо и говорение', position: 1, deadline: toDbDate(addDays(today, 45)), habits: { create: { habitId: habits['Английский']!.id, targetCount: 60, countFrom: toDbDate(addDays(today, -59)) } } },
    { title: 'Экзамен', position: 2, deadline: toDbDate(addDays(today, 90)) },
  ] },
} });
await db.$disconnect();
console.log(`Готово: ${DEMO.email} / ${DEMO.password}`);
