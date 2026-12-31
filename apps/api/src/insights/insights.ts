import { Controller, Get, Inject, Injectable, Module, Query } from '@nestjs/common';
import { ApiQuery, ApiTags } from '@nestjs/swagger';
import {
  addDays, datedRate, diffDays, eachDay, endOfMonth, habitStats, isoDate, isPaused, isQuota, localParts, logicalDate, logicalToInstant, nextOccurrence, occurrences, poolRates, quotaPeriods,
  quotaRate, ratio, scheduleOn, startOfMonth, startOfWeek, weekday, type Occurrence, type Rate,
} from '@lifeos/core';
import { fromDbDate, fromDbDateOrNull, toDbDate, type Task } from '@lifeos/db';
import { z } from 'zod';
import { Clock, DB, type Db } from '../common/common.module.js';
import { User, zod } from '../common/http.js';
import type { CurrentUser } from '../common/user.js';
import { GoalsModule, GoalsService } from '../goals/goals.js';
import { loadHabits, toHistory, type HabitRow } from '../habits/history.js';
import { taskInclude, taskView } from '../tasks/tasks.js';

const query = zod(z.object({ period: z.enum(['week', 'month']).default('week'), date: isoDate.optional() }));
type Loaded = { row: HabitRow; h: ReturnType<typeof toHistory> };
const PRIORITY = { high: 0, medium: 1, low: 2 } as const;

/** Обязательность берём из отметки или версии расписания: позднейшая правка привычки не меняет прошлое. */
const byMandatory = ({ row, h }: Loaded, from: string, to: string, today: string) => {
  const logged = new Map(row.logs.map((l) => [fromDbDate(l.occurrenceDate), l.isMandatory]));
  const all = occurrences(h, from, to, today);
  const mandatory = (o: Occurrence) => logged.get(o.date) ?? scheduleOn(h.schedules, o.date)!.isMandatory;
  return { mandatory: all.filter(mandatory), optional: all.filter((o) => !mandatory(o)) };
};

export function taskRate(tasks: Task[], from: string, to: string, today: string): Rate & { late: number } {
  const due = tasks.filter((t) => {
    const d = fromDbDateOrNull(t.originalDueDate);
    return t.status !== 'cancelled' && !!d && d >= from && d <= to && d < today && !(t.deletedAt && t.status === 'open');
  });
  const done = due.filter((t) => t.status === 'completed');
  const onTime = done.filter((t) => t.completedOn! <= t.originalDueDate!).length;
  return { completed: onTime, total: due.length, skipped: 0, pending: 0, rate: ratio(onTime, due.length), late: done.length - onTime };
}

@Injectable()
export class InsightsService {
  constructor(@Inject(DB) private readonly db: Db, @Inject(Clock) private readonly clock: Clock, @Inject(GoalsService) private readonly goals: GoalsService) {}

  private async habits(userId: string, includeDeleted: boolean): Promise<Loaded[]> {
    return (await loadHabits(this.db, userId, includeDeleted)).map((row) => ({ row, h: toHistory(row) }));
  }

  /** Ряд «план и факт» по обязательным привычкам: из него рисуется линия курса. */
  private course(habits: Loaded[], from: string, to: string, today: string) {
    const items = habits.flatMap((x) => byMandatory(x, from, to, today).mandatory).filter((o) => o.state !== 'skipped');
    return eachDay(from, to).map((date) => {
      const day = items.filter((o) => o.date === date);
      return { date, planned: day.length, done: day.filter((o) => o.state === 'completed').length };
    });
  }

