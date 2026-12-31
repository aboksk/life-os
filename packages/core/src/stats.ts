import { addDays, type IsoDate } from './dates.js';
import { isQuota, occurrences, quotaPeriods, type HabitHistory, type Occurrence, type QuotaPeriod } from './schedule.js';

/** `rate === null` значит «нет данных»: это не 0 % и не 100 %. */
export interface Rate { completed: number; total: number; skipped: number; pending: number; rate: number | null }

export const ratio = (done: number, total: number) => (total > 0 ? done / total : null);

export function datedRate(items: Occurrence[]): Rate {
  const count = (s: Occurrence['state']) => items.filter((o) => o.state === s).length;
  const completed = count('completed');
  const total = completed + count('missed');
  return { completed, total, skipped: count('skipped'), pending: count('pending'), rate: ratio(completed, total) };
}

/** Только закрытые периоды: незаконченная неделя не считается проваленной. */
export function quotaRate(periods: QuotaPeriod[]): Rate {
  const closed = periods.filter((p) => p.closed && p.target > 0);
  const completed = closed.reduce((n, p) => n + p.credited, 0);
  const total = closed.reduce((n, p) => n + p.target, 0);
  return { completed, total, skipped: 0, pending: periods.filter((p) => !p.closed).length, rate: ratio(completed, total) };
}

export function poolRates(rates: Rate[]): Rate {
  const sum = (k: 'completed' | 'total' | 'skipped' | 'pending') => rates.reduce((n, r) => n + r[k], 0);
  const [completed, total] = [sum('completed'), sum('total')];
  return { completed, total, skipped: sum('skipped'), pending: sum('pending'), rate: ratio(completed, total) };
}

export interface Streak { current: number; bridged: number; best: number; strictBest: number }

/** Один промах прощается, если с начала серии или прошлого прощения набралось `needed` успехов. */
export function streak(results: boolean[], needed: number): Streak {
  let current = 0, since = 0, bridged = 0, best = 0, strict = 0, strictBest = 0;
  for (const ok of results) {
    if (ok) {
      current++; since++; strict++;
      best = Math.max(best, current);
      strictBest = Math.max(strictBest, strict);
      continue;
    }
    strict = 0;
    if (since >= needed) { bridged++; since = 0; } else { current = 0; since = 0; bridged = 0; }
  }
  return { current, bridged, best, strictBest };
}

export const datedStreak = (items: Occurrence[]) =>
  streak(items.filter((o) => o.state === 'completed' || o.state === 'missed').map((o) => o.state === 'completed'), 6);

export const quotaStreak = (periods: QuotaPeriod[]) =>
  streak(periods.filter((p) => p.target > 0 && (p.closed || p.done >= p.target)).map((p) => p.done >= p.target), 3);

export interface HabitStats {
  kind: 'dated' | 'quota';
  streak: Streak;
  streakUnit: 'times' | 'weeks' | 'months';
  /** Последние 28 дней или 4 недели / 3 месяца; null, пока данных мало. */
  consistency: Rate | null;
  totalCompleted: number;
  currentPeriod: QuotaPeriod | null;
}

export function habitStats(h: HabitHistory, today: IsoDate): HabitStats {
  const totalCompleted = h.logs.filter((l) => l.status === 'completed').length;
  const first = h.schedules.reduce((m, s) => (s.effectiveFrom < m ? s.effectiveFrom : m), today);
  const latest = [...h.schedules].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom)).filter((s) => s.effectiveFrom <= today).at(-1) ?? h.schedules[0];
  if (latest && isQuota(latest.type)) {
    const periods = quotaPeriods(h, first, today, today).filter((p) => p.type === latest.type);
    const weekly = latest.type === 'weekly_quota';
    const recent = quotaRate(periods.filter((p) => p.closed && p.target > 0).slice(weekly ? -4 : -3));
    return {
      kind: 'quota', streak: quotaStreak(periods), streakUnit: weekly ? 'weeks' : 'months',
      consistency: periods.filter((p) => p.closed && p.target > 0).length >= 2 ? recent : null,
      totalCompleted, currentPeriod: periods.find((p) => today >= p.start && today <= p.end) ?? null,
    };
  }
  const all = occurrences(h, first, today, today);
  const recent = datedRate(all.filter((o) => o.date >= addDays(today, -28) && o.date < today));
  return {
    kind: 'dated', streak: datedStreak(all), streakUnit: 'times',
    consistency: recent.total >= 5 ? recent : null, totalCompleted, currentPeriod: null,
  };
}

// ─── Цели ──────────────────────────────────────────────────────────────────

export type MilestoneItem =
  | { kind: 'task'; done: boolean; weight: number }
  | { kind: 'habit'; completions: number; target: number; weight: number };

export interface MilestoneInput { completed: boolean; manualProgress: number; weight: number; items: MilestoneItem[] }

export function milestoneProgress(m: MilestoneInput): number {
  if (m.completed) return 1;
  if (!m.items.length) return Math.min(1, Math.max(0, m.manualProgress / 100));
  const weight = m.items.reduce((n, i) => n + i.weight, 0);
  const done = m.items.reduce((n, i) => n + i.weight * (i.kind === 'task' ? Number(i.done) : Math.min(1, i.completions / i.target)), 0);
  return weight > 0 ? done / weight : 0;
}

/** Целый процент с округлением вниз: 100 % бывает только у завершённой цели. */
export const toPercent = (x: number) => Math.floor(x * 100 + 1e-9);

export function goalProgress(milestones: MilestoneInput[]): number {
  const weight = milestones.reduce((n, m) => n + m.weight, 0);
  return weight > 0 ? milestones.reduce((n, m) => n + m.weight * milestoneProgress(m), 0) / weight : 0;
}

// ─── Нагрузка ──────────────────────────────────────────────────────────────

/** Сколько минут в неделю требует план и помещается ли он в доступное время. */
export function planLoad(items: { sessionsPerWeek: number; minutes: number }[], minutesPerDay: number, daysPerWeek: number) {
  const required = Math.round(items.reduce((n, i) => n + i.sessionsPerWeek * i.minutes, 0));
  const available = minutesPerDay * daysPerWeek;
  return { required, available, fits: required <= available };
}
