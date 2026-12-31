'use client';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { Channel } from '@lifeos/core';
import { useToast } from '@/components/toast';
import { Button, buttonClass, Dialog, PageHeader, Segmented, Select, TextField, Toggle } from '@/components/ui';
import { ApiError, useApi, useErrorText, useMe, useSend } from '@/lib/api';
import { useDates } from '@/lib/format';
import { LOCALE_NAMES } from '@/i18n/locales';
import { saveLocale, saveTheme } from '@/lib/preferences';
import { disablePush, enablePush, hasPushHere, pushSupported } from '@/lib/push';
import { timeZones } from '@/lib/timezones';
import type { Category, Channels, Me } from '@/lib/types';

const Block = ({ id, title, text, children }: { id?: string; title: string; text?: string; children: ReactNode }) => (
  <section id={id} className="grid scroll-mt-20 gap-4 border-t py-8 lg:grid-cols-[16rem_minmax(0,1fr)] lg:gap-12"><div><h2 className="text-lg font-medium">{title}</h2>{text && <p className="mt-1 text-sm text-muted">{text}</p>}</div><div className="grid max-w-2xl content-start gap-4">{children}</div></section>);
const hours = (n: number) => `0${n}:00`;

export default function SettingsPage() {
  const t = useTranslations('settings');
  const me = useMe().data!;
  const router = useRouter();
  const toast = useToast();
  const send = useSend<Me>();
  const s = me.settings;
  const save = (body: object, after?: () => void) => send.mutate({ method: 'PATCH', path: '/me/settings', body }, { onSuccess: () => { after?.(); toast(t('saved')); } });
  const [day, setDay] = useState({ name: me.name, workStart: s.workStart ?? '', workEnd: s.workEnd ?? '', minutesPerDay: String(s.minutesPerDay) });
  return (
    <>
      <PageHeader title={t('title')} />
      <Block title={t('profile')}>
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save({ name: day.name, workStart: day.workStart || null, workEnd: day.workEnd || null, minutesPerDay: Number(day.minutesPerDay) }); }}>
          <TextField label={t('name')} maxLength={80} autoComplete="name" value={day.name} onChange={(e) => setDay({ ...day, name: e.target.value })} hint={me.email} />
          <div className="grid gap-4 sm:grid-cols-3"><TextField label={t('workStart')} type="time" value={day.workStart} onChange={(e) => setDay({ ...day, workStart: e.target.value })} /><TextField label={t('workEnd')} type="time" value={day.workEnd} onChange={(e) => setDay({ ...day, workEnd: e.target.value })} /><TextField label={t('minutesPerDay')} type="number" required min={5} max={960} value={day.minutesPerDay} onChange={(e) => setDay({ ...day, minutesPerDay: e.target.value })} /></div>
          <Button type="submit" className="justify-self-start" disabled={send.isPending}>{t('save')}</Button>
        </form>
      </Block>
      <Block title={t('appearance')}>
        <Select label={t('language')} value={s.locale} options={Object.entries(LOCALE_NAMES)} onChange={(e) => { const locale = e.target.value; save({ locale }, () => { saveLocale(locale); router.refresh(); }); }} />
        <div><p className="mb-1 text-sm text-soft">{t('theme')}</p><Segmented label={t('theme')} value={s.theme} onChange={(theme) => { saveTheme(theme); save({ theme }); }} options={[['system', t('themes.system')], ['light', t('themes.light')], ['dark', t('themes.dark')]]} /></div>
      </Block>
      <Block title={t('time')} text={t('timeHint')}>
        <Select label={t('timezone')} value={s.timezone} options={timeZones(s.timezone)} onChange={(e) => save({ timezone: e.target.value })} />
        <div className="grid gap-4 sm:grid-cols-2"><Select label={t('weekStart')} value={String(s.weekStart)} options={[['1', t('monday')], ['7', t('sunday')]]} onChange={(e) => save({ weekStart: Number(e.target.value) })} />
          <Select label={t('rollover')} hint={t('rolloverHint')} value={String(s.rolloverHour)} options={[0, 1, 2, 3, 4, 5, 6].map((h) => [String(h), hours(h)] as const)} onChange={(e) => save({ rolloverHour: Number(e.target.value) })} /></div>
      </Block>
      <Block id="notifications" title={t('notifications')} text={t('notificationsHint')}><Notifications me={me} /></Block>
      <Block title={t('categories')}><Categories /></Block>
      <Block id="ai" title={t('ai')} text={t('aiHint')}><Toggle label={t('aiToggle')} hint={t('aiToggleHint')} checked={s.aiEnabled} onChange={(aiEnabled) => save({ aiEnabled })} /></Block>
      <Block title={t('account')}><Account /></Block>
    </>
  );
}

