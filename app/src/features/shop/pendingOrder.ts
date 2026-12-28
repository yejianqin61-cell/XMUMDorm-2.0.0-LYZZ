/**
 * 下单标识落盘（商城 spec §3.2）：点提交前生成并保存，断网或超时后用它查回订单，
 * ⛔ 不换新标识重交（会重复下单）。按账号和店铺分开存。
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { readTokenSync, tokenAccountId } from '@/features/auth/tokenStore';

export type PendingOrder = { key: string; body: Record<string, unknown> };

const storageKey = (slug: string) => `xmum:shop:pending:v1:${tokenAccountId(readTokenSync()) ?? 'unknown'}:${slug}`;

const ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
/** 幂等标识不是凭据，Math.random 足够 */
export const newOrderKey = () => Array.from({ length: 32 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join('');

export async function readPending(slug: string): Promise<PendingOrder | null> {
  try {
    const value = JSON.parse((await AsyncStorage.getItem(storageKey(slug))) ?? 'null') as PendingOrder | null;
    return value && typeof value.key === 'string' && value.body ? value : null;
  } catch {
    return null;
  }
}
export const writePending = (slug: string, pending: PendingOrder) => AsyncStorage.setItem(storageKey(slug), JSON.stringify(pending));
export const clearPending = (slug: string) => AsyncStorage.removeItem(storageKey(slug));
