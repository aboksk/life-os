import type { Channel, OccurrenceState, PlanDraft, PlanRequest, Proposal, QuotaPeriod, Rate, ScheduleVersion, Streak } from '@lifeos/core';

export type Priority = 'low' | 'medium' | 'high';
export type Category = { id: string; name: string; color: string };
export type Me = {
  id: string; email: string; name: string; onboarded: boolean; today: string;
  settings: { locale: 'en' | 'ru'; theme: 'system' | 'light' | 'dark'; timezone: string; weekStart: number; rolloverHour: number; workStart: string | null; workEnd: string | null; minutesPerDay: number; aiEnabled: boolean };
  notifications: {
    enabled: boolean; channel: Channel; quietStart: string | null; quietEnd: string | null; morningTime: string | null; eveningTime: string | null; weeklyReport: boolean;
    motivational: boolean; followUps: boolean; followUpMinutes: number; dailyLimit: number;
  };
};
export type HabitStats = { kind: 'dated' | 'quota'; streak: Streak; streakUnit: 'times' | 'weeks' | 'months'; consistency: Rate | null; totalCompleted: number; currentPeriod: QuotaPeriod | null };
export type Habit = {
  id: string; title: string; description: string; notes: string; icon: string; priority: Priority; isMandatory: boolean; targetMinutes: number | null; preferredTime: string | null; reminderTime: string | null;
  category: Category | null; startDate: string; endDate: string | null; schedule: ScheduleVersion; nextSchedule: ScheduleVersion | null; paused: { from: string; to: string | null } | null; ended: boolean; stats: HabitStats;
};
export type HabitHistory = Habit & {
  occurrences: { date: string; state: OccurrenceState; postponedTo: string | null }[]; periods: QuotaPeriod[];
  logs: { date: string; status: 'completed' | 'skipped' | 'postponed'; minutes: number | null; note: string; title: string }[];
};
export type Task = {
  id: string; title: string; description: string; priority: Priority; status: 'open' | 'completed' | 'cancelled'; dueDate: string | null; dueTime: string | null; originalDueDate: string | null;
  estimateMinutes: number | null; remindAt: string | null; completedOn: string | null; overdue: boolean; category: Category | null;
};
export type Milestone = {
  id: string; title: string; description: string; notes: string; deadline: string | null; completed: boolean; manualProgress: number; progress: number; automatic: boolean;
  tasks: { id: string; title: string; status: Task['status']; dueDate: string | null }[]; habits: { habitId: string; title: string; deleted: boolean; targetCount: number; completions: number }[];
};
export type Goal = {
  id: string; title: string; description: string; outcome: string; motivation: string; priority: Priority; status: 'active' | 'completed' | 'paused'; targetDate: string | null; category: Category | null; progress: number; milestones: Milestone[];
};
type Common = { habitId: string; title: string; icon: string; description: string; priority: Priority; isMandatory: boolean; targetMinutes: number | null; preferredTime: string | null; reminderTime: string | null; category: Category | null; note: string; minutes: number | null };
export type Activity = Common & { date: string; state: OccurrenceState; carried: boolean; postponedTo: string | null; canPostpone: boolean; postponeUntil: string | null };
export type Target = Common & { period: QuotaPeriod; doneToday: boolean };
export type CourseDay = { date: string; planned: number; done: number };
export type Today = {
  date: string; hour: number; progress: { done: number; total: number; percent: number | null }; activities: Activity[]; targets: Target[]; tasks: Task[]; overdue: Task[];
  next: { kind: 'task' | 'habit'; id: string; title: string; minutes: number | null } | null; reminders: { id: string; at: string; title: string }[];
  goals: { id: string; title: string; progress: number; targetDate: string | null; steps: number; stepsDone: number; nextStep: string | null }[]; course: CourseDay[];
  streaks: (Streak & { habitId: string; title: string; unit: HabitStats['streakUnit'] })[]; comeback: { days: number; habitId: string; title: string; minutes: number } | null;
  ignoredReminders: { habitId: string; title: string; sent: number; acted: number }[]; minutesPerDay: number;
};
export type Groups = { mandatory: Rate; optional: Rate; targets: Rate; tasks: Rate & { late: number } };
export type Analytics = {
  period: 'week' | 'month'; from: string; to: string; closed: boolean; today: string; groups: Groups; previous: { from: string; to: string; groups: Groups }; days: CourseDay[];
  habits: { habitId: string; title: string; deleted: boolean; isMandatory: boolean; kind: 'dated' | 'quota'; completed: number; minutes: number; rate: Rate; openPeriod: { done: number; target: number; daysLeft: number } | null; missed: string[]; consistency: number | null; streak: Streak; streakUnit: HabitStats['streakUnit']; totalCompleted: number }[];
  trend: { from: string; mandatory: number | null; targets: number | null; completed: number; total: number }[]; weekdays: (Rate & { weekday: number })[];
  goals: { id: string; title: string; progress: number; status: Goal['status']; targetDate: string | null }[];
};
export type Inbox = { unread: number; items: { id: string; kind: string; title: string; body: string; url: string; sentAt: string; readAt: string | null }[] };
export type Channels = { vapidPublicKey: string | null; channels: { channel: Channel; configured: boolean; linked: boolean }[] };
export type AiStatus = { configured: boolean; enabled: boolean; used: number; dailyLimit: number };
export type AiPlan = { id: string; status: 'draft' | 'approved' | 'rejected'; goalId: string | null; request: PlanRequest; plan: PlanDraft; load: { required: number; available: number; fits: boolean; existing: number; capacity: number; overloaded: boolean } };
export type ChatMessage = { id: string; role: 'user' | 'assistant'; content: string; proposals: Proposal[] | null };