function Notifications({ me }: { me: Me }) {
  const t = useTranslations('settings');
  const errors = useTranslations('errors');
  const errorText = useErrorText();
  const dates = useDates();
  const toast = useToast();
  const client = useQueryClient();
  const send = useSend();
  const link = useSend<{ url: string }>();
  const n = me.notifications;
  const channels = useApi<Channels>('/notifications/channels');
  const log = useApi<{ id: string; kind: string; channel: string; status: string; reason: string | null; title: string; scheduledAt: string }[]>('/notifications/log').data ?? [];
  const [here, setHere] = useState(false);
  const [linkUrl, setLinkUrl] = useState<string | null>(null);
  const [showLog, setShowLog] = useState(false);
  const { refetch } = channels;
  useEffect(() => { void hasPushHere().then(setHere).catch(() => {}); }, []);
  // Пока открыта ссылка на мессенджер, ждём подтверждения привязки.
  useEffect(() => { if (!linkUrl) return; const timer = setInterval(() => void refetch(), 3000); return () => clearInterval(timer); }, [linkUrl, refetch]);
  const save = (body: object) => send.mutate({ method: 'PATCH', path: '/me/notifications', body });
  const time = (key: 'morningTime' | 'eveningTime' | 'quietStart' | 'quietEnd') => <TextField label={t(key)} type="time" defaultValue={n[key] ?? ''} key={`${key}${n[key]}`} onBlur={(e) => { if ((e.target.value || null) !== n[key]) save({ [key]: e.target.value || null }); }} />;
  const togglePush = async () => {
    try {
      if (here) { await disablePush(); setHere(false); } else {
        if (!pushSupported()) return toast(t('pushUnsupported'), 'bad');
        if (!(await enablePush(channels.data!.vapidPublicKey!))) return toast(t('pushDenied'), 'bad');
        setHere(true);
      }
      await client.invalidateQueries();
    } catch (e) { toast(e instanceof ApiError ? errorText(e) : t('pushFailed'), 'bad'); }
  };
  const linked = channels.data?.channels.filter((c) => c.configured && c.linked) ?? [];
  const waiting = linkUrl?.startsWith('https://t.me') ? 'telegram' : 'whatsapp';
  const connected = linkUrl && linked.some((c) => c.channel === waiting);
  return (
    <>
      <Toggle label={t('enabled')} checked={n.enabled} onChange={(enabled) => save({ enabled })} />
      <ul className="card">{channels.data?.channels.filter((c) => c.channel !== 'in_app').map((c) => {
        const isPush = c.channel === 'web_push';
        const on = isPush ? here : c.linked;
        return (
          <li key={c.channel} className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 first:border-t-0"><span className="min-w-0"><span className="block">{t(`channels.${c.channel}`)}</span><span className="block text-sm text-muted">{!c.configured ? t('notConfigured') : on ? t(isPush ? 'pushHere' : 'linked') : isPush && c.linked ? t('pushElsewhere') : t('notLinked')}</span></span>
            {c.configured && (isPush ? <Button onClick={() => void togglePush()}>{t(here ? 'turnOff' : 'turnOn')}</Button> : on ? <Button onClick={() => send.mutate({ method: 'DELETE', path: `/notifications/channels/${c.channel}` })}>{t('unlink')}</Button>
              : <Button disabled={link.isPending} onClick={() => link.mutate({ method: 'POST', path: `/notifications/channels/${c.channel}/link` }, { onSuccess: (r) => setLinkUrl(r.url) })}>{t('link')}</Button>)}</li>);
      })}</ul>
      <Select label={t('channel')} hint={t('channelHint')} value={n.channel} onChange={(e) => save({ channel: e.target.value as Channel })} options={[...new Set<Channel>(['in_app', ...linked.map((c) => c.channel), n.channel])].map((c) => [c, t(`channels.${c}`)] as const)} />
      <div className="grid grid-cols-2 gap-4">{time('morningTime')}{time('eveningTime')}{time('quietStart')}{time('quietEnd')}</div><p className="-mt-2 text-sm text-muted">{t('timesHint')}</p>
      <Select label={t('dailyLimit')} hint={t('dailyLimitHint')} value={String(n.dailyLimit)} options={Array.from({ length: 20 }, (_, i) => [String(i + 1), String(i + 1)] as const)} onChange={(e) => save({ dailyLimit: Number(e.target.value) })} />
      <Toggle label={t('weeklyReport')} checked={n.weeklyReport} onChange={(weeklyReport) => save({ weeklyReport })} />
      <Toggle label={t('motivational')} hint={t('motivationalHint')} checked={n.motivational} onChange={(motivational) => save({ motivational })} />
      <Toggle label={t('followUps')} hint={t('followUpsHint')} checked={n.followUps} onChange={(followUps) => save({ followUps })} />
      {n.followUps && <Select label={t('followUpDelay')} value={String(n.followUpMinutes)} options={[...new Set([30, 60, 90, 120, 180, 240, n.followUpMinutes])].sort((a, b) => a - b).map((m) => [String(m), t('minutes', { n: m })] as const)} onChange={(e) => save({ followUpMinutes: Number(e.target.value) })} />}
      <Button className="justify-self-start" onClick={() => setShowLog(true)}>{t('log')}</Button>
      <Dialog open={showLog} onClose={() => setShowLog(false)} title={t('log')}>{log.length ? <ul>{log.map((x) => <li key={x.id} className="border-t py-2 first:border-t-0"><span className="flex justify-between gap-4"><span className="min-w-0 break-words">{x.title || t(`kinds.${x.kind}` as 'kinds.habit')}</span><span className="num shrink-0 text-sm text-muted">{dates.stamp(x.scheduledAt, me.settings.timezone)}</span></span><span className="block text-sm text-muted">{t(`channels.${x.channel}` as 'channels.in_app')}, {t(`statuses.${x.status}` as 'statuses.sent')}{x.reason && `: ${t.has(`reasons.${x.reason}` as 'reasons.expired') ? t(`reasons.${x.reason}` as 'reasons.expired') : x.reason}`}</span></li>)}</ul> : <p className="text-soft">{t('logEmpty')}</p>}</Dialog>
      <Dialog open={!!linkUrl} onClose={() => setLinkUrl(null)} title={t(`channels.${waiting}`)}>{connected ? <p>{t('linkDone')}</p> : <div className="grid justify-items-start gap-4"><p className="text-soft">{t(waiting === 'telegram' ? 'linkTelegram' : 'linkWhatsapp')}</p><a className={buttonClass('primary')} href={linkUrl ?? undefined} target="_blank" rel="noreferrer">{t('open')}</a><p role="status" className="text-sm text-muted">{errors('waiting')}</p></div>}</Dialog>
    </>
  );
}

