'use client';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { HabitForm } from './habit-form';
import { TaskForm } from './task-form';
import { Dialog, Segmented } from './ui';

export function QuickAdd({ onClose, today }: { onClose: () => void; today: string }) {
  const t = useTranslations('quickAdd');
  const [kind, setKind] = useState<'task' | 'habit'>('task');
  return (
    <Dialog open onClose={onClose} title={t('title')}>
      <div className="mb-4"><Segmented label={t('kind')} value={kind} onChange={setKind} options={[['task', t('task')], ['habit', t('habit')]]} /></div>
      {kind === 'task' ? <TaskForm today={today} onDone={onClose} /> : <HabitForm today={today} onDone={onClose} />}
    </Dialog>
  );
}
