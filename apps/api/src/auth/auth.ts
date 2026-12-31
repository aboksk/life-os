import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  Body, Controller, Delete, Get, HttpCode, Inject, Injectable, Module, Patch, Post, Req, Res, type CanActivate, type ExecutionContext,
} from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { ApiTags } from '@nestjs/swagger';
import {
  addDays, deleteAccountInput, eachDay, loginInput, matches, notificationSettingsInput, onboardingInput, passwordInput, registerInput, settingsInput, startOfWeek,
} from '@lifeos/core';
import { fromDbDate, toDbDate } from '@lifeos/db';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { Clock, DB, RateLimiter, type Db } from '../common/common.module.js';
import { CONFIG, type Config, registrationOpen } from '../common/config.js';
import { Accepts, AppError, Public, PUBLIC, User, zod } from '../common/http.js';
import { toCurrentUser, withPrefs, type CurrentUser } from '../common/user.js';
import { HabitsModule, HabitsService } from '../habits/habits.js';
import { toSchedule } from '../habits/history.js';
import { PlannerService } from '../notifications/planner.js';
import { hashPassword, verifyPassword } from './password.js';

export const COOKIE = 'lifeos_session';
const SESSION_DAYS = 30;
const HOUR = 3_600_000;
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const DEFAULT_CATEGORIES = {
  en: [['Learning', 'blue'], ['Health', 'green'], ['Work', 'orange'], ['Money', 'teal'], ['Rest', 'grey']],
  ru: [['Учёба', 'blue'], ['Здоровье', 'green'], ['Работа', 'orange'], ['Деньги', 'teal'], ['Отдых', 'grey']],
} as const;

export const profile = (u: CurrentUser) => {
  const { userId: _s, ...settings } = u.settings;
  const { userId: _n, ...notifications } = u.prefs;
  return { id: u.id, email: u.email, name: u.name, onboarded: !!u.onboardedAt, today: u.today, settings, notifications };
};

@Injectable()
export class AuthService {
  private dummyHash?: Promise<string>;
  constructor(
    @Inject(DB) private readonly db: Db, @Inject(CONFIG) private readonly config: Config,
    @Inject(Clock) private readonly clock: Clock, @Inject(RateLimiter) private readonly limiter: RateLimiter,
  ) {}

  private limit(key: string, max: number, windowMs: number) {
    if (!this.limiter.allow(key, max, windowMs)) throw new AppError(429, 'too_many_attempts');
  }

  inviteRequired = () => !!this.config.INVITE_CODE || !registrationOpen(this.config);
  private inviteMatches(code: string) {
    return !!this.config.INVITE_CODE && timingSafeEqual(Buffer.from(sha256(code)), Buffer.from(sha256(this.config.INVITE_CODE)));
  }

  async register(input: z.output<typeof registerInput>, ip: string) {
    this.limit(`register:${ip}`, 30, HOUR);
    if (this.inviteRequired() && !this.inviteMatches(input.invite)) throw new AppError(403, 'invite_required');
    const passwordHash = await hashPassword(input.password);
    const user = await this.db.user.create({
      data: {
        email: input.email, name: input.name, passwordHash,
        settings: { create: { locale: input.locale, timezone: input.timezone } },
        notifications: { create: {} },
        categories: { create: DEFAULT_CATEGORIES[input.locale].map(([name, color]) => ({ name, color })) },
      },
      include: withPrefs,
    }).catch((e: { code?: string }) => {
      if (e.code === 'P2002') throw new AppError(409, 'email_taken');
      throw e;
    });
    return { user: toCurrentUser(user, this.clock.now()), token: await this.createSession(user.id) };
  }

  async login(input: z.output<typeof loginInput>, ip: string) {
    this.limit(`login-ip:${ip}`, 60, HOUR / 4);
    // Строгий счётчик привязан к адресу: иначе посторонний мог бы блокировать вход, зная одну почту.
    const key = `login:${input.email}:${ip}`;
    this.limit(key, 10, HOUR / 4);
    this.limit(`login-email:${input.email}`, 100, HOUR / 4);
    const user = await this.db.user.findUnique({ where: { email: input.email }, include: withPrefs });
    // Для несуществующей почты считаем хеш так же долго, чтобы по времени её нельзя было угадать.
    this.dummyHash ??= hashPassword(randomBytes(16).toString('hex'));
    const ok = await verifyPassword(input.password, user?.passwordHash ?? (await this.dummyHash));
    if (!user || !ok) throw new AppError(401, 'wrong_credentials');
    this.limiter.reset(key);
    return { user: toCurrentUser(user, this.clock.now()), token: await this.createSession(user.id) };
  }

  private async createSession(userId: string) {
    const token = randomBytes(32).toString('base64url');
    const now = this.clock.now().getTime();
    await this.db.session.deleteMany({ where: { userId, expiresAt: { lt: new Date(now) } } });
    await this.db.session.create({ data: { userId, tokenHash: sha256(token), expiresAt: new Date(now + SESSION_DAYS * 24 * HOUR) } });
    return token;
  }

