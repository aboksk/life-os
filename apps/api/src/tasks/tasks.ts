import { Body, Controller, Delete, Get, HttpCode, Inject, Injectable, Module, Param, Patch, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { logicalDate, taskCreate, taskUpdate } from '@lifeos/core';
import { fromDbDateOrNull, toDbDate, toDbDateOrNull, type Prisma } from '@lifeos/db';
import type { z } from 'zod';
import { Clock, DB, type Db } from '../common/common.module.js';
import { Accepts, AppError, notFound, User, uuid, zod } from '../common/http.js';
import type { CurrentUser } from '../common/user.js';
import { assertCategory } from '../habits/habits.js';
import { PlannerService } from '../notifications/planner.js';

export const taskInclude = { category: true } satisfies Prisma.TaskInclude;
type TaskRow = Prisma.TaskGetPayload<{ include: typeof taskInclude }>;

export const taskView = (t: TaskRow, today: string) => {
  const dueDate = fromDbDateOrNull(t.dueDate);
  return {
    id: t.id, title: t.title, description: t.description, priority: t.priority, status: t.status, dueDate, dueTime: t.dueTime,
    originalDueDate: fromDbDateOrNull(t.originalDueDate), estimateMinutes: t.estimateMinutes, remindAt: t.remindAt,
    completedOn: fromDbDateOrNull(t.completedOn), overdue: t.status === 'open' && !!dueDate && dueDate < today,
    category: t.category && { id: t.category.id, name: t.category.name, color: t.category.color },
  };
};

@Injectable()
export class TasksService {
  constructor(@Inject(DB) private readonly db: Db, @Inject(Clock) private readonly clock: Clock, @Inject(PlannerService) private readonly planner: PlannerService) {}

  async list(user: CurrentUser) {
    const rows = await this.db.task.findMany({
      where: { userId: user.id, deletedAt: null }, include: taskInclude, orderBy: [{ dueDate: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
    });
    return rows.map((t) => taskView(t, user.today));
  }

  async create(user: CurrentUser, { dueDate, ...data }: z.output<typeof taskCreate>) {
    await assertCategory(this.db, user.id, data.categoryId);
    if ((await this.db.task.count({ where: { userId: user.id, deletedAt: null } })) >= 3000) throw new AppError(409, 'too_many_items');
    const due = toDbDateOrNull(dueDate);
    const task = await this.db.task.create({
      data: { ...data, userId: user.id, dueDate: due, originalDueDate: due, createdAt: this.clock.now() }, include: taskInclude,
    });
    await this.planner.replan(user.id);
    return taskView(task, user.today);
  }

  async update(user: CurrentUser, id: string, { dueDate, status, ...data }: z.output<typeof taskUpdate>) {
    const old = await this.db.task.findFirst({ where: { id, userId: user.id, deletedAt: null } });
    if (!old) throw notFound();
    await assertCategory(this.db, user.id, data.categoryId);
    const { timezone, rolloverHour } = user.settings;
    // В день создания правка срока считается исправлением, позже это уже перенос.
    const sameDay = logicalDate(old.createdAt, timezone, rolloverHour) === user.today;
    const task = await this.db.task.update({
      where: { id }, include: taskInclude,
      data: {
        ...data,
        ...(dueDate !== undefined && { dueDate: toDbDateOrNull(dueDate), originalDueDate: !old.originalDueDate || sameDay ? toDbDateOrNull(dueDate) : old.originalDueDate }),
        ...(status !== undefined && status !== old.status && { status, completedOn: status === 'completed' ? toDbDate(user.today) : null }),
      },
    });
    await this.planner.replan(user.id);
    return taskView(task, user.today);
  }

  async remove(user: CurrentUser, id: string) {
    const { count } = await this.db.task.updateMany({ where: { id, userId: user.id, deletedAt: null }, data: { deletedAt: this.clock.now() } });
    if (!count) throw notFound();
    await this.db.notification.deleteMany({ where: { taskId: id, status: 'pending' } });
  }
}

@ApiTags('tasks')
@Controller('tasks')
class TasksController {
  constructor(@Inject(TasksService) private readonly tasks: TasksService) {}
  @Get() list(@User() u: CurrentUser) { return this.tasks.list(u); }
  @Post() @Accepts(taskCreate) create(@User() u: CurrentUser, @Body(zod(taskCreate)) body: z.output<typeof taskCreate>) { return this.tasks.create(u, body); }
  @Patch(':id') @Accepts(taskUpdate)
  update(@User() u: CurrentUser, @Param('id', uuid) id: string, @Body(zod(taskUpdate)) body: z.output<typeof taskUpdate>) { return this.tasks.update(u, id, body); }
  @Delete(':id') @HttpCode(204) remove(@User() u: CurrentUser, @Param('id', uuid) id: string) { return this.tasks.remove(u, id); }
}

@Module({ controllers: [TasksController], providers: [TasksService], exports: [TasksService] })
export class TasksModule {}
