import { describe, expect, it } from 'vitest';
import {
  addDays, changeEffectiveFrom, datedRate, datedStreak, eachDay, goalProgress, habitStats, isDueOn, logicalDate, logicalToInstant, milestoneProgress,
  occurrences, planLoad, quietHoursEnd, quotaPeriods, quotaRate, sessionsPerWeek, startOfWeek, toPercent, weekday, zonedToInstant,
  type HabitHistory, type HabitLog, type ScheduleVersion,
} from '../src/index.js';

const schedule = (p: Partial<ScheduleVersion> = {}): ScheduleVersion => ({
  type: 'daily', weekdays: [], quota: null, intervalDays: null, anchorDate: p.effectiveFrom ?? '2026-12-07', customRule: null,
  graceDays: 0, weekStart: 1, effectiveFrom: '2026-12-07', effectiveTo: null, ...p,
});
const done = (...dates: string[]): HabitLog[] => dates.map((occurrenceDate) => ({ occurrenceDate, status: 'completed', postponedTo: null }));
const habit = (schedules: ScheduleVersion[], logs: HabitLog[] = [], pauses: HabitHistory['pauses'] = []): HabitHistory => ({ schedules, logs, pauses });
const rate = (h: HabitHistory, from: string, to: string, today: string) => datedRate(occurrences(h, from, to, today));

