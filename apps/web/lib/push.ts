'use client';
import { api } from './api';

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const keyBytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** Возвращает false, если человек не дал разрешение. */
export async function enablePush(publicKey: string) {
  if ((await Notification.requestPermission()) !== 'granted') return false;
  const registration = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  const { endpoint, keys } = subscription.toJSON();
  await api('POST', '/notifications/push', { endpoint, keys });
  return true;
}

/** Снимает подписку именно этого браузера. */
export async function disablePush() {
  const subscription = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
  if (!subscription) return;
  await api('POST', '/notifications/push/remove', { endpoint: subscription.endpoint });
  await subscription.unsubscribe();
}
export async function hasPushHere() {
  return pushSupported() && !!(await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription());
}
