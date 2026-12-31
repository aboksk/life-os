import { Body, Controller, Delete, Get, HttpCode, Inject, Injectable, Module, Param, Patch, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  addDays, categoryInput, categoryUpdate, changeEffectiveFrom, habitCreate, habitStats, habitUpdate, isDueOn, isoDate, isQuota, logInput, nextOccurrence, occurrences,
  pauseInput, quotaPeriods, scheduleInput, scheduleOn, startOfMonth, startOfWeek, type HabitHistory, type ScheduleInput,
} from '@lifeos/core';
import { fromDbDate, toDbDate, toDbDateOrNull } from '@lifeos/db';
import { z } from 'zod';
import { Clock, DB, type Db, type Tx } from '../common/common.module.js';
import { Accepts, AppError, notFound, User, uuid, zod } from '../common/http.js';
import type { CurrentUser } from '../common/user.js';
import { PlannerService } from '../notifications/planner.js';
import { habitInclude, loadHabits, toHistory, toSchedule, type HabitRow } from './history.js';

const date = zod(isoDate);
const EDITABLE_DAYS = 31;

export async function assertCategory(db: Db | Tx, userId: string, categoryId: string | null | undefined) {
  if (categoryId && !(await db.category.count({ where: { id: categoryId, userId } }))) throw new AppError(400, 'unknown_category');
}

export function habitView(h: HabitRow, today: string) {
  const history = toHistory(h);
  const active = scheduleOn(history.schedules, today);
  const upcoming = history.schedules.find((s) => s.effectiveFrom > today);
  const current = active ?? upcoming ?? history.schedules.at(-1)!;
  const last = history.schedules.at(-1)!;
  // Если сегодня уже отмечено, пауза начинается завтра: её тоже показываем.
  const pause = history.pauses.find((p) => p.to === null || today <= p.to);
  return {
    id: h.id, title: h.title, description: h.description, notes: h.notes, icon: h.icon, priority: h.priority, isMandatory: h.isMandatory,
    targetMinutes: h.targetMinutes, preferredTime: h.preferredTime, reminderTime: h.reminderTime,
    category: h.category && { id: h.category.id, name: h.category.name, color: h.category.color },
    startDate: history.schedules[0]!.effectiveFrom, endDate: last.effectiveTo && addDays(last.effectiveTo, -1),
    schedule: current,
    /** Правка расписания, которая вступит в силу позже. */
    nextSchedule: active && upcoming ? upcoming : null,
    paused: pause ? { from: pause.from, to: pause.to } : null,
    ended: !active && !upcoming,
    stats: habitStats(history, today),
  };
}

@Injectable()
export class HabitsService {
  constructor(@Inject(DB) private readonly db: Db, @Inject(Clock) private readonly clock: Clock, @Inject(PlannerService) private readonly planner: PlannerService) {}

  async find(user: CurrentUser, id: string, db: Db | Tx = this.db): Promise<HabitRow> {
    const habit = await db.habit.findFirst({ where: { id, userId: user.id, deletedAt: null }, include: habitInclude });
    if (!habit) throw notFound();
    return habit;
  }

  async list(user: CurrentUser) {
    return (await loadHabits(this.db, user.id)).map((h) => habitView(h, user.today));
  }

