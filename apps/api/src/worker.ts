import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.js';
import { PlannerService } from './notifications/planner.js';
import { SenderService } from './notifications/sender.js';
import { TelegramBot } from './notifications/notifications.js';

const POLL = 15_000;
const REPLAN = 3_600_000;

const app = await NestFactory.createApplicationContext(AppModule);
app.enableShutdownHooks();
const log = new Logger('Worker');
const stop = new AbortController();
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => stop.abort());

const planner = app.get(PlannerService);
const sender = app.get(SenderService, { strict: false });
void app.get(TelegramBot, { strict: false }).run(stop.signal);

let plannedAt = 0;
log.log('Очередь напоминаний запущена');
while (!stop.signal.aborted) {
  try {
    if (Date.now() - plannedAt > REPLAN) {
      await planner.replanAll();
      plannedAt = Date.now();
    }
    while ((await sender.tick()) === 20);
  } catch (e) {
    log.error((e as Error).message);
  }
  await new Promise<void>((resolve) => {
    const t = setTimeout(resolve, POLL);
    stop.signal.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
  });
}
