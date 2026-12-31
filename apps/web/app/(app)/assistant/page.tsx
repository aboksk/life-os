'use client';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { Proposal } from '@lifeos/core';
import { ActionMenu } from '@/components/rows';
import { useToast } from '@/components/toast';
import { Button, buttonClass, cx, Empty, Loading, PageHeader, Section } from '@/components/ui';
import { useApi, useErrorText, useSend } from '@/lib/api';
import { useDates } from '@/lib/format';
import type { AiStatus, ChatMessage } from '@/lib/types';

type Conversation = { id: string; createdAt: string; messages: { content: string }[] };
type Summary = { summary: { from: string; content: string } | null };

export default function AssistantPage() {
  const t = useTranslations('assistant');
  const c = useTranslations('common');
  const errorText = useErrorText();
  const dates = useDates();
  const status = useApi<AiStatus>('/ai/status');
  const [id, setId] = useState<string | null>(null);
  const list = useApi<Conversation[]>('/ai/conversations');
  const current = useApi<{ messages: ChatMessage[] }>(`/ai/conversations/${id}`, !!id);
  const weekly = useApi<Summary>('/ai/weekly-summary');
  const chat = useSend<{ conversationId: string }>({ quiet: true });
  const summarize = useSend();
  const remove = useSend();
  const [text, setText] = useState('');
  const [sent, setSent] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const messages = id ? (current.data?.messages ?? []) : [];
  useEffect(() => { if (messages.length || sent) end.current?.scrollIntoView({ block: 'nearest' }); }, [messages.length, sent]);
  if (!status.data) return <Loading error={status.error} retry={() => status.refetch()} />;
  const on = status.data.configured && status.data.enabled;
  if (!on && !list.data?.length) return <><PageHeader title={t('title')} /><Empty title={t(status.data.configured ? 'offTitle' : 'noAiTitle')} text={t(status.data.configured ? 'offText' : 'noAiText')}>{status.data.configured && <Link href="/settings#ai" className={buttonClass()}>{t('toSettings')}</Link>}</Empty></>;

  const ask = (message: string) => {
    setSent(message);
    setText('');
    chat.mutate({ method: 'POST', path: '/ai/chat', body: { conversationId: id, message } }, { onSuccess: (r) => { setId(r.conversationId); setSent(''); }, onError: () => { setText(message); setSent(''); } });
  };
  return (
    <>
      <PageHeader title={t('title')} meta={t('subtitle')}>{id && <Button onClick={() => { setId(null); chat.reset(); }}>{t('newChat')}</Button>}</PageHeader>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,4fr)]">
        <section aria-label={t('chat')} className="card flex min-h-[55vh] flex-col">
          <div className="flex-1 p-4 lg:p-6" aria-live="polite">
            {!messages.length && !sent && <div className="grid gap-2"><p className="mb-2 max-w-prose text-soft">{t('intro')}</p>{on && (['next', 'unload', 'split', 'restart'] as const).map((k) => <button key={k} onClick={() => ask(t(`prompts.${k}`))} disabled={chat.isPending} className="min-h-11 rounded-lg border px-4 py-2 text-left transition-colors duration-150 hover:bg-raised">{t(`prompts.${k}`)}</button>)}</div>}
            <ol className="grid gap-5">{messages.map((m) => (
              <li key={m.id}><p className="text-sm text-muted">{m.role === 'user' ? t('you') : t('assistant')}</p><p className={cx('max-w-prose break-words whitespace-pre-wrap', m.role === 'user' && 'text-soft')}>{m.content}</p>
                {!!m.proposals?.length && <ul className="mt-3 grid gap-2">{m.proposals.map((p, i) => <ProposalCard key={i} p={p} />)}</ul>}</li>))}
              {sent && <><li><p className="text-sm text-muted">{t('you')}</p><p className="max-w-prose break-words whitespace-pre-wrap text-soft">{sent}</p></li><li role="status" className="text-muted">{t('thinking')}</li></>}</ol>
            <div ref={end} />
          </div>
          <form className="border-t p-4" onSubmit={(e) => { e.preventDefault(); if (text.trim() && !chat.isPending) ask(text.trim()); }}>
            {chat.error && <p role="alert" className="mb-2 text-bad">{errorText(chat.error)}</p>}
            <div className="flex items-end gap-2"><textarea aria-label={t('message')} placeholder={t('message')} rows={2} maxLength={4000} className="field resize-none" value={text} disabled={!on} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form!.requestSubmit(); } }} /><Button type="submit" variant="primary" disabled={!on || !text.trim() || chat.isPending}>{t('send')}</Button></div>
            <p className="mt-2 text-sm text-muted">{on ? t('usage', { used: status.data.used, limit: status.data.dailyLimit }) : t('offText')}</p>
          </form>
        </section>
        <div className="grid content-start gap-8">
          <Section title={t('weekly')}>{weekly.data?.summary ? <div className="grid gap-2"><p className="text-sm text-muted">{t('weekOf', { date: dates.short(weekly.data.summary.from) })}</p><p className="break-words whitespace-pre-wrap text-soft">{weekly.data.summary.content}</p></div> : <><p className="mb-3 text-soft">{t('weeklyHint')}</p><Button disabled={!on || summarize.isPending} onClick={() => summarize.mutate({ method: 'POST', path: '/ai/weekly-summary' })}>{summarize.isPending ? t('thinking') : t('makeWeekly')}</Button></>}</Section>
          {!!list.data?.length && <Section title={t('history')}><ul>{list.data.map((x) => <li key={x.id} className="flex items-center gap-2 border-t first:border-t-0"><button aria-current={x.id === id} onClick={() => setId(x.id)} className={cx('min-h-10 min-w-0 flex-1 truncate rounded-sm text-left', x.id === id ? 'text-text' : 'text-soft hover:text-text')}>{x.messages[0]?.content}</button><ActionMenu label={t('chatActions')} actions={[{ label: c('delete'), danger: true, run: () => { if (x.id === id) setId(null); remove.mutate({ method: 'DELETE', path: `/ai/conversations/${x.id}` }); } }]} /></li>)}</ul></Section>}
        </div>
      </div>
    </>
  );
}

