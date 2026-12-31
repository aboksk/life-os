import type messages from './messages/en.json';

declare module 'next-intl' {
  interface AppConfig { Locale: 'en' | 'ru'; Messages: typeof messages }
}
declare module '*.css';
