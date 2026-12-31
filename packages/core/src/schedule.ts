import {
  addDays, dayOfMonth, diffDays, eachDay, endOfMonth, maxDate, minDate, startOfMonth, startOfNextMonth, startOfWeek, weekday,
  type IsoDate,
} from './dates.js';

export const DATED_TYPES = ['daily', 'weekdays', 'interval', 'custom'] as const;
export const QUOTA_TYPES = ['weekly_quota', 'monthly_quota'] as const;
export type ScheduleType = (typeof DATED_TYPES)[number] | (typeof QUOTA_TYPES)[number];

export type CustomRule =
  | { kind: 'every_n_weeks'; weeks: number; weekdays: number[] }
  | { kind: 'month_days'; days: number[] }
  | { kind: 'dates'; dates: IsoDate[] };

export interface ScheduleVersion {
  type: ScheduleType;
  weekdays: number[];
  quota: number | null;
  intervalDays: number | null;
  /** Точка отсчёта для «каждые X дней» и «каждые N недель». */
  anchorDate: IsoDate;
  customRule: CustomRule | null;
  /** Сколько дней после срока отметка ещё засчитывается. */
  graceDays: number;
  weekStart: number;
  effectiveFrom: IsoDate;
  /** Не включительно; null значит «действует сейчас». */
  effectiveTo: IsoDate | null;
}

export interface Pause { from: IsoDate; to: IsoDate | null }
export type LogStatus = 'completed' | 'skipped' | 'postponed';
export interface HabitLog {
  occurrenceDate: IsoDate;
  status: LogStatus;
  postponedTo: IsoDate | null;
}
export interface HabitHistory { schedules: ScheduleVersion[]; pauses: Pause[]; logs: HabitLog[] }

export const isQuota = (type: ScheduleType) => type === 'weekly_quota' || type === 'monthly_quota';

export const isPaused = (d: IsoDate, pauses: Pause[]) => pauses.some((p) => d >= p.from && (p.to === null || d <= p.to));

export function matches(s: ScheduleVersion, d: IsoDate): boolean {
  switch (s.type) {
    case 'daily': return true;
    case 'weekdays': return s.weekdays.includes(weekday(d));
    case 'interval': {
      const n = diffDays(s.anchorDate, d);
      return n >= 0 && n % (s.intervalDays ?? 1) === 0;
    }
    case 'custom': {
      const r = s.customRule;
      if (!r) return false;
      if (r.kind === 'dates') return r.dates.includes(d);
      if (r.kind === 'month_days') {
        const last = dayOfMonth(endOfMonth(d));
        return r.days.some((day) => Math.min(day, last) === dayOfMonth(d));
      }
      const weeks = diffDays(startOfWeek(s.anchorDate, s.weekStart), startOfWeek(d, s.weekStart)) / 7;
      return weeks >= 0 && weeks % r.weeks === 0 && r.weekdays.includes(weekday(d));
    }
    default: return false;
  }
}

export const scheduleOn = <T extends ScheduleVersion>(schedules: T[], d: IsoDate): T | undefined =>
  schedules.find((s) => d >= s.effectiveFrom && (s.effectiveTo === null || d < s.effectiveTo));

/** Положен ли habit на дату: расписание совпало и нет паузы. */
export function isDueOn(h: Pick<HabitHistory, 'schedules' | 'pauses'>, d: IsoDate) {
  const s = scheduleOn(h.schedules, d);
  return !!s && !isQuota(s.type) && matches(s, d) && !isPaused(d, h.pauses);
}

export type OccurrenceState = 'completed' | 'skipped' | 'missed' | 'pending';
export interface Occurrence { date: IsoDate; state: OccurrenceState; deadline: IsoDate; postponedTo: IsoDate | null }

const LOOKAHEAD = 400;

export function nextOccurrence(h: Pick<HabitHistory, 'schedules' | 'pauses'>, after: IsoDate, within = LOOKAHEAD): IsoDate | null {
  for (let i = 1; i <= within; i++) {
    const d = addDays(after, i);
    if (isDueOn(h, d)) return d;
  }
  return null;
}

