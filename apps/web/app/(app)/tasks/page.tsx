'use client';
import { Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { addDays } from '@lifeos/core';
import { TaskRow } from '@/components/rows';
import { TaskForm } from '@/components/task-form';
import { Button, Dialog, Empty, Loading, PageHeader, Section, Segmented } from '@/components/ui';
import { useApi, useMe } from '@/lib/api';
import type { Task } from '@/lib/types';

export default function TasksPage() {
  const t = useTranslations('tasks');
  const today = useMe().data!.today;
  const query = useApi<Task[]>('/tasks');
  const [view, setView] = useState<'open' | 'done'>('open');
  const [adding, setAdding] = useState(false);
  const all = query.data ?? [];
  const open = all.filter((x) => x.status === 'open');
  const week = addDays(today, 7);
  const groups: [string, Task[]][] = view === 'open'
    ? [['overdue', open.filter((x) => x.overdue)], ['today', open.filter((x) => x.dueDate === today)], ['week', open.filter((x) => x.dueDate && x.dueDate > today && x.dueDate <= week)], ['later', open.filter((x) => x.dueDate && x.dueDate > week)], ['someday', open.filter((x) => !x.dueDate)]]
    : [['completed', all.filter((x) => x.status === 'completed').sort((a, b) => b.completedOn!.localeCompare(a.completedOn!))], ['cancelled', all.filter((x) => x.status === 'cancelled')]];
  const add = <Button variant="primary" onClick={() => setAdding(true)}><Plus size={18} strokeWidth={1.5} />{t('add')}</Button>;
  return (
    <>
      <PageHeader title={t('title')}><Segmented label={t('view')} value={view} onChange={setView} options={[['open', t('open')], ['done', t('closed')]]} />{add}</PageHeader>
      {!query.data ? <Loading error={query.error} retry={() => query.refetch()} /> : groups.every(([, l]) => !l.length) ? <Empty title={t(view === 'open' ? 'emptyTitle' : 'emptyDone')} text={view === 'open' ? t('emptyText') : undefined}>{view === 'open' && add}</Empty>
        : <div className="grid max-w-4xl gap-8">{groups.map(([k, list]) => list.length > 0 && <Section key={k} title={t(`groups.${k}` as 'groups.today')} aside={<span className="num">{list.length}</span>}><ul className="card">{list.map((x) => <TaskRow key={x.id} task={x} today={today} />)}</ul></Section>)}</div>}
      <Dialog open={adding} onClose={() => setAdding(false)} title={t('newTitle')}><TaskForm today={today} onDone={() => setAdding(false)} /></Dialog>
    </>
  );
}
