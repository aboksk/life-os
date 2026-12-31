'use client';
import { Bell, ChartLine, CircleCheck, Compass, Menu as MenuIcon, MessageSquare, Plus, Repeat, Route, Settings } from 'lucide-react';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { DropdownMenu } from 'radix-ui';
import { useEffect, useState, type ReactNode } from 'react';
import { useApi, useMe, useSend } from '@/lib/api';
import { useDates } from '@/lib/format';
import { saveLocale, saveTheme } from '@/lib/preferences';
import type { Inbox } from '@/lib/types';
import { Logo } from './logo';
import { QuickAdd } from './quick-add';
import { Button, cx, Dialog, IconButton, Loading } from './ui';

const NAV = [
  ['/', 'today', Compass], ['/habits', 'habits', Repeat], ['/tasks', 'tasks', CircleCheck], ['/goals', 'goals', Route],
  ['/analytics', 'analytics', ChartLine], ['/assistant', 'assistant', MessageSquare], ['/settings', 'settings', Settings],
] as const;
const icon = { size: 18, strokeWidth: 1.5, 'aria-hidden': true } as const;

export function Shell({ children }: { children: ReactNode }) {
  const t = useTranslations('nav');
  const path = usePathname();
  const router = useRouter();
  const me = useMe();
  const [adding, setAdding] = useState(false);
  const active = (href: string) => (href === '/' ? path === '/' : path.startsWith(href));
  const { data } = me;
  useEffect(() => {
    if (!data) return;
    if (!data.onboarded) router.replace('/onboarding');
    // Настройки могли измениться на другом устройстве.
    if (document.documentElement.lang !== data.settings.locale) { saveLocale(data.settings.locale); router.refresh(); }
    if (document.documentElement.dataset.theme !== data.settings.theme) saveTheme(data.settings.theme);
  }, [data, router]);
  if (!data || !data.onboarded) return <main className="p-8"><Loading error={me.error} retry={() => me.refetch()} /></main>;

  const link = ([href, key, Icon]: (typeof NAV)[number]) => (
    <Link key={href} href={href} aria-current={active(href) ? 'page' : undefined}
      className={cx('flex h-9 items-center gap-2 rounded-lg px-3 transition-colors duration-150', active(href) ? 'bg-raised text-text' : 'text-soft hover:bg-raised hover:text-text')}>
      <Icon {...icon} className={active(href) ? 'text-accent-text' : 'text-muted'} />{t(key)}
    </Link>);
  return (
    <div className="lg:pl-60">
      <a href="#content" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-60 focus:rounded-lg focus:bg-card focus:px-4 focus:py-2">{t('skip')}</a>
      <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col border-r bg-deep p-4 lg:flex">
        <Link href="/" className="mb-6 flex h-9 items-center rounded-lg px-3"><Logo /></Link>
        <Button variant="secondary" className="mb-4 min-h-9 justify-start! px-3!" onClick={() => setAdding(true)}><Plus {...icon} />{t('add')}</Button>
        <nav aria-label={t('main')} className="flex flex-1 flex-col gap-0.5">{NAV.slice(0, 6).map(link)}<span className="flex-1" />{link(NAV[6])}</nav>
      </aside>
      <div className="sticky top-0 z-30 flex h-14 items-center justify-between border-b bg-bg px-4 lg:static lg:mx-auto lg:h-16 lg:max-w-[1280px] lg:justify-end lg:border-0 lg:px-8">
        <Link href="/" className="rounded-lg lg:hidden"><Logo /></Link>
        <NotificationsButton timezone={data.settings.timezone} />
      </div>
      <main id="content" className="mx-auto max-w-[1280px] px-4 pt-6 pb-28 lg:px-8 lg:pt-0 lg:pb-16">{children}</main>
      <nav aria-label={t('main')} className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t bg-card pb-[env(safe-area-inset-bottom)] lg:hidden">
        {[NAV[0], NAV[1]].map((n) => <TabLink key={n[0]} item={n} active={active(n[0])} label={t(n[1])} />)}
        <button onClick={() => setAdding(true)} className="flex h-16 flex-col items-center justify-center gap-1 text-xs text-accent-text"><Plus {...icon} size={22} />{t('add')}</button>
        <TabLink item={NAV[3]} active={active('/goals')} label={t('goals')} />
        <DropdownMenu.Root>
          <DropdownMenu.Trigger className="flex h-16 flex-col items-center justify-center gap-1 text-xs text-soft"><MenuIcon {...icon} size={20} />{t('more')}</DropdownMenu.Trigger>
          <DropdownMenu.Portal><DropdownMenu.Content align="end" sideOffset={8} className="pop card z-50 mr-2 w-56 p-1 shadow-float">
            {[NAV[2], NAV[4], NAV[5], NAV[6]].map(([href, key, Icon]) => (
              <DropdownMenu.Item key={href} asChild><Link href={href} className="flex h-11 items-center gap-2 rounded-lg px-3 outline-none data-highlighted:bg-raised"><Icon {...icon} className="text-muted" />{t(key)}</Link></DropdownMenu.Item>))}
          </DropdownMenu.Content></DropdownMenu.Portal>
        </DropdownMenu.Root>
      </nav>
      {adding && <QuickAdd onClose={() => setAdding(false)} today={data.today} />}
    </div>
  );
}

