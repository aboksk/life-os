import { Inject, Injectable, Logger } from '@nestjs/common';
import { logicalToInstant, addDays, quietHoursEnd, type Locale } from '@lifeos/core';
import { fromDbDate, toDbDate, type Notification } from '@lifeos/db';
import { Clock, DB, type Db } from '../common/common.module.js';
import { toCurrentUser, withPrefs, type CurrentUser } from '../common/user.js';
import { InsightsService } from '../insights/insights.js';
import { TelegramChannel, WebPushChannel, WhatsAppChannel, type ChannelAdapter, type SendResult } from './channels.js';
import { dedupeKey } from './planner.js';
import { texts, type Message } from './texts.js';

const MINUTE = 60_000;
const LEASE = 2 * MINUTE;
const EXPIRES = 120 * MINUTE;
const MAX_ATTEMPTS = 3;

@Injectable()
export class SenderService {
  private readonly log = new Logger('Sender');
  private readonly adapters: ChannelAdapter[];
  constructor(
    @Inject(DB) private readonly db: Db, @Inject(Clock) private readonly clock: Clock, @Inject(InsightsService) private readonly insights: InsightsService,
    @Inject(WebPushChannel) push: WebPushChannel, @Inject(TelegramChannel) telegram: TelegramChannel, @Inject(WhatsAppChannel) whatsapp: WhatsAppChannel,
  ) { this.adapters = [push, telegram, whatsapp]; }

  /** Забирает готовые к отправке строки. SKIP LOCKED не даёт двум процессам взять одну и ту же. */
  async tick(limit = 20): Promise<number> {
    const now = this.clock.now();
    await this.recover(now);
    const claimed = await this.db.$queryRaw<{ id: string }[]>`
      UPDATE notifications SET status = 'sending', lease_until = ${new Date(now.getTime() + LEASE)}, attempt_count = attempt_count + 1
      WHERE id IN (
        SELECT id FROM notifications WHERE status = 'pending' AND scheduled_at <= ${now} ORDER BY scheduled_at LIMIT ${limit} FOR UPDATE SKIP LOCKED
      ) RETURNING id`;
    for (const { id } of claimed) {
      try {
        await this.deliver(id, now);
      } catch (e) {
        // Строка останется в sending, и recover разберёт её после окончания аренды.
        this.log.error(`${id}: ${e instanceof Error ? e.stack : String(e)}`);
      }
    }
    return claimed.length;
  }

  private async recover(now: Date) {
    const stale = { status: 'sending' as const, leaseUntil: { lt: now } };
    await this.db.notification.updateMany({ where: { ...stale, channel: 'in_app', attemptCount: { lt: MAX_ATTEMPTS } }, data: { status: 'pending', leaseUntil: null } });
    await this.db.notification.updateMany({ where: stale, data: { status: 'unknown', reason: 'worker_stopped', leaseUntil: null } });
  }

  private finish(id: string, data: Parameters<Db['notification']['update']>[0]['data']) {
    return this.db.notification.update({ where: { id }, data: { leaseUntil: null, ...data } });
  }

  private async deliver(id: string, now: Date) {
    const n = await this.db.notification.findUniqueOrThrow({ where: { id }, include: { user: { include: withPrefs } } });
    const user = toCurrentUser(n.user, now);
    const suppress = (reason: string) => this.finish(id, { status: 'suppressed', reason });
    if (!user.prefs.enabled) return suppress('disabled');
    if (now.getTime() - n.scheduledAt.getTime() > EXPIRES) return suppress('expired');

    const quietEnd = quietHoursEnd(now, user.settings.timezone, user.prefs.quietStart, user.prefs.quietEnd);
    if (quietEnd) {
      const dayAtEnd = toCurrentUser(n.user, quietEnd).today;
      if (dayAtEnd !== toCurrentUser(n.user, n.scheduledAt).today && n.kind !== 'task') return suppress('quiet_hours');
      return this.finish(id, { status: 'pending', scheduledAt: quietEnd, attemptCount: 0 });
    }

    // Считаем по времени отправки: дату задачи выбирает человек, по ней лимит легко обойти.
    const { timezone, rolloverHour } = user.settings;
    const dayStart = logicalToInstant(user.today, `${String(rolloverHour).padStart(2, '0')}:00`, timezone, rolloverHour);
    const sentToday = await this.db.notification.count({ where: { userId: user.id, channel: n.channel, status: 'sent', sentAt: { gte: dayStart } } });
    if (sentToday >= user.prefs.dailyLimit) return suppress('daily_limit');

    const message = await this.compose(n, user);
    if (!message) return suppress('nothing_to_say');
    if (n.kind === 'followup' && (await this.followUpsIgnored(user, n.habitId!))) return suppress('follow_ups_ignored');

    let result: SendResult = { outcome: 'sent' };
    if (n.channel !== 'in_app') {
      const adapter = this.adapters.find((a) => a.channel === n.channel)!;
      result = adapter.configured() ? await adapter.send(user.id, message) : { outcome: 'rejected', error: 'not_configured' };
    }
    await this.db.deliveryAttempt.create({
      data: { notificationId: id, attemptNo: (await this.db.deliveryAttempt.count({ where: { notificationId: id } })) + 1, outcome: result.outcome, providerId: result.providerId, error: result.error },
    });
    if (result.outcome === 'retry' && n.attemptCount < MAX_ATTEMPTS) {
      return this.finish(id, { status: 'pending', scheduledAt: new Date(now.getTime() + 5 ** (n.attemptCount - 1) * MINUTE), reason: result.error });
    }
    const status = result.outcome === 'sent' ? 'sent' : result.outcome === 'unknown' ? 'unknown' : 'failed';
    await this.finish(id, { status, ...message, sentAt: status === 'sent' ? now : null, reason: result.error ?? null });
    if (status === 'sent' && n.kind === 'habit' && user.prefs.followUps) await this.scheduleFollowUp(n, user, now);
  }

