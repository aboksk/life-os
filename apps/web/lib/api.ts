'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useToast } from '@/components/toast';
import type { Me } from './types';

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, readonly details?: unknown) { super(code); }
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    method, headers: body === undefined ? undefined : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => { throw new ApiError(0, 'offline'); });
  if (res.ok) return (res.status === 204 ? undefined : await res.json()) as T;
  const error = ((await res.json().catch(() => null)) as { error?: { code?: string; details?: unknown } } | null)?.error;
  if (res.status === 401 && error?.code === 'unauthenticated' && !['/login', '/register'].includes(location.pathname)) location.assign('/login');
  throw new ApiError(res.status, error?.code ?? 'internal', error?.details);
}

export const useApi = <T>(path: string, enabled = true) => useQuery<T, ApiError>({ queryKey: [path], queryFn: () => api<T>('GET', path), enabled });
export const useMe = () => useApi<Me>('/me');

export function useErrorText() {
  const t = useTranslations('errors');
  return (e: unknown) => {
    const code = e instanceof ApiError ? e.code : 'internal';
    return t.has(code as 'internal') ? t(code as 'internal') : t('internal');
  };
}

type Send = { method: 'POST' | 'PUT' | 'PATCH' | 'DELETE'; path: string; body?: unknown };
/** Любое изменение обновляет всё видимое: сводки зависят от всех разделов сразу. */
export function useSend<T = unknown>(options: { quiet?: boolean } = {}) {
  const client = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  return useMutation<T, ApiError, Send>({
    mutationFn: ({ method, path, body }) => api<T>(method, path, body),
    onSuccess: () => client.invalidateQueries(),
    onError: (e) => { if (!options.quiet) toast(errorText(e), 'bad'); },
  });
}
