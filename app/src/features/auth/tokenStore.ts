/**
 * JWT 落盘（P1-13）—— **`expo-secure-store` 是唯一的家**
 *
 * 依据宪法 **4.1.2-2**：
 * > 我们自己的 JWT 走 `expo-secure-store`；**禁止**把任何凭据写入 AsyncStorage 明文或自建文件。
 *
 * 因此本文件里**不会**出现 `@/shared/storage`（那是 AsyncStorage，且它自己就有凭据护栏，
 * 见到 `token`/`jwt` 这类 key 会直接抛）。用例也把这条写成源码断言。
 *
 * ## 为什么要有"内存镜像"
 * 请求层（`shared/api/request.js`）读 token 是**同步**的（`getToken()`），
 * 而 SecureStore 只有异步 API。所以：
 *   · 冷启动 / 登录 / 登出时用异步 API 读写**真源**；
 *   · 同时维护一份**内存镜像**给请求层同步读（`setTokenGetter` 注入的就是它）。
 */

import * as SecureStore from 'expo-secure-store';

/** SecureStore 的 key 只允许 `[A-Za-z0-9._-]` */
export const JWT_STORAGE_KEY = 'xmumdorm.jwt';

let memoryToken: string | null = null;
let revision = 0;

/**
 * 令牌变化的订阅（P2B-01 加）。
 *
 * 为什么需要它：未读角标要在**冷启动水合完成**后才知道该不该拉数据，而
 * `hydrateToken()` 是异步的 —— 页面 effect 只在挂载时跑一次，错过了这一次就永远拉不到。
 * ⛔ 不让未读那层去 import `SessionProvider`：四个一级 Tab 页在**没有 Provider** 的
 *    渲染里也要能跑（既有的切片用例就是这么渲染它们的）。
 */
const tokenListeners = new Set<(token: string | null) => void>();

function notifyTokenChanged(): void {
  for (const listener of tokenListeners) listener(memoryToken);
}

/** 订阅令牌变化（返回退订函数）。⛔ 生产代码只应有一处订阅者：未读真源 */
export function subscribeToken(listener: (token: string | null) => void): () => void {
  tokenListeners.add(listener);
  return () => {
    tokenListeners.delete(listener);
  };
}

/** 请求层用的**同步**读取器（⛔ 不要拿它当"是否已登录"的唯一依据，见 `session.tsx`） */
export function readTokenSync(): string | null {
  return memoryToken;
}

// Read only the backend's numeric id claim for cache partitioning. This is not
// authentication or permission checking. Credentials never enter a disk key.
export function tokenAccountId(value: string | null): string | null {
  if (value === null) return null;
  try {
    const payload = value.split('.')[1];
    if (!payload || payload.length > 8192) return null;
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    let buffer = 0;
    let bits = 0;
    let decoded = '';
    for (const char of payload.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '')) {
      const digit = alphabet.indexOf(char);
      if (digit < 0) return null;
      buffer = (buffer << 6) | digit;
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        decoded += String.fromCharCode((buffer >> bits) & 255);
      }
    }
    const { id } = JSON.parse(decoded) as { id?: unknown };
    return typeof id === 'number' && Number.isSafeInteger(id) && id > 0 ? String(id) : null;
  } catch { return null; }
}

/**
 * 冷启动水合：把 SecureStore 里的令牌灌进内存镜像。
 * ⛔ 失败一律当作"没有令牌"（SecureStore 在 Web/无原生环境下不可用）——**不抛**，
 *    否则会让根布局在启动时白屏。
 */
export async function hydrateToken(): Promise<string | null> {
  const start = revision;
  try {
    const stored = await SecureStore.getItemAsync(JWT_STORAGE_KEY);
    if (start !== revision) return memoryToken;
    memoryToken = stored || null;
  } catch {
    if (start !== revision) return memoryToken;
    memoryToken = null;
  }
  notifyTokenChanged();
  return memoryToken;
}

// 删除失败时用空值覆盖旧身份。迟到的补救不能清掉更新的会话。
async function removeStoredToken(start: number): Promise<void> {
  if (start !== revision) return;
  try {
    await SecureStore.deleteItemAsync(JWT_STORAGE_KEY);
  } catch {
    if (start !== revision) return;
    try {
      await SecureStore.setItemAsync(JWT_STORAGE_KEY, '');
    } catch {
      // 原生存储完全不可写时无法保证磁盘已清理。不要输出原生错误或明文备份。
    }
  }
}

/** 登录成功后写入（同时更新内存镜像，登录后的第一个请求就能带上它） */
export async function saveToken(token: string): Promise<void> {
  const start = ++revision;
  memoryToken = token;
  notifyTokenChanged();
  try {
    await SecureStore.setItemAsync(JWT_STORAGE_KEY, token);
  } catch {
    // 保留本次内存会话，但不能让上一个账号的凭据继续留在磁盘。
    await removeStoredToken(start);
  }
}

/** 登出 / 会话失效时清除（**先清内存**：清完立刻生效，⛔ 不给"清了一半"的中间态） */
export async function clearToken(): Promise<void> {
  const start = ++revision;
  memoryToken = null;
  notifyTokenChanged();
  await removeStoredToken(start);
}

/** 测试辅助：把镜像重置（生产代码不调用） */
export function resetTokenMirrorForTests(): void {
  memoryToken = null;
  notifyTokenChanged();
}
