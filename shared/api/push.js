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

/** 本机课前提醒排到了什么时候，远端只补之后的场次（#225） */
export function reportClassCoverage(installationId, coveredUntil) {
  return put(`/api/push/devices/${encodeURIComponent(installationId)}/class-coverage`, { covered_until: coveredUntil });
}

/** 按类别静音（#227）：`{ muted: ['chat','errand','activity','class'] 的子集 }` */
export function getPushPreferences() {
  return get('/api/push/preferences');
}

export function setPushMuted(category, muted) {
  return put('/api/push/preferences', { category, muted });
}

export function unregisterPushDevice(installationId, revision) {
  return del(`/api/push/devices/${encodeURIComponent(installationId)}?revision=${encodeURIComponent(revision)}`);
}
