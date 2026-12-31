import type { HabitHistory, HabitLog, Pause, ScheduleVersion } from '@lifeos/core';
import { fromDbDate, fromDbDateOrNull, type Prisma } from '@lifeos/db';
import type { Db, Tx } from '../common/common.module.js';

export const habitInclude = {
  category: true,
  schedules: { orderBy: { effectiveFrom: 'asc' } },
  pauses: { orderBy: { fromDate: 'asc' } },
  logs: { orderBy: { occurrenceDate: 'asc' } },
} satisfies Prisma.HabitInclude;
export type HabitRow = Prisma.HabitGetPayload<{ include: typeof habitInclude }>;

export type Version = ScheduleVersion & { id: string; isMandatory: boolean };
export const toSchedule = (s: HabitRow['schedules'][number]): Version => ({
  id: s.id, isMandatory: s.isMandatory, type: s.type, weekdays: s.weekdays, quota: s.quota, intervalDays: s.intervalDays, anchorDate: fromDbDate(s.anchorDate),
  customRule: s.customRule as ScheduleVersion['customRule'], graceDays: s.graceDays, weekStart: s.weekStart,
  effectiveFrom: fromDbDate(s.effectiveFrom), effectiveTo: fromDbDateOrNull(s.effectiveTo),
});
export const toLog = (l: HabitRow['logs'][number]): HabitLog => ({
  occurrenceDate: fromDbDate(l.occurrenceDate), status: l.status, postponedTo: fromDbDateOrNull(l.postponedTo),
});

export function toHistory(h: HabitRow): Omit<HabitHistory, 'schedules'> & { schedules: Version[] } {
  const pauses: Pause[] = h.pauses.map((p) => ({ from: fromDbDate(p.fromDate), to: fromDbDateOrNull(p.toDate) }));
  return { schedules: h.schedules.map(toSchedule), pauses, logs: h.logs.map(toLog) };
}

export const loadHabits = (db: Db | Tx, userId: string, includeDeleted = false) =>
  db.habit.findMany({ where: { userId, ...(includeDeleted ? {} : { deletedAt: null }) }, include: habitInclude, orderBy: { createdAt: 'asc' } });