  async authenticate(token: string | undefined): Promise<CurrentUser | null> {
    if (!token) return null;
    const session = await this.db.session.findUnique({ where: { tokenHash: sha256(token) }, include: { user: { include: withPrefs } } });
    const now = this.clock.now();
    if (!session || session.expiresAt <= now) return null;
    return toCurrentUser(session.user, now, session);
  }

  logout = (sessionId: string) => this.db.session.deleteMany({ where: { id: sessionId } });

  async checkPassword(userId: string, password: string) {
    this.limit(`password:${userId}`, 10, HOUR / 4);
    const { passwordHash } = await this.db.user.findUniqueOrThrow({ where: { id: userId } });
    if (!(await verifyPassword(password, passwordHash))) throw new AppError(403, 'wrong_password');
  }

  async changePassword(user: CurrentUser, input: z.output<typeof passwordInput>) {
    await this.checkPassword(user.id, input.current);
    await this.db.$transaction([
      this.db.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(input.next) } }),
      this.db.session.deleteMany({ where: { userId: user.id, id: { not: user.sessionId } } }),
    ]);
  }

  setCookie(res: Response, token: string) {
    res.cookie(COOKIE, token, {
      httpOnly: true, sameSite: 'lax', path: '/', secure: this.config.WEB_ORIGIN.startsWith('https:'), maxAge: SESSION_DAYS * 24 * HOUR,
    });
  }
}

/** Требует сессию и для изменяющих запросов проверяет источник, чтобы чужой сайт не мог действовать от имени пользователя. */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService, @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(CONFIG) private readonly config: Config, @Inject(RateLimiter) private readonly limiter: RateLimiter,
  ) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<Request & { user?: CurrentUser }>();
    const origin = req.headers.origin;
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && origin && origin !== this.config.WEB_ORIGIN) throw new AppError(403, 'bad_origin');
    const user = await this.auth.authenticate((req.cookies as Record<string, string> | undefined)?.[COOKIE]);
    if (user && !this.limiter.allow(`user:${user.id}`, 600, 60_000)) throw new AppError(429, 'too_many_attempts');
    if (user) req.user = user;
    else if (!this.reflector.getAllAndOverride<boolean>(PUBLIC, [ctx.getHandler(), ctx.getClass()])) throw new AppError(401, 'unauthenticated');
    return true;
  }
}

@ApiTags('auth')
@Controller('auth')
class AuthController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  @Public() @Get('options')
  options() { return { inviteRequired: this.auth.inviteRequired() }; }

  @Public() @Post('register') @Accepts(registerInput)
  async register(@Body(zod(registerInput)) body: z.output<typeof registerInput>, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { user, token } = await this.auth.register(body, req.ip ?? '');
    this.auth.setCookie(res, token);
    return profile(user);
  }

  @Public() @Post('login') @HttpCode(200) @Accepts(loginInput)
  async login(@Body(zod(loginInput)) body: z.output<typeof loginInput>, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { user, token } = await this.auth.login(body, req.ip ?? '');
    this.auth.setCookie(res, token);
    return profile(user);
  }

  @Post('logout') @HttpCode(204)
  async logout(@User() user: CurrentUser, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(user.sessionId);
    res.clearCookie(COOKIE, { path: '/' });
  }

  @Post('password') @HttpCode(204) @Accepts(passwordInput)
  async password(@User() user: CurrentUser, @Body(zod(passwordInput)) body: z.output<typeof passwordInput>) {
    await this.auth.changePassword(user, body);
  }
}

@ApiTags('me')
@Controller('me')
class MeController {
  constructor(
    @Inject(DB) private readonly db: Db, @Inject(AuthService) private readonly auth: AuthService, @Inject(Clock) private readonly clock: Clock,
    @Inject(HabitsService) private readonly habits: HabitsService, @Inject(PlannerService) private readonly planner: PlannerService,
  ) {}

  private async reload(id: string) {
    return toCurrentUser(await this.db.user.findUniqueOrThrow({ where: { id }, include: withPrefs }), this.clock.now());
  }

  @Get()
  me(@User() user: CurrentUser) { return profile(user); }

