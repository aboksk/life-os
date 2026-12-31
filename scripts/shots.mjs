// Снимки всех экранов демо-аккаунта: node scripts/shots.mjs <папка>
import { chromium } from '@playwright/test';

const out = process.argv[2];
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL });
const problems = [];
const base = 'http://localhost:3000';
const login = await browser.newContext();
await login.request.post(`${base}/api/v1/auth/login`, { data: { email: 'demo@lifeos.test', password: 'demo-password' } });
const state = await login.storageState();
const get = async (p) => (await login.request.get(`${base}/api/v1${p}`)).json();
const [habit] = await get('/habits');
const [goal] = await get('/goals');
const pages = { today: '/', habits: '/habits', habit: `/habits/${habit.id}`, tasks: '/tasks', goals: '/goals', goal: `/goals/${goal.id}`, newgoal: '/goals/new', plan: '/goals/plan', analytics: '/analytics', assistant: '/assistant', settings: '/settings' };
await Promise.all([['light', 1440, 900], ['dark', 1440, 900], ['light', 360, 740]].map(async ([theme, width, height]) => {
  const ctx = await browser.newContext({ storageState: state, viewport: { width, height }, colorScheme: theme, locale: 'ru' });
  const page = await ctx.newPage();
  const tag = `${width === 360 ? 'phone' : theme}`;
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) problems.push(`${tag} ${page.url()} ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`${tag} ${page.url()} ${e.message}`));
  for (const [name, path] of [...Object.entries(pages), ['login', '/login']]) {
    await page.goto(base + path, { waitUntil: 'networkidle' });
    await page.waitForTimeout(400);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (over > 0) problems.push(`${tag} ${path}: горизонтальный скролл ${over}px`);
    await page.screenshot({ path: `${out}/${tag}-${name}.png`, fullPage: true });
  }
}));
await browser.close();
console.log(problems.length ? [...new Set(problems)].join('\n') : 'ошибок нет');
