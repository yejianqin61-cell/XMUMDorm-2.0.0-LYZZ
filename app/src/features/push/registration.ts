/**
 * 本机安装与账号的推送绑定（原生推送 spec §4.2）。
 * 存的是安装 ID、递增版本号、绑定 ID 和归属账号；⛔ 不落盘原始设备令牌。
 * Android 拿到的是 FCM 令牌，iOS 是 APNs 令牌；服务端按 platform 分通道发。
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import Constants from 'expo-constants';

import { loadNotificationClient } from '@/features/notifications/client';
import { readStatus } from '@/features/notifications/permissions';
import { registerPushDevice, reportClassCoverage, unregisterPushDevice } from '../../../../shared/api/push';

const KEY = 'xmum:push:v1';
export const PUSH_CHANNEL_ID = 'messages';

export type PushState = { installationId: string; revision: number; ownerId: number | null; bindingId: string | null };
export type EnableResult = 'on' | 'denied' | 'failed' | 'unavailable';

export const pushSupported = () => Platform.OS === 'android' || Platform.OS === 'ios';

const newId = () => Array.from({ length: 4 }, () => Math.random().toString(36).slice(2, 10)).join('');

export async function readPushState(): Promise<PushState> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const saved = raw ? (JSON.parse(raw) as Partial<PushState>) : null;
    if (saved?.installationId) {
      return { installationId: saved.installationId, revision: saved.revision ?? 0, ownerId: saved.ownerId ?? null, bindingId: saved.bindingId ?? null };
    }
  } catch { /* 坏数据按首装处理 */ }
  return { installationId: newId(), revision: 0, ownerId: null, bindingId: null };
}

const write = (state: PushState) => AsyncStorage.setItem(KEY, JSON.stringify(state));

/** 串行化：开关、恢复对账和令牌轮换不能交错 */
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(task: () => Promise<T>): Promise<T> {
  const next = queue.then(task, task);
  queue = next.catch(() => undefined);
  return next;
}

async function bind(ownerId: number, ask: boolean, locale: string, knownToken?: string): Promise<EnableResult> {
  const client = pushSupported() ? await loadNotificationClient() : null;
  if (!client) return 'unavailable';
  // Android 13+ 要先建渠道再申请权限
  if (Platform.OS === 'android') {
    await client.setNotificationChannelAsync(PUSH_CHANNEL_ID, { name: 'Messages', importance: client.AndroidImportance.DEFAULT });
  }
  // iOS 的临时授权 granted 是 false，所以统一走 readStatus
  let permission = await client.getPermissionsAsync();
  if (readStatus(permission, client) !== 'granted' && ask) permission = await client.requestPermissionsAsync();
  if (readStatus(permission, client) !== 'granted') return 'denied';
  const state = await readPushState();
  try {
    const token = knownToken ?? String((await client.getDevicePushTokenAsync()).data ?? '');
    if (!token) return 'failed';
    const revision = state.revision + 1;
    await write({ ...state, revision });
    const result = (await registerPushDevice(state.installationId, {
      platform: Platform.OS as 'android' | 'ios', device_token: token, app_version: Constants.expoConfig?.version ?? '1.0.0', locale, revision,
    })) as { binding_id?: unknown } | null;
    if (typeof result?.binding_id !== 'string') return 'failed';
    await write({ ...state, revision, ownerId, bindingId: result.binding_id });
    return 'on';
  } catch {
    return 'failed';
  }
}

/** 用户主动开启：可能弹系统授权框 */
export const enablePush = (ownerId: number, locale: string) => serial(() => bind(ownerId, true, locale));

/** 启动、回前台、令牌轮换时对账；⛔ 不弹授权框。换了账号则丢掉旧绑定 */
export const syncPush = (ownerId: number, locale: string, token?: string) => serial(async () => {
  const state = await readPushState();
  if (state.ownerId === null) return;
  if (state.ownerId !== ownerId) {
    await write({ ...state, ownerId: null, bindingId: null });
    return;
  }
  await bind(ownerId, false, locale, token);
});

/** 已开推送时告诉服务端本机课前提醒排到哪天；没开、离线或失败都忽略 */
export const reportLocalClassCoverage = (coveredUntil: string) => serial(async () => {
  const state = await readPushState();
  if (!state.bindingId) return;
  try { await reportClassCoverage(state.installationId, coveredUntil); } catch { /* 下次刷新再报 */ }
});

/** 关闭、退出前调用：尽力解绑，本地一定清掉 */
export const disablePush = () => serial(async () => {
  const state = await readPushState();
  if (state.ownerId === null && state.bindingId === null) return;
  const revision = state.revision + 1;
  await write({ ...state, revision, ownerId: null, bindingId: null });
  try { await unregisterPushDevice(state.installationId, revision); } catch { /* 离线：服务端租期到期后回收 */ }
});
