/**
 * 关键数据离线可读（issue 249；所有者 2026-12-24 认可的范围：课表、待办、订单、通知，课表另有自己的缓存）。
 *
 * 读成功就落盘；断网或服务端 5xx 时给上一次的结果，并标记为旧数据。
 * 4xx（没权限、不存在）照常抛错。落盘在本 App 的命名空间里，登出和会话过期时一起清掉。
 */
import * as React from 'react';

import { readTokenSync } from '@/features/auth/tokenStore';
import { getItem, setItem } from './storage';

const stale = new Set<string>();
const listeners = new Set<() => void>();

function mark(key: string, value: boolean): void {
  if (stale.has(key) === value) return;
  if (value) stale.add(key);
  else stale.delete(key);
  for (const listener of listeners) listener();
}

const unreachable = (error: unknown): boolean => {
  const status = (error as { status?: number } | null)?.status;
  return status === undefined || status >= 500;
};

export async function offlineRead<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const owner = readTokenSync();
  try {
    const data = await fetcher();
    // 请求途中换了账号就不落盘
    if (readTokenSync() === owner) await setItem(`offline:${key}`, data).catch(() => undefined);
    mark(key, false);
    return data;
  } catch (error) {
    const saved = unreachable(error) && readTokenSync() === owner ? await getItem<T>(`offline:${key}`) : null;
    if (saved === null) throw error;
    mark(key, true);
    return saved;
  }
}

/** 这份数据现在显示的是不是缓存 */
export function useOfflineStale(key: string): boolean {
  return React.useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    () => stale.has(key),
  );
}
