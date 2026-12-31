import { expect, type APIRequestContext, type Page } from '@playwright/test';

/** Аккаунт через API: быстро и без зависимости от экрана регистрации, который проверяет отдельный тест. */
export async function signIn(page: Page, locale: 'en' | 'ru' = 'en') {
  const res = await page.request.post('/api/v1/auth/register', { data: { email: `e2e-${crypto.randomUUID()}@example.test`, password: 'correct horse battery', timezone: 'Asia/Almaty', locale } });
  expect(res.status()).toBe(201);
  await page.request.post('/api/v1/me/onboarding', { data: {} });
  await page.context().addCookies([{ name: 'locale', value: locale, url: 'http://localhost:3100' }]);
}
export async function post(api: APIRequestContext, path: string, data: object, method: 'POST' | 'PUT' | 'PATCH' = 'POST') {
  const res = await api.fetch(`/api/v1${path}`, { method, data });
  expect(res.ok(), `${method} ${path}: ${await res.text()}`).toBe(true);
  return res.status() === 204 ? null : res.json();
}