describe('привычки по датам', () => {
  it('1. пропуск по решению не портит процент, но виден', () => {
    const h = habit([schedule()], [...done('2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'), { occurrenceDate: '2026-12-12', status: 'skipped', postponedTo: null }]);
    expect(rate(h, '2026-12-07', '2026-12-13', '2026-12-14')).toMatchObject({ completed: 5, total: 6, skipped: 1, rate: 5 / 6 });
  });
  it('2. сегодняшнее занятие ждёт и не считается пропуском', () => {
    const s = schedule({ type: 'weekdays', weekdays: [1, 3, 5] });
    expect(rate(habit([s], done('2026-12-07')), '2026-12-07', '2026-12-13', '2026-12-11')).toMatchObject({ completed: 1, total: 2, pending: 1 });
    expect(rate(habit([s], done('2026-12-07', '2026-12-11')), '2026-12-07', '2026-12-13', '2026-12-14')).toMatchObject({ completed: 2, total: 3 });
  });
  it('3. перенос закрывается в новый срок', () => {
    const s = schedule({ type: 'weekdays', weekdays: [1, 3, 5] });
    const moved: HabitLog = { occurrenceDate: '2026-12-09', status: 'postponed', postponedTo: '2026-12-10' };
    const h = habit([s], [...done('2026-12-07', '2026-12-11'), moved]);
    expect(rate(h, '2026-12-07', '2026-12-13', '2026-12-10').pending).toBe(1);
    expect(rate(h, '2026-12-07', '2026-12-13', '2026-12-14')).toMatchObject({ completed: 2, total: 3 });
  });
  it('окно выполнения обрезается следующим занятием', () => {
    const h = habit([schedule({ type: 'interval', intervalDays: 2, graceDays: 3 })]);
    expect(occurrences(h, '2026-12-07', '2026-12-07', '2026-12-08')[0]).toMatchObject({ state: 'pending', deadline: '2026-12-08' });
    expect(occurrences(h, '2026-12-07', '2026-12-07', '2026-12-09')[0]!.state).toBe('missed');
  });
  it('особые правила: числа месяца и раз в две недели', () => {
    const monthEnd = habit([schedule({ type: 'custom', customRule: { kind: 'month_days', days: [31] }, effectiveFrom: '2027-01-01' })]);
    expect(occurrences(monthEnd, '2027-01-01', '2027-04-30', '2026-12-31').map((o) => o.date)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
    const biweekly = habit([schedule({ type: 'custom', customRule: { kind: 'every_n_weeks', weeks: 2, weekdays: [2] } })]);
    expect(occurrences(biweekly, '2026-12-07', '2027-01-06', '2026-12-07').map((o) => o.date)).toEqual(['2026-12-08', '2026-12-22', '2027-01-05']);
  });
  it('7. смена расписания не меняет прошлый месяц', () => {
    const nov = eachDay('2026-11-01', '2026-11-24');
    const h = habit([
      schedule({ effectiveFrom: '2026-11-01', effectiveTo: '2026-12-10' }),
      schedule({ type: 'weekdays', weekdays: [1, 3, 5], effectiveFrom: '2026-12-10', effectiveTo: '2027-01-05' }),
    ], done(...nov));
    expect(rate(h, '2026-11-01', '2026-11-30', '2027-01-10')).toMatchObject({ completed: 24, total: 30 });
    expect(rate(h, '2026-12-01', '2026-12-31', '2027-01-10').total).toBe(18);
  });
  it('пауза убирает дни из расчёта', () => {
    const h = habit([schedule()], done('2026-12-07'), [{ from: '2026-12-08', to: null }]);
    expect(rate(h, '2026-12-07', '2026-12-20', '2026-12-21')).toMatchObject({ completed: 1, total: 1 });
    expect(isDueOn(h, '2026-12-15')).toBe(false);
  });
  it('без данных процента нет', () => {
    expect(datedRate([]).rate).toBeNull();
  });
});

describe('нормы за период', () => {
  const gym = schedule({ type: 'weekly_quota', quota: 3 });
  it('4. перевыполнение не покрывает другую неделю', () => {
    const h = habit([gym], done('2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-15'));
    expect(quotaRate(quotaPeriods(h, '2026-12-07', '2026-12-20', '2026-12-21'))).toMatchObject({ completed: 4, total: 6 });
    expect(occurrences(h, '2026-12-07', '2026-12-20', '2026-12-21')).toEqual([]);
  });
  it('три занятия Пн/Ср/Пт закрывают норму 3', () => {
    const h = habit([gym], done('2026-12-07', '2026-12-09', '2026-12-11'));
    expect(quotaPeriods(h, '2026-12-07', '2026-12-13', '2026-12-14')[0]).toMatchObject({ target: 3, credited: 3, closed: true });
  });
  it('идущая неделя не входит в процент', () => {
    const p = quotaPeriods(habit([gym], done('2026-12-07')), '2026-12-07', '2026-12-10', '2026-12-10');
    expect(p[0]).toMatchObject({ done: 1, target: 3, closed: false, daysLeft: 4 });
    expect(quotaRate(p).rate).toBeNull();
  });
  it('5. неполная первая неделя уменьшает норму', () => {
    const t = (from: string) => quotaPeriods(habit([{ ...gym, effectiveFrom: from }]), from, '2026-12-13', '2026-12-14')[0]!.target;
    expect(t('2026-12-10')).toBe(2);
    expect(t('2026-12-13')).toBe(0);
  });
  it('6. новая норма действует со следующей недели', () => {
    expect(changeEffectiveFrom(gym, 'weekly_quota', '2026-12-09', false)).toBe('2026-12-14');
    const h = habit([{ ...gym, effectiveTo: '2026-12-14' }, { ...gym, quota: 5, effectiveFrom: '2026-12-14' }], done('2026-12-07', '2026-12-08', '2026-12-09', '2026-12-14', '2026-12-15', '2026-12-16'));
    expect(quotaPeriods(h, '2026-12-07', '2026-12-20', '2026-12-21').map((p) => [p.credited, p.target])).toEqual([[3, 3], [3, 5]]);
  });
  it('месячная норма считается по календарному месяцу', () => {
    const h = habit([schedule({ type: 'monthly_quota', quota: 1, effectiveFrom: '2026-11-01' })], done('2026-11-30'));
    expect(quotaPeriods(h, '2026-11-01', '2026-12-31', '2027-01-01').map((p) => [p.end, p.credited, p.target])).toEqual([['2026-11-30', 1, 1], ['2026-12-31', 0, 1]]);
  });
});

describe('серии', () => {
  it('8. один промах прощается после шести выполнений, второй обнуляет', () => {
    const days = eachDay('2026-11-01', '2026-11-17');
    const logs = done(...days.slice(0, 10), ...days.slice(11, 16));
    const h = habit([schedule({ effectiveFrom: '2026-11-01' })], logs);
    expect(datedStreak(occurrences(h, '2026-11-01', '2026-11-16', '2026-11-17'))).toEqual({ current: 15, bridged: 1, best: 15, strictBest: 10 });
    expect(datedStreak(occurrences(h, '2026-11-01', '2026-11-17', '2026-11-18'))).toEqual({ current: 0, bridged: 0, best: 15, strictBest: 10 });
  });
  it('пропущенный день не стирает общий счёт', () => {
    const s = habitStats(habit([schedule()], done('2026-12-07', '2026-12-08')), '2026-12-20');
    expect(s).toMatchObject({ totalCompleted: 2, streak: { current: 0, best: 2 } });
  });
});

describe('время', () => {
  it('9. до 03:00 ещё длится вчерашний день', () => {
    expect(logicalDate(new Date('2026-12-07T20:30:00Z'), 'Asia/Almaty', 3)).toBe('2026-12-07');
    expect(logicalToInstant('2026-12-07', '01:30', 'Asia/Almaty', 3).toISOString()).toBe('2026-12-07T20:30:00.000Z');
  });
  it('10. смена пояса двигает только новый день', () => {
    const at = new Date('2026-12-28T01:00:00Z');
    expect(logicalDate(at, 'America/New_York')).toBe('2026-12-27');
    expect(logicalDate(at, 'Asia/Tokyo')).toBe('2026-12-28');
  });
  it('11. перевод часов: пропущенное и повторённое время', () => {
    expect(zonedToInstant('2027-03-28', '02:30', 'Europe/Berlin').toISOString()).toBe('2027-03-28T01:30:00.000Z');
    expect(zonedToInstant('2027-10-31', '02:30', 'Europe/Berlin').toISOString()).toBe('2027-10-31T00:30:00.000Z');
    expect(zonedToInstant('2026-12-28', '09:00', 'Asia/Almaty').toISOString()).toBe('2026-12-28T04:00:00.000Z');
  });
  it('тихие часы через полночь', () => {
    expect(quietHoursEnd(new Date('2026-12-27T18:30:00Z'), 'Asia/Almaty', '23:00', '08:00')?.toISOString()).toBe('2026-12-28T03:00:00.000Z');
    expect(quietHoursEnd(new Date('2026-12-27T12:00:00Z'), 'Asia/Almaty', '23:00', '08:00')).toBeNull();
  });
  it('недели', () => {
    expect(weekday('2026-12-27')).toBe(7);
    expect(startOfWeek('2026-12-27')).toBe('2026-12-21');
    expect(startOfWeek('2026-12-27', 7)).toBe('2026-12-27');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
});

describe('цели и нагрузка', () => {
  it('12. прогресс собирается из задач и привычек', () => {
    const m1 = { completed: true, manualProgress: 0, weight: 1, items: [] };
    const m2 = { completed: false, manualProgress: 0, weight: 1, items: [
      { kind: 'task' as const, done: true, weight: 1 }, { kind: 'task' as const, done: false, weight: 1 },
      { kind: 'habit' as const, completions: 10, target: 20, weight: 1 },
    ] };
    const empty = { completed: false, manualProgress: 0, weight: 1, items: [] };
    expect(milestoneProgress(m2)).toBeCloseTo(0.5);
    expect(toPercent(goalProgress([m1, m2, empty]))).toBe(50);
    expect(toPercent(goalProgress([m1, m2, empty, empty]))).toBe(37);
  });
  it('план, который не помещается, виден сразу', () => {
    const perWeek = sessionsPerWeek({ type: 'daily', weekdays: [], quota: null, intervalDays: null, customRule: null });
    expect(planLoad([{ sessionsPerWeek: perWeek, minutes: 60 }], 45, 6)).toEqual({ required: 420, available: 270, fits: false });
  });
});
