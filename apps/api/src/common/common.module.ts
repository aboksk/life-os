import { Global, Inject, Injectable, Module, type OnApplicationShutdown } from '@nestjs/common';
import { createDb, type Db } from '@lifeos/db';
import { CONFIG, loadConfig, type Config } from './config.js';

export const DB = Symbol('DB');
export type { Db };
export type Tx = Parameters<Parameters<Db['$transaction']>[0]>[0];

/** Единственный источник времени: тесты подменяют его. */
@Injectable()
export class Clock {
  now() { return new Date(); }
}

/** Счётчик попыток в памяти. Для нескольких экземпляров API его нужно вынести в базу. */
@Injectable()
export class RateLimiter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();
  constructor(@Inject(Clock) private readonly clock: Clock) {}
  allow(key: string, limit: number, windowMs: number) {
    const now = this.clock.now().getTime();
    if (this.hits.size > 10_000) for (const [k, v] of this.hits) if (v.resetAt <= now) this.hits.delete(k);
    const hit = this.hits.get(key);
    if (!hit || hit.resetAt <= now) {
      this.hits.set(key, { count: 1, resetAt: now + windowMs });
      return true;
    }
    return ++hit.count <= limit;
  }
  reset(key: string) { this.hits.delete(key); }
}

@Injectable()
class DbCloser implements OnApplicationShutdown {
  constructor(@Inject(DB) private readonly db: Db) {}
  onApplicationShutdown() { return this.db.$disconnect(); }
}

@Global()
@Module({
  providers: [
    { provide: CONFIG, useFactory: () => loadConfig() },
    { provide: DB, useFactory: (c: Config) => createDb(c.DATABASE_URL), inject: [CONFIG] },
    Clock, RateLimiter, DbCloser,
  ],
  exports: [CONFIG, DB, Clock, RateLimiter],
})
export class CommonModule {}