function Categories() {
  const t = useTranslations('settings');
  const c = useTranslations('common');
  const list = useApi<Category[]>('/categories').data ?? [];
  const send = useSend();
  const [name, setName] = useState('');
  return (
    <>
      <ul className="card">{list.map((x) => <li key={x.id} className="flex items-center gap-2 border-t p-2 first:border-t-0"><input aria-label={t('categoryName', { name: x.name })} className="field border-transparent!" defaultValue={x.name} maxLength={40} key={x.name} onBlur={(e) => { const next = e.target.value.trim(); if (next && next !== x.name) send.mutate({ method: 'PATCH', path: `/categories/${x.id}`, body: { name: next } }); else e.target.value = x.name; }} /><Button variant="quiet" onClick={() => send.mutate({ method: 'DELETE', path: `/categories/${x.id}` })}>{c('delete')}</Button></li>)}{!list.length && <li className="p-4 text-soft">{t('noCategories')}</li>}</ul>
      <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); send.mutate({ method: 'POST', path: '/categories', body: { name } }, { onSuccess: () => setName('') }); }}><TextField wrap="flex-1" label={t('newCategory')} required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /><Button type="submit">{t('add')}</Button></form>
    </>);
}

function Account() {
  const t = useTranslations('settings');
  const c = useTranslations('common');
  const errorText = useErrorText();
  const toast = useToast();
  const send = useSend({ quiet: true });
  const out = useSend();
  const [deleting, setDeleting] = useState(false);
  const logout = async () => {
    // Иначе общий браузер продолжит показывать напоминания прежнего человека.
    await disablePush().catch(() => undefined);
    out.mutate({ method: 'POST', path: '/auth/logout' }, { onSuccess: leave });
  };
  const leave = () => { location.href = '/login'; };
  const change = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const d = new FormData(form);
    send.mutate({ method: 'POST', path: '/auth/password', body: { current: d.get('current'), next: d.get('next') } }, { onSuccess: () => { form.reset(); toast(t('passwordChanged')); } });
  };
  return (
    <>
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={change}><TextField label={t('currentPassword')} name="current" type="password" autoComplete="current-password" required /><TextField label={t('newPassword')} name="next" type="password" autoComplete="new-password" required minLength={10} hint={t('passwordHint')} />
        {send.error && !deleting && <p role="alert" className="text-bad sm:col-span-2">{errorText(send.error)}</p>}<Button type="submit" className="justify-self-start" disabled={send.isPending}>{t('changePassword')}</Button></form>
      <div className="flex flex-wrap gap-2 border-t pt-4"><a href="/api/v1/me/export" className={buttonClass()}>{t('export')}</a><Button onClick={logout}>{t('logout')}</Button><Button variant="danger" onClick={() => { send.reset(); setDeleting(true); }}>{t('deleteAccount')}</Button></div>
      <Dialog open={deleting} onClose={() => { setDeleting(false); send.reset(); }} title={t('deleteAccount')}><form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); send.mutate({ method: 'DELETE', path: '/me', body: { password: new FormData(e.currentTarget).get('password') } }, { onSuccess: leave }); }}><p className="text-soft">{t('deleteText')}</p><TextField label={t('currentPassword')} name="password" type="password" autoComplete="current-password" required />{send.error && <p role="alert" className="text-bad">{errorText(send.error)}</p>}<div className="flex justify-end gap-2"><Button onClick={() => setDeleting(false)}>{c('cancel')}</Button><Button type="submit" variant="danger" disabled={send.isPending}>{t('deleteForever')}</Button></div></form></Dialog>
    </>);
}
