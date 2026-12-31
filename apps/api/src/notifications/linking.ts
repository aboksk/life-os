import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Locale } from '@lifeos/core';
import { Clock, DB, type Db } from '../common/common.module.js';
import { PlannerService } from './planner.js';

const hash = (code: string) => createHash('sha256').update(code).digest('hex');

/** Привязка мессенджера: человек сам отправляет боту одноразовый код, это же и есть его согласие. */
@Injectable()
export class LinkingService {
  constructor(@Inject(DB) private readonly db: Db, @Inject(Clock) private readonly clock: Clock, @Inject(PlannerService) private readonly planner: PlannerService) {}

  async createCode(userId: string, channel: 'telegram' | 'whatsapp') {
    const code = randomBytes(12).toString('hex');
    await this.db.$transaction([
      this.db.channelLinkCode.deleteMany({ where: { userId, channel } }),
      this.db.channelLinkCode.create({ data: { codeHash: hash(code), userId, channel, expiresAt: new Date(this.clock.now().getTime() + 15 * 60_000) } }),
    ]);
    return code;
  }

  async redeem(channel: 'telegram' | 'whatsapp', code: string, address: string): Promise<{ locale: Locale; email: string } | 'busy' | null> {
    const result = await this.db.$transaction(async (tx) => {
      const found = await tx.channelLinkCode.findUnique({ where: { codeHash: hash(code) } });
      if (!found || found.channel !== channel) return null;
      const { count } = await tx.channelLinkCode.deleteMany({ where: { codeHash: found.codeHash } });
      if (!count || found.expiresAt <= this.clock.now()) return null;
      // Чат служит одному аккаунту. Молча его не перехватываем: ссылку с кодом мог прислать посторонний.
      if (await tx.userChannel.findFirst({ where: { channel, address, userId: { not: found.userId } } })) return 'busy' as const;
      await tx.userChannel.deleteMany({ where: { channel, userId: found.userId } });
      await tx.userChannel.create({ data: { userId: found.userId, channel, address, optedInAt: this.clock.now() } });
      await tx.notificationPreferences.update({ where: { userId: found.userId }, data: { channel } });
      return { userId: found.userId };
    });
    if (!result || result === 'busy') return result;
    const { userId } = result;
    await this.planner.replan(userId);
    const { email } = await this.db.user.findUniqueOrThrow({ where: { id: userId } });
    return { locale: await this.locale(userId), email };
  }

  async unlink(channel: 'telegram' | 'whatsapp', by: { userId: string } | { address: string }): Promise<Locale | null> {
    const link = await this.db.userChannel.findFirst({ where: { channel, ...by } });
    if (!link) return null;
    await this.db.$transaction([
      this.db.userChannel.delete({ where: { id: link.id } }),
      this.db.notificationPreferences.updateMany({ where: { userId: link.userId, channel }, data: { channel: 'in_app' } }),
    ]);
    await this.planner.replan(link.userId);
    return this.locale(link.userId);
  }

  private async locale(userId: string) {
    return (await this.db.userSettings.findUniqueOrThrow({ where: { userId } })).locale as Locale;
  }
}
