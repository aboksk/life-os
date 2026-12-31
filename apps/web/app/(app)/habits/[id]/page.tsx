'use client';
import { ArrowLeft } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { addDays, eachDay, startOfWeek } from '@lifeos/core';
import { HabitForm } from '@/components/habit-form';
import { ActionMenu, Meta } from '@/components/rows';
import { Button, Confirm, cx, Dialog, Loading, PageHeader, Section } from '@/components/ui';
import { useApi, useMe, useSend } from '@/lib/api';
import { percent, useDates, useScheduleText } from '@/lib/format';
import type { HabitHistory } from '@/lib/types';

const WEEKS = 17;

export default function HabitPage() {
  const { id } = useParams<{ id: string }>();
  const t = useTranslations('habit');
  const c = useTranslations('common');
  const s = useTranslations('streak');
  const dates = useDates();
  const scheduleText = useScheduleText();
  const router = useRouter();
  const me = useMe().data!;
  const query = useApi<HabitHistory>(`/habits/${id}`);
  const send = useSend();
  const [dialog, setDialog] = useState<'edit' | 'delete' | null>(useSearchParams().get('edit') ? 'edit' : null);
  const [day, setDay] = useState<string | null>(null);
  const h = query.data;
  if (!h) return <Loading error={query.error} retry={() => query.refetch()} />;

  const start = addDays(startOfWeek(me.today, me.settings.weekStart), -7 * (WEEKS - 1));
  const days = eachDay(start, addDays(start, WEEKS * 7 - 1));
  const states = new Map<string, string>(h.occurrences.map((o) => [o.date, o.state]));
  for (const l of h.logs) if (l.status === 'completed') states.set(l.date, 'completed');
  const quota = h.stats.kind === 'quota';
  const editable = (d: string) => d <= me.today && d >= addDays(me.today, -31) && (states.has(d) || (quota && d >= h.startDate));
  const setLog = (status: string | null) => {
    send.mutate(status ? { method: 'PUT', path: `/habits/${id}/logs/${day}`, body: { status } } : { method: 'DELETE', path: `/habits/${id}/logs/${day}` });
    setDay(null);
  };
  const { streak, consistency } = h.stats;
  const facts: [string, string, string][] = [
    [t('streak'), String(streak.current), [s(`${h.stats.streakUnit}Label`, { n: streak.current }), streak.bridged > 0 && s('bridged', { n: streak.bridged })].filter(Boolean).join(', ')],
    [t('best'), String(streak.best), t('strictBest', { n: streak.strictBest })],
    [t('consistency'), consistency ? `${percent(consistency.rate)}%` : '–', consistency ? t('consistencyOf', { done: consistency.completed, total: consistency.total }) : t('fewData')],
    [t('total'), String(h.stats.totalCompleted), t('totalHint')],
  ];
  return (
    <>
      <Link href="/habits" className="mb-3 inline-flex min-h-8 items-center gap-2 rounded-sm text-soft hover:text-text"><ArrowLeft size={16} strokeWidth={1.5} />{t('back')}</Link>
      <PageHeader title={<>{h.icon && <span aria-hidden>{h.icon} </span>}{h.title}</>} meta={<>{scheduleText(h.schedule)}{h.nextSchedule && `. ${t('nextSchedule', { date: dates.short(h.nextSchedule.effectiveFrom), schedule: scheduleText(h.nextSchedule) })}`}{h.paused && `. ${t('pausedSince', { date: dates.short(h.paused.from) })}`}</>}>
        <Button onClick={() => setDialog('edit')}>{c('edit')}</Button>
        <ActionMenu label={t('actions')} actions={[!h.ended && (h.paused ? { label: t('resume'), run: () => send.mutate({ method: 'POST', path: `/habits/${id}/resume` }) } : { label: t('pause'), run: () => send.mutate({ method: 'POST', path: `/habits/${id}/pause`, body: {} }) }), { label: c('delete'), danger: true, run: () => setDialog('delete') }]} />
      </PageHeader>
      <dl className="card mb-8 grid grid-cols-2 lg:grid-cols-4">{facts.map(([label, value, note], i) => <div key={label} className={cx('p-4', i % 2 === 1 && 'border-l', i > 1 && 'border-t lg:border-t-0', i === 2 && 'lg:border-l')}><dt className="text-sm text-soft">{label}</dt><dd className="num mt-1 text-[28px] leading-8 font-medium">{value}</dd><dd className="mt-1 text-sm text-muted">{note}</dd></div>)}</dl>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)]">
        <Section title={t('calendar')} aside={t('calendarHint')}>
          <div className="card overflow-x-auto p-4"><div className="grid w-max grid-flow-col grid-rows-7 gap-1">{days.map((d) => {
            const state = states.get(d);
            const label = `${dates.full(d)}: ${state ? t(`states.${state}` as 'states.completed') : t('states.none')}`;
            return <button key={d} disabled={!editable(d)} aria-label={label} title={label} onClick={() => setDay(d)} className={cx('size-6 rounded-sm border sm:size-7', d > me.today ? 'border-transparent' : state === 'completed' ? 'border-accent bg-accent' : state === 'missed' ? 'border-dashed border-line-strong' : state === 'skipped' ? 'border-line-strong bg-raised' : state === 'pending' ? 'border-2 border-accent' : 'border-transparent bg-raised')} />;
          })}</div>
            <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-sm text-soft">{([['completed', 'bg-accent border-accent'], ['missed', 'border-dashed border-line-strong'], ['skipped', 'border-line-strong bg-raised']] as const).map(([k, cls]) => <span key={k} className="flex items-center gap-2"><span aria-hidden className={`size-3 rounded-[3px] border ${cls}`} />{t(`states.${k}`)}</span>)}</div></div>
          {quota && h.periods.length > 0 && <ul className="mt-4">{h.periods.slice(-6).reverse().map((p) => <li key={p.start} className="flex justify-between border-t py-2 first:border-t-0"><span>{dates.range(p.start, p.end)}</span><span className="text-soft"><span className="num text-text">{p.done} / {p.target}</span>{!p.closed && `, ${t('open')}`}</span></li>)}</ul>}
        </Section>
        <div className="grid content-start gap-8">
          {(h.description || h.notes) && <Section title={c('notes')}><div className="grid gap-2 break-words whitespace-pre-wrap text-soft">{h.description && <p>{h.description}</p>}{h.notes && <p>{h.notes}</p>}</div></Section>}
          <Section title={t('history')}>{h.logs.length ? <ul>{h.logs.slice(0, 10).map((l) => <li key={l.date} className="border-t py-2 first:border-t-0"><span className="flex justify-between gap-4"><span>{dates.relative(l.date, me.today)}</span><span className="text-soft">{t(`states.${l.status}`)}</span></span><Meta>{[l.minutes && c('min', { n: l.minutes }), l.note, l.title !== h.title && t('wasTitle', { title: l.title })]}</Meta></li>)}</ul> : <p className="text-soft">{t('noHistory')}</p>}</Section>
        </div>
      </div>
      <Dialog open={dialog === 'edit'} onClose={() => setDialog(null)} title={t('editTitle')}><HabitForm habit={h} today={me.today} onDone={() => setDialog(null)} /></Dialog>
      <Confirm open={dialog === 'delete'} onClose={() => setDialog(null)} title={t('deleteTitle')} text={t('deleteText')} action={c('delete')} pending={send.isPending} onConfirm={() => send.mutate({ method: 'DELETE', path: `/habits/${id}` }, { onSuccess: () => router.push('/habits') })} />
      <Dialog open={!!day} onClose={() => setDay(null)} title={day ? dates.long(day) : ''}><div className="flex flex-wrap gap-2"><Button variant="primary" onClick={() => setLog('completed')}>{t('states.completed')}</Button>{!quota && <Button onClick={() => setLog('skipped')}>{t('states.skipped')}</Button>}<Button variant="quiet" onClick={() => setLog(null)}>{t('clearLog')}</Button></div></Dialog>
    </>
  );
}
