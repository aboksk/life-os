'use client';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import type { PlanDraft } from '@lifeos/core';
import { emptyToNull } from '@/components/habit-form';
import { buttonClass, Button, cx, Empty, IconButton, Loading, PageHeader, Section, Segmented, TextArea, TextField } from '@/components/ui';
import { useApi, useErrorText, useMe, useSend } from '@/lib/api';
import type { AiPlan, AiStatus, Goal } from '@/lib/types';

export default function PlanPage() {
  const id = useSearchParams().get('id');
  return id ? <Draft key={id} id={id} /> : <Wizard />;
}

function Wizard() {
  const t = useTranslations('plan');
  const errorText = useErrorText();
  const router = useRouter();
  const me = useMe().data!;
  const status = useApi<AiStatus>('/ai/status');
  const clarify = useSend<{ questions: string[] }>({ quiet: true });
  const create = useSend<AiPlan>({ quiet: true });
  const [f, setF] = useState({ ambition: '', level: '', outcome: '', minutesPerDay: String(Math.min(600, me.settings.minutesPerDay)), daysPerWeek: '5', targetDate: '', steps: '5' });
  const [preset, setPreset] = useState<'3' | '5' | '10' | 'custom'>('5');
  const [questions, setQuestions] = useState<{ question: string; answer: string }[] | null>(null);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  if (!status.data) return <Loading error={status.error} retry={() => status.refetch()} />;
  if (!status.data.configured || !status.data.enabled) return <><PageHeader title={t('title')} /><Empty title={t(status.data.configured ? 'offTitle' : 'noAiTitle')} text={t(status.data.configured ? 'offText' : 'noAiText')}><Link href="/goals/new" className={buttonClass('primary')}>{t('manual')}</Link></Empty></>;

  const request = { ...f, minutesPerDay: Number(f.minutesPerDay), daysPerWeek: Number(f.daysPerWeek), steps: Number(f.steps), targetDate: emptyToNull(f.targetDate), answers: (questions ?? []).filter((q) => q.answer.trim()) };
  const build = () => create.mutate({ method: 'POST', path: '/ai/plans', body: request }, { onSuccess: (p) => router.push(`/goals/plan?id=${p.id}`) });
  const ask = () => clarify.mutate({ method: 'POST', path: '/ai/plans/clarify', body: request }, { onSuccess: ({ questions: list }) => (list.length ? setQuestions(list.map((question) => ({ question, answer: '' }))) : build()) });
  const pending = clarify.isPending || create.isPending;
  const error = create.error ?? clarify.error;
  return (
    <div className="max-w-2xl">
      <PageHeader title={t('title')} meta={t('subtitle')} />
      <form className="grid gap-5" onSubmit={(e) => { e.preventDefault(); if (questions) build(); else ask(); }}>
        {questions ? <>
          <p className="text-soft">{t('questionsHint')}</p>
          {questions.map((q, i) => <TextArea key={i} label={q.question} rows={2} maxLength={1000} value={q.answer} onChange={(e) => setQuestions(questions.map((x, j) => (j === i ? { ...x, answer: e.target.value } : x)))} />)}
        </> : <>
          <TextArea label={t('ambition')} required minLength={3} maxLength={500} rows={2} placeholder={t('ambitionExample')} value={f.ambition} onChange={(e) => set({ ambition: e.target.value })} />
          <TextArea label={t('level')} maxLength={500} rows={2} value={f.level} onChange={(e) => set({ level: e.target.value })} />
          <TextArea label={t('outcome')} maxLength={500} rows={2} value={f.outcome} onChange={(e) => set({ outcome: e.target.value })} />
          <div className="grid gap-4 sm:grid-cols-3">
            <TextField label={t('minutes')} type="number" min={5} max={600} required value={f.minutesPerDay} onChange={(e) => set({ minutesPerDay: e.target.value })} />
            <TextField label={t('days')} type="number" min={1} max={7} required value={f.daysPerWeek} onChange={(e) => set({ daysPerWeek: e.target.value })} />
            <TextField label={t('target')} type="date" min={me.today} value={f.targetDate} onChange={(e) => set({ targetDate: e.target.value })} />
          </div>
          <div className="flex flex-wrap items-end gap-3"><div><p className="mb-1 text-sm text-soft">{t('steps')}</p><Segmented label={t('steps')} value={preset} onChange={(v) => { setPreset(v); if (v !== 'custom') set({ steps: v }); }} options={[['3', '3'], ['5', '5'], ['10', '10'], ['custom', t('custom')]]} /></div>
            {preset === 'custom' && <TextField label={t('stepCount')} type="number" min={2} max={12} required value={f.steps} onChange={(e) => set({ steps: e.target.value })} wrap="w-36" />}</div>
        </>}
        <p className="text-sm text-muted">{t('privacy')}</p>
        {error && <p role="alert" className="text-bad">{errorText(error)}</p>}
        <div className="flex flex-wrap items-center gap-3"><Button type="submit" variant="primary" disabled={pending}>{questions ? t('build') : t('continue')}</Button>{questions && <Button disabled={pending} onClick={() => setQuestions(null)}>{t('back')}</Button>}
          {pending && <span role="status" className="text-soft">{create.isPending ? t('building') : t('thinking')}</span>}</div>
      </form>
    </div>
  );
}

