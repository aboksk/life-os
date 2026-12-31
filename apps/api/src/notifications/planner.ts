import { Inject, Injectable } from '@nestjs/common';
import { addDays, isDueOn, isQuota, logicalToInstant, scheduleOn, startOfWeek, zonedToInstant, type Channel } from '@lifeos/core';
import { fromDbDateOrNull, toDbDate, type Prisma } from '@lifeos/db';
import { Clock, DB, type Db } from '../common/common.module.js';
import { toCurrentUser, withPrefs, type CurrentUser } from '../common/user.js';
import { loadHabits, toHistory } from '../habits/history.js';

const HORIZON_MS = 48 * 3_600_000;
type Slot = { kind: string; habitId?: string; taskId?: string; date: string; at: Date };

export const dedupeKey = (userId: string, s: Slot, channel: Channel) =>
  [userId, s.kind, s.habitId ?? s.taskId ?? '-', s.date, s.at.toISOString().slice(0, 16), channel].join(':');

export const channelsFor = (user: CurrentUser): Channel[] => (user.prefs.channel === 'in_app' ? ['in_app'] : ['in_app', user.prefs.channel]);

/** Держит очередь на ближайшие 48 часов в соответствии с привычками, задачами и настройками. */
@Injectable()
export class PlannerService {
  constructor(@Inject(DB) private readonly db: Db, @Inject(Clock) private readonly clock: Clock) {}

  async replan(userId: string) {
    const row = await this.db.user.findUnique({ where: { id: userId }, include: withPrefs });
    if (!row) return;
    const now = this.clock.now();
    const user = toCurrentUser(row, now);
    const all = user.prefs.enabled ? await this.slots(user) : [];
    // Отправитель мог отложить напоминание из-за тихих часов или повтора. Пока его исходное время в силе, не удаляем.
    const valid = all.flatMap((s) => channelsFor(user).map((channel) => dedupeKey(userId, s, channel)));
    const wanted: Prisma.NotificationCreateManyInput[] = all.filter((s) => s.at > now && s.at.getTime() <= now.getTime() + HORIZON_MS).flatMap((s) => channelsFor(user).map((channel) => ({
      userId, kind: s.kind, habitId: s.habitId, taskId: s.taskId, occurrenceDate: toDbDate(s.date), channel, scheduledAt: s.at, dedupeKey: dedupeKey(userId, s, channel),
    })));
    await this.db.$transaction([
      // Повторы создаёт отправитель. Их убираем, только если повторы выключены.
      this.db.notification.deleteMany({
        where: {
          userId, status: 'pending', scheduledAt: { gt: now }, dedupeKey: { notIn: valid },
          ...(user.prefs.enabled && user.prefs.followUps ? { kind: { not: 'followup' } } : {}),
        },
      }),
      this.db.notification.createMany({ data: wanted, skipDuplicates: true }),
    ]);
  }

  async replanAll() {
    const users = await this.db.user.findMany({ select: { id: true } });
    for (const { id } of users) await this.replan(id);
  }

  /** Дело отмечено: напоминать о нём больше не нужно. */
  async resolve(userId: string, habitId: string, date: string) {
    // Удаляем, а не гасим: после отмены отметки напоминание должно появиться снова.
    await this.db.notification.deleteMany({ where: { userId, habitId, occurrenceDate: toDbDate(date), status: 'pending' } });
    await this.replan(userId);
  }

  private async slots(user: CurrentUser): Promise<Slot[]> {
    const { timezone, rolloverHour, weekStart } = user.settings;
    const { prefs } = user;
    const [habits, tasks] = await Promise.all([
      loadHabits(this.db, user.id),
      this.db.task.findMany({ where: { userId: user.id, status: 'open', deletedAt: null } }),
    ]);
    const at = (date: string, time: string) => logicalToInstant(date, time, timezone, rolloverHour);
    const out: Slot[] = [];
    for (let i = -1; i <= 2; i++) {
      const date = addDays(user.today, i);
      if (prefs.morningTime) out.push({ kind: 'morning', date, at: at(date, prefs.morningTime) });
      if (prefs.eveningTime) out.push({ kind: 'evening', date, at: at(date, prefs.eveningTime) });
      if (prefs.weeklyReport && date === startOfWeek(date, weekStart)) out.push({ kind: 'weekly', date, at: new Date(at(date, prefs.morningTime ?? '09:00').getTime() + 5 * 60_000) });
      for (const h of habits) {
        if (!h.reminderTime) continue;
        const history = toHistory(h);
        for (const l of history.logs) if (l.status === 'postponed' && l.postponedTo === date) out.push({ kind: 'habit', habitId: h.id, date: l.occurrenceDate, at: at(date, h.reminderTime) });
        const schedule = scheduleOn(history.schedules, date);
        const paused = history.pauses.some((p) => date >= p.from && (p.to === null || date <= p.to));
        const resolved = history.logs.some((l) => l.occurrenceDate === date);
        if (schedule && !paused && !resolved && (isQuota(schedule.type) || isDueOn(history, date))) {
          out.push({ kind: 'habit', habitId: h.id, date, at: at(date, h.reminderTime) });
        }
      }
    }
    for (const t of tasks) {
      if (t.remindAt) out.push({ kind: 'task', taskId: t.id, date: fromDbDateOrNull(t.dueDate) ?? t.remindAt.slice(0, 10), at: zonedToInstant(t.remindAt.slice(0, 10), t.remindAt.slice(11), timezone) });
    }
    return out;
  }
}
