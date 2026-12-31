'use client';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { buttonClass, cx, Empty, Loading, PageHeader, Section, Track } from '@/components/ui';
import { useApi } from '@/lib/api';
import { useDates } from '@/lib/format';
import type { AiPlan, Goal } from '@/lib/types';

export default function GoalsPage() {
  const t = useTranslations('goals');
  const dates = useDates();
  const query = useApi<Goal[]>('/goals');
  const drafts = useApi<AiPlan[]>('/ai/plans').data ?? [];
  const actions = <><Link href="/goals/plan" className={buttonClass()}>{t('withAi')}</Link><Link href="/goals/new" className={buttonClass('primary')}>{t('add')}</Link></>;
  const row = (g: Goal) => {
    const next = g.milestones.find((m) => !m.completed);
    return (
      <li key={g.id} className="border-t first:border-t-0"><Link href={`/goals/${g.id}`} className="block rounded-lg px-5 py-5 transition-colors duration-150 hover:bg-raised">
        <span className="flex items-baseline justify-between gap-6"><span className="min-w-0 text-lg font-medium break-words">{g.title}</span><span className="num text-lg">{g.progress}%</span></span>
        <Track value={g.progress} label={t('progress', { n: g.progress })} className="my-3" />
        <span className="flex flex-wrap justify-between gap-x-6 text-sm text-soft"><span>{next ? t('next', { title: next.title }) : t(g.milestones.length ? 'allDone' : 'noSteps')}</span><span>{[t('steps', { done: g.milestones.filter((m) => m.completed).length, total: g.milestones.length }), g.targetDate && t('until', { date: dates.full(g.targetDate) })].filter(Boolean).join(' · ')}</span></span>
      </Link></li>);
  };
  const groups = (['active', 'paused', 'completed'] as const).map((s) => [s, (query.data ?? []).filter((g) => g.status === s)] as const).filter(([, l]) => l.length);
  return (
    <>
      <PageHeader title={t('title')} meta={t('subtitle')}>{actions}</PageHeader>
      <div className="grid gap-8">
        {drafts.length > 0 && <Section title={t('drafts')} aside={t('draftsHint')}><ul className="rounded-xl border border-dashed border-line-strong">{drafts.map((d) => <li key={d.id} className="border-t first:border-t-0"><Link href={`/goals/plan?id=${d.id}`} className="flex min-h-12 items-center justify-between gap-4 rounded-lg px-5 py-2 hover:bg-raised"><span className="min-w-0 break-words">{d.plan.title}</span><span className={cx('shrink-0 text-sm text-accent-text')}>{t('review')}</span></Link></li>)}</ul></Section>}
        {!query.data ? <Loading error={query.error} retry={() => query.refetch()} /> : !query.data.length ? <Empty title={t('emptyTitle')} text={t('emptyText')}>{actions}</Empty>
          : groups.map(([s, list]) => <Section key={s} title={t(s)}><ul className="card">{list.map(row)}</ul></Section>)}
      </div>
    </>
  );
}
