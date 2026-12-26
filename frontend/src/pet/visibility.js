import { useSyncExternalStore } from 'react';

// 站娘（桌宠）是否显示：默认不显示，只有用户主动打开过（存 'false' = 未隐藏）才显示。
// 沿用旧键名，之前手动唤回过的人保持显示。
export const HIDDEN_KEY = 'dorm-pet-hidden';

const listeners = new Set();
// localStorage 不可用（隐私模式等）时，开关只在本页生效
let memory = null;

export function isPetVisible() {
  try {
    const saved = window.localStorage.getItem(HIDDEN_KEY);
    if (saved !== null) return saved === 'false';
  } catch { /* 读不到就看本页的选择 */ }
  return memory === true;
}

export function setPetVisible(visible) {
  memory = visible;
  try {
    window.localStorage.setItem(HIDDEN_KEY, visible ? 'false' : 'true');
  } catch { /* 存不进去：仅本页生效 */ }
  listeners.forEach((notify) => notify());
}

export function subscribePetVisible(notify) {
  listeners.add(notify);
  window.addEventListener('storage', notify); // 其他标签页改了开关
  return () => {
    listeners.delete(notify);
    window.removeEventListener('storage', notify);
  };
}

export const usePetVisible = () => useSyncExternalStore(subscribePetVisible, isPetVisible);