  @Patch('settings') @Accepts(settingsInput)
  async settings(@User() user: CurrentUser, @Body(zod(settingsInput)) { name, ...data }: z.output<typeof settingsInput>) {
    await this.db.$transaction(async (tx) => {
      if (name !== undefined) await tx.user.update({ where: { id: user.id }, data: { name } });
      await tx.userSettings.update({ where: { userId: user.id }, data });
      if (data.weekStart && data.weekStart !== user.settings.weekStart) {
        // Недельные нормы переходят на новую границу со следующего начала недели.
        const from = addDays(startOfWeek(user.today, data.weekStart), 7);
        const current = await tx.habitSchedule.findMany({
          where: { habit: { userId: user.id, deletedAt: null }, type: { in: ['weekly_quota', 'custom'] }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: toDbDate(from) } }] },
        });
        for (const { id, ...s } of current) {
          // «Раз в N недель» отсчитываем от ближайшего занятия, иначе новая граница недели сдвинет чередование.
          if (s.type === 'custom') {
            const old = toSchedule({ id, ...s });
            const next = eachDay(from, addDays(from, 90)).find((d) => matches(old, d));
            if (next) s.anchorDate = toDbDate(next);
          }
          if (fromDbDate(s.effectiveFrom) >= from) {
            await tx.habitSchedule.update({ where: { id }, data: { weekStart: data.weekStart, anchorDate: s.anchorDate } });
            continue;
          }
          await tx.habitSchedule.update({ where: { id }, data: { effectiveTo: toDbDate(from) } });
          await tx.habitSchedule.create({ data: { ...s, customRule: s.customRule ?? undefined, weekStart: data.weekStart, effectiveFrom: toDbDate(from) } });
        }
      }
    });
    await this.planner.replan(user.id);
    return profile(await this.reload(user.id));
  }

  @Patch('notifications') @Accepts(notificationSettingsInput)
  async notifications(@User() user: CurrentUser, @Body(zod(notificationSettingsInput)) data: z.output<typeof notificationSettingsInput>) {
    if (data.channel === 'web_push' && !(await this.db.pushSubscription.count({ where: { userId: user.id } }))) throw new AppError(409, 'channel_not_linked');
    if ((data.channel === 'telegram' || data.channel === 'whatsapp')
      && !(await this.db.userChannel.count({ where: { userId: user.id, channel: data.channel } }))) throw new AppError(409, 'channel_not_linked');
    await this.db.notificationPreferences.update({ where: { userId: user.id }, data });
    await this.planner.replan(user.id);
    return profile(await this.reload(user.id));
  }

  @Post('onboarding') @HttpCode(200) @Accepts(onboardingInput)
  async onboarding(@User() user: CurrentUser, @Body(zod(onboardingInput)) body: z.output<typeof onboardingInput>) {
    // Отметка ставится условно, поэтому повторная отправка не создаст всё второй раз.
    const first = await this.db.user.updateMany({ where: { id: user.id, onboardedAt: null }, data: { onboardedAt: this.clock.now() } });
    if (first.count === 0) return profile(await this.reload(user.id));
    const { name, ...settings } = body.settings;
    const { channel: _channel, ...notifications } = body.notifications;
    if (name !== undefined) await this.db.user.update({ where: { id: user.id }, data: { name } });
    await this.db.userSettings.update({ where: { userId: user.id }, data: settings });
    await this.db.notificationPreferences.update({ where: { userId: user.id }, data: notifications });
    const fresh = await this.reload(user.id);
    if (body.goals.length) await this.db.goal.createMany({ data: body.goals.map((title) => ({ userId: user.id, title })) });
    for (const h of body.habits) {
      const daily = h.sessionsPerWeek === 7;
      await this.habits.create(fresh, {
        title: h.title, targetMinutes: h.minutes,
        schedule: { type: daily ? 'daily' : 'weekly_quota', quota: daily ? null : h.sessionsPerWeek, weekdays: [], intervalDays: null, customRule: null, graceDays: 0 },
      });
    }
    await this.planner.replan(user.id);
    return profile(fresh);
  }

  @Get('export')
  async export(@User() user: CurrentUser, @Res({ passthrough: true }) res: Response) {
    res.setHeader('Content-Disposition', 'attachment; filename="lifeos-export.json"');
    const where = { userId: user.id };
    const [categories, habits, tasks, goals, notifications, channels, plans, conversations] = await Promise.all([
      this.db.category.findMany({ where }),
      this.db.habit.findMany({ where, include: { schedules: true, pauses: true, logs: true } }),
      this.db.task.findMany({ where }),
      this.db.goal.findMany({ where, include: { milestones: { include: { tasks: true, habits: true } } } }),
      this.db.notification.findMany({ where }),
      this.db.userChannel.findMany({ where }),
      this.db.aiPlan.findMany({ where }),
      this.db.aiConversation.findMany({ where, include: { messages: true } }),
    ]);
    return { exportedAt: this.clock.now(), profile: profile(user), categories, habits, tasks, goals, notifications, channels, plans, conversations };
  }

  @Delete() @HttpCode(204) @Accepts(deleteAccountInput)
  async remove(@User() user: CurrentUser, @Body(zod(deleteAccountInput)) body: z.output<typeof deleteAccountInput>, @Res({ passthrough: true }) res: Response) {
    await this.auth.checkPassword(user.id, body.password);
    await this.db.user.delete({ where: { id: user.id } });
    res.clearCookie(COOKIE, { path: '/' });
  }
}

@Module({
  imports: [HabitsModule],
  controllers: [AuthController, MeController],
  providers: [AuthService, { provide: APP_GUARD, useClass: AuthGuard }],
})
export class AuthModule {}
