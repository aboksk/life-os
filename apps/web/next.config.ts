import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const config: NextConfig = {
  // Отдельная сборка нужна только образу Docker, обычному next start она мешает.
  output: process.env.STANDALONE ? 'standalone' : undefined,
  outputFileTracingRoot: new URL('../..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'),
  poweredByHeader: false,
  devIndicators: false,
  // План цели модель может составлять до двух минут, стандартные 30 секунд прокси его обрывают.
  experimental: { proxyTimeout: 300_000 },
  headers: async () => [
    { source: '/:path*', headers: [
      { key: 'X-Content-Type-Options', value: 'nosniff' }, { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      { key: 'X-Frame-Options', value: 'DENY' }, { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
    ] },
    { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache' }] },
  ],
};

export default createNextIntlPlugin('./i18n/request.ts')(config);
