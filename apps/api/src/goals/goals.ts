import { Body, Controller, Delete, Get, HttpCode, Inject, Injectable, Module, Param, Patch, Post, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { goalCreate, goalProgress, goalUpdate, milestoneCreate, milestoneOrder, milestoneProgress, milestoneUpdate, toPercent, type MilestoneInput } from '@lifeos/core';
import { fromDbDateOrNull, toDbDate, toDbDateOrNull, type Prisma } from '@lifeos/db';
import type { z } from 'zod';
import { Clock, DB, type Db, type Tx } from '../common/common.module.js';
import { Accepts, AppError, notFound, User, uuid, zod } from '../common/http.js';
import type { CurrentUser } from '../common/user.js';
import { assertCategory } from '../habits/habits.js';

const goalInclude = {
  category: true,
  milestones: {
    orderBy: { position: 'asc' },
    include: {
      tasks: { include: { task: { select: { id: true, title: true, status: true, dueDate: true, deletedAt: true } } } },
      habits: { include: { habit: { select: { id: true, title: true, deletedAt: true, logs: { where: { status: 'completed' }, select: { occurrenceDate: true } } } } } },
    },
  },
} satisfies Prisma.GoalInclude;
type GoalRow = Prisma.GoalGetPayload<{ include: typeof goalInclude }>;

function milestoneView(m: GoalRow['milestones'][number]) {
  // Удалённая или отменённая задача больше не цель, но выполненная остаётся заслугой.
  const tasks = m.tasks.map((t) => t.task).filter((t) => t.status === 'completed' || (t.status === 'open' && !t.deletedAt));
  const habits = m.habits.map((l) => ({
    habitId: l.habitId, title: l.habit.title, deleted: !!l.habit.deletedAt, targetCount: l.targetCount,
    completions: l.habit.logs.filter((x) => x.occurrenceDate >= l.countFrom).length,
  }));
  const input: MilestoneInput = {
    completed: !!m.completedAt, manualProgress: m.manualProgress, weight: 1,
    items: [
      ...tasks.map((t) => ({ kind: 'task' as const, done: t.status === 'completed', weight: 1 })),
      ...habits.map((h) => ({ kind: 'habit' as const, completions: h.completions, target: h.targetCount, weight: 1 })),
    ],
  };
  return {
    input,
    view: {
      id: m.id, title: m.title, description: m.description, notes: m.notes, deadline: fromDbDateOrNull(m.deadline), completed: !!m.completedAt,
      manualProgress: m.manualProgress, progress: toPercent(milestoneProgress(input)), automatic: input.items.length > 0,
      tasks: tasks.map((t) => ({ id: t.id, title: t.title, status: t.status, dueDate: fromDbDateOrNull(t.dueDate) })), habits,
    },
  };
}

export function goalView(g: GoalRow) {
  const milestones = g.milestones.map(milestoneView);
  return {
    id: g.id, title: g.title, description: g.description, outcome: g.outcome, motivation: g.motivation, priority: g.priority, status: g.status,
    targetDate: fromDbDateOrNull(g.targetDate), category: g.category && { id: g.category.id, name: g.category.name, color: g.category.color },
    progress: g.status === 'completed' ? 100 : toPercent(goalProgress(milestones.map((m) => m.input))), milestones: milestones.map((m) => m.view),
  };
}

@Injectable()
export class GoalsService {
  constructor(@Inject(DB) private readonly db: Db, @Inject(Clock) private readonly clock: Clock) {}

  async list(user: CurrentUser) {
    return (await this.db.goal.findMany({ where: { userId: user.id }, include: goalInclude, orderBy: [{ createdAt: 'asc' }] })).map(goalView);
  }

  async one(user: CurrentUser, id: string) {
    const goal = await this.db.goal.findFirst({ where: { id, userId: user.id }, include: goalInclude });
    if (!goal) throw notFound();
    return goalView(goal);
  }

  async create(user: CurrentUser, { milestones, targetDate, ...data }: z.output<typeof goalCreate>) {
    await assertCategory(this.db, user.id, data.categoryId);
    if ((await this.db.goal.count({ where: { userId: user.id } })) >= 100) throw new AppError(409, 'too_many_items');
    const id = await this.db.$transaction(async (tx) => {
      const goal = await tx.goal.create({ data: { ...data, userId: user.id, targetDate: toDbDateOrNull(targetDate) } });
      for (const [position, m] of milestones.entries()) await this.insertMilestone(tx, user, goal.id, position, m);
      return goal.id;
    });
    return this.one(user, id);
  }

  async update(user: CurrentUser, id: string, { targetDate, ...data }: z.output<typeof goalUpdate>) {
    await assertCategory(this.db, user.id, data.categoryId);
    const { count } = await this.db.goal.updateMany({
      where: { id, userId: user.id }, data: { ...data, ...(targetDate !== undefined && { targetDate: toDbDateOrNull(targetDate) }) },
    });
    if (!count) throw notFound();
    return this.one(user, id);
  }

  async remove(user: CurrentUser, id: string) {
    const { count } = await this.db.goal.deleteMany({ where: { id, userId: user.id } });
    if (!count) throw notFound();
  }

  async insertMilestone(tx: Tx, user: CurrentUser, goalId: string, position: number, m: z.output<typeof milestoneCreate>) {
    const row = await tx.milestone.create({
      data: {
        goalId, position, title: m.title, description: m.description, notes: m.notes, deadline: toDbDateOrNull(m.deadline),
        manualProgress: m.manualProgress, completedAt: m.completed ? this.clock.now() : null,
      },
    });
    await this.setLinks(tx, user, row.id, m);
    return row;
  }

  private async setLinks(tx: Tx, user: CurrentUser, milestoneId: string, m: z.output<typeof milestoneUpdate>) {
    if (m.taskIds) {
      const ids = [...new Set(m.taskIds)];
      if ((await tx.task.count({ where: { id: { in: ids }, userId: user.id } })) !== ids.length) throw new AppError(400, 'unknown_task');
      await tx.milestoneTask.deleteMany({ where: { milestoneId, taskId: { notIn: ids } } });
      await tx.milestoneTask.createMany({ data: ids.map((taskId) => ({ milestoneId, taskId })), skipDuplicates: true });
    }
    if (m.habits) {
      const ids = [...new Set(m.habits.map((h) => h.habitId))];
      if ((await tx.habit.count({ where: { id: { in: ids }, userId: user.id } })) !== ids.length) throw new AppError(400, 'unknown_habit');
      await tx.milestoneHabit.deleteMany({ where: { milestoneId, habitId: { notIn: ids } } });
      for (const { habitId, targetCount } of m.habits) {
        await tx.milestoneHabit.upsert({
          where: { milestoneId_habitId: { milestoneId, habitId } },
          create: { milestoneId, habitId, targetCount, countFrom: toDbDate(user.today) }, update: { targetCount },
        });
      }
    }
  }

  private async goalOf(user: CurrentUser, milestoneId: string) {
    const m = await this.db.milestone.findFirst({ where: { id: milestoneId, goal: { userId: user.id } } });
    if (!m) throw notFound();
    return m;
  }

  async addMilestone(user: CurrentUser, goalId: string, body: z.output<typeof milestoneCreate>) {
    if ((await this.one(user, goalId)).milestones.length >= 50) throw new AppError(409, 'too_many_items');
    await this.db.$transaction(async (tx) => {
      const last = await tx.milestone.aggregate({ where: { goalId }, _max: { position: true } });
      await this.insertMilestone(tx, user, goalId, (last._max.position ?? -1) + 1, body);
    });
    return this.one(user, goalId);
  }

  async updateMilestone(user: CurrentUser, id: string, body: z.output<typeof milestoneUpdate>) {
    const m = await this.goalOf(user, id);
    const { taskIds: _t, habits: _h, deadline, completed, ...data } = body;
    await this.db.$transaction(async (tx) => {
      await tx.milestone.update({ where: { id }, data: {
        ...data,
        ...(deadline !== undefined && { deadline: toDbDateOrNull(deadline) }),
        ...(completed !== undefined && { completedAt: completed ? (m.completedAt ?? this.clock.now()) : null }),
      } });
      await this.setLinks(tx, user, id, body);
    });
    return this.one(user, m.goalId);
  }

  async removeMilestone(user: CurrentUser, id: string) {
    const m = await this.goalOf(user, id);
    await this.db.milestone.delete({ where: { id } });
    return this.one(user, m.goalId);
  }

  async reorder(user: CurrentUser, goalId: string, ids: string[]) {
    const goal = await this.one(user, goalId);
    const known = new Set(goal.milestones.map((m) => m.id));
    if (ids.length !== known.size || new Set(ids).size !== ids.length || ids.some((id) => !known.has(id))) throw new AppError(409, 'milestones_changed');
    await this.db.$transaction(ids.map((id, position) => this.db.milestone.update({ where: { id }, data: { position } })));
    return this.one(user, goalId);
  }
}

@ApiTags('goals')
@Controller()
class GoalsController {
  constructor(@Inject(GoalsService) private readonly goals: GoalsService) {}
  @Get('goals') list(@User() u: CurrentUser) { return this.goals.list(u); }
  @Get('goals/:id') one(@User() u: CurrentUser, @Param('id', uuid) id: string) { return this.goals.one(u, id); }
  @Post('goals') @Accepts(goalCreate) create(@User() u: CurrentUser, @Body(zod(goalCreate)) body: z.output<typeof goalCreate>) { return this.goals.create(u, body); }
  @Patch('goals/:id') @Accepts(goalUpdate)
  update(@User() u: CurrentUser, @Param('id', uuid) id: string, @Body(zod(goalUpdate)) body: z.output<typeof goalUpdate>) { return this.goals.update(u, id, body); }
  @Delete('goals/:id') @HttpCode(204) remove(@User() u: CurrentUser, @Param('id', uuid) id: string) { return this.goals.remove(u, id); }
  @Post('goals/:id/milestones') @Accepts(milestoneCreate)
  add(@User() u: CurrentUser, @Param('id', uuid) id: string, @Body(zod(milestoneCreate)) body: z.output<typeof milestoneCreate>) { return this.goals.addMilestone(u, id, body); }
  @Put('goals/:id/milestones/order') @Accepts(milestoneOrder)
  order(@User() u: CurrentUser, @Param('id', uuid) id: string, @Body(zod(milestoneOrder)) body: z.output<typeof milestoneOrder>) { return this.goals.reorder(u, id, body.ids); }
  @Patch('milestones/:id') @Accepts(milestoneUpdate)
  updateMilestone(@User() u: CurrentUser, @Param('id', uuid) id: string, @Body(zod(milestoneUpdate)) body: z.output<typeof milestoneUpdate>) { return this.goals.updateMilestone(u, id, body); }
  @Delete('milestones/:id') removeMilestone(@User() u: CurrentUser, @Param('id', uuid) id: string) { return this.goals.removeMilestone(u, id); }
}

@Module({ controllers: [GoalsController], providers: [GoalsService], exports: [GoalsService] })
export class GoalsModule {}