function Draft({ id }: { id: string }) {
  const query = useApi<AiPlan>(`/ai/plans/${id}`);
  if (!query.data) return <Loading error={query.error} retry={() => query.refetch()} />;
  return <DraftEditor saved={query.data} />;
}

function DraftEditor({ saved }: { saved: AiPlan }) {
  const t = useTranslations('plan');
  const c = useTranslations('common');
  const errorText = useErrorText();
  const router = useRouter();
  const send = useSend<AiPlan>({ quiet: true });
  const decide = useSend<Goal>({ quiet: true });
  const [plan, setPlan] = useState<PlanDraft>(saved.plan);
  const changed = JSON.stringify(plan) !== JSON.stringify(saved.plan);
  const set = (p: Partial<PlanDraft>) => setPlan((x) => ({ ...x, ...p }));
  const step = (i: number, p: Partial<PlanDraft['milestones'][number]>) => set({ milestones: plan.milestones.map((m, j) => (j === i ? { ...m, ...p } : m)) });
  const habit = (i: number, p: Partial<PlanDraft['habits'][number]>) => set({ habits: plan.habits.map((h, j) => (j === i ? { ...h, ...p } : h)) });
  const swap = (a: number, b: number) => {
    const milestones = [...plan.milestones];
    // Сроки остаются на своих местах, переезжает содержание шага.
    [milestones[a], milestones[b]] = [{ ...plan.milestones[b]!, deadline: plan.milestones[a]!.deadline }, { ...plan.milestones[a]!, deadline: plan.milestones[b]!.deadline }];
    set({ milestones, habits: plan.habits.map((h) => ({ ...h, milestone: h.milestone === a ? b : h.milestone === b ? a : h.milestone })) });
  };
  const removeStep = (i: number) => set({ milestones: plan.milestones.filter((_, j) => j !== i), habits: plan.habits.map((h) => ({ ...h, milestone: Math.min(plan.milestones.length - 2, h.milestone > i ? h.milestone - 1 : h.milestone) })) });
  if (saved.status !== 'draft') return <Empty title={t(saved.status === 'approved' ? 'wasApproved' : 'wasRejected')}><Link href="/goals" className={buttonClass()}>{t('toGoals')}</Link></Empty>;

  const clean = { ...plan, milestones: plan.milestones.map((m) => ({ ...m, tasks: m.tasks.map((x) => x.trim()).filter(Boolean) })) };
  const save = async () => { if (changed) await send.mutateAsync({ method: 'PUT', path: `/ai/plans/${saved.id}`, body: clean }); };
  const approve = async () => {
    try { await save(); const goal = await decide.mutateAsync({ method: 'POST', path: `/ai/plans/${saved.id}/approve` }); router.push(`/goals/${goal.id}`); } catch { /* ошибка показана ниже */ }
  };
  const minutes = plan.habits.reduce((n, h) => n + h.minutes * h.sessionsPerWeek, 0);
  const total = saved.load.existing + minutes;
  const over = minutes > saved.load.available || total > saved.load.capacity;
  const pending = send.isPending || decide.isPending;
  const error = send.error ?? decide.error;
  return (
    <form onSubmit={(e) => { e.preventDefault(); void approve(); }}>
      <PageHeader title={saved.goalId ? t('adjustTitle') : t('draftTitle')} meta={t('draftHint')} />
      <div className="grid gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)]">
        <div className="grid content-start gap-6">
          <TextField label={t('goalTitle')} required maxLength={120} value={plan.title} onChange={(e) => set({ title: e.target.value })} disabled={!!saved.goalId} />
          {plan.summary && <p className="max-w-prose text-soft">{plan.summary}</p>}
          <ol className="grid gap-4">{plan.milestones.map((m, i) => (
            <li key={i} className="rounded-xl border border-dashed border-line-strong p-4">
              <div className="flex items-center gap-1"><span className="num flex-1 text-soft">{t('stepOf', { n: i + 1, total: plan.milestones.length })}</span>
                <IconButton label={t('up')} disabled={!i} onClick={() => swap(i, i - 1)}><ChevronUp size={18} strokeWidth={1.5} /></IconButton><IconButton label={t('down')} disabled={i === plan.milestones.length - 1} onClick={() => swap(i, i + 1)}><ChevronDown size={18} strokeWidth={1.5} /></IconButton>
                <IconButton label={t('removeStep')} disabled={plan.milestones.length === 1} onClick={() => removeStep(i)}><X size={18} strokeWidth={1.5} /></IconButton></div>
              <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_11rem]"><TextField label={t('stepTitle')} required maxLength={120} value={m.title} onChange={(e) => step(i, { title: e.target.value })} /><TextField label={t('deadline')} type="date" required value={m.deadline} onChange={(e) => step(i, { deadline: e.target.value })} />
                <TextArea wrap="sm:col-span-2" label={c('description')} rows={2} maxLength={1000} value={m.description} onChange={(e) => step(i, { description: e.target.value })} />
                <TextArea wrap="sm:col-span-2" label={t('tasks')} hint={t('tasksHint')} rows={Math.max(2, m.tasks.length)} value={m.tasks.join('\n')} onChange={(e) => step(i, { tasks: e.target.value.split('\n').slice(0, 8).map((x) => x.slice(0, 120)) })} /></div>
            </li>))}</ol>
        </div>
        <div className="grid content-start gap-6">
          <Section title={t('habits')}><ul className="grid gap-4">{plan.habits.map((h, i) => (
            <li key={i} className="border-t pt-3 first:border-t-0 first:pt-0"><div className="flex items-end gap-1"><TextField wrap="flex-1" label={t('habitTitle')} required maxLength={120} value={h.title} onChange={(e) => habit(i, { title: e.target.value })} /><IconButton label={t('removeHabit')} onClick={() => set({ habits: plan.habits.filter((_, j) => j !== i) })}><X size={18} strokeWidth={1.5} /></IconButton></div>
              <div className="mt-2 grid grid-cols-2 gap-3"><TextField label={t('habitMinutes')} type="number" required min={5} max={480} value={h.minutes || ''} onChange={(e) => habit(i, { minutes: Number(e.target.value) })} /><TextField label={t('sessions')} type="number" required min={1} max={7} value={h.sessionsPerWeek || ''} onChange={(e) => habit(i, { sessionsPerWeek: Number(e.target.value) })} /></div></li>))}{!plan.habits.length && <li className="text-soft">{t('noHabits')}</li>}</ul></Section>
          <Section title={t('load')}><dl className="grid grid-cols-[1fr_auto] gap-y-1"><dt className="text-soft">{t('loadPlan')}</dt><dd className="num text-right">{c('min', { n: minutes })}</dd><dt className="text-soft">{t('loadExisting')}</dt><dd className="num text-right">{c('min', { n: saved.load.existing })}</dd><dt className="border-t pt-1">{t('loadTotal')}</dt><dd className={cx('num border-t pt-1 text-right', over && 'text-bad')}>{t('loadOf', { n: total, max: saved.load.capacity })}</dd></dl>{over && <p className="mt-2 text-bad">{t('overload')}</p>}</Section>
          {error && <p role="alert" className="text-bad">{errorText(error)}</p>}
          <div className="grid gap-2"><Button type="submit" variant="primary" disabled={pending}>{t('approve')}</Button><Button disabled={pending || !changed} onClick={() => void save().catch(() => {})}>{t('saveDraft')}</Button><Button variant="quiet" disabled={pending} onClick={() => decide.mutate({ method: 'POST', path: `/ai/plans/${saved.id}/reject` }, { onSuccess: () => router.push('/goals') })}>{t('reject')}</Button></div>
        </div>
      </div>
    </form>
  );
}
