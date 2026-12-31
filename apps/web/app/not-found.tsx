import { getTranslations } from 'next-intl/server';
import Link from 'next/link';

export default async function NotFound() {
  const t = await getTranslations('errors');
  return <main className="mx-auto max-w-xl px-4 py-24"><h1 className="text-[28px] leading-8 font-medium">{t('pageMissing')}</h1><p className="mt-4"><Link href="/" className="text-accent-text">{t('toToday')}</Link></p></main>;
}
