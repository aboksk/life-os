'use client';
import { useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useApi, useErrorText, useSend } from '@/lib/api';
import { LOCALE_NAMES } from '@/i18n/locales';
import { saveLocale } from '@/lib/preferences';
import { browserTimeZone } from '@/lib/timezones';
import type { Me } from '@/lib/types';
import { Logo } from './logo';
import { Button, Segmented, TextField } from './ui';

export function AuthForm({ mode }: { mode: 'login' | 'register' }) {
  const t = useTranslations('auth');
  const locale = useLocale();
  const router = useRouter();
  const client = useQueryClient();
  const errorText = useErrorText();
  const send = useSend<Me>({ quiet: true });
  const options = useApi<{ inviteRequired: boolean }>('/auth/options', mode === 'register');
  const [f, setF] = useState({ name: '', email: '', password: '', invite: '' });
  const submit = () => send.mutate({ method: 'POST', path: `/auth/${mode}`, body: mode === 'login' ? { email: f.email, password: f.password } : { ...f, locale, timezone: browserTimeZone() } }, {
    onSuccess: (me) => { client.clear(); saveLocale(me.settings.locale); router.replace(me.onboarded ? '/' : '/onboarding'); router.refresh(); },
  });
  return (
    <main className="mx-auto grid min-h-dvh max-w-5xl content-center gap-12 px-4 py-10 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:items-center md:gap-16">
      <div>
        <Logo />
        <h1 className="mt-10 max-w-md text-[32px] leading-10 font-medium text-balance">{t('headline')}</h1>
        <p className="mt-3 max-w-md text-soft">{t('subhead')}</p>
        <svg viewBox="0 0 420 150" className="mt-10 hidden w-full max-w-md md:block" role="img" aria-label={t('picture')}>
          <path d="M8 138 118 100 228 62 338 34 412 10" fill="none" stroke="var(--muted)" strokeWidth="2" strokeDasharray="6 6" />
          <path d="M8 138 70 122 118 118 172 84" fill="none" stroke="var(--accent)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
          {[[118, 100], [228, 62], [338, 34], [412, 10]].map(([x, y]) => <circle key={x} cx={x! - (x === 412 ? 2 : 0)} cy={y} r="5" fill="var(--bg)" stroke="var(--muted)" strokeWidth="2" />)}
          <circle cx="172" cy="84" r="7" fill="var(--accent)" stroke="var(--bg)" strokeWidth="3" />
        </svg>
      </div>
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <h2 className="text-lg font-medium">{t(mode)}</h2>
        {mode === 'register' && <TextField label={t('name')} autoComplete="given-name" maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />}
        <TextField label={t('email')} type="email" autoComplete="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <TextField label={t('password')} type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required minLength={mode === 'login' ? undefined : 10} hint={mode === 'register' ? t('passwordHint') : undefined} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
        {mode === 'register' && options.data?.inviteRequired && <TextField label={t('invite')} hint={t('inviteHint')} required maxLength={100} autoComplete="off" value={f.invite} onChange={(e) => setF({ ...f, invite: e.target.value })} />}
        {send.error && <p role="alert" className="text-bad">{errorText(send.error)}</p>}
        <Button type="submit" variant="primary" disabled={send.isPending || send.isSuccess}>{t(mode)}</Button>
        <p className="text-soft">{t(mode === 'login' ? 'noAccount' : 'haveAccount')} <Link href={mode === 'login' ? '/register' : '/login'} className="rounded-sm text-accent-text">{t(mode === 'login' ? 'register' : 'login')}</Link></p>
        <div className="mt-4 justify-self-start"><Segmented label={t('language')} value={locale} onChange={(l) => { saveLocale(l); router.refresh(); }} options={Object.entries(LOCALE_NAMES) as ['en' | 'ru', string][]} /></div>
      </form>
    </main>
  );
}
