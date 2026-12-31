'use client';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Logo } from '@/components/logo';
import { Button, Field, Loading, Select, TextField, Toggle } from '@/components/ui';
import { useErrorText, useMe, useSend } from '@/lib/api';
import { browserTimeZone, timeZones } from '@/lib/timezones';
import type { Me } from '@/lib/types';

const STEPS = ['goals', 'habits', 'time', 'reminders'] as const;
type HabitDraft = { title: string; minutes: string; sessions: string };

export default function OnboardingPage() {
  const me = useMe();
  if (!me.data) return <main className="p-8"><Loading error={me.error} retry={() => me.refetch()} /></main>;
  return <Onboarding me={me.data} />;
}

function Onboarding({ me }: { me: Me }) {
  const t = useTranslations('onboarding');
  const c = useTranslations('common');
  const router = useRouter();
  const errorText = useErrorText();
  const send = useSend<Me>({ quiet: true });
  const [step, setStep] = useState(0);
  const [goals, setGoals] = useState(['', '', '']);
  const [habits, setHabits] = useState<HabitDraft[]>(Array.from({ length: 3 }, () => ({ title: '', minutes: '30', sessions: '7' })));
  const [time, setTime] = useState({ timezone: me.settings.timezone === 'UTC' ? browserTimeZone() : me.settings.timezone, workStart: me.settings.workStart ?? '', workEnd: me.settings.workEnd ?? '', minutesPerDay: String(me.settings.minutesPerDay) });
  const [rem, setRem] = useState({ enabled: true, morningTime: me.notifications.morningTime ?? '', eveningTime: me.notifications.eveningTime ?? '', quietStart: me.notifications.quietStart ?? '', quietEnd: me.notifications.quietEnd ?? '' });
  useEffect(() => { if (me.onboarded) router.replace('/'); }, [me.onboarded, router]);

  const finish = (all: boolean) => send.mutate({
    method: 'POST', path: '/me/onboarding', body: !all ? {} : {
      goals: goals.map((g) => g.trim()).filter(Boolean), habits: habits.filter((h) => h.title.trim()).map((h) => ({ title: h.title, minutes: Number(h.minutes) || null, sessionsPerWeek: Number(h.sessions) })),
      settings: { timezone: time.timezone, workStart: time.workStart || null, workEnd: time.workEnd || null, minutesPerDay: Number(time.minutesPerDay) },
      notifications: { enabled: rem.enabled, morningTime: rem.morningTime || null, eveningTime: rem.eveningTime || null, quietStart: rem.quietStart || null, quietEnd: rem.quietEnd || null },
    },
  });
  const key = STEPS[step]!;
  const last = step === STEPS.length - 1;
  const load = habits.filter((h) => h.title.trim()).reduce((n, h) => n + (Number(h.minutes) || 0) * Number(h.sessions), 0);
  const tooMuch = load > Number(time.minutesPerDay) * 7;
  return (
    <main className="mx-auto max-w-xl px-4 py-8 sm:py-16">
      <div className="flex items-center justify-between"><Logo /><Button variant="quiet" disabled={send.isPending} onClick={() => finish(false)}>{t('skipAll')}</Button></div>
      <div className="my-8 flex items-center" role="img" aria-label={t('stepOf', { n: step + 1, total: STEPS.length })}>{STEPS.map((s, i) => <span key={s} className={i ? 'flex flex-1 items-center' : 'flex items-center'}>{i > 0 && <span className={`flex-1 border-t-2 ${i <= step ? 'border-accent' : 'border-dashed border-line-strong'}`} />}<span className={`size-3 rounded-full border-2 ${i <= step ? 'border-accent bg-accent' : 'border-line-strong'}`} /></span>)}</div>
      <form onSubmit={(e) => { e.preventDefault(); if (last) finish(true); else setStep(step + 1); }}>
        <h1 className="text-[28px] leading-8 font-medium text-balance">{t(`${key}.title`)}</h1><p className="mt-2 mb-6 text-soft">{t(`${key}.text`)}</p>
        <div key={key} className="enter grid gap-4">
          {key === 'goals' && goals.map((g, i) => <TextField key={i} label={t('goals.label', { n: i + 1 })} maxLength={120} value={g} placeholder={i === 0 ? t('goals.example') : undefined} onChange={(e) => setGoals(goals.map((x, j) => (j === i ? e.target.value : x)))} />)}
          {key === 'habits' && <>{habits.map((h, i) => { const set = (p: Partial<HabitDraft>) => setHabits(habits.map((x, j) => (j === i ? { ...x, ...p } : x))); return (
            <div key={i} className="grid grid-cols-2 gap-3 border-t pt-4 first:border-t-0 first:pt-0 sm:grid-cols-[minmax(0,1fr)_6rem_11rem]"><TextField wrap="col-span-2 sm:col-span-1" label={t('habits.label', { n: i + 1 })} maxLength={120} value={h.title} placeholder={i === 0 ? t('habits.example') : undefined} onChange={(e) => set({ title: e.target.value })} /><TextField label={t('habits.minutes')} type="number" min={1} max={1440} value={h.minutes} onChange={(e) => set({ minutes: e.target.value })} /><Select label={t('habits.often')} value={h.sessions} onChange={(e) => set({ sessions: e.target.value })} options={[7, 6, 5, 4, 3, 2, 1].map((n) => [String(n), n === 7 ? t('habits.daily') : t('habits.weekly', { n })] as const)} /></div>); })}</>}
          {key === 'time' && <><Select label={t('time.zone')} value={time.timezone} options={timeZones(time.timezone)} onChange={(e) => setTime({ ...time, timezone: e.target.value })} />
            <div className="grid grid-cols-2 gap-4"><TextField label={t('time.workStart')} type="time" value={time.workStart} onChange={(e) => setTime({ ...time, workStart: e.target.value })} /><TextField label={t('time.workEnd')} type="time" value={time.workEnd} onChange={(e) => setTime({ ...time, workEnd: e.target.value })} /></div>
            <TextField label={t('time.minutes')} type="number" required min={5} max={960} value={time.minutesPerDay} onChange={(e) => setTime({ ...time, minutesPerDay: e.target.value })} hint={load > 0 ? t(tooMuch ? 'time.over' : 'time.load', { n: load, max: Number(time.minutesPerDay) * 7 }) : undefined} /></>}
          {key === 'reminders' && <><Toggle label={t('reminders.enabled')} checked={rem.enabled} onChange={(enabled) => setRem({ ...rem, enabled })} />
            {rem.enabled && <div className="grid grid-cols-2 gap-4">{(['morningTime', 'eveningTime', 'quietStart', 'quietEnd'] as const).map((k) => <Field key={k} label={t(`reminders.${k}`)}>{(id) => <input id={id} type="time" className="field" value={rem[k]} onChange={(e) => setRem({ ...rem, [k]: e.target.value })} />}</Field>)}</div>}<p className="text-sm text-muted">{t('reminders.later')}</p></>}
        </div>
        {send.error && <p role="alert" className="mt-4 text-bad">{errorText(send.error)}</p>}
        <div className="mt-8 flex justify-between gap-3">{step > 0 ? <Button onClick={() => setStep(step - 1)}>{c('back')}</Button> : <span />}<Button type="submit" variant="primary" disabled={send.isPending}>{last ? t('finish') : c('next')}</Button></div>
      </form>
    </main>
  );
}
