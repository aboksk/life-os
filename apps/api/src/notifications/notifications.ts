import { createHmac, timingSafeEqual } from 'node:crypto';
import { Body, Controller, Delete, Get, Global, Headers, HttpCode, Inject, Injectable, Logger, Module, Param, Post, Query, Req, Res, type RawBodyRequest } from '@nestjs/common';
import { ApiExcludeController, ApiTags } from '@nestjs/swagger';
import { pushSubscriptionInput } from '@lifeos/core';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { Clock, DB, type Db } from '../common/common.module.js';
import { CONFIG, type Config } from '../common/config.js';
import { Accepts, AppError, Public, User, uuid, zod } from '../common/http.js';
import type { CurrentUser } from '../common/user.js';
import { InsightsModule } from '../insights/insights.js';
import { TelegramChannel, WebPushChannel, WhatsAppChannel } from './channels.js';
import { LinkingService } from './linking.js';
import { PlannerService } from './planner.js';
import { SenderService } from './sender.js';
import { texts } from './texts.js';

const messenger = zod(z.enum(['telegram', 'whatsapp']));

@ApiTags('notifications')
@Controller('notifications')
class NotificationsController {
  constructor(
    @Inject(DB) private readonly db: Db, @Inject(Clock) private readonly clock: Clock, @Inject(CONFIG) private readonly config: Config,
    @Inject(LinkingService) private readonly linking: LinkingService, @Inject(PlannerService) private readonly planner: PlannerService,
    @Inject(WebPushChannel) private readonly push: WebPushChannel, @Inject(TelegramChannel) private readonly telegram: TelegramChannel,
    @Inject(WhatsAppChannel) private readonly whatsapp: WhatsAppChannel,
  ) {}

  @Get()
  async list(@User() u: CurrentUser) {
    const where = { userId: u.id, channel: 'in_app' as const, status: 'sent' as const };
    const [items, unread] = await Promise.all([
      this.db.notification.findMany({ where, orderBy: { sentAt: 'desc' }, take: 50, select: { id: true, kind: true, title: true, body: true, url: true, sentAt: true, readAt: true } }),
      this.db.notification.count({ where: { ...where, readAt: null } }),
    ]);
    return { items, unread };
  }

  @Post('read') @HttpCode(204)
  async readAll(@User() u: CurrentUser) {
    await this.db.notification.updateMany({ where: { userId: u.id, channel: 'in_app', status: 'sent', readAt: null }, data: { readAt: this.clock.now() } });
  }
  @Post(':id/read') @HttpCode(204)
  async read(@User() u: CurrentUser, @Param('id', uuid) id: string) {
    await this.db.notification.updateMany({ where: { id, userId: u.id, readAt: null }, data: { readAt: this.clock.now() } });
  }

  /** Журнал доставки: что, куда и почему не дошло. */
  @Get('log')
  log(@User() u: CurrentUser) {
    return this.db.notification.findMany({
      where: { userId: u.id, status: { notIn: ['pending', 'sending', 'cancelled'] } }, orderBy: { scheduledAt: 'desc' }, take: 30,
      select: { id: true, kind: true, channel: true, status: true, reason: true, title: true, scheduledAt: true },
    });
  }

  @Get('channels')
  async channels(@User() u: CurrentUser) {
    const [links, pushCount] = await Promise.all([this.db.userChannel.findMany({ where: { userId: u.id } }), this.db.pushSubscription.count({ where: { userId: u.id } })]);
    const linked = (c: string) => links.some((l) => l.channel === c);
    return {
      vapidPublicKey: this.push.configured() ? this.config.VAPID_PUBLIC_KEY : null,
      channels: [
        { channel: 'in_app', configured: true, linked: true },
        { channel: 'web_push', configured: this.push.configured(), linked: pushCount > 0 },
        { channel: 'telegram', configured: this.telegram.configured(), linked: linked('telegram') },
        { channel: 'whatsapp', configured: this.whatsapp.configured(), linked: linked('whatsapp') },
      ],
    };
  }

  @Post('push') @HttpCode(204) @Accepts(pushSubscriptionInput)
  async subscribe(@User() u: CurrentUser, @Body(zod(pushSubscriptionInput)) { endpoint, keys }: z.output<typeof pushSubscriptionInput>) {
    if (!isPushService(endpoint)) throw new AppError(400, 'unknown_push_service');
    // Браузер мог сменить пользователя: подписка всегда принадлежит последнему вошедшему.
    await this.db.pushSubscription.upsert({ where: { endpoint }, create: { userId: u.id, endpoint, ...keys }, update: { userId: u.id, ...keys } });
    const extra = await this.db.pushSubscription.findMany({ where: { userId: u.id }, orderBy: { createdAt: 'desc' }, skip: 10, select: { id: true } });
    if (extra.length) await this.db.pushSubscription.deleteMany({ where: { id: { in: extra.map((x) => x.id) } } });
  }
  @Post('push/remove') @HttpCode(204)
  async unsubscribe(@User() u: CurrentUser, @Body(zod(z.object({ endpoint: z.string().max(2000) }))) { endpoint }: { endpoint: string }) {
    await this.db.pushSubscription.deleteMany({ where: { userId: u.id, endpoint } });
    if (!(await this.db.pushSubscription.count({ where: { userId: u.id } }))) {
      await this.db.notificationPreferences.updateMany({ where: { userId: u.id, channel: 'web_push' }, data: { channel: 'in_app' } });
      await this.planner.replan(u.id);
    }
  }