function ProposalCard({ p }: { p: Proposal }) {
  const t = useTranslations('assistant');
  const c = useTranslations('common');
  const dates = useDates();
  const toast = useToast();
  const send = useSend();
  const [done, setDone] = useState(false);
  const text = p.type === 'create_habit' ? t('proposals.create_habit', { title: p.title, n: p.sessionsPerWeek }) : p.type === 'skip_habit' ? t('proposals.skip_habit', { title: p.title, date: dates.short(p.date) }) : t(`proposals.${p.type}`, { title: p.title, date: dates.short(p.dueDate) });
  const request = () => {
    switch (p.type) {
      case 'create_task': return { method: 'POST' as const, path: '/tasks', body: { title: p.title, dueDate: p.dueDate, estimateMinutes: p.minutes } };
      case 'move_task': return { method: 'PATCH' as const, path: `/tasks/${p.taskId}`, body: { dueDate: p.dueDate } };
      case 'skip_habit': return { method: 'PUT' as const, path: `/habits/${p.habitId}/logs/${p.date}`, body: { status: 'skipped' } };
      case 'create_habit': return { method: 'POST' as const, path: '/habits', body: { title: p.title, targetMinutes: p.minutes, schedule: p.sessionsPerWeek === 7 ? { type: 'daily' } : { type: 'weekly_quota', quota: p.sessionsPerWeek } } };
    }
  };
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-line-strong px-4 py-2"><span className="min-w-0 break-words">{text}{'minutes' in p && p.minutes ? <span className="text-muted">, {c('min', { n: p.minutes })}</span> : null}</span>
      <Button disabled={done || send.isPending} onClick={() => send.mutate(request(), { onSuccess: () => { setDone(true); toast(t('applied')); } })}>{done ? t('appliedShort') : t('apply')}</Button></li>);
}
