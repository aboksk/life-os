'use client';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import type { CustomRule, ScheduleInput } from '@lifeos/core';
import { useApi, useErrorText, useMe, useSend } from '@/lib/api';
import { orderedWeekdays, useDates } from '@/lib/format';
import type { Category, Habit, Priority } from '@/lib/types';
import { Button, cx, Select, TextArea, TextField, Toggle } from './ui';

export const emptyToNull = (s: string) => s || null;
const num = (s: string) => (s ? Number(s) : null);

function Weekdays({ value, onChange, label }: { value: number[]; onChange: (v: number[]) => void; label: string }) {
  const dates = useDates();
  const weekStart = useMe().data?.settings.weekStart ?? 1;
  return (
    <fieldset><legend className="mb-1 text-sm text-soft">{label}</legend>
      <div className="flex flex-wrap gap-1">{orderedWeekdays(weekStart).map((d) => {
        const on = value.includes(d);
        return <button key={d} type="button" aria-pressed={on} aria-label={dates.weekday(d, 'long')} onClick={() => onChange(on ? value.filter((x) => x !== d) : [...value, d].sort())}
          className={cx('h-10 min-w-10 rounded-lg border px-2 text-sm transition-colors duration-150', on ? 'border-text bg-text text-bg' : 'border-line-strong text-soft hover:bg-raised')}>{dates.weekday(d)}</button>;
      })}</div></fieldset>);
}

export type ScheduleDraft = Omit<ScheduleInput, 'customRule'> & { customRule: CustomRule | null };
export const DEFAULT_SCHEDULE: ScheduleDraft = { type: 'daily', weekdays: [], quota: null, intervalDays: null, customRule: null, graceDays: 0 };

export function ScheduleFields({ value: s, onChange, today }: { value: ScheduleDraft; onChange: (s: ScheduleDraft) => void; today: string }) {
  const t = useTranslations('schedule');
  const set = (p: Partial<ScheduleDraft>) => onChange({ ...s, ...p });
  const pick = (type: ScheduleDraft['type']) => onChange({
    ...DEFAULT_SCHEDULE, type, graceDays: type === 'daily' || type.endsWith('quota') ? 0 : s.graceDays,
    ...(type === 'weekdays' && { weekdays: s.weekdays.length ? s.weekdays : [1, 3, 5] }), ...(type === 'interval' && { intervalDays: 2 }),
    ...(type === 'weekly_quota' && { quota: 3 }), ...(type === 'monthly_quota' && { quota: 1 }), ...(type === 'custom' && { customRule: { kind: 'every_n_weeks', weeks: 2, weekdays: [1] } }),
  });
  const rule = s.customRule;
  const changeRule = (kind: string) => { setDays('1'); set({ customRule: kind === 'month_days' ? { kind, days: [1] } : kind === 'dates' ? { kind, dates: [today] } : { kind: 'every_n_weeks', weeks: 2, weekdays: [1] } }); };
  const [days, setDays] = useState(rule?.kind === 'month_days' ? rule.days.join(', ') : '1');
  const [saved] = useState(rule?.kind === 'dates' ? rule.dates : []);
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Select label={t('label')} value={s.type} onChange={(e) => pick(e.target.value as ScheduleDraft['type'])}
        options={(['daily', 'weekdays', 'weekly_quota', 'monthly_quota', 'interval', 'custom'] as const).map((k) => [k, t(`types.${k}`)] as const)} />
      {s.type === 'weekly_quota' && <TextField label={t('timesWeek')} type="number" min={1} max={7} required value={s.quota ?? ''} onChange={(e) => set({ quota: num(e.target.value) })} />}
      {s.type === 'monthly_quota' && <TextField label={t('timesMonth')} type="number" min={1} max={31} required value={s.quota ?? ''} onChange={(e) => set({ quota: num(e.target.value) })} />}
      {s.type === 'interval' && <TextField label={t('intervalLabel')} type="number" min={2} max={365} required value={s.intervalDays ?? ''} onChange={(e) => set({ intervalDays: num(e.target.value) })} />}
      {s.type === 'custom' && rule && <Select label={t('rule')} value={rule.kind} onChange={(e) => changeRule(e.target.value)} options={(['every_n_weeks', 'month_days', 'dates'] as const).map((k) => [k, t(`rules.${k}`)] as const)} />}
      {s.type === 'weekdays' && <div className="sm:col-span-2"><Weekdays label={t('days')} value={s.weekdays} onChange={(weekdays) => set({ weekdays })} /></div>}
      {rule?.kind === 'every_n_weeks' && <><TextField label={t('weeks')} type="number" min={2} max={12} required value={rule.weeks || ''} onChange={(e) => set({ customRule: { ...rule, weeks: Number(e.target.value) } })} />
        <div className="sm:col-span-2"><Weekdays label={t('days')} value={rule.weekdays} onChange={(weekdays) => set({ customRule: { ...rule, weekdays } })} /></div></>}
      {rule?.kind === 'month_days' && <TextField wrap="sm:col-span-2" label={t('monthDaysLabel')} hint={t('monthDaysHint')} required pattern="\s*(0?[1-9]|[12]\d|3[01])(\s*,\s*(0?[1-9]|[12]\d|3[01]))*\s*" value={days}
        onChange={(e) => { setDays(e.target.value); set({ customRule: { kind: 'month_days', days: e.target.value.split(',').map(Number).filter((n) => n >= 1 && n <= 31) } }); }} />}
      {rule?.kind === 'dates' && <div className="grid gap-2 sm:col-span-2">{rule.dates.map((d, i) => <TextField key={i} label={t('dateN', { n: i + 1 })} type="date" required min={saved.includes(d) ? undefined : today} value={d} onChange={(e) => set({ customRule: { ...rule, dates: rule.dates.map((x, j) => (j === i ? e.target.value : x)) } })} />)}
        <Button onClick={() => set({ customRule: { ...rule, dates: [...rule.dates, ''] } })}>{t('addDate')}</Button></div>}
      {s.type !== 'daily' && !s.type.endsWith('quota') && <Select label={t('grace')} hint={t('graceHint')} value={String(s.graceDays)} onChange={(e) => set({ graceDays: Number(e.target.value) })} options={[0, 1, 2, 3].map((n) => [String(n), t('graceDays', { n })] as const)} />}
    </div>
  );
}