  async today(user: CurrentUser) {
    const { today } = user;
    const now = this.clock.now();
    const [habits, taskRows, goals, reminders, ignored] = await Promise.all([
      this.habits(user.id, false),
      this.db.task.findMany({ where: { userId: user.id, deletedAt: null, status: { not: 'cancelled' } }, include: taskInclude, orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }] }),
      this.goals.list(user),
      this.db.notification.findMany({
        where: { userId: user.id, status: 'pending', channel: 'in_app', kind: { in: ['habit', 'task'] }, scheduledAt: { gt: now, lt: new Date(now.getTime() + 24 * 3_600_000) } },
        include: { habit: { select: { title: true } }, task: { select: { title: true } } }, orderBy: { scheduledAt: 'asc' }, take: 5,
      }),
      this.ignoredReminders(user),
    ]);

    const common = ({ row }: Loaded) => ({
      habitId: row.id, title: row.title, icon: row.icon, description: row.description, priority: row.priority, isMandatory: row.isMandatory,
      targetMinutes: row.targetMinutes, preferredTime: row.preferredTime, reminderTime: row.reminderTime,
      category: row.category && { id: row.category.id, name: row.category.name, color: row.category.color },
    });
    const note = (row: HabitRow, date: string) => {
      const log = row.logs.find((l) => fromDbDate(l.occurrenceDate) === date);
      return { note: log?.note ?? '', minutes: log?.minutes ?? null };
    };

    const markedToday = (row: HabitRow, date: string) => row.logs.some((l) => fromDbDate(l.occurrenceDate) === date && l.status !== 'postponed'
      && logicalDate(l.recordedAt, user.settings.timezone, user.settings.rolloverHour) === today);

    const activities = habits.flatMap((x) => occurrences(x.h, addDays(today, -EDIT_WINDOW), today, today)
      .filter((o) => o.date === today || o.state === 'pending' || (o.deadline >= today && markedToday(x.row, o.date)))
      .map((o) => {
        const next = nextOccurrence(x.h, o.date);
        const latest = next ? addDays(next, -1) : null;
        return {
          ...common(x), ...note(x.row, o.date), date: o.date, state: o.state, carried: o.date < today,
          postponedTo: o.postponedTo, canPostpone: !latest || latest > today, postponeUntil: latest,
        };
      }));
    activities.sort((a, b) => (a.preferredTime ?? '99').localeCompare(b.preferredTime ?? '99') || PRIORITY[a.priority] - PRIORITY[b.priority]);

    const targets = habits.flatMap((x) => {
      const active = scheduleOn(x.h.schedules, today);
      if (!active || !isQuota(active.type) || isPaused(today, x.h.pauses)) return [];
      const period = quotaPeriods(x.h, today, today, today).find((p) => today >= p.start && today <= p.end);
      if (!period) return [];
      return [{ ...common(x), ...note(x.row, today), period, doneToday: x.h.logs.some((l) => l.occurrenceDate === today && l.status === 'completed') }];
    });

    const tasks = taskRows.map((t) => taskView(t, today));
    const dueToday = tasks.filter((t) => (t.status === 'completed' ? t.completedOn === today : t.dueDate === today));
    const overdue = tasks.filter((t) => t.overdue);

    const required = activities.filter((a) => a.isMandatory && a.state !== 'skipped' && !(a.state === 'pending' && a.postponedTo && a.postponedTo > today));
    const plannedTasks = dueToday.filter((t) => t.dueDate && t.dueDate <= today);
    const total = required.length + plannedTasks.length;
    const done = required.filter((a) => a.state === 'completed').length + plannedTasks.filter((t) => t.status === 'completed').length;

    const weekStart = startOfWeek(today, user.settings.weekStart);
    const course = this.course(habits, weekStart, addDays(weekStart, 6), today);

    const streaks = habits.map((x) => {
      const s = habitStats(x.h, today);
      return { habitId: x.row.id, title: x.row.title, unit: s.streakUnit, ...s.streak };
    }).filter((s) => s.current >= 2).sort((a, b) => b.current - a.current).slice(0, 3);

    const nextTask = [...overdue, ...dueToday].find((t) => t.status === 'open' && t.priority === 'high');
    const nextHabit = required.find((a) => a.state === 'pending') ?? null;
    const nextTarget = targets.filter((t) => !t.doneToday && t.period.done < t.period.target)
      .sort((a, b) => (a.period.daysLeft - (a.period.target - a.period.done)) - (b.period.daysLeft - (b.period.target - b.period.done)))[0];
    const next = nextTask ? { kind: 'task' as const, id: nextTask.id, title: nextTask.title, minutes: nextTask.estimateMinutes }
      : nextHabit ? { kind: 'habit' as const, id: nextHabit.habitId, title: nextHabit.title, minutes: nextHabit.targetMinutes }
      : nextTarget ? { kind: 'habit' as const, id: nextTarget.habitId, title: nextTarget.title, minutes: nextTarget.targetMinutes } : null;

    return {
      date: today, hour: Number(localParts(now, user.settings.timezone).time.slice(0, 2)),
      progress: { done, total, percent: total ? Math.floor((done / total) * 100) : null },
      activities, targets, tasks: dueToday, overdue, next,
      reminders: reminders.map((r) => ({ id: r.id, at: r.scheduledAt, title: r.habit?.title ?? r.task?.title ?? '' })),
      goals: goals.filter((g) => g.status === 'active').slice(0, 3).map((g) => ({
        id: g.id, title: g.title, progress: g.progress, targetDate: g.targetDate, steps: g.milestones.length,
        stepsDone: g.milestones.filter((m) => m.completed).length, nextStep: g.milestones.find((m) => !m.completed)?.title ?? null,
      })),
      course, streaks, comeback: this.comeback(habits, today), ignoredReminders: ignored, minutesPerDay: user.settings.minutesPerDay,
    };
  }

  /** После трёх и более дней без отметок предлагаем одно короткое дело, а не гору долгов. */
  private comeback(habits: Loaded[], today: string) {
    const last = habits.flatMap((x) => x.h.logs.filter((l) => l.status === 'completed').map((l) => l.occurrenceDate)).sort().at(-1);
    if (!last || diffDays(last, today) < 3) return null;
    const missed = habits.map((x) => ({ x, n: occurrences(x.h, addDays(last, 1), addDays(today, -1), today).filter((o) => o.state === 'missed').length }))
      .filter((m) => m.n > 0 && scheduleOn(m.x.h.schedules, today) && !isPaused(today, m.x.h.pauses)).sort((a, b) => PRIORITY[a.x.row.priority] - PRIORITY[b.x.row.priority] || b.n - a.n);
    const pick = missed[0]?.x.row;
    if (!pick) return null;
    return { days: diffDays(last, today) - 1, habitId: pick.id, title: pick.title, minutes: Math.max(5, Math.min(20, Math.round((pick.targetMinutes ?? 30) / 3))) };
  }

  /** Привычки, где за последние две недели было минимум 5 напоминаний и почти все остались без отметки. */
  private async ignoredReminders(user: CurrentUser) {
    const rows = await this.db.notification.findMany({
      where: { userId: user.id, kind: 'habit', channel: 'in_app', status: 'sent', habit: { deletedAt: null, reminderTime: { not: null } }, occurrenceDate: { gte: toDbDate(addDays(user.today, -14)), lt: toDbDate(user.today) } },
      select: { habitId: true, occurrenceDate: true, dedupeKey: true, habit: { select: { title: true, reminderTime: true, logs: { select: { occurrenceDate: true } } } } },
    });
    const groups = new Map<string, { title: string; sent: number; acted: number }>();
    const { timezone, rolloverHour } = user.settings;
    for (const r of rows) {
      // Напоминания в прежнее время не говорят о том, помогает ли новое.
      const slot = logicalToInstant(fromDbDate(r.occurrenceDate), r.habit!.reminderTime!, timezone, rolloverHour);
      if (!r.dedupeKey.includes(slot.toISOString().slice(0, 16))) continue;
      const g = groups.get(r.habitId!) ?? { title: r.habit!.title, sent: 0, acted: 0 };
      g.sent++;
      if (r.habit!.logs.some((l) => l.occurrenceDate.getTime() === r.occurrenceDate.getTime())) g.acted++;
      groups.set(r.habitId!, g);
    }
    return [...groups].filter(([, g]) => g.sent >= 5 && g.acted <= 1).map(([habitId, g]) => ({ habitId, ...g }));
  }

  range(user: CurrentUser, period: 'week' | 'month', date: string) {
    const from = period === 'week' ? startOfWeek(date, user.settings.weekStart) : startOfMonth(date);
    return { from, to: period === 'week' ? addDays(from, 6) : endOfMonth(from) };
  }

  private groups(habits: Loaded[], tasks: Task[], from: string, to: string, today: string) {
    const split = habits.map((x) => byMandatory(x, from, to, today));
    // Сегодня ещё не закончилось, поэтому в процент входят только прошедшие дни.
    const past = (items: Occurrence[]) => items.filter((o) => o.date < today);
    const quotas = habits.flatMap((x) => quotaPeriods(x.h, from, to, today).filter((p) => p.end >= from && p.end <= to));
    return {
      mandatory: poolRates(split.map((s) => datedRate(past(s.mandatory)))),
      optional: poolRates(split.map((s) => datedRate(past(s.optional)))),
      targets: quotaRate(quotas),
      tasks: taskRate(tasks, from, to, today),
    };
  }

  async analytics(user: CurrentUser, period: 'week' | 'month', date = user.today) {
    const { today } = user;
    const { from, to } = this.range(user, period, date);
    const prev = this.range(user, period, addDays(from, -1));
    const [habits, tasks, goals] = await Promise.all([this.habits(user.id, true), this.db.task.findMany({ where: { userId: user.id } }), this.goals.list(user)]);

    const table = habits.flatMap((x) => {
      const dated = occurrences(x.h, from, to, today).filter((o) => o.date < today);
      const quotas = quotaPeriods(x.h, from, to, today).filter((p) => p.end >= from && p.end <= to);
      const completed = x.h.logs.filter((l) => l.status === 'completed' && l.occurrenceDate >= from && l.occurrenceDate <= to).length;
      if (!dated.length && !quotas.length && !completed) return [];
      const stats = habitStats(x.h, today);
      const minutes = x.row.logs.filter((l) => l.status === 'completed' && fromDbDate(l.occurrenceDate) >= from && fromDbDate(l.occurrenceDate) <= to)
        .reduce((n, l) => n + (l.minutes ?? l.targetMinutes ?? 0), 0);
      const rate = poolRates([datedRate(dated), quotaRate(quotas)]);
      const open = quotas.find((p) => !p.closed);
      return [{
        habitId: x.row.id, title: x.row.title, deleted: !!x.row.deletedAt, isMandatory: x.row.isMandatory, kind: stats.kind, completed, minutes, rate,
        openPeriod: open ? { done: open.done, target: open.target, daysLeft: open.daysLeft } : null,
        missed: dated.filter((o) => o.state === 'missed').map((o) => o.date),
        consistency: stats.consistency?.rate ?? null, streak: stats.streak, streakUnit: stats.streakUnit, totalCompleted: stats.totalCompleted,
      }];
    });

    const thisWeek = startOfWeek(today, user.settings.weekStart);
    const trend = Array.from({ length: 12 }, (_, i) => {
      const start = addDays(thisWeek, (i - 11) * 7);
      const { mandatory, targets } = this.groups(habits, [], start, addDays(start, 6), today);
      return { from: start, mandatory: mandatory.rate, targets: targets.rate, completed: mandatory.completed, total: mandatory.total };
    });
    const recent = habits.flatMap((x) => byMandatory(x, addDays(today, -56), addDays(today, -1), today).mandatory);
    const weekdays = Array.from({ length: 7 }, (_, i) => {
      const day = ((user.settings.weekStart - 1 + i) % 7) + 1;
      return { weekday: day, ...datedRate(recent.filter((o) => weekday(o.date) === day)) };
    });

    return {
      period, from, to, closed: today > to, today,
      groups: this.groups(habits, tasks, from, to, today), previous: { ...prev, groups: this.groups(habits, tasks, prev.from, prev.to, today) },
      days: this.course(habits, from, to, today), habits: table, trend, weekdays,
      goals: goals.filter((g) => g.status !== 'paused').map((g) => ({ id: g.id, title: g.title, progress: g.progress, status: g.status, targetDate: g.targetDate })),
    };
  }
}

const EDIT_WINDOW = 31;

@ApiTags('insights')
@Controller()
class InsightsController {
  constructor(@Inject(InsightsService) private readonly insights: InsightsService) {}
  @Get('today') today(@User() u: CurrentUser) { return this.insights.today(u); }
  @Get('analytics') @ApiQuery({ name: 'period', enum: ['week', 'month'], required: false }) @ApiQuery({ name: 'date', required: false })
  analytics(@User() u: CurrentUser, @Query(query) q: { period: 'week' | 'month'; date?: string }) { return this.insights.analytics(u, q.period, q.date); }
}

@Module({ imports: [GoalsModule], controllers: [InsightsController], providers: [InsightsService], exports: [InsightsService] })
export class InsightsModule {}
