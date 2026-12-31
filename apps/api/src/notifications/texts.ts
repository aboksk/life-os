import type { Locale } from '@lifeos/core';

export interface Message { title: string; body: string; url: string }

const plural = (locale: Locale, n: number, forms: { one: string; few?: string; many?: string; other: string }) => {
  const rule = new Intl.PluralRules(locale).select(n) as 'one' | 'few' | 'many' | 'other';
  return `${n} ${forms[rule] ?? forms.other}`;
};
const items = (l: Locale, n: number) => (l === 'ru'
  ? plural(l, n, { one: 'дело', few: 'дела', many: 'дел', other: 'дела' })
  : plural(l, n, { one: 'activity', other: 'activities' }));

export const texts = {
  morning: (l: Locale, p: { count: number; first: string | null }): Message => ({
    title: l === 'ru' ? 'План на сегодня' : 'Today’s plan',
    body: l === 'ru'
      ? `Сегодня ${items(l, p.count)}.${p.first ? ` Начни с главного: ${p.first}.` : ''}`
      : `${items(l, p.count)} planned today.${p.first ? ` Start with the most important one: ${p.first}.` : ''}`,
    url: '/',
  }),
  habit: (l: Locale, p: { title: string; minutes: number | null; motivational: boolean }): Message => {
    const start = p.minutes && p.minutes > 15 ? 15 : null;
    const nudge = p.motivational && start ? (l === 'ru' ? `Начни хотя бы с ${start} минут.` : `Just start with ${start} minutes.`) : '';
    const plan = p.minutes ? (l === 'ru' ? `По плану ${p.minutes} мин.` : `${p.minutes} min planned.`) : (l === 'ru' ? 'Время по твоему плану.' : 'It’s on your plan for now.');
    return { title: p.title, body: [plan, nudge].filter(Boolean).join(' '), url: '/' };
  },
  followup: (l: Locale, p: { title: string }): Message => ({
    title: p.title,
    body: l === 'ru' ? 'Это было в плане на сегодня. Ещё хочешь сделать? Можно и осознанно пропустить.' : 'You planned this for today. Do you still want to do it? Skipping on purpose is fine too.',
    url: '/',
  }),
  task: (l: Locale, p: { title: string; due: string | null }): Message => ({
    title: p.title, body: p.due ? (l === 'ru' ? `Срок: ${p.due}` : `Due ${p.due}`) : (l === 'ru' ? 'Напоминание о задаче' : 'Task reminder'), url: '/tasks',
  }),
  evening: (l: Locale, p: { done: number; total: number }): Message => ({
    title: l === 'ru' ? 'Итог дня' : 'Day in review',
    body: l === 'ru'
      ? `Сделано ${p.done} из ${p.total}. ${p.done < p.total ? 'Отметь, что успелось, остальное можно пропустить.' : 'План на сегодня закрыт.'}`
      : `${p.done} of ${p.total} done. ${p.done < p.total ? 'Mark what you finished and skip the rest if you need to.' : 'Today’s plan is complete.'}`,
    url: '/',
  }),
  weekly: (l: Locale, p: { done: number; total: number }): Message => ({
    title: l === 'ru' ? 'Отчёт за неделю' : 'Weekly report',
    body: l === 'ru' ? `На прошлой неделе выполнено ${p.done} из ${p.total} запланированных дел.` : `You completed ${p.done} of ${p.total} planned activities last week.`,
    url: '/analytics',
  }),
  linked: (l: Locale, email: string) => (l === 'ru'
    ? `Готово, сюда будут приходить напоминания аккаунта LIFE OS ${email}. Если он не твой или напоминания не нужны, отправь /stop`
    : `Done. Reminders for the LIFE OS account ${email} will arrive here. If it is not yours or you want them off, send /stop`),
  stopped: (l: Locale) => (l === 'ru' ? 'Напоминания сюда больше не приходят.' : 'Reminders to this chat are off.'),
  busyChat: 'Этот чат уже подключён к другому аккаунту LIFE OS. Чтобы сменить его, сначала отправь /stop.\nThis chat is already connected to another LIFE OS account. Send /stop first to switch.',
  badCode: 'Код не подошёл или устарел. Создай новый в настройках LIFE OS.\nThis code is wrong or expired. Create a new one in LIFE OS settings.',
};
