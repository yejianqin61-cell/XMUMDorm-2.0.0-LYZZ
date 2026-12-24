import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import { resolvePushData } from '@/features/push/link';
import { disablePush, enablePush, readPushState, syncPush } from '@/features/push/registration';

const mockClient = {
  AndroidImportance: { DEFAULT: 3 },
  setNotificationChannelAsync: jest.fn(),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getDevicePushTokenAsync: jest.fn(),
};
jest.mock('@/features/notifications/client', () => ({ loadNotificationClient: async () => mockClient }));
const mockRegister = jest.fn();
const mockUnregister = jest.fn();
jest.mock('../../../shared/api/push', () => ({
  registerPushDevice: (...args: unknown[]) => mockRegister(...args),
  unregisterPushDevice: (...args: unknown[]) => mockUnregister(...args),
}));

const NOW = Date.parse('2027-01-01T00:00:00Z');
const data = (over: Record<string, unknown> = {}) => ({
  v: '1', event_id: 'e1', binding_id: 'b1', type: 'errand_taken', deep_link: 'errand', target_id: '7',
  expires_at: '2027-01-02T00:00:00Z', ...over,
});

beforeEach(async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  await AsyncStorage.clear();
  Object.values(mockClient).forEach((value) => { if (typeof value === 'function') (value as jest.Mock).mockReset(); });
  mockClient.getPermissionsAsync.mockResolvedValue({ granted: false });
  mockClient.requestPermissionsAsync.mockResolvedValue({ granted: true });
  mockClient.getDevicePushTokenAsync.mockResolvedValue({ data: 'device-token' });
  mockRegister.mockReset().mockResolvedValue({ binding_id: 'b1', revision: 1 });
  mockUnregister.mockReset().mockResolvedValue(null);
});

describe('issue 224 · 点击落地（spec §4.4）', () => {
  it.each([
    ['marketplace_chat', 'marketplace_thread', '/me/chat/7'],
    ['errand_taken', 'errand', '/errand/7'],
    ['activity_deadline_reminder', 'club_activity', '/clubs/activity/7'],
    ['class_reminder', 'class_meeting', '/tools/timetable'],
  ])('%s → %s', (type, deepLink, href) => {
    expect(resolvePushData(data({ type, deep_link: deepLink }), 'b1', NOW)).toEqual({ kind: 'open', href, eventId: 'e1' });
  });

  it.each([
    ['负数', { target_id: '-1' }], ['前导零', { target_id: '07' }], ['超大', { target_id: '99999999999999999' }],
    ['路径注入', { target_id: '7/../../me' }], ['组合不符', { deep_link: 'club_activity' }], ['未知版本', { v: '2' }],
    ['过期', { expires_at: '2026-12-31T00:00:00Z' }], ['原型链类型名', { type: 'constructor' }],
  ])('%s：只回消息列表', (_name, over) => {
    expect(resolvePushData(data(over), 'b1', NOW)).toEqual({ kind: 'mailbox', eventId: 'e1' });
  });

  it('换号或没有绑定：什么都不做', () => {
    expect(resolvePushData(data(), 'other', NOW)).toEqual({ kind: 'ignore' });
    expect(resolvePushData(data(), null, NOW)).toEqual({ kind: 'ignore' });
  });
});

describe('issue 224 · 授权与绑定（spec §4.1–4.2）', () => {
  it('对账从不弹授权框；没开启过就什么都不做', async () => {
    await syncPush(5, 'zh');
    expect(mockClient.requestPermissionsAsync).not.toHaveBeenCalled();
    expect(mockRegister).not.toHaveBeenCalled();
  });

  it('开启：建渠道后申请权限，绑定成功记下归属；关闭带更大的版本号解绑', async () => {
    await expect(enablePush(5, 'zh')).resolves.toBe('on');
    expect(mockRegister.mock.calls[0][1]).toMatchObject({ platform: 'android', device_token: 'device-token', revision: 1 });
    expect(await readPushState()).toMatchObject({ ownerId: 5, bindingId: 'b1' });
    await disablePush();
    expect(mockUnregister).toHaveBeenCalledWith(expect.any(String), 2);
    expect(await readPushState()).toMatchObject({ ownerId: null, bindingId: null });
    expect(await AsyncStorage.getItem('xmum:push:v1')).not.toContain('device-token');
  });

  it('拒绝授权、取令牌失败都不算开启；换号丢掉旧绑定', async () => {
    mockClient.requestPermissionsAsync.mockResolvedValueOnce({ granted: false });
    await expect(enablePush(5, 'zh')).resolves.toBe('denied');
    mockClient.getDevicePushTokenAsync.mockRejectedValueOnce(new Error('no firebase'));
    await expect(enablePush(5, 'zh')).resolves.toBe('failed');
    expect((await readPushState()).ownerId).toBeNull();
    await enablePush(5, 'zh');
    await syncPush(6, 'zh');
    expect(await readPushState()).toMatchObject({ ownerId: null, bindingId: null });
  });
});
