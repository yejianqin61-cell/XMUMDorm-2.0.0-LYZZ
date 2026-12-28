/**
 * 签到页常驻（issue 183）。
 * 签到系统把登录令牌放在 `sessionStorage`，WebView 一卸载就丢。这里让同一个 WebView
 * 活到 App 退出；⛔ 不读、不存任何校方凭据（宪法 4.1.2）。
 */
import * as React from 'react';

export type CheckinState = { mounted: boolean; visible: boolean };

let state: CheckinState = { mounted: false, visible: false };
const listeners = new Set<() => void>();
const set = (next: CheckinState) => {
  if (next.mounted === state.mounted && next.visible === state.visible) return;
  state = next;
  listeners.forEach((listener) => listener());
};

export const checkinKeepAlive = {
  get: () => state,
  show: () => set({ mounted: true, visible: true }),
  /** 只藏起来，页面与它的 `sessionStorage` 还在 */
  hide: () => set({ ...state, visible: false }),
  /** 丢掉整个页面：清除校方会话、App 账号退出时 */
  reset: () => set({ mounted: false, visible: false }),
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export function useCheckinKeepAlive(): CheckinState {
  return React.useSyncExternalStore(subscribe, checkinKeepAlive.get, checkinKeepAlive.get);
}
