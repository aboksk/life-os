'use client';
import { Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState } from 'react';
import { HabitForm } from '@/components/habit-form';
import { Meta } from '@/components/rows';
import { Button, Dialog, Empty, Loading, PageHeader, Section, Segmented } from '@/components/ui';
import { useApi, useMe } from '@/lib/api';
import { percent, useScheduleText, useStreakText } from '@/lib/format';
import type { Habit } from '@/lib/types';

export default function HabitsPage() {
  const t = useTranslations('habits');
  const c = useTranslations('common');
  const scheduleText = useScheduleText();
  const streakText = useStreakText();
  const today = useMe().data!.today;
  const query = useApi<Habit[]>('/habits');
  const [adding, setAdding] = useState(false);
  const [filter, setFilter] = useState<'all' | 'mandatory' | 'optional'>('all');
  const add = <Button variant="primary" onClick={() => setAdding(true)}><Plus size={18} strokeWidth={1.5} />{t('add')}</Button>;
  const row = (h: Habit) => (
    <li key={h.id} className="border-t first:border-t-0"><Link href={`/habits/${h.id}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-1 rounded-lg px-4 py-3 transition-colors duration-150 hover:bg-raised sm:grid-cols-[minmax(0,1fr)_12rem_7rem]">
      <span className="min-w-0"><span className="block break-words">{h.icon && <span aria-hidden>{h.icon} </span>}{h.title}</span><Meta>{[scheduleText(h.schedule), h.targetMinutes && c('min', { n: h.targetMinutes }), h.category?.name, !h.isMandatory && t('optional'), h.reminderTime && <span className="num">{h.reminderTime}</span>]}</Meta></span>
      <span className="hidden text-sm text-soft sm:block">{h.stats.currentPeriod ? t('period', { done: h.stats.currentPeriod.done, target: h.stats.currentPeriod.target }) : h.stats.streak.current > 0 ? streakText(h.stats.streak, h.stats.streakUnit) : t('noStreak')}</span>
      <span className="text-right">{h.stats.consistency ? <><span className="num block">{percent(h.stats.consistency.rate)}%</span><span className="block text-xs text-muted">{t(h.stats.kind === 'dated' ? 'last28' : 'lastPeriods')}</span></> : <span className="text-sm text-muted">{t('fewData')}</span>}</span>
    </Link></li>);
  const list = (query.data ?? []).filter((h) => filter === 'all' || h.isMandatory === (filter === 'mandatory'));
  const active = list.filter((h) => !h.paused && !h.ended);
  const groups = [['paused', list.filter((h) => h.paused && !h.ended)], ['ended', list.filter((h) => h.ended)]] as const;
  return (
    <>
      <PageHeader title={t('title')} meta={t('subtitle')}>{add}</PageHeader>
      {!query.data ? <Loading error={query.error} retry={() => query.refetch()} /> : !query.data.length ? <Empty title={t('emptyTitle')} text={t('emptyText')}>{add}</Empty> : (
        <div className="grid gap-8"><Segmented label={t('filter')} value={filter} onChange={setFilter} options={[['all', t('all')], ['mandatory', t('mandatory')], ['optional', t('optionalMany')]]} />
          {active.length > 0 ? <ul className="card">{active.map(row)}</ul> : <p className="text-soft">{t('noneHere')}</p>}
          {groups.map(([k, items]) => items.length > 0 && <Section key={k} title={t(k)}><ul className="card">{items.map(row)}</ul></Section>)}</div>)}
      <Dialog open={adding} onClose={() => setAdding(false)} title={t('newTitle')}><HabitForm today={today} onDone={() => setAdding(false)} /></Dialog>
    </>
  );
}
