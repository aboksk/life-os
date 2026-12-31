'use client';
import { Check, Ellipsis, Minus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { DropdownMenu } from 'radix-ui';
import { useState, type ReactNode } from 'react';
import { addDays } from '@lifeos/core';
import { useSend } from '@/lib/api';
import { useDates } from '@/lib/format';
import type { Activity, Target, Task } from '@/lib/types';
import { TaskForm } from './task-form';
import { useToast } from './toast';
import { Button, cx, Dialog, IconButton, TextArea, TextField } from './ui';

export type Action = { label: string; run: () => void; danger?: boolean } | false;
export function ActionMenu({ label, actions }: { label: string; actions: Action[] }) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild><IconButton label={label}><Ellipsis size={18} strokeWidth={1.5} /></IconButton></DropdownMenu.Trigger>
      <DropdownMenu.Portal><DropdownMenu.Content align="end" sideOffset={4} className="pop card z-50 min-w-48 p-1 shadow-float">
        {actions.map((a) => a && <DropdownMenu.Item key={a.label} onSelect={a.run} className={cx('flex min-h-9 cursor-pointer items-center rounded-lg px-3 outline-none data-highlighted:bg-raised', a.danger && 'text-bad')}>{a.label}</DropdownMenu.Item>)}
      </DropdownMenu.Content></DropdownMenu.Portal>
    </DropdownMenu.Root>);
}

/** Точка на маршруте. Нажатие отмечает дело сделанным или снимает отметку. */
export function Node({ state, label, onClick, disabled }: { state: 'completed' | 'skipped' | 'pending' | 'missed'; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" aria-pressed={state === 'completed'} aria-label={label} title={label} onClick={onClick} disabled={disabled} className="group relative z-1 flex size-10 shrink-0 items-center justify-center rounded-full bg-card">
      <span className={cx('flex size-6 items-center justify-center rounded-full border-2 transition-colors duration-150', state === 'completed' ? 'border-accent bg-accent text-on-accent' : state === 'skipped' ? 'border-line-strong text-muted' : 'border-line-strong text-transparent group-hover:border-accent group-hover:text-accent-text')}>
        {state === 'skipped' ? <Minus size={14} strokeWidth={2.5} /> : <Check size={14} strokeWidth={3} />}
      </span>
    </button>);
}
export const Rail = ({ solid }: { solid: boolean }) => <span aria-hidden className={cx('absolute top-8 bottom-[-8px] left-[27px] border-l-2', solid ? 'border-accent' : 'border-dashed border-line-strong')} />;
export const Meta = ({ children }: { children: ReactNode[] }) => {
  const items = children.filter(Boolean);
  return items.length ? <span className="block text-sm text-muted">{items.map((x, i) => <span key={i}>{i > 0 && ' · '}{x}</span>)}</span> : null;
};

type Loggable = Pick<Activity, 'habitId' | 'title' | 'note' | 'minutes'>;
export function useLog() {
  const send = useSend();
  const toast = useToast();
  const t = useTranslations('today');
  const path = (id: string, date: string) => `/habits/${id}/logs/${date}`;
  const log = (h: Loggable, date: string, status: string, extra: object = {}) =>
    send.mutate({ method: 'PUT', path: path(h.habitId, date), body: { status, note: h.note, minutes: h.minutes, ...extra } }, {
      onSuccess: () => { if (status !== 'completed') toast(t(status === 'skipped' ? 'skippedToast' : 'postponedToast'), 'good', { label: t('undo'), run: () => clear(h.habitId, date) }); },
    });
  const clear = (id: string, date: string) => send.mutate({ method: 'DELETE', path: path(id, date) });
  return { log, clear, pending: send.isPending };
}

