import { cookies, headers } from 'next/headers';
import { getRequestConfig } from 'next-intl/server';
import { DEFAULT_LOCALE, isLocale } from './locales';

export default getRequestConfig(async () => {
  const saved = (await cookies()).get('locale')?.value;
  const browser = (await headers()).get('accept-language')?.slice(0, 2);
  const locale = [saved, browser].find(isLocale) ?? DEFAULT_LOCALE;
  return { locale, timeZone: 'UTC', messages: (await import(`../messages/${locale}.json`)).default };
});
