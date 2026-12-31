import { Inject, Injectable, Logger } from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { z } from 'zod';
import { CONFIG, type Config } from '../common/config.js';
import { AppError } from '../common/http.js';

export interface AiRequest<T extends z.ZodType> {
  /** `planner` для планов, `chat` для быстрых ответов. */
  tier: 'planner' | 'chat';
  system: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
  schema: T;
}
export interface AiResult<T> { data: T; model: string; inputTokens: number; outputTokens: number }

/** Граница с поставщиком модели. Чтобы сменить его, достаточно ещё одной реализации. */
export abstract class AiProvider {
  abstract configured(): boolean;
  abstract generate<T extends z.ZodType>(request: AiRequest<T>): Promise<AiResult<z.output<T>>>;
}

@Injectable()
export class AnthropicProvider extends AiProvider {
  private readonly log = new Logger('AI');
  private client?: Anthropic;
  constructor(@Inject(CONFIG) private readonly config: Config) { super(); }
  configured() { return !!this.config.ANTHROPIC_API_KEY; }

  async generate<T extends z.ZodType>({ tier, system, messages, schema }: AiRequest<T>): Promise<AiResult<z.output<T>>> {
    if (!this.configured()) throw new AppError(503, 'ai_not_configured');
    this.client ??= new Anthropic({ apiKey: this.config.ANTHROPIC_API_KEY, timeout: 120_000, maxRetries: 1 });
    const planner = tier === 'planner';
    const model = planner ? this.config.AI_PLANNER_MODEL : this.config.AI_CHAT_MODEL;
    try {
      const res = await this.client.beta.messages.parse({
        model, max_tokens: planner ? 16_000 : 6_000, system, messages,
        output_config: { format: betaZodOutputFormat(schema), effort: planner ? 'medium' : 'low' },
        // Ложный отказ классификатора переадресуется другой модели. У Haiku такого механизма нет.
        ...(model.includes('haiku') ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }),
      });
      if (res.stop_reason !== 'end_turn' || res.parsed_output === null) {
        this.log.warn(`stop_reason=${res.stop_reason}`);
        throw new AppError(502, res.stop_reason === 'refusal' ? 'ai_refused' : 'ai_bad_answer');
      }
      return { data: res.parsed_output as z.output<T>, model: res.model, inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens };
    } catch (e) {
      if (e instanceof AppError) throw e;
      this.log.error((e as Error).message);
      if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new AppError(503, 'ai_key_rejected');
      if (e instanceof Anthropic.RateLimitError) throw new AppError(503, 'ai_busy');
      if (e instanceof Anthropic.APIError) throw new AppError(502, 'ai_unavailable');
      throw new AppError(502, 'ai_bad_answer');
    }
  }
}
