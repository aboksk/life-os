import { config as loadEnv } from 'dotenv';
import { z } from 'zod';

loadEnv({ path: ['.env', '../../.env'], quiet: true });

const optional = z.string().trim().default('');
const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  DATABASE_URL: z.string().min(1),
  API_HOST: z.string().default('localhost'),
  API_PORT: z.coerce.number().default(4000),
  INVITE_CODE: optional,
  OPEN_REGISTRATION: z.stringbool().default(false),
  WEB_ORIGIN: z.url().default('http://localhost:3000').transform((u) => new URL(u).origin),
  TRUST_PROXY_HOPS: z.coerce.number().default(1),
  VAPID_PUBLIC_KEY: optional,
  VAPID_PRIVATE_KEY: optional,
  VAPID_SUBJECT: z.string().default('http://localhost:3000'),
  ANTHROPIC_API_KEY: optional,
  AI_PLANNER_MODEL: z.string().default('claude-sonnet-5-6'),
  AI_CHAT_MODEL: z.string().default('claude-haiku-5-5'),
  AI_DAILY_LIMIT: z.coerce.number().default(40),
  AI_TOTAL_DAILY_LIMIT: z.coerce.number().default(200),
  TELEGRAM_BOT_TOKEN: optional,
  TELEGRAM_BOT_USERNAME: optional,
  WHATSAPP_TOKEN: optional,
  WHATSAPP_PHONE_NUMBER_ID: optional,
  WHATSAPP_PHONE_NUMBER: optional,
  WHATSAPP_APP_SECRET: optional,
  WHATSAPP_VERIFY_TOKEN: optional,
  WHATSAPP_TEMPLATE: z.string().default('lifeos_reminder'),
  WHATSAPP_API_VERSION: z.string().default('v27.0'),
});

/** Сайт в интернете с открытой регистрацией тратит деньги владельца на AI, поэтому открывать её нужно явно. */
export const registrationOpen = (c: Config) => c.OPEN_REGISTRATION || !c.WEB_ORIGIN.startsWith('https:');

export type Config = z.infer<typeof schema>;
export const CONFIG = Symbol('CONFIG');
export const loadConfig = (overrides: Partial<Record<keyof Config, string>> = {}): Config => schema.parse({ ...process.env, ...overrides });