  /** Блокирует привычку, чтобы одновременные правки не создали пересекающиеся версии. */
  private locked<T>(user: CurrentUser, id: string, run: (tx: Tx, habit: HabitRow) => Promise<T>) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM habits WHERE id = ${id}::uuid AND user_id = ${user.id}::uuid FOR UPDATE`;
      return run(tx, await this.find(user, id, tx));
    });
  }

  async create(user: CurrentUser, input: z.output<typeof habitCreate>, db: Db | Tx = this.db) {
    const { schedule, startDate, endDate, ...data } = input;
    const from = startDate ?? user.today;
    if (from < user.today) throw new AppError(400, 'start_in_past');
    if (endDate && endDate < from) throw new AppError(400, 'end_before_start');
    await assertCategory(db, user.id, data.categoryId);
    if ((await db.habit.count({ where: { userId: user.id } })) >= 200) throw new AppError(409, 'too_many_items');
    const habit = await db.habit.create({
      data: {
        ...data, userId: user.id,
        schedules: { create: {
          ...schedule, isMandatory: data.isMandatory ?? true, customRule: schedule.customRule ?? undefined, weekStart: user.settings.weekStart,
          anchorDate: toDbDate(from), effectiveFrom: toDbDate(from), effectiveTo: endDate ? toDbDate(addDays(endDate, 1)) : null,
        } },
      },
      include: habitInclude,
    });
    return habitView(habit, user.today);
  }

  async update(user: CurrentUser, id: string, input: z.output<typeof habitUpdate>) {
    const { endDate, ...data } = input;
    await assertCategory(this.db, user.id, data.categoryId);
    await this.locked(user, id, async (tx, habit) => {
      await tx.habit.update({ where: { id }, data });
      if (data.isMandatory !== undefined) await this.setMandatory(tx, habit, user.today, data.isMandatory);
      if (endDate !== undefined) await this.setEnd(tx, await this.find(user, id, tx), user.today, endDate);
    });
    return habitView(await this.find(user, id), user.today);
  }

  /** Новая обязательность действует с сегодняшнего дня. Нормам она не важна: у них свой показатель. */
  private async setMandatory(tx: Tx, habit: HabitRow, today: string, isMandatory: boolean) {
    for (const row of habit.schedules) {
      const s = toSchedule(row);
      if (s.isMandatory === isMandatory || (s.effectiveTo && s.effectiveTo <= today)) continue;
      if (s.effectiveFrom >= today || isQuota(s.type)) {
        await tx.habitSchedule.update({ where: { id: s.id }, data: { isMandatory } });
        continue;
      }
      const { id: _id, ...copy } = row;
      await tx.habitSchedule.update({ where: { id: s.id }, data: { effectiveTo: toDbDate(today) } });
      await tx.habitSchedule.create({ data: { ...copy, customRule: row.customRule ?? undefined, isMandatory, effectiveFrom: toDbDate(today) } });
    }
  }

  private async setEnd(tx: Tx, habit: HabitRow, today: string, endDate: string | null) {
    if (endDate && endDate < today) throw new AppError(400, 'end_in_past');
    const effectiveTo = endDate ? toDbDate(addDays(endDate, 1)) : null;
    // Ещё не начавшиеся версии после новой даты окончания уже не понадобятся.
    const kept = endDate ? habit.schedules.filter((s) => fromDbDate(s.effectiveFrom) <= endDate) : habit.schedules;
    const last = kept.at(-1);
    if (!last) throw new AppError(400, 'end_before_start');
    await tx.habitSchedule.deleteMany({ where: { habitId: habit.id, id: { notIn: kept.map((s) => s.id) } } });
    if (last.effectiveTo && fromDbDate(last.effectiveTo) <= today) {
      // Привычка уже закончилась: возобновляем с сегодня, а перерыв не превращаем в пропуски.
      const { id: _id, ...copy } = last;
      await tx.habitSchedule.create({ data: { ...copy, customRule: last.customRule ?? undefined, isMandatory: habit.isMandatory, effectiveFrom: toDbDate(today), effectiveTo } });
    } else await tx.habitSchedule.update({ where: { id: last.id }, data: { effectiveTo } });
  }

  async changeSchedule(user: CurrentUser, id: string, input: ScheduleInput) {
    await this.locked(user, id, async (tx, habit) => {
      const history = toHistory(habit);
      const versions = history.schedules;
      const current = scheduleOn(versions, user.today) ?? versions.find((v) => v.effectiveFrom > user.today) ?? versions.at(-1)!;
      const end = versions.at(-1)!.effectiveTo;
      const data = { ...input, customRule: input.customRule ?? undefined, weekStart: user.settings.weekStart, isMandatory: habit.isMandatory };

      const periodStart = current.type === 'monthly_quota' ? startOfMonth(user.today)
        : current.type === 'weekly_quota' ? startOfWeek(user.today, current.weekStart) : user.today;
      const untouched = history.logs.length === 0 && versions[0]!.effectiveFrom >= periodStart;
      // Нетронутую привычку просто заменяем, но дни до сегодня не должны стать пропусками нового расписания.
      const from = untouched ? (current.type === input.type || current.effectiveFrom > user.today ? current.effectiveFrom : user.today) : changeEffectiveFrom(current, input.type, user.today, history.logs.some((l) => l.occurrenceDate === user.today));
      if (end && from >= end) throw new AppError(409, 'habit_ended');

      await tx.habitSchedule.deleteMany({ where: { habitId: id, effectiveFrom: { gt: toDbDate(user.today) }, id: { not: current.id } } });
      if (untouched || from === current.effectiveFrom) {
        await tx.habitSchedule.update({ where: { id: current.id }, data: { ...data, anchorDate: toDbDate(from), effectiveFrom: toDbDate(from), effectiveTo: toDbDateOrNull(end) } });
        return;
      }
      const sameRhythm = current.type === input.type && current.intervalDays === input.intervalDays;
      await tx.habitSchedule.update({ where: { id: current.id }, data: { effectiveTo: toDbDate(from) } });
      await tx.habitSchedule.create({ data: {
        ...data, habitId: id, anchorDate: toDbDate(sameRhythm ? current.anchorDate : from), effectiveFrom: toDbDate(from), effectiveTo: toDbDateOrNull(end),
      } });
    });
    return habitView(await this.find(user, id), user.today);
  }

  /** Привычка исчезает из планов, но отметки и прошлые проценты остаются. */
  async remove(user: CurrentUser, id: string) {
    await this.locked(user, id, async (tx, habit) => {
      const loggedToday = habit.logs.some((l) => fromDbDate(l.occurrenceDate) === user.today);
      const stop = loggedToday ? addDays(user.today, 1) : user.today;
      for (const s of habit.schedules.map(toSchedule)) {
        if (s.effectiveTo && s.effectiveTo <= stop) continue;
        await tx.habitSchedule.update({ where: { id: s.id }, data: { effectiveTo: toDbDate(s.effectiveFrom > stop ? s.effectiveFrom : stop) } });
      }
      await tx.habit.update({ where: { id }, data: { deletedAt: this.clock.now() } });
      await tx.notification.deleteMany({ where: { habitId: id, status: 'pending' } });
    });
  }

  async pause(user: CurrentUser, id: string, to: string | null) {
    if (to && to < user.today) throw new AppError(400, 'end_in_past');
    await this.locked(user, id, async (tx, habit) => {
      const from = habit.logs.some((l) => fromDbDate(l.occurrenceDate) === user.today) ? addDays(user.today, 1) : user.today;
      if (to && to < from) throw new AppError(400, 'end_in_past');
      await this.endPauses(tx, id, from);
      await tx.habitPause.create({ data: { habitId: id, fromDate: toDbDate(from), toDate: toDbDateOrNull(to) } });
    });
    return habitView(await this.find(user, id), user.today);
  }

  async resume(user: CurrentUser, id: string) {
    await this.locked(user, id, (tx) => this.endPauses(tx, id, user.today));
    return habitView(await this.find(user, id), user.today);
  }

  private async endPauses(tx: Tx, habitId: string, from: string) {
    await tx.habitPause.deleteMany({ where: { habitId, fromDate: { gte: toDbDate(from) } } });
    await tx.habitPause.updateMany({ where: { habitId, OR: [{ toDate: null }, { toDate: { gte: toDbDate(from) } }] }, data: { toDate: toDbDate(addDays(from, -1)) } });
  }

  async log(user: CurrentUser, id: string, day: string, input: z.output<typeof logInput>) {
    await this.locked(user, id, async (tx, habit) => {
      const history = toHistory(habit);
      this.assertLoggable(user, history, day, input);
      const schedule = scheduleOn(history.schedules, day)!;
      const old = habit.logs.find((l) => fromDbDate(l.occurrenceDate) === day);
      const fact = {
        status: input.status, postponedTo: input.status === 'postponed' ? toDbDateOrNull(input.postponedTo) : (old?.postponedTo ?? null),
        minutes: input.minutes === undefined ? (old?.minutes ?? null) : input.minutes, note: input.note ?? old?.note ?? '',
        timezone: user.settings.timezone, recordedAt: this.clock.now(),
        habitTitle: habit.title, categoryName: habit.category?.name ?? null, scheduleType: schedule.type, isMandatory: schedule.isMandatory, targetMinutes: habit.targetMinutes,
      };
      await tx.habitLog.upsert({
        where: { habitId_occurrenceDate: { habitId: id, occurrenceDate: toDbDate(day) } },
        create: { ...fact, userId: user.id, habitId: id, occurrenceDate: toDbDate(day) }, update: fact,
      });
    });
    await this.planner.resolve(user.id, id, day);
    return habitView(await this.find(user, id), user.today);
  }

  private assertLoggable(user: CurrentUser, h: HabitHistory, day: string, input: z.output<typeof logInput>) {
    if (day > user.today) throw new AppError(400, 'date_in_future');
    if (day < addDays(user.today, -EDITABLE_DAYS)) throw new AppError(400, 'date_too_old');
    const schedule = scheduleOn(h.schedules, day);
    if (!schedule) throw new AppError(400, 'not_scheduled');
    if (isQuota(schedule.type)) {
      if (input.status !== 'completed') throw new AppError(400, 'quota_only_completed');
      return;
    }
    if (!isDueOn(h, day)) throw new AppError(400, 'not_scheduled');
    if (input.status !== 'postponed') return;
    const next = nextOccurrence(h, day);
    if (!input.postponedTo || input.postponedTo <= day || input.postponedTo < user.today) throw new AppError(400, 'postpone_date_invalid');
    if (next && input.postponedTo >= next) throw new AppError(400, 'postpone_after_next', { latest: addDays(next, -1) });
  }

  async unlog(user: CurrentUser, id: string, day: string) {
    if (day < addDays(user.today, -EDITABLE_DAYS)) throw new AppError(400, 'date_too_old');
    const old = (await this.find(user, id)).logs.find((l) => fromDbDate(l.occurrenceDate) === day);
    // Отмена отметки у перенесённого занятия возвращает его в перенесённые, а не в пропущенные.
    if (old?.postponedTo && old.status !== 'postponed') await this.db.habitLog.update({ where: { id: old.id }, data: { status: 'postponed' } });
    else await this.db.habitLog.deleteMany({ where: { habitId: id, userId: user.id, occurrenceDate: toDbDate(day) } });
    return habitView(await this.find(user, id), user.today);
  }

  async history(user: CurrentUser, id: string) {
    const habit = await this.find(user, id);
    const h = toHistory(habit);
    const from = addDays(user.today, -181);
    return {
      ...habitView(habit, user.today),
      occurrences: occurrences(h, from, user.today, user.today),
      periods: quotaPeriods(h, from, user.today, user.today),
      logs: habit.logs.filter((l) => fromDbDate(l.occurrenceDate) >= from).map((l) => ({
        date: fromDbDate(l.occurrenceDate), status: l.status, minutes: l.minutes, note: l.note, title: l.habitTitle,
      })).reverse(),
    };
  }
}

@ApiTags('habits')
@Controller('habits')
class HabitsController {
  constructor(@Inject(HabitsService) private readonly habits: HabitsService, @Inject(PlannerService) private readonly planner: PlannerService) {}

  private async replanned<T>(user: CurrentUser, work: Promise<T>) {
    const result = await work;
    await this.planner.replan(user.id);
    return result;
  }

  @Get() list(@User() u: CurrentUser) { return this.habits.list(u); }
  @Get(':id') one(@User() u: CurrentUser, @Param('id', uuid) id: string) { return this.habits.history(u, id); }
  @Post() @Accepts(habitCreate)
  create(@User() u: CurrentUser, @Body(zod(habitCreate)) body: z.output<typeof habitCreate>) { return this.replanned(u, this.habits.create(u, body)); }
  @Patch(':id') @Accepts(habitUpdate)
  update(@User() u: CurrentUser, @Param('id', uuid) id: string, @Body(zod(habitUpdate)) body: z.output<typeof habitUpdate>) {
    return this.replanned(u, this.habits.update(u, id, body));
  }
  @Put(':id/schedule') @Accepts(scheduleInput)
  schedule(@User() u: CurrentUser, @Param('id', uuid) id: string, @Body(zod(scheduleInput)) body: ScheduleInput) {
    return this.replanned(u, this.habits.changeSchedule(u, id, body));
  }
  @Delete(':id') @HttpCode(204) remove(@User() u: CurrentUser, @Param('id', uuid) id: string) { return this.habits.remove(u, id); }
  @Post(':id/pause') @HttpCode(200) @Accepts(pauseInput)
  pause(@User() u: CurrentUser, @Param('id', uuid) id: string, @Body(zod(pauseInput)) body: z.output<typeof pauseInput>) {
    return this.replanned(u, this.habits.pause(u, id, body.to));
  }
  @Post(':id/resume') @HttpCode(200) resume(@User() u: CurrentUser, @Param('id', uuid) id: string) { return this.replanned(u, this.habits.resume(u, id)); }
  @Put(':id/logs/:date') @Accepts(logInput)
  log(@User() u: CurrentUser, @Param('id', uuid) id: string, @Param('date', date) day: string, @Body(zod(logInput)) body: z.output<typeof logInput>) {
    return this.habits.log(u, id, day, body);
  }
  @Delete(':id/logs/:date') unlog(@User() u: CurrentUser, @Param('id', uuid) id: string, @Param('date', date) day: string) {
    return this.replanned(u, this.habits.unlog(u, id, day));
  }
}

@ApiTags('categories')
@Controller('categories')
class CategoriesController {
  constructor(@Inject(DB) private readonly db: Db) {}
  private readonly fail = (e: { code?: string }) => {
    if (e.code === 'P2002') throw new AppError(409, 'category_exists');
    throw e;
  };
  @Get() list(@User() u: CurrentUser) {
    return this.db.category.findMany({ where: { userId: u.id }, orderBy: { name: 'asc' }, omit: { userId: true } });
  }
  @Post() @Accepts(categoryInput)
  create(@User() u: CurrentUser, @Body(zod(categoryInput)) body: z.output<typeof categoryInput>) {
    return this.db.category.create({ data: { ...body, userId: u.id }, omit: { userId: true } }).catch(this.fail);
  }
  @Patch(':id') @Accepts(categoryUpdate)
  async update(@User() u: CurrentUser, @Param('id', uuid) id: string, @Body(zod(categoryUpdate)) body: z.output<typeof categoryUpdate>) {
    const { count } = await this.db.category.updateMany({ where: { id, userId: u.id }, data: body }).catch(this.fail);
    if (!count) throw notFound();
    return { id, ...body };
  }
  @Delete(':id') @HttpCode(204)
  async remove(@User() u: CurrentUser, @Param('id', uuid) id: string) {
    const { count } = await this.db.category.deleteMany({ where: { id, userId: u.id } });
    if (!count) throw notFound();
  }
}

@Module({ controllers: [HabitsController, CategoriesController], providers: [HabitsService], exports: [HabitsService] })
export class HabitsModule {}
