/** 上架前提：受限和用不到的权限不进包，交友入口关着。 */
import * as React from 'react';

import { renderApp } from './helpers/renderApp';
import { NotificationSettingsSection } from '@/features/notifications/NotificationSettingsSection';
import { notificationPermission } from '@/features/notifications/permissions';
import { DATING_ENABLED } from '@/features/date/enabled';
import { waitFor } from '@testing-library/react-native';

const app = require('../../app.json').expo;

it('权限清单符合 Play 要求', () => {
  expect(app.android.permissions).toEqual(['android.permission.SCHEDULE_EXACT_ALARM']);
  expect(app.android.blockedPermissions).toContain('android.permission.SYSTEM_ALERT_WINDOW');
  const audio = app.plugins.find((plugin: unknown) => Array.isArray(plugin) && plugin[0] === 'expo-audio');
  expect(audio[1].enableBackgroundPlayback).toBe(false);
});

it('首个商店版本不开交友', () => {
  expect(DATING_ENABLED).toBe(false);
});

it('通知开着但没给「闹钟和提醒」时给出入口', async () => {
  jest.spyOn(notificationPermission, 'read').mockResolvedValue('granted');
  jest.spyOn(notificationPermission, 'readExactAlarm').mockResolvedValue(false);
  const view = await renderApp(<NotificationSettingsSection />);
  await waitFor(() => expect(view.getByTestId('settings-notifications-exact-alarm')).toBeTruthy());
});
