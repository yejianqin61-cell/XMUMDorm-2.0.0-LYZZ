/** #242：iOS 也能开启推送绑定（拿到的是 APNs 设备令牌）。 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { enablePush, pushSupported, readPushState } from '@/features/push/registration';

const mockClient = {
  AndroidImportance: { DEFAULT: 3 },
  IosAuthorizationStatus: { AUTHORIZED: 2, PROVISIONAL: 3, EPHEMERAL: 4 },
  setNotificationChannelAsync: jest.fn(),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getDevicePushTokenAsync: jest.fn(),
};
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@/features/notifications/client', () => ({ loadNotificationClient: async () => mockClient }));
const mockRegister = jest.fn();
jest.mock('../../../../shared/api/push', () => ({
  registerPushDevice: (...args: unknown[]) => mockRegister(...args),
  unregisterPushDevice: jest.fn(),
}));

beforeEach(async () => {
  await AsyncStorage.clear();
  mockClient.setNotificationChannelAsync.mockReset();
  mockClient.getPermissionsAsync.mockReset().mockResolvedValue({ granted: false });
  mockClient.requestPermissionsAsync.mockReset().mockResolvedValue({ granted: true });
  mockClient.getDevicePushTokenAsync.mockReset().mockResolvedValue({ type: 'ios', data: 'apns-hex' });
  mockRegister.mockReset().mockResolvedValue({ binding_id: 'b1', revision: 1 });
});

it('以 ios 平台上报 APNs 令牌，不建安卓渠道', async () => {
  expect(pushSupported()).toBe(true);
  await expect(enablePush(5, 'zh')).resolves.toBe('on');
  expect(mockRegister.mock.calls[0][1]).toMatchObject({ platform: 'ios', device_token: 'apns-hex' });
  expect(mockClient.setNotificationChannelAsync).not.toHaveBeenCalled();
  expect(await readPushState()).toMatchObject({ ownerId: 5, bindingId: 'b1' });
});

it('临时授权也算已授权', async () => {
  mockClient.requestPermissionsAsync.mockResolvedValueOnce({ granted: false, ios: { status: 3 } });
  await expect(enablePush(5, 'zh')).resolves.toBe('on');
});

it('系统拒绝就不取令牌', async () => {
  mockClient.requestPermissionsAsync.mockResolvedValueOnce({ granted: false, ios: { status: 1 } });
  await expect(enablePush(5, 'zh')).resolves.toBe('denied');
  expect(mockClient.getDevicePushTokenAsync).not.toHaveBeenCalled();
});
