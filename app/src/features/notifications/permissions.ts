import {Linking, Platform} from 'react-native';
import type * as Notifications from 'expo-notifications';
import {loadNotificationClient, type NotificationClient} from './client';

export type NotificationPermission = 'granted' | 'denied' | 'undetermined' | 'unavailable';

export const REMINDER_CHANNEL_ID = 'reminders';
const CHANNEL_NAME = 'Reminders';

export function readStatus(status: Notifications.NotificationPermissionsStatus, client: NotificationClient): NotificationPermission {
  if (status.granted) return 'granted';
  if (Platform.OS === 'ios') {
    const value = status.ios?.status;
    if (value === client.IosAuthorizationStatus.AUTHORIZED ||
      value === client.IosAuthorizationStatus.PROVISIONAL ||
      value === client.IosAuthorizationStatus.EPHEMERAL) return 'granted';
  }
  return status.canAskAgain ? 'undetermined' : 'denied';
}

async function ensureAndroidChannel(client: NotificationClient): Promise<void> {
  if (Platform.OS !== 'android') return;
  await client.setNotificationChannelAsync(REMINDER_CHANNEL_ID, {
    name: CHANNEL_NAME,
    importance: client.AndroidImportance.DEFAULT,
  });
}

/** The only App boundary for notification consent; the reminder domain schedules after consent. */
export const notificationPermission = {
  async read(): Promise<NotificationPermission> {
    const client = await loadNotificationClient();
    if (!client) return 'unavailable';
    await ensureAndroidChannel(client);
    return readStatus(await client.getPermissionsAsync(), client);
  },
  async request(): Promise<NotificationPermission> {
    const client = await loadNotificationClient();
    if (!client) return 'unavailable';
    await ensureAndroidChannel(client);
    return readStatus(await client.requestPermissionsAsync(), client);
  },
  /**
   * 安卓 14 起「闹钟和提醒」默认关闭，没开时系统会把提醒往后挪。
   * `false` = 需要用户去开；`true` / `null`（不适用、读不到）都不用提示。
   */
  async readExactAlarm(): Promise<boolean | null> {
    if (Platform.OS !== 'android') return null;
    try {
      const client = await loadNotificationClient();
      return client ? (await client.getExactAlarmPermissionsAsync()).granted : null;
    } catch {
      return null;
    }
  },
  async requestExactAlarm(): Promise<void> {
    try {
      const client = await loadNotificationClient();
      await client?.requestExactAlarmPermissionsAsync();
    } catch {
      await Linking.openSettings();
    }
  },
  async openSettings(): Promise<void> {
    await Linking.openSettings();
  },
};
