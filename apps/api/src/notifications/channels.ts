import { Inject, Injectable } from '@nestjs/common';
import type { Channel } from '@lifeos/core';
import * as webpush from 'web-push';
import { DB, type Db } from '../common/common.module.js';
import { CONFIG, type Config } from '../common/config.js';
import type { Message } from './texts.js';

/** `retry`: точно не доставлено, можно повторить. `unknown`: могло дойти, повтор дал бы дубль. */
export type SendResult = { outcome: 'sent' | 'retry' | 'rejected' | 'unknown'; providerId?: string; error?: string };

export interface ChannelAdapter {
  readonly channel: Channel;
  configured(): boolean;
  send(userId: string, message: Message): Promise<SendResult>;
}

const TIMEOUT = 10_000;
/** Соединение не установилось: запрос точно не ушёл. Остальные сбои сети неоднозначны. */
const notSent = (e: unknown) => {
  const code = (e as { cause?: { code?: string }; code?: string }).cause?.code ?? (e as { code?: string }).code;
  return ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT'].includes(code ?? '');
};
const networkFailure = (e: unknown): SendResult => ({ outcome: notSent(e) ? 'retry' : 'unknown', error: (e as Error).name });
const httpFailure = (status: number, error: string): SendResult => ({ outcome: status === 429 ? 'retry' : status >= 500 ? 'unknown' : 'rejected', error: `${status} ${error}`.slice(0, 300) });

@Injectable()
export class WebPushChannel implements ChannelAdapter {
  readonly channel = 'web_push';
  constructor(@Inject(DB) private readonly db: Db, @Inject(CONFIG) private readonly config: Config) {}
  configured() { return !!(this.config.VAPID_PUBLIC_KEY && this.config.VAPID_PRIVATE_KEY); }

  async send(userId: string, message: Message): Promise<SendResult> {
    const subscriptions = await this.db.pushSubscription.findMany({ where: { userId } });
    if (!subscriptions.length) return { outcome: 'rejected', error: 'no_subscription' };
    const { VAPID_SUBJECT: subject, VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey } = this.config;
    const results = await Promise.all(subscriptions.map(async (s): Promise<SendResult> => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(message),
          { vapidDetails: { subject, publicKey, privateKey }, TTL: 7200, timeout: TIMEOUT });
        return { outcome: 'sent' };
      } catch (e) {
        const status = (e as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) await this.db.pushSubscription.deleteMany({ where: { id: s.id } });
        return status ? httpFailure(status, 'push service') : networkFailure(e);
      }
    }));
    // Доставка хотя бы на одно устройство считается успехом: повтор продублировал бы её.
    return results.find((r) => r.outcome === 'sent') ?? results.find((r) => r.outcome === 'unknown') ?? results.find((r) => r.outcome === 'retry') ?? results[0]!;
  }
}

@Injectable()
export class TelegramChannel implements ChannelAdapter {
  readonly channel = 'telegram';
  constructor(@Inject(DB) private readonly db: Db, @Inject(CONFIG) private readonly config: Config) {}
  configured() { return !!(this.config.TELEGRAM_BOT_TOKEN && this.config.TELEGRAM_BOT_USERNAME); }

  async call<T>(method: string, body: object, timeout = TIMEOUT): Promise<{ ok: boolean; status: number; result?: T; description?: string }> {
    const res = await fetch(`https://api.telegram.org/bot${this.config.TELEGRAM_BOT_TOKEN}/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeout),
    });
    return { status: res.status, ...((await res.json()) as { ok: boolean; result?: T; description?: string }) };
  }

  async sendText(chatId: string, text: string): Promise<SendResult> {
    try {
      const res = await this.call<{ message_id: number }>('sendMessage', { chat_id: chatId, text });
      return res.ok ? { outcome: 'sent', providerId: String(res.result?.message_id) } : httpFailure(res.status, res.description ?? '');
    } catch (e) {
      return networkFailure(e);
    }
  }

  async send(userId: string, message: Message): Promise<SendResult> {
    const link = await this.db.userChannel.findUnique({ where: { userId_channel: { userId, channel: 'telegram' } } });
    if (!link) return { outcome: 'rejected', error: 'not_linked' };
    const result = await this.sendText(link.address, `${message.title}\n${message.body}`);
    if (result.outcome === 'rejected' && result.error?.startsWith('403')) await this.db.userChannel.deleteMany({ where: { id: link.id } });
    return result;
  }
}

/** Только одобренный служебный шаблон с двумя параметрами: заголовок и текст. */
@Injectable()
export class WhatsAppChannel implements ChannelAdapter {
  readonly channel = 'whatsapp';
  constructor(@Inject(DB) private readonly db: Db, @Inject(CONFIG) private readonly config: Config) {}
  configured() {
    const c = this.config;
    return !!(c.WHATSAPP_TOKEN && c.WHATSAPP_PHONE_NUMBER_ID && c.WHATSAPP_PHONE_NUMBER && c.WHATSAPP_APP_SECRET && c.WHATSAPP_VERIFY_TOKEN);
  }

  async send(userId: string, message: Message): Promise<SendResult> {
    const [link, settings] = await Promise.all([
      this.db.userChannel.findUnique({ where: { userId_channel: { userId, channel: 'whatsapp' } } }),
      this.db.userSettings.findUnique({ where: { userId } }),
    ]);
    if (!link) return { outcome: 'rejected', error: 'not_linked' };
    const parameters = [message.title, message.body].map((text) => ({ type: 'text', text: text.replace(/\s+/g, ' ').slice(0, 500) }));
    try {
      const res = await fetch(`https://graph.facebook.com/${this.config.WHATSAPP_API_VERSION}/${this.config.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
        method: 'POST', signal: AbortSignal.timeout(TIMEOUT),
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.config.WHATSAPP_TOKEN}` },
        body: JSON.stringify({
          messaging_product: 'whatsapp', to: link.address, type: 'template',
          template: { name: this.config.WHATSAPP_TEMPLATE, language: { code: settings?.locale === 'ru' ? 'ru' : 'en' }, components: [{ type: 'body', parameters }] },
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { message?: string } };
      return res.ok ? { outcome: 'sent', providerId: json.messages?.[0]?.id } : httpFailure(res.status, json.error?.message ?? '');
    } catch (e) {
      return networkFailure(e);
    }
  }
}
