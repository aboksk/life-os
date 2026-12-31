'use client';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useErrorText, useSend } from '@/lib/api';
import type { Priority, Task } from '@/lib/types';
import { emptyToNull, useCategoryOptions, usePriorities } from './habit-form';
import { Button, Select, TextArea, TextField } from './ui';

export function TaskForm({ task, today, onDone }: { task?: Task; today: string; onDone: () => void }) {
  const t = useTranslations('taskForm');
  const c = useTranslations('common');
  const errorText = useErrorText();
  const send = useSend({ quiet: true });
  const priorities = usePriorities();
  const categories = useCategoryOptions();
  const [f, setF] = useState({
    title: task?.title ?? '', description: task?.description ?? '', dueDate: task ? (task.dueDate ?? '') : today, dueTime: task?.dueTime ?? '', priority: task?.priority ?? ('medium' as Priority),
    categoryId: task?.category?.id ?? '', estimateMinutes: task?.estimateMinutes?.toString() ?? '', remindAt: task?.remindAt ?? '',
  });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const save = () => send.mutate({
    method: task ? 'PATCH' : 'POST', path: task ? `/tasks/${task.id}` : '/tasks',
    body: { ...f, dueDate: emptyToNull(f.dueDate), dueTime: emptyToNull(f.dueTime), categoryId: emptyToNull(f.categoryId), estimateMinutes: f.estimateMinutes ? Number(f.estimateMinutes) : null, remindAt: emptyToNull(f.remindAt) },
  }, { onSuccess: onDone });
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <TextField label={t('title')} required maxLength={120} autoFocus value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder={t('titleExample')} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t('due')} type="date" value={f.dueDate} onChange={(e) => set({ dueDate: e.target.value })} />
        <Select label={c('priority')} options={priorities} value={f.priority} onChange={(e) => set({ priority: e.target.value as Priority })} />
      </div>
      <details open={!!task}><summary className="w-fit rounded-sm py-1 text-accent-text">{c('moreOptions')}</summary>
        <div className="mt-3 grid gap-4 sm:grid-cols-2">
          <TextField label={t('dueTime')} type="time" value={f.dueTime} onChange={(e) => set({ dueTime: e.target.value })} />
          <TextField label={t('estimate')} type="number" min={1} max={1440} value={f.estimateMinutes} onChange={(e) => set({ estimateMinutes: e.target.value })} />
          <TextField label={t('remind')} type="datetime-local" value={f.remindAt} onChange={(e) => set({ remindAt: e.target.value })} />
          <Select label={c('category')} options={categories} value={f.categoryId} onChange={(e) => set({ categoryId: e.target.value })} />
          <TextArea wrap="sm:col-span-2" label={c('description')} maxLength={4000} value={f.description} onChange={(e) => set({ description: e.target.value })} />
        </div></details>
      {send.error && <p role="alert" className="text-bad">{errorText(send.error)}</p>}
      <Button type="submit" variant="primary" disabled={send.isPending}>{task ? c('save') : t('create')}</Button>
    </form>
  );
}
