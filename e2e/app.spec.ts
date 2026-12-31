import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { post, signIn } from './helpers';

test('регистрация, онбординг, первая отметка', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/login/);
  await page.getByRole('link', { name: 'Create account' }).click();
  await page.getByLabel('Name').fill('Sam');
  await page.getByLabel('Email').fill(`e2e-${crypto.randomUUID()}@example.test`);
  await page.getByLabel('Password').fill('correct horse battery');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByLabel('Goal 1').fill('Pass IELTS');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByLabel('Habit 1').fill('Read');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByLabel('Time zone')).toHaveValue('Asia/Almaty');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.getByText(/, Sam$/)).toBeVisible();
  await expect(page.getByText('0 of 1 done')).toBeVisible();
  await page.getByRole('button', { name: 'Mark “Read” as done' }).click();
  await expect(page.getByText('100%')).toBeVisible();
  await page.getByRole('button', { name: 'Remove the mark from “Read”' }).click();
  await expect(page.getByText('0 of 1 done')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Pass IELTS')).toBeVisible();
});

test('быстрое добавление, пропуск с отменой, задача', async ({ page }) => {
  await signIn(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByLabel('What needs to be done').fill('Pay rent');
  await page.getByRole('button', { name: 'Add task' }).click();
  await page.getByRole('button', { name: 'Complete “Pay rent”' }).click();
  await expect(page.getByText('1 of 1 done')).toBeVisible();
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByText('Habit', { exact: true }).click();
  await page.getByLabel('Name').fill('Run');
  await page.getByRole('dialog').getByRole('button', { name: 'Add habit' }).click();
  await page.getByRole('button', { name: 'Actions for “Run”' }).click();
  await page.getByRole('menuitem', { name: 'Skip', exact: true }).click();
  await expect(page.getByText('1 of 1 done')).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('1 of 2 done')).toBeVisible();
});

