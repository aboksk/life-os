'use client';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useErrorText, useSend } from '@/lib/api';
import type { Goal, Priority } from '@/lib/types';
import { emptyToNull, useCategoryOptions, usePriorities } from './habit-form';
import { Button, Segmented, Select, TextArea, TextField } from './ui';

const PRESETS = ['3', '5', '10', 'custom'] as const;

export function GoalForm({ goal, today, onDone }: { goal?: Goal; today: string; onDone: (g: Goal) => void }) {
  const t = useTranslations('goalForm');
  const c = useTranslations('common');
  const errorText = useErrorText();
  const send = useSend<Goal>({ quiet: true });
  const priorities = usePriorities();
  const categories = useCategoryOptions();
  const [f, setF] = useState({
    title: goal?.title ?? '', description: goal?.description ?? '', outcome: goal?.outcome ?? '', motivation: goal?.motivation ?? '', targetDate: goal?.targetDate ?? '',
    categoryId: goal?.category?.id ?? '', priority: goal?.priority ?? ('medium' as Priority),
  });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const [preset, setPreset] = useState<(typeof PRESETS)[number]>('3');
  const [custom, setCustom] = useState('4');
  const [steps, setSteps] = useState<string[]>(Array(30).fill(''));
  const count = Math.min(30, Math.max(1, Number(preset === 'custom' ? custom : preset) || 1));
  const save = () => send.mutate({
    method: goal ? 'PATCH' : 'POST', path: goal ? `/goals/${goal.id}` : '/goals',
    body: { ...f, targetDate: emptyToNull(f.targetDate), categoryId: emptyToNull(f.categoryId), ...(!goal && { milestones: steps.slice(0, count).map((title, i) => ({ title: title.trim() || t('stepN', { n: i + 1 }) })) }) },
  }, { onSuccess: onDone });
  return (
    <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <TextField label={t('title')} required maxLength={120} value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder={t('titleExample')} />
      <TextArea label={t('outcome')} hint={t('outcomeHint')} maxLength={1000} rows={2} value={f.outcome} onChange={(e) => set({ outcome: e.target.value })} />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t('target')} type="date" min={goal ? undefined : today} value={f.targetDate} onChange={(e) => set({ targetDate: e.target.value })} />
        <Select label={c('priority')} options={priorities} value={f.priority} onChange={(e) => set({ priority: e.target.value as Priority })} />
      </div>
      {!goal && <div className="grid gap-3 border-y py-5">
        <h2 className="text-lg font-medium">{t('steps')}</h2>
        <div className="flex flex-wrap items-end gap-3"><Segmented label={t('stepCount')} value={preset} onChange={setPreset} options={PRESETS.map((p) => [p, p === 'custom' ? t('custom') : p] as const)} />
          {preset === 'custom' && <TextField label={t('stepCount')} type="number" min={1} max={30} required value={custom} onChange={(e) => setCustom(e.target.value)} wrap="w-36" />}</div>
        <ol className="grid gap-2">{Array.from({ length: count }, (_, i) => (
          <li key={i} className="flex items-center gap-3"><span className="num w-6 shrink-0 text-right text-muted">{i + 1}</span>
            <input className="field" aria-label={t('stepN', { n: i + 1 })} maxLength={120} placeholder={t('stepN', { n: i + 1 })} value={steps[i]} onChange={(e) => setSteps((all) => all.map((x, j) => (j === i ? e.target.value : x)))} /></li>))}</ol>
        <p className="text-sm text-muted">{t('stepsHint')}</p>
      </div>}
      <details open={!!goal}><summary className="w-fit rounded-sm py-1 text-accent-text">{c('moreOptions')}</summary>
        <div className="mt-3 grid gap-4">
          <TextArea label={t('motivation')} hint={t('motivationHint')} maxLength={1000} rows={2} value={f.motivation} onChange={(e) => set({ motivation: e.target.value })} />
          <TextArea label={c('description')} maxLength={4000} value={f.description} onChange={(e) => set({ description: e.target.value })} />
          <Select label={c('category')} options={categories} value={f.categoryId} onChange={(e) => set({ categoryId: e.target.value })} />
        </div></details>
      {send.error && <p role="alert" className="text-bad">{errorText(send.error)}</p>}
      <Button type="submit" variant="primary" className="justify-self-start" disabled={send.isPending}>{goal ? c('save') : t('create')}</Button>
    </form>
  );
}