/** Занятия с датой в диапазоне. Будущие и ещё открытые помечены `pending`. */
export function occurrences(h: HabitHistory, from: IsoDate, to: IsoDate, today: IsoDate): Occurrence[] {
  const logs = new Map(h.logs.map((l) => [l.occurrenceDate, l]));
  const out: Occurrence[] = [];
  for (const s of h.schedules) {
    if (isQuota(s.type)) continue;
    const start = maxDate(from, s.effectiveFrom);
    const end = s.effectiveTo ? minDate(to, addDays(s.effectiveTo, -1)) : to;
    for (const date of eachDay(start, end)) {
      if (!matches(s, date) || isPaused(date, h.pauses)) continue;
      const log = logs.get(date);
      let deadline = date;
      if (s.graceDays > 0) {
        deadline = addDays(date, s.graceDays);
        const next = nextOccurrence(h, date, s.graceDays);
        if (next) deadline = minDate(deadline, addDays(next, -1));
      }
      // Перенос помнится и после отметки: иначе сделанное в новый день выпало бы из этого дня.
      if (log?.postponedTo) deadline = maxDate(deadline, log.postponedTo);
      const postponedTo = log?.status === 'postponed' ? log.postponedTo : null;
      const state: OccurrenceState =
        log?.status === 'completed' ? 'completed'
        : log?.status === 'skipped' ? 'skipped'
        : today > deadline ? 'missed' : 'pending';
      out.push({ date, state, deadline, postponedTo });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export interface QuotaPeriod {
  start: IsoDate;
  end: IsoDate;
  type: 'weekly_quota' | 'monthly_quota';
  /** Норма с поправкой на неполный период и паузы. */
  target: number;
  done: number;
  credited: number;
  closed: boolean;
  daysLeft: number;
}

/** Периоды нормы, которые пересекают диапазон. */
export function quotaPeriods(h: HabitHistory, from: IsoDate, to: IsoDate, today: IsoDate): QuotaPeriod[] {
  const done = h.logs.filter((l) => l.status === 'completed').map((l) => l.occurrenceDate);
  const out: QuotaPeriod[] = [];
  for (const s of h.schedules) {
    if (s.type !== 'weekly_quota' && s.type !== 'monthly_quota') continue;
    const weekly = s.type === 'weekly_quota';
    const lastActive = s.effectiveTo ? addDays(s.effectiveTo, -1) : null;
    const until = lastActive ? minDate(to, lastActive) : to;
    const periodStart = (d: IsoDate) => (weekly ? startOfWeek(d, s.weekStart) : startOfMonth(d));
    let start = periodStart(maxDate(from, s.effectiveFrom));
    while (start <= until) {
      const next = weekly ? addDays(start, 7) : startOfNextMonth(start);
      const end = addDays(next, -1);
      const a = maxDate(start, s.effectiveFrom);
      const b = lastActive ? minDate(end, lastActive) : end;
      if (a <= b) {
        const active = eachDay(a, b).filter((d) => !isPaused(d, h.pauses));
        const target = Math.min(active.length, Math.round(((s.quota ?? 0) * active.length) / (diffDays(start, end) + 1)));
        const count = done.filter((d) => d >= a && d <= b).length;
        out.push({
          start: a, end: b, type: s.type, target, done: count, credited: Math.min(count, target),
          closed: today > b, daysLeft: active.filter((d) => d >= today).length,
        });
      }
      start = next;
    }
  }
  return out.sort((x, y) => x.start.localeCompare(y.start));
}

/** С какого дня действует правка расписания, чтобы не переписать уже прожитое. */
export function changeEffectiveFrom(current: ScheduleVersion, nextType: ScheduleType, today: IsoDate, loggedToday: boolean): IsoDate {
  if (current.effectiveFrom > today) return current.effectiveFrom;
  if (current.type === 'weekly_quota') return addDays(startOfWeek(today, current.weekStart), 7);
  if (current.type === 'monthly_quota') return startOfNextMonth(today);
  if (nextType === 'weekly_quota') return addDays(startOfWeek(today, current.weekStart), 7);
  if (nextType === 'monthly_quota') return startOfNextMonth(today);
  return loggedToday ? addDays(today, 1) : today;
}

/** Среднее число занятий в неделю: нужно для оценки нагрузки. */
export function sessionsPerWeek(s: Pick<ScheduleVersion, 'type' | 'weekdays' | 'quota' | 'intervalDays' | 'customRule'>): number {
  switch (s.type) {
    case 'daily': return 7;
    case 'weekdays': return s.weekdays.length;
    case 'interval': return 7 / (s.intervalDays ?? 1);
    case 'weekly_quota': return s.quota ?? 0;
    case 'monthly_quota': return ((s.quota ?? 0) * 12) / 52;
    case 'custom':
      if (s.customRule?.kind === 'every_n_weeks') return s.customRule.weekdays.length / s.customRule.weeks;
      if (s.customRule?.kind === 'month_days') return (s.customRule.days.length * 12) / 52;
      return 0;
  }
}
