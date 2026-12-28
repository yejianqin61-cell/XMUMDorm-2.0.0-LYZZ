/**
 * 看过的公告 / 作业 / 文件夹正文：先显示上次的，再到学校页面取新的。
 * 键放在 Moodle 快照的前缀下，所以「清除 Moodle 数据」、换账号时会一起删掉。
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { enqueueMoodleStorage, moodleStorageEpoch, SNAPSHOT_PREFIX, subscribeMoodleInvalidation } from './cache';
import { projectMoodleDetail, type MoodleDetail } from './detail';

const LIMIT = 60;
let owner: number | null = null;
/** 插入顺序 = 最近看过的在后 */
let details = new Map<string, MoodleDetail>();
subscribeMoodleInvalidation((kind) => { if (kind === 'cleared') { owner = null; details = new Map(); } });

const keyOf = (userId: number) => `${SNAPSHOT_PREFIX}detail:${userId}`;

export async function loadMoodleDetails(userId: number): Promise<void> {
  if (owner === userId) return;
  const epoch = moodleStorageEpoch();
  const raw = await enqueueMoodleStorage(() => AsyncStorage.getItem(keyOf(userId)), null);
  if (epoch !== moodleStorageEpoch() || owner === userId) return;
  const loaded = new Map<string, MoodleDetail>();
  try {
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    for (const item of Array.isArray(list) ? list : []) {
      const detail = projectMoodleDetail(item);
      if (detail) loaded.set(detail.url, detail);
    }
  } catch { /* 坏数据当作没有缓存 */ }
  owner = userId; details = loaded;
}

export function cachedMoodleDetail(url: string): MoodleDetail | null { return details.get(url) ?? null; }

export function rememberMoodleDetail(userId: number, detail: MoodleDetail): void {
  if (owner !== userId) { owner = userId; details = new Map(); }
  details.delete(detail.url);
  details.set(detail.url, detail);
  while (details.size > LIMIT) details.delete(details.keys().next().value as string);
  const payload = JSON.stringify([...details.values()]), epoch = moodleStorageEpoch();
  void enqueueMoodleStorage(async () => {
    if (epoch === moodleStorageEpoch()) await AsyncStorage.setItem(keyOf(userId), payload);
  }, undefined);
}
