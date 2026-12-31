'use client';
import { ArrowLeft, Check, ChevronDown, ChevronUp } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { GoalForm } from '@/components/goal-form';
import { MilestoneForm } from '@/components/milestone-form';
import { ActionMenu, Meta } from '@/components/rows';
import { Button, Confirm, cx, Dialog, IconButton, Loading, PageHeader, Section, Track } from '@/components/ui';
import { useApi, useMe, useSend } from '@/lib/api';
import { useDates } from '@/lib/format';
import type { AiPlan, AiStatus, Goal, Milestone } from '@/lib/types';

export default function GoalPage() {
  const { id } = useParams<{ id: string }>();
  const t = useTranslations('goal');
  const g = useTranslations('goals');
  const c = useTranslations('common');
  const dates = useDates();
  const router = useRouter();
  const today = useMe().data!.today;
  const query = useApi<Goal>(`/goals/${id}`);
  const ai = useApi<AiStatus>('/ai/status').data;
  const send = useSend();
  const review = useSend<AiPlan>();
  const [dialog, setDialog] = useState<'edit' | 'delete' | 'add' | { step: Milestone } | { remove: Milestone } | null>(null);
  const goal = query.data;
  if (!goal) return <Loading error={query.error} retry={() => query.refetch()} />;
  const steps = goal.milestones;
  const current = steps.findIndex((m) => !m.completed);
  const move = (i: number, by: number) => {
    const ids = steps.map((m) => m.id);
    [ids[i], ids[i + by]] = [ids[i + by]!, ids[i]!];
    send.mutate({ method: 'PUT', path: `/goals/${id}/milestones/order`, body: { ids } });
  };
  const status = (s: Goal['status']) => send.mutate({ method: 'PATCH', path: `/goals/${id}`, body: { status: s } });
  const complete = (m: Milestone) => send.mutate({ method: 'PATCH', path: `/milestones/${m.id}`, body: { completed: !m.completed } });
  return (
    <>
      <Link href="/goals" className="mb-3 inline-flex min-h-8 items-center gap-2 rounded-sm text-soft hover:text-text"><ArrowLeft size={16} strokeWidth={1.5} />{t('back')}</Link>
      <PageHeader title={goal.title} meta={[goal.status !== 'active' && g(goal.status), goal.targetDate && g('until', { date: dates.full(goal.targetDate) }), goal.category?.name].filter(Boolean).join(' · ')}>
        {goal.status === 'active' && current >= 0 && ai?.configured && ai.enabled && <Button disabled={review.isPending} onClick={() => review.mutate({ method: 'POST', path: `/ai/goals/${id}/review` }, { onSuccess: (p) => router.push(`/goals/plan?id=${p.id}`) })}>{review.isPending ? t('reviewing') : t('review')}</Button>}
        <Button onClick={() => setDialog('edit')}>{c('edit')}</Button>
        <ActionMenu label={t('actions')} actions={[goal.status !== 'completed' && { label: t('complete'), run: () => status('completed') }, goal.status === 'active' && { label: t('pause'), run: () => status('paused') }, goal.status !== 'active' && { label: t('activate'), run: () => status('active') }, { label: c('delete'), danger: true, run: () => setDialog('delete') }]} />
      </PageHeader>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)]">
        <Section title={t('route')} aside={g('steps', { done: steps.filter((m) => m.completed).length, total: steps.length })}>
          <ol className="card px-3 py-3 sm:px-5">{steps.map((m, i) => {
            const late = !m.completed && m.deadline && m.deadline < today;
            return (
              <li key={m.id} className="relative flex gap-3 pb-6 last:pb-2">
                {i < steps.length - 1 && <span aria-hidden className={cx('absolute top-9 bottom-0 left-[19px] border-l-2', m.completed ? 'border-accent' : 'border-dashed border-line-strong')} />}
                <button aria-pressed={m.completed} aria-label={t(m.completed ? 'reopenStep' : 'completeStep', { title: m.title })} onClick={() => complete(m)} disabled={send.isPending} className="group flex size-10 shrink-0 items-center justify-center rounded-full">
                  <span className={cx('num flex size-8 items-center justify-center rounded-full border-2 text-sm transition-colors duration-150', m.completed ? 'border-accent bg-accent text-on-accent' : i === current ? 'border-accent text-accent-text group-hover:bg-raised' : 'border-line-strong text-soft group-hover:bg-raised')}>{m.completed ? <Check size={16} strokeWidth={3} /> : i + 1}</span></button>
                <div className="min-w-0 flex-1 pt-2">
                  <div className="flex items-start justify-between gap-2"><button className="min-w-0 rounded-sm text-left font-medium break-words hover:text-accent-text" onClick={() => setDialog({ step: m })}>{m.title}</button><span className="num shrink-0 text-soft">{m.progress}%</span></div>
                  {m.description && <p className="text-soft">{m.description}</p>}
                  {!m.completed && m.progress > 0 && <Track value={m.progress} label={g('progress', { n: m.progress })} className="my-2" />}
                  <Meta>{[m.deadline && <span className={cx(late && 'text-bad')}>{late ? t('lateSince', { date: dates.short(m.deadline) }) : g('until', { date: dates.short(m.deadline) })}</span>,
                    ...m.habits.map((h) => t('habitCount', { title: h.title, done: h.completions, target: h.targetCount })), m.tasks.length > 0 && t('taskCount', { done: m.tasks.filter((x) => x.status === 'completed').length, total: m.tasks.length }), m.notes && c('hasNote')]}</Meta>
                </div>
                <div className="flex shrink-0"><span className="hidden sm:flex"><IconButton label={t('up', { title: m.title })} disabled={!i || send.isPending} onClick={() => move(i, -1)}><ChevronUp size={18} strokeWidth={1.5} /></IconButton><IconButton label={t('down', { title: m.title })} disabled={i === steps.length - 1 || send.isPending} onClick={() => move(i, 1)}><ChevronDown size={18} strokeWidth={1.5} /></IconButton></span>
                  <ActionMenu label={t('stepActions', { title: m.title })} actions={[{ label: c('edit'), run: () => setDialog({ step: m }) }, i > 0 && { label: t('moveUp'), run: () => move(i, -1) }, i < steps.length - 1 && { label: t('moveDown'), run: () => move(i, 1) }, { label: c('delete'), danger: true, run: () => setDialog({ remove: m }) }]} /></div>
              </li>);
          })}{!steps.length && <li className="py-4 text-soft">{t('noSteps')}</li>}</ol>
          <Button className="mt-3" onClick={() => setDialog('add')}>{t('addStep')}</Button>
        </Section>
        <div className="grid content-start gap-8">
          <div><p className="num text-[44px] leading-none font-medium">{goal.progress}%</p><p className="mt-2 text-sm text-muted">{t('progressHint')}</p></div>
          {goal.motivation && <Section title={t('why')}><p className="break-words whitespace-pre-wrap text-soft">{goal.motivation}</p></Section>}
          {goal.outcome && <Section title={t('outcome')}><p className="break-words whitespace-pre-wrap text-soft">{goal.outcome}</p></Section>}
          {goal.description && <Section title={c('description')}><p className="break-words whitespace-pre-wrap text-soft">{goal.description}</p></Section>}
        </div>
      </div>
      <Dialog open={dialog === 'edit'} onClose={() => setDialog(null)} title={t('editTitle')}><GoalForm goal={goal} today={today} onDone={() => setDialog(null)} /></Dialog>
      <Dialog open={dialog === 'add' || (!!dialog && typeof dialog === 'object' && 'step' in dialog)} onClose={() => setDialog(null)} title={dialog === 'add' ? t('addStep') : t('editStep')}><MilestoneForm goalId={id} step={dialog && typeof dialog === 'object' && 'step' in dialog ? dialog.step : undefined} onDone={() => setDialog(null)} /></Dialog>
      <Confirm open={dialog === 'delete'} onClose={() => setDialog(null)} title={t('deleteTitle')} text={t('deleteText')} action={c('delete')} pending={send.isPending} onConfirm={() => send.mutate({ method: 'DELETE', path: `/goals/${id}` }, { onSuccess: () => router.push('/goals') })} />
      <Confirm open={!!dialog && typeof dialog === 'object' && 'remove' in dialog} onClose={() => setDialog(null)} title={t('deleteStepTitle')} text={t('deleteStepText')} action={c('delete')} onConfirm={() => { if (dialog && typeof dialog === 'object' && 'remove' in dialog) send.mutate({ method: 'DELETE', path: `/milestones/${dialog.remove.id}` }); setDialog(null); }} />
    </>
  );
}