function LogDialog({ item, date, onClose }: { item: Loggable & { targetMinutes: number | null }; date: string; onClose: () => void }) {
  const t = useTranslations('today');
  const c = useTranslations('common');
  const { log } = useLog();
  const [minutes, setMinutes] = useState(String(item.minutes ?? item.targetMinutes ?? ''));
  const [note, setNote] = useState(item.note);
  return (
    <Dialog open onClose={onClose} title={item.title}>
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); log(item, date, 'completed', { minutes: minutes ? Number(minutes) : null, note }); onClose(); }}>
        <TextField label={t('actualMinutes')} type="number" min={1} max={1440} value={minutes} onChange={(e) => setMinutes(e.target.value)} />
        <TextArea label={c('note')} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        <Button type="submit" variant="primary">{t('saveDone')}</Button>
      </form>
    </Dialog>);
}

export function ActivityRow({ item: a, today, last }: { item: Activity; today: string; last: boolean }) {
  const t = useTranslations('today');
  const c = useTranslations('common');
  const dates = useDates();
  const router = useRouter();
  const { log, clear, pending } = useLog();
  const [dialog, setDialog] = useState<'log' | 'postpone' | null>(null);
  const [to, setTo] = useState(addDays(today, 1));
  const moved = !!a.postponedTo && a.postponedTo > today && a.state === 'pending';
  return (
    <li className="relative flex items-center gap-2 py-2 pr-2 pl-2">
      {!last && <Rail solid={a.state === 'completed'} />}
      <Node state={a.state} disabled={pending} label={a.state === 'completed' ? t('unmark', { title: a.title }) : t('mark', { title: a.title })} onClick={() => (a.state === 'pending' ? log(a, a.date, 'completed') : clear(a.habitId, a.date))} />
      <span className="min-w-0 flex-1">
        <span className={cx('block break-words', a.state !== 'pending' && 'text-soft')}>{a.icon && <span aria-hidden>{a.icon} </span>}{a.title}</span>
        <Meta>{[a.preferredTime && <span className="num">{a.preferredTime}</span>, (a.minutes ?? a.targetMinutes) && c('min', { n: (a.minutes ?? a.targetMinutes)! }), a.priority === 'high' && t('important'), a.category?.name, !a.isMandatory && t('optional'),
          a.state === 'skipped' && t('skipped'), moved && t('movedTo', { date: dates.relative(a.postponedTo!, today) }), a.carried && !moved && t('from', { date: dates.relative(a.date, today) }), a.note && c('hasNote')]}</Meta>
      </span>
      <ActionMenu label={t('actions', { title: a.title })} actions={[
        { label: a.state === 'completed' ? t('editLog') : t('doneWithNote'), run: () => setDialog('log') },
        a.state === 'pending' && a.canPostpone && { label: t('postpone'), run: () => setDialog('postpone') },
        a.state === 'pending' && { label: t('skip'), run: () => log(a, a.date, 'skipped') },
        a.state !== 'pending' && { label: t('clear'), run: () => clear(a.habitId, a.date) },
        { label: t('openHabit'), run: () => router.push(`/habits/${a.habitId}`) }]} />
      {dialog === 'log' && <LogDialog item={a} date={a.date} onClose={() => setDialog(null)} />}
      <Dialog open={dialog === 'postpone'} onClose={() => setDialog(null)} title={t('postponeTitle')}>
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); log(a, a.date, 'postponed', { postponedTo: to }); setDialog(null); }}>
          <TextField label={t('newDate')} type="date" required min={addDays(today, 1)} max={a.postponeUntil ?? undefined} value={to} onChange={(e) => setTo(e.target.value)} hint={a.postponeUntil ? t('postponeHint', { date: dates.short(a.postponeUntil) }) : undefined} />
          <Button type="submit" variant="primary">{t('postpone')}</Button>
        </form>
      </Dialog>
    </li>);
}

