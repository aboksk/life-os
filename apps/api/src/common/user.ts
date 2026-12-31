import type { NotificationPreferences, Session, User, UserSettings } from '@lifeos/db';
import { logicalDate } from '@lifeos/core';

export interface CurrentUser {
  id: string;
  email: string;
  name: string;
  onboardedAt: Date | null;
  settings: UserSettings;
  prefs: NotificationPreferences;
  /** Логический день в поясе пользователя. */
  today: string;
  sessionId: string;
}

type Loaded = User & { settings: UserSettings | null; notifications: NotificationPreferences | null };
export const withPrefs = { settings: true, notifications: true } as const;

export function toCurrentUser(u: Loaded, now: Date, session?: Session): CurrentUser {
  if (!u.settings || !u.notifications) throw new Error(`user ${u.id} has no settings`);
  return {
    id: u.id, email: u.email, name: u.name, onboardedAt: u.onboardedAt, settings: u.settings, prefs: u.notifications,
    today: logicalDate(now, u.settings.timezone, u.settings.rolloverHour), sessionId: session?.id ?? '',
  };
}
