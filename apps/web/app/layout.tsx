import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale } from 'next-intl/server';
import type { ReactNode } from 'react';
import { Providers } from '@/components/providers';
import './globals.css';

export const metadata: Metadata = { title: { default: 'LIFE OS', template: '%s · LIFE OS' }, icons: { icon: '/icon.svg', apple: '/apple-icon.png' }, robots: { index: false } };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const theme = (await cookies()).get('theme')?.value;
  return (
    <html lang={await getLocale()} data-theme={theme === 'dark' || theme === 'light' ? theme : 'system'}>
      <body><NextIntlClientProvider><Providers>{children}</Providers></NextIntlClientProvider></body>
    </html>
  );
}
