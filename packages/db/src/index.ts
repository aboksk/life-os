import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/client.js';

export * from './generated/client.js';

export const createDb = (url: string) => new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
export type Db = PrismaClient;

/** `DATE` в базе ↔ строка `YYYY-MM-DD` в коде. */
export const toDbDate = (d: string) => new Date(`${d}T00:00:00Z`);
export const fromDbDate = (d: Date) => d.toISOString().slice(0, 10);
export const toDbDateOrNull = (d: string | null | undefined) => (d ? toDbDate(d) : null);
export const fromDbDateOrNull = (d: Date | null) => (d ? fromDbDate(d) : null);
