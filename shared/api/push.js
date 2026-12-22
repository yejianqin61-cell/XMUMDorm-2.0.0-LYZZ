import { del, get, post, put } from './request';

export function getPushVapidPublicKey() {
  return get('/api/push/vapid-public-key', { skipAuth: true });
}

/** subscription: PushSubscription.toJSON() */
export function subscribePush(subscription) {
  return post('/api/push/subscribe', subscription);
}

export function unsubscribePushEndpoint(endpoint) {
  return post('/api/push/unsubscribe', { endpoint });
}

export function testPushNotification() {
  return post('/api/push/test', {});
}

/** 原生设备绑定（#223）。 */
export function registerPushDevice(installationId, body) {
  return put(`/api/push/devices/${encodeURIComponent(installationId)}`, body);
}

export function unregisterPushDevice(installationId, revision) {
  return del(`/api/push/devices/${encodeURIComponent(installationId)}?revision=${encodeURIComponent(revision)}`);
}
