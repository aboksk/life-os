'use client';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useState } from 'react';
import { CourseChart, Legend } from '@/components/charts';
import { HabitForm } from '@/components/habit-form';
import { ActivityRow, TargetRow, TaskRow, useLog } from '@/components/rows';
import { Button, buttonClass, Dialog, Empty, Loading, Section, Track } from '@/components/ui';
import { useApi, useMe, useSend } from '@/lib/api';
import { useDates, useStreakText } from '@/lib/format';
import type { Today } from '@/lib/types';

export default function TodayPage() {
  const t = useTranslations('today');
  const c = useTranslations('common');
  const course = useTranslations('course');
  const dates = useDates();
  const streakText = useStreakText();
  const me = useMe().data!;
  const query = useApi<Today>('/today');
  const send = useSend();
  const { log, pending } = useLog();
  const [adding, setAdding] = useState(false);
  const d = query.data;
  if (!d) return <Loading error={query.error} retry={() => query.refetch()} />;

  const { done, total } = d.progress;
  const empty = !d.activities.length && !d.targets.length && !d.tasks.length && !d.overdue.length;
  const greeting = t(d.hour < 5 ? 'night' : d.hour < 12 ? 'morning' : d.hour < 18 ? 'afternoon' : 'evening');
  const close = d.targets.find((x) => x.period.target - x.period.done === 1);
  const nudge = empty ? null : total > 0 && done === total ? t('nudgeDone') : close ? t('nudgeTarget', { title: close.title }) : total > done ? t('nudgeLeft', { n: total - done }) : null;
  const nextItem = d.next && (d.activities.find((a) => a.habitId === d.next!.id && a.state === 'pending') ?? d.targets.find((a) => a.habitId === d.next!.id));
  const complete = () => {
    if (d.next!.kind === 'task') send.mutate({ method: 'PATCH', path: `/tasks/${d.next!.id}`, body: { status: 'completed' } });
    else if (nextItem) log(nextItem, 'date' in nextItem ? nextItem.date : d.date, 'completed');
  };
  const planned = d.course.some((x) => x.planned);
  return (
    <div className="enter">
      <header className="mb-6"><p className="text-soft">{me.name ? t('greetingName', { greeting, name: me.name }) : greeting}</p><h1 className="text-[28px] leading-8 font-medium first-letter:uppercase">{dates.long(d.date)}</h1></header>

      {empty && !d.goals.length ? <Empty title={t('emptyTitle')} text={t('emptyText')}><Button variant="primary" onClick={() => setAdding(true)}>{t('addHabit')}</Button><Link href="/goals/new" className={buttonClass()}>{t('addGoal')}</Link></Empty> : (
        <section aria-label={t('summary')} className="card mb-8 grid lg:grid-cols-[5fr_7fr]">
          <div className="flex flex-col justify-between gap-6 p-5 lg:p-6">
            <div><p className="flex items-baseline gap-3"><span className="num text-[44px] leading-none font-medium">{d.progress.percent === null ? '–' : `${d.progress.percent}%`}</span><span className="text-soft">{total ? t('doneOf', { done, total }) : t('nothingFixed')}</span></p>
              {me.notifications.motivational && nudge && <p className="mt-3 text-soft">{nudge}</p>}</div>
            {d.next && <div className="border-t pt-4"><p className="text-sm text-muted">{t('next')}</p><p className="text-lg font-medium break-words">{d.next.title}</p>{d.next.minutes && <p className="text-soft">{d.next.minutes > 15 ? t('startSmall', { n: d.next.minutes }) : c('min', { n: d.next.minutes })}</p>}
              <Button variant="primary" className="mt-3" onClick={complete} disabled={pending || send.isPending}>{t('markDone')}</Button></div>}
          </div>
          <div className="border-t p-5 lg:border-t-0 lg:border-l lg:p-6">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="font-medium">{t('weekCourse')}</h2>{planned && <Legend items={[{ label: course('planned'), dashed: true }, { label: course('done') }]} />}</div>
            {planned ? <CourseChart days={d.course} today={d.date} /> : <p className="max-w-prose py-8 text-soft">{t('noCourse')}</p>}
          </div>
        </section>)}

      <div className="grid gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)]">
        <div className="grid content-start gap-8">
          {d.comeback && <section className="rounded-xl border border-dashed border-accent p-5"><h2 className="text-lg font-medium">{t('comebackTitle')}</h2><p className="mt-1 text-soft">{t('comebackText', { days: d.comeback.days, title: d.comeback.title, minutes: d.comeback.minutes })}</p></section>}
          {d.ignoredReminders.map((r) => <section key={r.habitId} className="card p-5"><h2 className="font-medium">{t('ignoredTitle', { title: r.title })}</h2><p className="mt-1 text-soft">{t('ignoredText', { sent: r.sent, acted: r.acted })}</p>
            <div className="mt-3 flex flex-wrap gap-2"><Link className={buttonClass()} href={`/habits/${r.habitId}?edit=1`}>{t('changeTime')}</Link><Button variant="quiet" onClick={() => send.mutate({ method: 'PATCH', path: `/habits/${r.habitId}`, body: { reminderTime: null } })}>{t('stopReminder')}</Button></div></section>)}
          {d.overdue.length > 0 && <Section title={t('overdue')} aside={t('overdueHint')}><ul className="card">{d.overdue.map((x) => <TaskRow key={x.id} task={x} today={d.date} />)}</ul></Section>}
          {d.activities.length > 0 && <Section title={t('activities')}><ul className="card py-1">{d.activities.map((a, i) => <ActivityRow key={`${a.habitId}${a.date}`} item={a} today={d.date} last={i === d.activities.length - 1} />)}</ul></Section>}
          {d.targets.length > 0 && <Section title={t('targets')}><ul className="card">{d.targets.map((a) => <TargetRow key={a.habitId} item={a} today={d.date} />)}</ul></Section>}
          {d.tasks.length > 0 && <Section title={t('tasks')}><ul className="card">{d.tasks.map((x) => <TaskRow key={x.id} task={x} today={d.date} />)}</ul></Section>}
        </div>
        <div className="grid content-start gap-8">
          {d.goals.length > 0 && <Section title={t('goals')} aside={<Link href="/goals" className="rounded-sm hover:text-text">{t('allGoals')}</Link>}><ul className="grid gap-5">{d.goals.map((g) => (
            <li key={g.id}><Link href={`/goals/${g.id}`} className="block rounded-lg"><span className="flex justify-between gap-4"><span className="break-words">{g.title}</span><span className="num">{g.progress}%</span></span><Track value={g.progress} label={t('goalProgress', { n: g.progress })} className="my-2" />{g.nextStep && <span className="block text-sm text-muted">{t('nextStep', { title: g.nextStep })}</span>}</Link></li>))}</ul></Section>}
          {d.reminders.length > 0 && <Section title={t('reminders')}><ul>{d.reminders.map((r) => <li key={r.id} className="flex gap-4 border-t py-2 first:border-t-0"><span className="num text-soft">{dates.clock(r.at, me.settings.timezone)}</span><span className="min-w-0 break-words">{r.title}</span></li>)}</ul></Section>}
          {d.streaks.length > 0 && <Section title={t('streaks')}><ul>{d.streaks.map((s) => <li key={s.habitId} className="flex justify-between gap-4 border-t py-2 first:border-t-0"><span className="min-w-0 break-words">{s.title}</span><span className="shrink-0 text-right text-soft">{streakText(s, s.unit)}</span></li>)}</ul></Section>}
        </div>
      </div>
      <Dialog open={adding} onClose={() => setAdding(false)} title={t('addHabit')}><HabitForm today={d.date} onDone={() => setAdding(false)} /></Dialog>
    </div>
  );
}