export const usePriorities = () => { const t = useTranslations('priority'); return (['high', 'medium', 'low'] as const).map((k) => [k, t(k)] as const); };
export function useCategoryOptions() {
  const t = useTranslations('common');
  const list = useApi<Category[]>('/categories').data ?? [];
  return [['', t('noCategory')] as const, ...list.map((c) => [c.id, c.name] as const)];
}

export function HabitForm({ habit, today, onDone, title = '' }: { habit?: Habit; today: string; onDone: () => void; title?: string }) {
  const t = useTranslations('habitForm');
  const c = useTranslations('common');
  const errorText = useErrorText();
  const send = useSend<Habit>({ quiet: true });
  const priorities = usePriorities();
  const categories = useCategoryOptions();
  const current = habit && (habit.nextSchedule ?? habit.schedule);
  const initial: ScheduleDraft = current ? { type: current.type, weekdays: current.weekdays, quota: current.quota, intervalDays: current.intervalDays, customRule: current.customRule, graceDays: current.graceDays } : DEFAULT_SCHEDULE;
  const [schedule, setSchedule] = useState(initial);
  const [f, setF] = useState({
    title: habit?.title ?? title, description: habit?.description ?? '', notes: habit?.notes ?? '', icon: habit?.icon ?? '', categoryId: habit?.category?.id ?? '', targetMinutes: habit?.targetMinutes?.toString() ?? '',
    preferredTime: habit?.preferredTime ?? '', reminderTime: habit?.reminderTime ?? '', priority: habit?.priority ?? ('medium' as Priority), isMandatory: habit?.isMandatory ?? true, startDate: today, endDate: habit?.endDate ?? '',
  });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const changed = JSON.stringify(schedule) !== JSON.stringify(initial);
  const save = async () => {
    const { startDate, endDate, ...rest } = f;
    const body = { ...rest, categoryId: emptyToNull(f.categoryId), targetMinutes: num(f.targetMinutes), preferredTime: emptyToNull(f.preferredTime), reminderTime: emptyToNull(f.reminderTime) };
    try {
      if (!habit) await send.mutateAsync({ method: 'POST', path: '/habits', body: { ...body, schedule, startDate, endDate: emptyToNull(endDate) } });
      else {
        await send.mutateAsync({ method: 'PATCH', path: `/habits/${habit.id}`, body: { ...body, ...(emptyToNull(endDate) !== habit.endDate && { endDate: emptyToNull(endDate) }) } });
        if (changed) await send.mutateAsync({ method: 'PUT', path: `/habits/${habit.id}/schedule`, body: schedule });
      }
      onDone();
    } catch { /* текст ошибки показан под формой */ }
  };
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <TextField label={t('title')} required maxLength={120} autoFocus value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder={t('titleExample')} />
      <ScheduleFields value={schedule} onChange={setSchedule} today={today} />
      {habit && changed && <p className="text-sm text-soft">{t('scheduleNote')}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t('minutes')} type="number" min={1} max={1440} inputMode="numeric" value={f.targetMinutes} onChange={(e) => set({ targetMinutes: e.target.value })} />
        <TextField label={t('reminder')} type="time" value={f.reminderTime} onChange={(e) => set({ reminderTime: e.target.value })} />
      </div>
      <Toggle label={t('mandatory')} hint={t('mandatoryHint')} checked={f.isMandatory} onChange={(isMandatory) => set({ isMandatory })} />
      <details className="group" onInvalidCapture={(e) => { e.currentTarget.open = true; }}><summary className="w-fit rounded-sm py-1 text-accent-text">{c('moreOptions')}</summary>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <Select label={c('category')} options={categories} value={f.categoryId} onChange={(e) => set({ categoryId: e.target.value })} />
          <Select label={c('priority')} options={priorities} value={f.priority} onChange={(e) => set({ priority: e.target.value as Priority })} />
          <TextField label={t('preferredTime')} type="time" value={f.preferredTime} onChange={(e) => set({ preferredTime: e.target.value })} />
          <TextField label={t('icon')} hint={t('iconHint')} maxLength={8} value={f.icon} onChange={(e) => set({ icon: e.target.value })} />
          {!habit && <TextField label={t('start')} type="date" required min={today} value={f.startDate} onChange={(e) => set({ startDate: e.target.value })} />}
          <TextField label={t('end')} type="date" min={f.endDate === habit?.endDate ? undefined : today} value={f.endDate} onChange={(e) => set({ endDate: e.target.value })} />
          <TextArea wrap="sm:col-span-2" label={c('description')} maxLength={1000} value={f.description} onChange={(e) => set({ description: e.target.value })} />
          <TextArea wrap="sm:col-span-2" label={c('notes')} maxLength={4000} value={f.notes} onChange={(e) => set({ notes: e.target.value })} />
        </div></details>
      {send.error && <p role="alert" className="text-bad">{errorText(send.error)}</p>}
      <Button type="submit" variant="primary" disabled={send.isPending}>{habit ? c('save') : t('create')}</Button>
    </form>
  );
}
