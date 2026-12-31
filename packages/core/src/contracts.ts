import { z } from 'zod';
import { isIsoDate, isTimeZone } from './dates.js';
import { DATED_TYPES, QUOTA_TYPES } from './schedule.js';

export const isoDate = z.string().refine(isIsoDate, 'invalid_date');
export const timeOfDay = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'invalid_time');
const id = z.uuid();
/** PostgreSQL не хранит нулевой символ в тексте. */
const text = (max: number) => z.string().regex(/^[^\0]*$/, 'invalid_text').trim().max(max);
const title = text(120).min(1);
const minutes = z.number().int().min(1).max(1440);
const weekdays = z.array(z.number().int().min(1).max(7)).max(7).transform((d) => [...new Set(d)].sort());

export const LOCALES = ['en', 'ru'] as const;
export type Locale = (typeof LOCALES)[number];
export const PRIORITIES = ['low', 'medium', 'high'] as const;
export const priority = z.enum(PRIORITIES);
export const CHANNELS = ['in_app', 'web_push', 'telegram', 'whatsapp'] as const;
export type Channel = (typeof CHANNELS)[number];

export const registerInput = z.object({
  email: z.email().max(254).transform((e) => e.toLowerCase()),
  password: z.string().min(10).max(200),
  name: text(80).default(''),
  timezone: z.string().refine(isTimeZone, 'invalid_timezone').default('UTC'),
  locale: z.enum(LOCALES).default('ru'),
  invite: text(100).default(''),
});
export const loginInput = z.object({ email: z.email().transform((e) => e.toLowerCase()), password: z.string().min(1).max(200) });
export const passwordInput = z.object({ current: z.string().min(1).max(200), next: z.string().min(10).max(200) });
export const deleteAccountInput = z.object({ password: z.string().min(1).max(200) });

export const settingsInput = z.object({
  name: text(80),
  locale: z.enum(LOCALES),
  theme: z.enum(['system', 'light', 'dark']),
  timezone: z.string().refine(isTimeZone, 'invalid_timezone'),
  weekStart: z.number().int().refine((n) => n === 1 || n === 7),
  rolloverHour: z.number().int().min(0).max(6),
  workStart: timeOfDay.nullable(),
  workEnd: timeOfDay.nullable(),
  minutesPerDay: z.number().int().min(5).max(960),
  aiEnabled: z.boolean(),
}).partial();

export const notificationSettingsInput = z.object({
  enabled: z.boolean(),
  /** Куда слать помимо списка внутри приложения. */
  channel: z.enum(CHANNELS),
  quietStart: timeOfDay.nullable(),
  quietEnd: timeOfDay.nullable(),
  morningTime: timeOfDay.nullable(),
  eveningTime: timeOfDay.nullable(),
  weeklyReport: z.boolean(),
  motivational: z.boolean(),
  followUps: z.boolean(),
  followUpMinutes: z.number().int().min(15).max(480),
  dailyLimit: z.number().int().min(1).max(20),
}).partial();

export const onboardingInput = z.object({
  goals: z.array(title).max(5).default([]),
  habits: z.array(z.object({ title, minutes: minutes.nullable(), sessionsPerWeek: z.number().int().min(1).max(7) })).max(3).default([]),
  settings: settingsInput.default({}),
  notifications: notificationSettingsInput.default({}),
});

export const categoryInput = z.object({ name: text(40).min(1), color: z.enum(['orange', 'teal', 'blue', 'green', 'red', 'grey']).default('grey') });

export const categoryUpdate = z.object({ name: text(40).min(1), color: categoryInput.shape.color.unwrap() }).partial();

export const customRule = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('every_n_weeks'), weeks: z.number().int().min(2).max(12), weekdays: weekdays.refine((d) => d.length > 0) }),
  z.object({ kind: z.literal('month_days'), days: z.array(z.number().int().min(1).max(31)).min(1).max(31) }),
  z.object({ kind: z.literal('dates'), dates: z.array(isoDate).min(1).max(100) }),
]);

export const scheduleInput = z.object({
  type: z.enum([...DATED_TYPES, ...QUOTA_TYPES]),
  weekdays: weekdays.default([]),
  quota: z.number().int().min(1).max(31).nullable().default(null),
  intervalDays: z.number().int().min(2).max(365).nullable().default(null),
  customRule: customRule.nullable().default(null),
  graceDays: z.number().int().min(0).max(3).default(0),
}).superRefine((s, ctx) => {
  const need = (ok: boolean, path: string) => { if (!ok) ctx.addIssue({ code: 'custom', path: [path], message: 'required_for_type' }); };
  if (s.type === 'weekdays') need(s.weekdays.length > 0, 'weekdays');
  if (s.type === 'interval') need(s.intervalDays !== null, 'intervalDays');
  if (s.type === 'custom') need(s.customRule !== null, 'customRule');
  if (s.type === 'weekly_quota') need(s.quota !== null && s.quota <= 7, 'quota');
  if (s.type === 'monthly_quota') need(s.quota !== null, 'quota');
});
export type ScheduleInput = z.infer<typeof scheduleInput>;

