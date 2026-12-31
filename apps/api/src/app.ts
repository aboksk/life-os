import 'reflect-metadata';
import { Controller, Get, Inject, Module, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import { AiModule } from './ai/ai.js';
import { AuthModule } from './auth/auth.js';
import { CommonModule, DB, type Db } from './common/common.module.js';
import { CONFIG, type Config } from './common/config.js';
import { ErrorFilter, Public } from './common/http.js';
import { GoalsModule } from './goals/goals.js';
import { HabitsModule } from './habits/habits.js';
import { InsightsModule } from './insights/insights.js';
import { NotificationsModule, PlannerModule } from './notifications/notifications.js';
import { TasksModule } from './tasks/tasks.js';

@Controller('health')
class HealthController {
  constructor(@Inject(DB) private readonly db: Db) {}
  @Public() @Get() async health() {
    await this.db.$queryRaw`SELECT 1`;
    return { status: 'ok' };
  }
}

@Module({
  imports: [CommonModule, PlannerModule, AuthModule, HabitsModule, TasksModule, GoalsModule, InsightsModule, NotificationsModule, AiModule],
  controllers: [HealthController],
})
export class AppModule {}

export function openApi(app: INestApplication) {
  return SwaggerModule.createDocument(app, new DocumentBuilder().setTitle('LIFE OS API').setVersion('1.0').addCookieAuth('lifeos_session').build());
}

export async function createApp(options: { logger?: false } = {}) {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true, ...options });
  const config = app.get<Config>(CONFIG);
  app.set('trust proxy', config.TRUST_PROXY_HOPS);
  app.disable('x-powered-by');
  app.setGlobalPrefix('api/v1');
  app.use(cookieParser());
  app.use((_req: unknown, res: { setHeader(k: string, v: string): void }, next: () => void) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });
  app.useGlobalFilters(new ErrorFilter());
  app.enableShutdownHooks();
  if (config.NODE_ENV !== 'production') SwaggerModule.setup('api/docs', app, () => openApi(app));
  return app;
}
