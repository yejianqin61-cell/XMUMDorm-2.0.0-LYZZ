/**
 * 苹果推送（#242），直连 APNs HTTP/2，不经 Firebase 和 Expo。
 *
 * - 需要 APNS_AUTH_KEY（.p8 内容）、APNS_KEY_ID、APNS_TEAM_ID；缺一项就当未配置。
 * - 默认发正式环境（TestFlight 与商店包）；开发签名的包要设 APNS_SANDBOX=1。
 * - 只有 410 Unregistered 才停用设备令牌。BadDeviceToken 也可能是环境配错，停用会误伤。
 */
const http2 = require('http2');
const jwt = require('jsonwebtoken');
const { payloadData, localized } = require('./pushPayload');

const DEFAULT_BUNDLE_ID = 'com.xmumdorm.app';
// Apple 要求凭证 20–60 分钟换一次
const TOKEN_TTL_MS = 50 * 60 * 1000;
const TIMEOUT_MS = 10_000;

let cachedToken = null;
let cachedSession = null;

function config() {
  const { APNS_AUTH_KEY, APNS_KEY_ID, APNS_TEAM_ID, APNS_BUNDLE_ID, APNS_SANDBOX } = process.env;
  if (!APNS_AUTH_KEY || !APNS_KEY_ID || !APNS_TEAM_ID) return null;
  return {
    // 环境变量里常把换行写成 \n
    key: APNS_AUTH_KEY.replace(/\\n/g, '\n'),
    keyId: APNS_KEY_ID,
    teamId: APNS_TEAM_ID,
    topic: APNS_BUNDLE_ID || DEFAULT_BUNDLE_ID,
    origin: APNS_SANDBOX === '1' ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com',
  };
}

function providerToken({ key, keyId, teamId }) {
  const id = `${teamId}:${keyId}`;
  if (cachedToken && cachedToken.id === id && Date.now() - cachedToken.at < TOKEN_TTL_MS) return cachedToken.value;
  const value = jwt.sign({ iss: teamId }, key, { algorithm: 'ES256', keyid: keyId });
  cachedToken = { id, value, at: Date.now() };
  return value;
}

function session(origin) {
  if (cachedSession && cachedSession.origin === origin && !cachedSession.value.closed && !cachedSession.value.destroyed) {
    return cachedSession.value;
  }
  const value = http2.connect(origin);
  const forget = () => {
    if (cachedSession?.value === value) cachedSession = null;
  };
  value.on('error', forget);
  value.on('close', forget);
  value.on('goaway', forget);
  value.unref();
  cachedSession = { origin, value };
  return value;
}

/** expo-notifications 在 iOS 上从 userInfo.body 读远端推送的 data，所以自定义字典叫 body。 */
function buildMessage({ token, bindingId, locale }, event) {
  const aps = { alert: { title: 'XMUMDorm', body: localized(event, locale) }, sound: 'default' };
  if (Number.isSafeInteger(event.badge) && event.badge >= 0) aps.badge = event.badge;
  const data = payloadData(bindingId, event);
  const headers = {
    'apns-push-type': 'alert',
    'apns-priority': '10',
    'apns-expiration': String(Math.floor(Date.parse(data.expires_at) / 1000)),
  };
  if (event.collapseKey) headers['apns-collapse-id'] = String(event.collapseKey).slice(0, 64);
  return { token, headers, payload: { aps, body: data } };
}

function post({ origin, topic }, authorization, { token, headers, payload }) {
  return new Promise((resolve, reject) => {
    const stream = session(origin).request({
      ':method': 'POST',
      ':path': `/3/device/${encodeURIComponent(token)}`,
      authorization,
      'apns-topic': topic,
      ...headers,
    });
    let status = 0;
    let body = '';
    stream.setEncoding('utf8');
    stream.on('response', (response) => { status = response[':status']; });
    stream.on('data', (chunk) => { body += chunk; });
    stream.on('end', () => {
      let reason = '';
      try { reason = JSON.parse(body || '{}').reason || ''; } catch { /* 非 JSON 的错误页 */ }
      resolve({ status, reason });
    });
    stream.on('error', reject);
    stream.setTimeout(TIMEOUT_MS, () => {
      stream.close();
      reject(new Error('超时'));
    });
    stream.end(JSON.stringify(payload));
  });
}

/** @returns {Promise<'sent'|'invalid'|'retry'|'dropped'>} 永不抛错；日志里不出现令牌 */
async function send(settings, message) {
  let authorization;
  try {
    authorization = `bearer ${providerToken(settings)}`;
  } catch (error) {
    console.warn('[apns] 私钥无法签名:', error.message);
    return 'dropped';
  }
  try {
    const { status, reason } = await post(settings, authorization, message);
    if (status === 200) return 'sent';
    if (status === 410) return 'invalid';
    if (status === 403 && reason === 'ExpiredProviderToken') {
      cachedToken = null;
      return 'retry';
    }
    if (status === 429 || status >= 500) return 'retry';
    console.warn('[apns] 被拒绝', status, reason);
    return 'dropped';
  } catch (error) {
    console.warn('[apns] 请求失败:', error.message);
    return 'retry';
  }
}

/** 测试用：丢掉缓存的凭证与连接 */
function reset() {
  cachedToken = null;
  cachedSession?.value.close();
  cachedSession = null;
}

module.exports = { config, buildMessage, send, reset };