test('недельная норма и смена расписания', async ({ page }) => {
  await signIn(page);
  await page.goto('/habits');
  await page.getByRole('button', { name: 'Add habit' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Gym');
  await dialog.getByLabel('How often').selectOption('weekly_quota');
  await expect(dialog.getByLabel('Times a week')).toHaveValue('3');
  await dialog.getByRole('button', { name: 'Add habit' }).click();
  await expect(page.getByText('3 times a week')).toBeVisible();
  await page.goto('/');
  await page.getByRole('button', { name: 'Mark “Gym” as done today' }).click();
  await expect(page.getByRole('button', { name: 'Remove the mark from “Gym”' })).toBeVisible();
  await page.goto('/habits');
  await page.getByRole('link', { name: /Gym/ }).click();
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await dialog.getByLabel('Times a week').fill('2');
  await expect(dialog.getByText(/A new weekly or monthly target starts/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText(/From .+: 2 times a week/)).toBeVisible();
  await page.getByRole('button', { name: 'Habit actions' }).click();
  await page.getByRole('menuitem', { name: 'Pause' }).click();
  await expect(page.getByText(/Paused from/)).toBeVisible();
});

test('цель из пяти шагов: порядок, связь с привычкой, прогресс', async ({ page }) => {
  await signIn(page);
  await post(page.request, '/habits', { title: 'Code', schedule: { type: 'daily' } });
  await page.goto('/goals/new');
  await page.getByLabel('Goal', { exact: true }).fill('Developer');
  await page.getByText('5', { exact: true }).first().click();
  for (const [i, s] of ['JS', 'React', 'API', 'Portfolio', 'Interviews'].entries()) await page.getByRole('textbox', { name: `Step ${i + 1}` }).fill(s);
  await page.getByRole('button', { name: 'Create goal' }).click();
  await expect(page.getByText('0 of 5 steps')).toBeVisible();
  await page.getByRole('button', { name: 'Move “React” up' }).click();
  await expect(page.locator('ol > li').first()).toContainText('React');
  await page.getByRole('button', { name: 'JS', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Code').check();
  await dialog.getByLabel('Times for “Code”').fill('1');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Code: 0 of 1')).toBeVisible();
  await page.goto('/');
  await page.getByRole('button', { name: 'Mark “Code” as done' }).click();
  await expect(page.getByText('20%')).toBeVisible();
  await page.goto('/goals');
  await page.getByRole('link', { name: /Developer/ }).click();
  await page.getByRole('button', { name: 'Complete the step “React”' }).click();
  await expect(page.getByText('40%')).toBeVisible();
  await page.getByRole('button', { name: 'Add step' }).click();
  await dialog.getByLabel('Step', { exact: true }).fill('Extra');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('1 of 6 steps')).toBeVisible();
});

test('язык, тема и каналы в настройках', async ({ page }) => {
  await signIn(page);
  await page.goto('/settings');
  await expect(page.getByText('Not set up on the server')).toHaveCount(2);
  await page.getByText('Dark', { exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByLabel('Language').selectOption('ru');
  await expect(page.getByRole('heading', { name: 'Настройки' })).toBeVisible();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  await page.getByRole('button', { name: 'Выйти' }).click();
  await expect(page).toHaveURL(/login/);
});

test('без ключа AI честно сообщает об этом', async ({ page }) => {
  await signIn(page);
  for (const path of ['/assistant', '/goals/plan']) { await page.goto(path); await expect(page.getByText('AI is not connected')).toBeVisible(); }
});

test('черновик плана: правка, предупреждение, одобрение (ответы AI подменены)', async ({ page }) => {
  await signIn(page);
  const milestones = ['JS', 'React', 'API'].map((title, i) => ({ title, description: '', deadline: `2099-0${i + 1}-01`, tasks: [`Start ${title}`] }));
  const plan = { id: 'p1', status: 'draft', goalId: null, request: {}, plan: { title: 'Developer', summary: 'Calm pace', milestones, habits: [{ title: 'Practice', minutes: 45, sessionsPerWeek: 5, milestone: 0 }] }, load: { required: 225, available: 300, fits: true, existing: 0, capacity: 840, overloaded: false } };
  let savedHabits: { minutes: number }[] = [];
  const goal = await post(page.request, '/goals', { title: 'Developer' });
  await page.route('**/api/v1/ai/**', (route) => {
    const path = new URL(route.request().url()).pathname.replace('/api/v1/ai', '');
    if (path === '/status') return route.fulfill({ json: { configured: true, enabled: true, used: 0, dailyLimit: 40 } });
    if (path === '/plans/clarify') return route.fulfill({ json: { questions: ['Which stack?'] } });
    if (path === '/plans/p1/approve') return route.fulfill({ status: 201, json: goal });
    if (route.request().method() === 'PUT') savedHabits = route.request().postDataJSON().habits;
    return route.fulfill({ json: plan });
  });
  await page.goto('/goals/plan');
  await page.getByLabel('What do you want to achieve').fill('Become a developer');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Which stack?').fill('JS');
  await page.getByRole('button', { name: 'Build the draft' }).click();
  await expect(page.getByRole('heading', { name: 'Draft route' })).toBeVisible();
  const minutes = page.getByLabel('Minutes', { exact: true });
  await minutes.fill('200');
  await expect(page.getByText(/more than the time you have/)).toBeVisible();
  await minutes.fill('30');
  await page.getByRole('button', { name: 'Approve and start' }).click();
  await expect(page).toHaveURL(new RegExp(goal.id));
  expect(savedHabits[0]!.minutes).toBe(30);
});

const PAGES = ['/', '/habits', '/tasks', '/goals', '/goals/new', '/analytics', '/assistant', '/settings'];
for (const [theme, width, locale] of [['light', 1280, 'en'], ['dark', 1280, 'ru'], ['light', 360, 'ru'], ['dark', 360, 'en']] as const) {
  test(`доступность, консоль и ширина: ${theme} ${width}px ${locale}`, async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setViewportSize({ width, height: 800 });
    await signIn(page, locale);
    await post(page.request, '/me/settings', { theme }, 'PATCH');
    const habit = await post(page.request, '/habits', { title: 'Read a very long book about sustainable productivity', targetMinutes: 30, schedule: { type: 'daily' } });
    await post(page.request, '/habits', { title: 'Gym', schedule: { type: 'weekly_quota', quota: 3 } });
    await post(page.request, '/tasks', { title: 'Send documents' });
    const goal = await post(page.request, '/goals', { title: 'Developer', milestones: [{ title: 'JS', completed: true }, { title: 'React', manualProgress: 40 }] });
    for (const path of [...PAGES, `/habits/${habit.id}`, `/goals/${goal.id}`]) {
      await page.goto(path, { waitUntil: 'networkidle' });
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
      expect.soft(violations.map((v) => `${path} ${v.id}: ${v.nodes.slice(0, 3).map((n) => `${n.target} ${n.any[0]?.message ?? ''}`).join(' | ')}`)).toEqual([]);
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), path).toBeLessThanOrEqual(0);
    }
    expect(errors).toEqual([]);
  });
}
