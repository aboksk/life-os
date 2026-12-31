'use client';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui';

export default function ErrorPage({ reset }: { reset: () => void }) {
  const t = useTranslations('errors');
  return <main className="mx-auto max-w-xl px-4 py-24"><h1 className="mb-4 text-[28px] leading-8 font-medium">{t('internal')}</h1><Button onClick={reset}>{t('tryAgain')}</Button></main>;
}
