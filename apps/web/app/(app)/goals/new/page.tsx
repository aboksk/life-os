'use client';
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { GoalForm } from '@/components/goal-form';
import { PageHeader } from '@/components/ui';
import { useMe } from '@/lib/api';

export default function NewGoalPage() {
  const t = useTranslations('goals');
  const router = useRouter();
  return <div className="max-w-2xl"><PageHeader title={t('newTitle')} meta={<Link href="/goals/plan" className="rounded-sm text-accent-text">{t('tryAi')}</Link>} /><GoalForm today={useMe().data!.today} onDone={(g) => router.push(`/goals/${g.id}`)} /></div>;
}