const habitFields = z.object({
  title,
  description: text(1000),
  notes: text(4000),
  icon: text(16),
  categoryId: id.nullable(),
  targetMinutes: minutes.nullable(),
  preferredTime: timeOfDay.nullable(),
  reminderTime: timeOfDay.nullable(),
  priority,
  isMandatory: z.boolean(),
});
export const habitCreate = habitFields.partial().required({ title: true }).extend({
  schedule: scheduleInput, startDate: isoDate.optional(), endDate: isoDate.nullable().optional(),
});
export const habitUpdate = habitFields.partial().extend({ endDate: isoDate.nullable().optional() });
export const pauseInput = z.object({ to: isoDate.nullable().default(null) });
export const logInput = z.object({
  status: z.enum(['completed', 'skipped', 'postponed']),
  postponedTo: isoDate.nullable().default(null),
  /** Без этих полей сохраняются прежние значения. */
  minutes: minutes.nullable().optional(),
  note: text(1000).optional(),
});

const taskFields = z.object({
  title,
  description: text(4000),
  categoryId: id.nullable(),
  priority,
  dueDate: isoDate.nullable(),
  dueTime: timeOfDay.nullable(),
  estimateMinutes: minutes.nullable(),
  /** Местное время напоминания: `YYYY-MM-DDTHH:MM`. */
  remindAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/).refine((s) => isIsoDate(s.slice(0, 10))).nullable(),
});
export const taskCreate = taskFields.partial().required({ title: true });
export const taskUpdate = taskFields.partial().extend({ status: z.enum(['open', 'completed', 'cancelled']).optional() });

const milestoneFields = z.object({
  title,
  description: text(2000),
  notes: text(4000),
  deadline: isoDate.nullable(),
  manualProgress: z.number().int().min(0).max(100),
  completed: z.boolean(),
  taskIds: z.array(id).max(50),
  habits: z.array(z.object({ habitId: id, targetCount: z.number().int().min(1).max(1000) })).max(20),
});
export const milestoneCreate = milestoneFields.partial().required({ title: true });
export const milestoneUpdate = milestoneFields.partial();
export const milestoneOrder = z.object({ ids: z.array(id).min(1).max(50) });

const goalFields = z.object({
  title,
  description: text(4000),
  outcome: text(1000),
  motivation: text(1000),
  categoryId: id.nullable(),
  priority,
  targetDate: isoDate.nullable(),
});
export const goalCreate = goalFields.partial().required({ title: true }).extend({ milestones: z.array(milestoneCreate).max(30).default([]) });
export const goalUpdate = goalFields.partial().extend({ status: z.enum(['active', 'completed', 'paused']).optional() });

export const pushSubscriptionInput = z.object({
  endpoint: z.url({ protocol: /^https$/ }).max(2000),
  keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
});

// ─── AI ────────────────────────────────────────────────────────────────────

export const planRequest = z.object({
  ambition: text(500).min(3),
  level: text(500).default(''),
  outcome: text(500).default(''),
  minutesPerDay: z.number().int().min(5).max(600),
  daysPerWeek: z.number().int().min(1).max(7),
  targetDate: isoDate.nullable().default(null),
  steps: z.number().int().min(2).max(12),
  answers: z.array(z.object({ question: text(300), answer: text(1000) })).max(5).default([]),
});
export type PlanRequest = z.infer<typeof planRequest>;

/** Черновик плана: одинаковая форма для ответа модели и правок человека. */
export const planDraft = z.object({
  title: z.string().min(1).max(120),
  summary: z.string().max(1500),
  milestones: z.array(z.object({
    title: z.string().min(1).max(120),
    description: z.string().max(1000),
    deadline: isoDate,
    tasks: z.array(z.string().min(1).max(120)).max(8),
  })).min(1).max(12),
  habits: z.array(z.object({
    title: z.string().min(1).max(120),
    minutes: z.number().int().min(5).max(480),
    sessionsPerWeek: z.number().int().min(1).max(7),
    /** Номер шага, к которому относится привычка, с нуля. */
    milestone: z.number().int().min(0),
  })).max(5),
});
export type PlanDraft = z.infer<typeof planDraft>;

export const chatInput = z.object({ conversationId: id.nullable().default(null), message: text(4000).min(1) });

/** Предложение ассистента. Применяет его только человек, обычным запросом к API. */
export type Proposal =
  | { type: 'create_task'; title: string; dueDate: string; minutes: number | null }
  | { type: 'move_task'; taskId: string; title: string; dueDate: string }
  | { type: 'skip_habit'; habitId: string; title: string; date: string }
  | { type: 'create_habit'; title: string; minutes: number | null; sessionsPerWeek: number };