const TabLink = ({ item: [href, , Icon], active, label }: { item: (typeof NAV)[number]; active: boolean; label: string }) => (
  <Link href={href} aria-current={active ? 'page' : undefined} className={cx('flex h-16 flex-col items-center justify-center gap-1 text-xs', active ? 'text-text' : 'text-soft')}><Icon {...icon} size={20} className={active ? 'text-accent-text' : ''} />{label}</Link>);

function NotificationsButton({ timezone }: { timezone: string }) {
  const t = useTranslations('inbox');
  const dates = useDates();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const inbox = useApi<Inbox>('/notifications');
  const send = useSend();
  const { refetch } = inbox;
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) void refetch(); }, 60_000);
    return () => clearInterval(timer);
  }, [refetch]);
  const unread = inbox.data?.unread ?? 0;
  return (
    <>
      <IconButton label={unread ? t('openUnread', { n: unread }) : t('title')} onClick={() => setOpen(true)} className="relative">
        <Bell {...icon} />{unread > 0 && <span className="num absolute top-1 right-0 min-w-4 rounded-full bg-accent px-1 text-center text-[11px] leading-4 font-medium text-on-accent">{unread > 9 ? '9+' : unread}</span>}
      </IconButton>
      <Dialog open={open} onClose={() => setOpen(false)} title={t('title')} footer={unread > 0 && <Button onClick={() => send.mutate({ method: 'POST', path: '/notifications/read' })}>{t('readAll')}</Button>}>
        {!inbox.data ? <Loading error={inbox.error} /> : !inbox.data.items.length ? <p className="text-soft">{t('empty')}</p> : (
          <ul className="-mx-3">{inbox.data.items.map((n) => (
            <li key={n.id}><button className="flex w-full gap-3 rounded-lg px-3 py-3 text-left hover:bg-raised" onClick={() => { if (!n.readAt) send.mutate({ method: 'POST', path: `/notifications/${n.id}/read` }); setOpen(false); router.push(n.url); }}>
              <span aria-hidden className={cx('mt-2 size-2 shrink-0 rounded-full', !n.readAt && 'bg-accent')} />
              <span className="min-w-0 flex-1"><span className={cx('block', !n.readAt && 'font-medium')}>{n.title}{!n.readAt && <span className="sr-only">, {t('unread')}</span>}</span><span className="block text-soft">{n.body}</span><span className="num block text-xs text-muted">{dates.stamp(n.sentAt, timezone)}</span></span>
            </button></li>))}</ul>)}
      </Dialog>
    </>
  );
}