  private async scheduleFollowUp(n: Notification, user: CurrentUser, now: Date) {
    const at = new Date(now.getTime() + user.prefs.followUpMinutes * MINUTE);
    const slot = { kind: 'followup', habitId: n.habitId!, date: fromDbDate(n.occurrenceDate), at };
    // В ключе нет времени: на одно занятие в канале приходится не больше одного повтора.
    const key = dedupeKey(user.id, { ...slot, at: new Date(0) }, n.channel);
    await this.db.notification.createMany({
      data: [{ userId: user.id, kind: 'followup', habitId: n.habitId, occurrenceDate: n.occurrenceDate, channel: n.channel, scheduledAt: at, dedupeKey: key }], skipDuplicates: true,
    });
  }

  /** Три повтора подряд без результата: значит, они только мешают. */
  private async followUpsIgnored(user: CurrentUser, habitId: string) {
    const last = await this.db.notification.findMany({
      where: { userId: user.id, habitId, kind: 'followup', status: 'sent', channel: 'in_app', occurrenceDate: { gte: toDbDate(addDays(user.today, -14)) } },
      orderBy: { occurrenceDate: 'desc' }, take: 3,
    });
    if (last.length < 3) return false;
    return (await this.db.habitLog.count({ where: { habitId, occurrenceDate: { in: last.map((x) => x.occurrenceDate) } } })) === 0;
  }

  /** Текст собирается в момент отправки по свежим данным. null значит, что напоминать уже не о чем. */
  private async compose(n: Notification, user: CurrentUser): Promise<Message | null> {
    const l = user.settings.locale as Locale;
    if (n.kind === 'task') {
      const task = await this.db.task.findFirst({ where: { id: n.taskId!, status: 'open', deletedAt: null } });
      return task && texts.task(l, { title: task.title, due: task.dueDate ? new Intl.DateTimeFormat(l, { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(task.dueDate) : null });
    }
    if (n.kind === 'weekly') {
      const { groups } = await this.insights.analytics(user, 'week', addDays(user.today, -1));
      const parts = [groups.mandatory, groups.targets, groups.tasks];
      const total = parts.reduce((s, r) => s + r.total, 0);
      return total ? texts.weekly(l, { done: parts.reduce((s, r) => s + r.completed, 0), total }) : null;
    }
    const today = await this.insights.today(user);
    if (n.kind === 'habit' || n.kind === 'followup') {
      const date = fromDbDate(n.occurrenceDate);
      const activity = today.activities.find((a) => a.habitId === n.habitId && a.date === date && a.state === 'pending' && !(a.postponedTo && a.postponedTo > today.date));
      const target = today.targets.find((t) => t.habitId === n.habitId && !t.doneToday && t.period.done < t.period.target);
      const item = activity ?? target;
      if (!item) return null;
      return n.kind === 'habit' ? texts.habit(l, { title: item.title, minutes: item.targetMinutes, motivational: user.prefs.motivational }) : texts.followup(l, { title: item.title });
    }
    const open = today.activities.filter((a) => a.state === 'pending' && !(a.postponedTo && a.postponedTo > today.date)).length + today.tasks.filter((t) => t.status === 'open').length;
    if (n.kind === 'morning') return open ? texts.morning(l, { count: open, first: today.next?.title ?? null }) : null;
    return today.progress.total ? texts.evening(l, today.progress) : null;
  }
}
