'use client';
const save = (name: string, value: string) => { document.cookie = `${name}=${value}; path=/; max-age=31536000; samesite=lax`; };
export const saveLocale = (locale: string) => save('locale', locale);
export function saveTheme(theme: string) {
  save('theme', theme);
  document.documentElement.dataset.theme = theme;
}
