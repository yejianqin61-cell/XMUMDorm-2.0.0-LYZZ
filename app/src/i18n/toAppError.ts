/**
 * 任意失败 → `AppError`（issue 219，宪法 10.4）。**全 App 只有这一处分类**。
 *
 * 网络问题（断网 / 超时 / 连不上）、登录问题（401）、权限问题（403）、
 * 服务端故障（5xx）必须分开说，⛔ 不外泄技术细节。
 * 403 一律按权限处理：会话过期导致的 403 由 `handleAuthFailure` 负责登出。
 */
import { onlineManager } from '@tanstack/react-query';

import type { AppError, AppErrorKind } from './errors';

const KINDS: readonly AppErrorKind[] = [
  'offline', 'unreachable', 'timeout', 'certificate', 'validation', 'permission',
  'signin', 'terms', 'content', 'conflict', 'service', 'server', 'unknown',
];

type Thrown = {
  kind?: unknown;
  status?: unknown;
  apiStatus?: unknown;
  name?: unknown;
  body?: { code?: unknown } | null;
};

function fromStatus(status: number, apiStatus: unknown): AppErrorKind {
  if (status === 400 || status === 422) return 'validation';
  if (status === 401) return 'signin';
  if (status === 403) return 'permission';
  if (status === 404 || status === 410) return 'content';
  if (status === 408 || status === 504) return 'timeout';
  if (status === 409) return 'conflict';
  // `service` 是登录专用文案，其它接口的 5xx 用 `server`
  if (status >= 500) return 'server';
  // HTTP 成功但业务码失败 = 请求内容被拒
  if (status === 200 && apiStatus !== undefined) return 'validation';
  return 'unknown';
}

export function toAppError(error: unknown): AppError {
  if (error === null || typeof error !== 'object') return { kind: 'unknown' };
  const failure = error as Thrown;
  if (typeof failure.kind === 'string' && KINDS.includes(failure.kind as AppErrorKind)) return error as AppError;
  if (failure.body?.code === 'TERMS_NOT_ACCEPTED') return { kind: 'terms' };
  if (typeof failure.status === 'number') return { kind: fromStatus(failure.status, failure.apiStatus) };
  if (!onlineManager.isOnline()) return { kind: 'offline' };
  if (failure.name === 'AbortError' || failure.name === 'TimeoutError') return { kind: 'timeout' };
  if (error instanceof TypeError) return { kind: 'unreachable' };
  return { kind: 'unknown' };
}
