'use client';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useApi, useErrorText, useSend } from '@/lib/api';
import type { Habit, Milestone, Task } from '@/lib/types';
import { emptyToNull } from './habit-form';
import { Button, TextArea, TextField } from './ui';

export function MilestoneForm({ goalId, step, onDone }: { goalId: string; step?: Milestone; onDone: () => void }) {
  const t = useTranslations('milestoneForm');
  const c = useTranslations('common');
  const errorText = useErrorText();
  const send = useSend({ quiet: true });
  const tasks = useApi<Task[]>('/tasks').data ?? [];
  const habits = useApi<Habit[]>('/habits').data ?? [];
  const [f, setF] = useState({ title: step?.title ?? '', description: step?.description ?? '', notes: step?.notes ?? '', deadline: step?.deadline ?? '', manualProgress: step?.manualProgress ?? 0 });
  const [taskIds, setTaskIds] = useState(step?.tasks.map((x) => x.id) ?? []);
  const [links, setLinks] = useState<Record<string, string>>(Object.fromEntries((step?.habits ?? []).map((h) => [h.habitId, String(h.targetCount)])));
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  // Удалённая привычка остаётся связанной: её прежние выполнения продолжают считаться.
  const habitChoices = [...habits.map((h) => ({ id: h.id, title: h.title })), ...(step?.habits ?? []).filter((h) => h.deleted).map((h) => ({ id: h.habitId, title: h.title }))];
  const taskChoices = tasks.filter((x) => x.status === 'open' || taskIds.includes(x.id));
  const linked = taskIds.length + Object.keys(links).length > 0;
  const save = () => send.mutate({
    method: step ? 'PATCH' : 'POST', path: step ? `/milestones/${step.id}` : `/goals/${goalId}/milestones`,
    body: { ...f, deadline: emptyToNull(f.deadline), taskIds, habits: Object.entries(links).map(([habitId, n]) => ({ habitId, targetCount: Number(n) })) },
  }, { onSuccess: onDone });
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <TextField label={t('title')} required maxLength={120} value={f.title} onChange={(e) => set({ title: e.target.value })} />
      <TextField label={t('deadline')} type="date" value={f.deadline} onChange={(e) => set({ deadline: e.target.value })} />
      <TextArea label={c('description')} maxLength={2000} rows={2} value={f.description} onChange={(e) => set({ description: e.target.value })} />
      <fieldset><legend className="font-medium">{t('habits')}</legend><p className="mb-2 text-sm text-muted">{t('habitsHint')}</p>
        {habitChoices.length ? habitChoices.map((h) => (
          <div key={h.id} className="flex min-h-10 items-center gap-3 border-t py-1 first-of-type:border-t-0">
            <label className="flex min-w-0 flex-1 items-center gap-3"><input type="checkbox" className="size-4 accent-(--accent)" checked={h.id in links} onChange={(e) => setLinks(({ [h.id]: _, ...rest }) => (e.target.checked ? { ...rest, [h.id]: '10' } : rest))} /><span className="min-w-0 break-words">{h.title}</span></label>
            {h.id in links && <input aria-label={t('times', { title: h.title })} type="number" min={1} max={1000} required className="field w-24!" value={links[h.id]} onChange={(e) => setLinks((l) => ({ ...l, [h.id]: e.target.value }))} />}
          </div>)) : <p className="text-soft">{t('noHabits')}</p>}</fieldset>
      <fieldset><legend className="mb-2 font-medium">{t('tasks')}</legend>
        {taskChoices.length ? taskChoices.map((x) => <label key={x.id} className="flex min-h-10 items-center gap-3 border-t first-of-type:border-t-0"><input type="checkbox" className="size-4 accent-(--accent)" checked={taskIds.includes(x.id)} onChange={(e) => setTaskIds((l) => (e.target.checked ? [...l, x.id] : l.filter((y) => y !== x.id)))} /><span className="min-w-0 break-words">{x.title}</span></label>)
          : <p className="text-soft">{t('noTasks')}</p>}</fieldset>
      {!linked && <TextField label={t('manual', { n: f.manualProgress })} hint={t('manualHint')} type="range" min={0} max={100} step={5} className="px-0! accent-(--accent)" value={f.manualProgress} onChange={(e) => set({ manualProgress: Number(e.target.value) })} />}
      <TextArea label={c('notes')} maxLength={4000} value={f.notes} onChange={(e) => set({ notes: e.target.value })} />
      {send.error && <p role="alert" className="text-bad">{errorText(send.error)}</p>}
      <Button type="submit" variant="primary" disabled={send.isPending}>{c('save')}</Button>
    </form>
  );
}
