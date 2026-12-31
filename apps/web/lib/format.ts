'use client';
import { useLocale, useTranslations } from 'next-intl';
import { addDays, diffDays, weekday, type ScheduleVersion } from '@lifeos/core';
import type { HabitStats } from './types';

const utc = (d: string) => new Date(`${d}T00:00:00Z`);
export const percent = (rate: number | null) => (rate === null ? null : Math.floor(rate * 100 + 1e-9));

export function useDates() {
  const locale = useLocale();
  const t = useTranslations('dates');
  const f = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...o }).format(utc(d));
  const short = (d: string) => f(d, { day: 'numeric', month: 'short' });
  return {
    short, long: (d: string) => f(d, { weekday: 'long', day: 'numeric', month: 'long' }), full: (d: string) => f(d, { day: 'numeric', month: 'long', year: 'numeric' }),
    month: (d: string) => { const s = f(d, { month: 'long', year: 'numeric' }).replace(' г.', ''); return s[0]!.toUpperCase() + s.slice(1); },
    /** 1 = понедельник. 7 декабря 2026 года понедельник. */
    weekday: (n: number, style: 'short' | 'long' = 'short') => f(addDays('2026-12-07', n - 1), { weekday: style }),
    range: (a: string, b: string) => `${short(a)} – ${short(b)}`,
    relative: (d: string, today: string) => {
      const n = diffDays(today, d);
      return n === 0 ? t('today') : n === 1 ? t('tomorrow') : n === -1 ? t('yesterday') : n > 1 && n < 7 ? f(d, { weekday: 'long' }) : short(d);
    },
    clock: (iso: string, timeZone: string) => new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone }).format(new Date(iso)),
    stamp: (iso: string, timeZone: string) => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone }).format(new Date(iso)),
  };
}

export function useScheduleText() {
  const t = useTranslations('schedule');
  const dates = useDates();
  const days = (list: number[]) => list.map((d) => dates.weekday(d)).join(', ');
  return (s: Pick<ScheduleVersion, 'type' | 'weekdays' | 'quota' | 'intervalDays' | 'customRule'>) => {
    switch (s.type) {
      case 'daily': return t('daily');
      case 'weekdays': return days(s.weekdays);
      case 'interval': return t('everyDays', { n: s.intervalDays ?? 1 });
      case 'weekly_quota': return t('perWeek', { n: s.quota ?? 0 });
      case 'monthly_quota': return t('perMonth', { n: s.quota ?? 0 });
      case 'custom': {
        const r = s.customRule!;
        return r.kind === 'every_n_weeks' ? t('everyWeeks', { n: r.weeks, days: days(r.weekdays) }) : r.kind === 'month_days' ? t('monthDays', { days: r.days.join(', ') }) : t('dates', { n: r.dates.length });
      }
    }
  };
}

export function useStreakText() {
  const t = useTranslations('streak');
  return (s: { current: number; bridged: number }, unit: HabitStats['streakUnit']) =>
    [t(unit, { n: s.current }), s.bridged > 0 && t('bridged', { n: s.bridged })].filter(Boolean).join(', ');
}

export const orderedWeekdays = (weekStart: number) => Array.from({ length: 7 }, (_, i) => ((weekStart - 1 + i) % 7) + 1);
export { weekday };