  @Post('channels/:channel/link')
  async link(@User() u: CurrentUser, @Param('channel', messenger) channel: 'telegram' | 'whatsapp') {
    const adapter = channel === 'telegram' ? this.telegram : this.whatsapp;
    if (!adapter.configured()) throw new AppError(409, 'channel_not_configured');
    const code = await this.linking.createCode(u.id, channel);
    const url = channel === 'telegram'
      ? `https://t.me/${this.config.TELEGRAM_BOT_USERNAME}?start=${code}`
      : `https://wa.me/${this.config.WHATSAPP_PHONE_NUMBER.replace(/\D/g, '')}?text=${encodeURIComponent(`LIFE OS ${code}`)}`;
    return { url, expiresInMinutes: 15 };
  }
  @Delete('channels/:channel') @HttpCode(204)
  async unlink(@User() u: CurrentUser, @Param('channel', messenger) channel: 'telegram' | 'whatsapp') { await this.linking.unlink(channel, { userId: u.id }); }
}

/** Сервер сам обращается по этому адресу, поэтому принимаем только известные push-сервисы. */
export function isPushService(endpoint: string) {
  const { hostname, port } = new URL(endpoint);
  return !port && ['fcm.googleapis.com', 'updates.push.services.mozilla.com', 'web.push.apple.com'].includes(hostname) || (!port && hostname.endsWith('.notify.windows.com')) || (!port && hostname.endsWith('.push.apple.com'));
}

type WhatsAppEvent = { entry?: { changes?: { value?: { messages?: { from: string; text?: { body?: string } }[]; statuses?: { id: string; status: string; errors?: { title?: string }[] }[] } }[] }[] };

@ApiExcludeController()
@Controller('webhooks/whatsapp')
class WhatsAppWebhook {
  constructor(@Inject(CONFIG) private readonly config: Config, @Inject(DB) private readonly db: Db, @Inject(LinkingService) private readonly linking: LinkingService) {}

  @Public() @Get()
  verify(@Query('hub.verify_token') token: unknown, @Query('hub.challenge') challenge: unknown, @Res() res: Response) {
    if (!this.config.WHATSAPP_VERIFY_TOKEN || token !== this.config.WHATSAPP_VERIFY_TOKEN) throw new AppError(403, 'forbidden');
    res.type('text/plain').send(String(challenge));
  }

  @Public() @Post() @HttpCode(200)
  async receive(@Req() req: RawBodyRequest<Request>, @Headers('x-hub-signature-256') signature: string | undefined) {
    if (!this.config.WHATSAPP_APP_SECRET || !req.rawBody) throw new AppError(403, 'forbidden');
    const expected = Buffer.from(`sha256=${createHmac('sha256', this.config.WHATSAPP_APP_SECRET).update(req.rawBody).digest('hex')}`);
    const actual = Buffer.from(signature ?? '');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw new AppError(403, 'forbidden');
    for (const value of ((req.body as WhatsAppEvent).entry ?? []).flatMap((e) => e.changes ?? []).map((c) => c.value)) {
      for (const m of value?.messages ?? []) {
        const text = m.text?.body?.trim() ?? '';
        const code = /^LIFE OS ([a-f0-9]{24})$/i.exec(text)?.[1];
        if (code) await this.linking.redeem('whatsapp', code.toLowerCase(), m.from);
        else if (/^(stop|стоп)$/i.test(text)) await this.linking.unlink('whatsapp', { address: m.from });
      }
      for (const s of value?.statuses ?? []) {
        if (s.status !== 'failed') continue;
        const attempt = await this.db.deliveryAttempt.findFirst({ where: { providerId: s.id } });
        if (attempt) await this.db.notification.update({ where: { id: attempt.notificationId }, data: { status: 'failed', reason: s.errors?.[0]?.title ?? 'delivery_failed' } });
      }
    }
    return {};
  }
}

/** Принимает /start и /stop через long polling: публичный адрес для этого не нужен. */
@Injectable()
export class TelegramBot {
  private readonly log = new Logger('Telegram');
  private offset = 0;
  constructor(@Inject(TelegramChannel) private readonly telegram: TelegramChannel, @Inject(LinkingService) private readonly linking: LinkingService) {}

  async handle(chatId: string, text: string) {
    const code = /^\/start(?:@\w+)? ([a-f0-9]{24})$/.exec(text)?.[1];
    if (code) {
      const linked = await this.linking.redeem('telegram', code, chatId);
      if (linked === 'busy') return texts.busyChat;
      return linked ? texts.linked(linked.locale, linked.email) : texts.badCode;
    }
    if (/^\/stop/.test(text)) return texts.stopped((await this.linking.unlink('telegram', { address: chatId })) ?? 'ru');
    return null;
  }

  async run(signal: AbortSignal) {
    while (!signal.aborted && this.telegram.configured()) {
      try {
        const res = await this.telegram.call<{ update_id: number; message?: { chat: { id: number; type: string }; text?: string } }[]>(
          'getUpdates', { offset: this.offset, timeout: 25, allowed_updates: ['message'] }, 35_000);
        if (!res.ok) throw new Error(`${res.status} ${res.description}`);
        for (const u of res.result ?? []) {
          this.offset = u.update_id + 1;
          if (u.message?.chat.type !== 'private' || !u.message.text) continue;
          const reply = await this.handle(String(u.message.chat.id), u.message.text);
          if (reply) await this.telegram.sendText(String(u.message.chat.id), reply);
        }
      } catch (e) {
        this.log.warn(`getUpdates: ${(e as Error).message}`);
        await new Promise((r) => setTimeout(r, 10_000));
      }
    }
  }
}

@Global()
@Module({ providers: [PlannerService], exports: [PlannerService] })
export class PlannerModule {}

@Module({
  imports: [InsightsModule],
  controllers: [NotificationsController, WhatsAppWebhook],
  providers: [LinkingService, WebPushChannel, TelegramChannel, WhatsAppChannel, SenderService, TelegramBot],
  exports: [SenderService, TelegramBot],
})
export class NotificationsModule {}
