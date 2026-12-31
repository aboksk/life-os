import { NextResponse, type NextRequest } from 'next/server';

const PUBLIC = ['/login', '/register'];

/** Передаёт /api/v1 серверу API, гостей ведёт на вход и задаёт политику безопасности с одноразовым nonce. */
export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  // Адрес читаем при запросе: rewrites из next.config запекаются в сборку, и один образ не подошёл бы разным окружениям.
  if (pathname.startsWith('/api/v1/')) return NextResponse.rewrite(new URL(pathname + search, process.env.API_INTERNAL_URL ?? 'http://localhost:4000'));
  const open = PUBLIC.includes(pathname);
  if (!open && !req.cookies.has('lifeos_session')) return NextResponse.redirect(new URL('/login', req.url));

  const nonce = btoa(crypto.randomUUID());
  const dev = process.env.NODE_ENV === 'development';
  const csp = [
    `default-src 'self'`, `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`, `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' data:`, `font-src 'self'`, `connect-src 'self'${dev ? ' ws:' : ''}`, `worker-src 'self'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`,
  ].join('; ');
  const headers = new Headers(req.headers);
  headers.set('x-nonce', nonce);
  headers.set('Content-Security-Policy', csp);
  const res = NextResponse.next({ request: { headers } });
  res.headers.set('Content-Security-Policy', csp);
  return res;
}

export const config = { matcher: ['/api/v1/:path*', '/((?!api/|_next/|sw\\.js|manifest\\.webmanifest|.*\\.(?:png|svg|ico)$).*)'] };
