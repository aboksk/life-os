import { defineConfig } from '@playwright/test';
import { config } from 'dotenv';

config({ path: '.env', quiet: true });
const db = process.env.TEST_DATABASE_URL!;
if (!/_test(\?|$)/.test(db)) throw new Error('E2E пишут в базу, поэтому TEST_DATABASE_URL должен указывать на *_test');
const env = { DATABASE_URL: db, NODE_ENV: 'production', ANTHROPIC_API_KEY: '', TELEGRAM_BOT_TOKEN: '', WHATSAPP_TOKEN: '', WEB_ORIGIN: 'http://localhost:3100', API_PORT: '4100', API_INTERNAL_URL: 'http://localhost:4100' };

// Нужна готовая сборка: npm run build. Порты 3100 и 4100, чтобы не мешать запущенному приложению.
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  workers: 4,
  timeout: 45_000,
  use: { baseURL: 'http://localhost:3100', channel: process.env.PW_CHANNEL, locale: 'en-US', timezoneId: 'Asia/Almaty', trace: 'retain-on-failure' },
  webServer: [
    { command: 'npm run migrate -w @lifeos/db && npm start -w @lifeos/api', url: 'http://localhost:4100/api/v1/health', env, timeout: 60_000 },
    { command: 'npx next start apps/web -p 3100', url: 'http://localhost:3100/login', env, timeout: 60_000 },
  ],
});