export function TargetRow({ item: a, today }: { item: Target; today: string }) {
  const t = useTranslations('today');
  const c = useTranslations('common');
  const router = useRouter();
  const { log, clear, pending } = useLog();
  const [editing, setEditing] = useState(false);
  const { done, target, daysLeft } = a.period;
  const points = Math.max(target, Math.min(done, 10));
  return (
    <li className="flex items-center gap-2 border-t p-2 first:border-t-0">
      <Node state={a.doneToday ? 'completed' : 'pending'} disabled={pending} label={a.doneToday ? t('unmark', { title: a.title }) : t('markToday', { title: a.title })} onClick={() => (a.doneToday ? clear(a.habitId, today) : log(a, today, 'completed'))} />
      <span className="min-w-0 flex-1"><span className="block break-words">{a.icon && <span aria-hidden>{a.icon} </span>}{a.title}</span>
        <Meta>{[target ? t('ofTarget', { done, target }) : t('targetLater'), done < target && t('daysLeft', { n: daysLeft }), a.targetMinutes && c('min', { n: a.targetMinutes }), !a.isMandatory && t('optional')]}</Meta></span>
      {points <= 10 && <span aria-hidden className="hidden items-center sm:flex">{Array.from({ length: points }, (_, i) => (
        <span key={i} className="flex items-center">{i > 0 && <span className={cx('w-4 border-t-2', i < done ? 'border-accent' : 'border-dashed border-line-strong')} />}<span className={cx('size-3 rounded-full border-2', i < done ? 'border-accent bg-accent' : 'border-line-strong')} /></span>))}</span>}
      <ActionMenu label={t('actions', { title: a.title })} actions={[{ label: a.doneToday ? t('editLog') : t('doneWithNote'), run: () => setEditing(true) }, { label: t('openHabit'), run: () => router.push(`/habits/${a.habitId}`) }]} />
      {editing && <LogDialog item={a} date={today} onClose={() => setEditing(false)} />}
    </li>);
}

export function TaskRow({ task, today }: { task: Task; today: string }) {
  const t = useTranslations('tasks');
  const c = useTranslations('common');
  const dates = useDates();
  const send = useSend();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const patch = (body: object) => send.mutate({ method: 'PATCH', path: `/tasks/${task.id}`, body });
  const done = task.status === 'completed';
  return (
    <li className="flex items-center gap-2 border-t p-2 first:border-t-0">
      <Node state={done ? 'completed' : task.status === 'cancelled' ? 'skipped' : 'pending'} disabled={send.isPending} label={done ? t('reopen', { title: task.title }) : t('complete', { title: task.title })} onClick={() => patch({ status: task.status === 'open' ? 'completed' : 'open' })} />
      <button className="min-h-10 min-w-0 flex-1 rounded-sm text-left" onClick={() => setEditing(true)}>
        <span className={cx('block break-words', task.status !== 'open' && 'text-soft')}>{task.title}</span>
        <Meta>{[task.dueDate && <span className={cx(task.overdue && 'text-bad')}>{task.overdue ? t('overdueSince', { date: dates.relative(task.dueDate, today) }) : dates.relative(task.dueDate, today)}{task.dueTime && `, ${task.dueTime}`}</span>, task.priority === 'high' && t('important'), task.estimateMinutes && c('min', { n: task.estimateMinutes }), task.category?.name]}</Meta>
      </button>
      <ActionMenu label={t('actions', { title: task.title })} actions={[
        { label: c('edit'), run: () => setEditing(true) }, task.status === 'open' && task.dueDate !== today && { label: t('toToday'), run: () => patch({ dueDate: today }) },
        task.status === 'open' && { label: t('toTomorrow'), run: () => patch({ dueDate: addDays(today, 1) }) }, task.status === 'open' && { label: t('cancelTask'), run: () => patch({ status: 'cancelled' }) },
        { label: c('delete'), danger: true, run: () => send.mutate({ method: 'DELETE', path: `/tasks/${task.id}` }, { onSuccess: () => toast(t('deleted')) }) }]} />
      <Dialog open={editing} onClose={() => setEditing(false)} title={t('editTitle')}><TaskForm task={task} today={today} onDone={() => setEditing(false)} /></Dialog>
    </li>);
}
