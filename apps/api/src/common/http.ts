import {
  applyDecorators, Catch, createParamDecorator, HttpException, Injectable, Logger, SetMetadata,
  type ArgumentsHost, type ExceptionFilter, type ExecutionContext, type PipeTransform,
} from '@nestjs/common';
import { ApiBody } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import type { CurrentUser } from './user.js';

/** Ошибка с кодом, который интерфейс переводит на язык пользователя. */
export class AppError extends HttpException {
  constructor(status: number, readonly code: string, readonly details?: unknown) {
    super(code, status);
  }
}
export const notFound = () => new AppError(404, 'not_found');

@Injectable()
export class ZodPipe<T extends z.ZodType> implements PipeTransform {
  constructor(private readonly schema: T) {}
  transform(value: unknown): z.output<T> {
    const result = this.schema.safeParse(value ?? {});
    if (!result.success) {
      throw new AppError(400, 'validation', result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })));
    }
    return result.data;
  }
}
export const zod = <T extends z.ZodType>(schema: T) => new ZodPipe(schema);
export const uuid = zod(z.uuid());

/** Схема тела для OpenAPI берётся из той же схемы, что проверяет запрос. */
export const Accepts = (schema: z.ZodType) =>
  applyDecorators(ApiBody({ schema: z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any', target: 'openapi-3.0' }) as object }));

export const PUBLIC = 'public';
export const Public = () => SetMetadata(PUBLIC, true);
export const User = createParamDecorator((_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<{ user: CurrentUser }>().user);

@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly log = new Logger('Http');
  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    if (error instanceof AppError) {
      res.status(error.getStatus()).json({ error: { code: error.code, details: error.details } });
    } else if (error instanceof HttpException) {
      const status = error.getStatus();
      res.status(status).json({ error: { code: status === 404 ? 'not_found' : 'bad_request' } });
    } else if (typeof error === 'object' && error && 'status' in error && typeof error.status === 'number' && error.status < 500) {
      res.status(error.status).json({ error: { code: 'bad_request' } });
    } else {
      this.log.error(error instanceof Error ? error.stack : String(error));
      res.status(500).json({ error: { code: 'internal' } });
    }
  }
}
