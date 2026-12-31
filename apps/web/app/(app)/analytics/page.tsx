'use client';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState } from 'react';
import { addDays, type Rate } from '@lifeos/core';
import { CourseChart, Legend, TrendChart } from '@/components/charts';
import { cx, Empty, IconButton, Loading, PageHeader, Section, Segmented, Track } from '@/components/ui';
import { useApi, useMe } from '@/lib/api';
import { percent, useDates, useStreakText } from '@/lib/format';
import type { Analytics } from '@/lib/types';

export default function AnalyticsPage() {
  const t = useTranslations('analytics');
  const course = useTranslations('course');
  const c = useTranslations('common');
  const dates = useDates();
  const streakText = useStreakText();
  const today = useMe().data!.today;
  const [period, setPeriod] = useState<'week' | 'month'>('week');
  const [date, setDate] = useState(today);
  const query = useApi<Analytics>(`/analytics?period=${period}&date=${date}`);
  const a = query.data;
  const any = a && (a.habits.length > 0 || a.groups.tasks.total > 0 || a.trend.some((w) => w.total));

  const stat = (key: 'mandatory' | 'targets' | 'tasks' | 'optional', i: number) => {
    const now: Rate = a!.groups[key], before = a!.previous.groups[key];
    const diff = now.rate !== null && before.rate !== null ? percent(now.rate)! - percent(before.rate)! : null;
    return (
      <div key={key} className={cx('p-4 lg:p-5', i % 2 === 1 && 'border-l', i > 1 && 'border-t lg:border-t-0', i === 2 && 'lg:border-l')}>
        <dt className="text-sm text-soft">{t(key)}</dt>
        <dd className={cx('mt-1 leading-8', now.rate === null ? 'text-lg text-muted' : 'num text-[28px] font-medium')}>{now.rate === null ? t('noData') : `${percent(now.rate)}%`}</dd>
        {now.total > 0 && <dd className="mt-1 text-sm text-soft">{t('of', { done: now.completed, total: now.total })}{now.skipped > 0 && `, ${t('skipped', { n: now.skipped })}`}</dd>}
        {diff !== null && <dd className={cx('text-sm', diff > 0 ? 'text-good' : 'text-muted')}>{diff === 0 ? t('same') : t(diff > 0 ? 'more' : 'less', { n: Math.abs(diff) })}</dd>}
        {key === 'tasks' && a!.groups.tasks.late > 0 && <dd className="text-sm text-muted">{t('late', { n: a!.groups.tasks.late })}</dd>}
      </div>);
  };
  return (
    <>
      <PageHeader title={t('title')} meta={a && (period === 'week' ? dates.range(a.from, a.to) : dates.month(a.from))}>
        <Segmented label={t('period')} value={period} onChange={setPeriod} options={[['week', t('weekReport')], ['month', t('monthReport')]]} />
        <IconButton label={t('earlier')} disabled={!a} onClick={() => setDate(a!.previous.from)}><ChevronLeft size={18} strokeWidth={1.5} /></IconButton>
        <IconButton label={t('later')} disabled={!a || !a.closed} onClick={() => setDate(addDays(a!.to, 1))}><ChevronRight size={18} strokeWidth={1.5} /></IconButton>
      </PageHeader>
      {!a ? <Loading error={query.error} retry={() => query.refetch()} /> : !any ? <Empty title={t('emptyTitle')} text={t('emptyText')} /> : (
        <div className="grid gap-10">
          <div><dl className="card grid grid-cols-2 lg:grid-cols-4">{(['mandatory', 'targets', 'tasks', 'optional'] as const).map(stat)}</dl><p className="mt-2 text-sm text-muted">{t(a.closed ? 'rulesClosed' : 'rules')}</p></div>
          <Section title={t('trend')} aside={<Legend items={[{ label: t('mandatoryShort') }, { label: t('targetsShort'), muted: true }]} />}><div className="card p-4 lg:p-6"><TrendChart trend={a.trend} /></div></Section>
          <Section title={t('habits')}>
            {a.habits.length ? <div className="card overflow-x-auto"><table className="w-full min-w-[640px] text-left"><thead><tr className="text-sm text-muted"><th className="px-4 py-3 font-normal">{t('habit')}</th><th className="px-3 font-normal">{t('done')}</th><th className="px-3 font-normal">{t('rate')}</th><th className="px-3 font-normal">{t('missed')}</th><th className="px-4 font-normal">{t('streak')}</th></tr></thead>
              <tbody>{a.habits.map((h) => (
                <tr key={h.habitId} className="border-t align-top"><td className="max-w-72 px-4 py-3">{h.deleted ? <span className="break-words text-soft">{h.title} <span className="text-sm text-muted">{t('deleted')}</span></span> : <Link href={`/habits/${h.habitId}`} className="rounded-sm break-words hover:text-accent-text">{h.title}</Link>}{h.minutes > 0 && <span className="block text-sm text-muted">{c('min', { n: h.minutes })}</span>}</td>
                  <td className="num px-3 py-3">{h.rate.total > 0 ? h.rate.completed : h.completed}{h.rate.total > 0 && <span className="text-muted"> / {h.rate.total}</span>}</td>
                  <td className="px-3 py-3">{h.rate.rate === null ? <span className="text-muted">{h.openPeriod ? t('openPeriod', { done: h.openPeriod.done, target: h.openPeriod.target }) : t('noData')}</span> : <span className="num">{percent(h.rate.rate)}%</span>}</td>
                  <td className="px-3 py-3 text-soft">{h.missed.length ? (h.missed.length > 4 ? t('missedDays', { n: h.missed.length }) : h.missed.map((d) => dates.short(d)).join(', ')) : '–'}</td>
                  <td className="px-4 py-3 text-soft">{h.streak.current > 0 ? streakText(h.streak, h.streakUnit) : '–'}{h.streak.best > 0 && <span className="block text-sm text-muted">{t('best', { n: h.streak.best })}</span>}</td></tr>))}</tbody></table></div> : <p className="text-soft">{t('nothing')}</p>}
          </Section>
          <div className="grid gap-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)]">
            <Section title={t('course')} aside={<Legend items={[{ label: course('planned'), dashed: true }, { label: course('done') }]} />}>{a.days.some((d) => d.planned) ? <CourseChart days={a.days} today={a.today} height={160} /> : <p className="text-soft">{t('nothing')}</p>}</Section>
            <div className="grid content-start gap-8">
              <Section title={t('weekdays')} aside={t('weekdaysHint')}><ul>{a.weekdays.map((w) => <li key={w.weekday} className="grid min-h-8 grid-cols-[3rem_1fr_7rem] items-center gap-3"><span className="text-soft">{dates.weekday(w.weekday)}</span>{w.rate === null ? <span /> : <span aria-hidden className="h-2 rounded-sm bg-raised"><span className="block h-2 rounded-sm bg-muted" style={{ width: `${w.rate * 100}%` }} /></span>}<span className="text-right text-sm text-soft">{w.rate === null ? t('noData') : <><span className="num text-text">{percent(w.rate)}%</span> {t('from', { n: w.total })}</>}</span></li>)}</ul></Section>
              {a.goals.length > 0 && <Section title={t('goals')}><ul className="grid gap-4">{a.goals.map((g) => <li key={g.id}><Link href={`/goals/${g.id}`} className="block rounded-lg"><span className="flex justify-between gap-4"><span className="min-w-0 break-words">{g.title}</span><span className="num">{g.progress}%</span></span><Track value={g.progress} label={`${g.progress}%`} className="mt-2" /></Link></li>)}</ul></Section>}
            </div>
          </div>
        </div>)}
    </>
  );
}
