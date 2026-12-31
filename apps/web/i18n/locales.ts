/** Новый язык: добавь код сюда, файл в messages/ и значение в LOCALES пакета core. */
export const LOCALE_NAMES = { ru: 'Русский', en: 'English' } as const;
export type Locale = keyof typeof LOCALE_NAMES;
export const DEFAULT_LOCALE: Locale = 'en';
export const isLocale = (x: string | undefined): x is Locale => !!x && x in LOCALE_NAMES;
