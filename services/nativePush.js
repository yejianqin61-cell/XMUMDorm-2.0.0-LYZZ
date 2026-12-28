/**
 * 原生推送（#223）。契约见 docs/specs/消息/原生推送.md §4.2–4.3。
 *
 * - 设备令牌加密存库（AES-256-GCM），日志与响应里绝不出现。
 * - Android 走 FCM，iOS 直连 APNs（#242，见 services/apns.js）；哪个通道没配置就跳过哪个平台。
 * - 每次投递（含重试）前重新读绑定：撤销、注销之后排队中的任务自然作废。
 * - 两个通道都没配时发送返回 { sent: 0, skipped: 'unconfigured' }，不影响业务。
 */
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { query, pool } = require('../database');
const { getJwtSecret } = require('../utils/jwtSecret');
const apns = require('./apns');
const { payloadData, localized } = require('./pushPayload');

const LEASE_DAYS = 30;
const PLATFORMS = ['android', 'ios'];
const RETRY_DELAYS_MS = [5_000, 30_000, 120_000];

/* ---------- 令牌加密 ---------- */

function encryptionKey() {
  const secret = process.env.PUSH_TOKEN_KEY || getJwtSecret();
  return crypto.createHash('sha256').update(`push-token:${secret}`).digest();
}

function encryptToken(token) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const body = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
}

function decryptToken(value) {
  try {
    const raw = Buffer.from(value, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

/* ---------- 绑定 ---------- */

const text = (value, max) => (typeof value === 'string' && value.trim() && value.length <= max ? value.trim() : null);
const toRevision = (value) => {
  const n = typeof value === 'string' && /^[1-9]\d*$/.test(value) ? Number(value) : value;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};
const validInstallation = (id) => typeof id === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(id);

const CONFLICT = { error: { http: 409, code: 'STALE_REVISION', message: '设备绑定版本过旧' } };
const INVALID = { error: { http: 400, code: 'INVALID_DEVICE', message: '设备信息不完整或不合法' } };

async function inTransaction(work) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await work(async (sql, params) => (await conn.execute(sql, params))[0]);
    await conn.commit();
    return result;
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
}

const findDevice = async (run, installationId) =>
  (await run('SELECT * FROM push_devices WHERE installation_id = ? FOR UPDATE', [installationId]))[0];

async function registerDevice(userId, installationId, input = {}) {
  const platform = PLATFORMS.includes(input.platform) ? input.platform : null;
  const token = text(input.device_token, 4096);
  const appVersion = text(input.app_version, 32);
  const locale = text(input.locale, 16);
  const revision = toRevision(input.revision);
  if (!validInstallation(installationId) || !platform || !token || !appVersion || !locale || !revision) return INVALID;
  const tokenHash = hashToken(token);

  return inTransaction(async (run) => {
    const row = await findDevice(run, installationId);
    const sameOwnerAndToken =
      row && !row.revoked_at && Number(row.user_id) === Number(userId) && row.platform === platform && row.token_hash === tokenHash;
    if (row) {
      const current = Number(row.revision);
      if (revision < current) return CONFLICT;
      if (revision === current && !(sameOwnerAndToken && row.app_version === appVersion && row.locale === locale)) return CONFLICT;
    }
    const bindingId = sameOwnerAndToken ? row.binding_id : crypto.randomBytes(16).toString('hex');

    // 换号：上一个账号的本机提醒覆盖范围不能沿用
    if (row && Number(row.user_id) !== Number(userId)) {
      await run('UPDATE push_devices SET class_local_until = NULL WHERE installation_id = ?', [installationId])
        .catch((error) => { if (error.code !== 'ER_BAD_FIELD_ERROR') throw error; });
    }
    // 同一平台令牌只保留一个归属（重装、换号）
    await run(
      `UPDATE push_devices SET token_enc = NULL, token_hash = NULL, revoked_at = NOW()
        WHERE platform = ? AND token_hash = ? AND installation_id <> ?`,
      [platform, tokenHash, installationId]
    );
    await run(
      `INSERT INTO push_devices
         (installation_id, user_id, platform, token_enc, token_hash, binding_id, app_version, locale, revision, revoked_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, DATE_ADD(NOW(), INTERVAL ${LEASE_DAYS} DAY))
       ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), platform = VALUES(platform), token_enc = VALUES(token_enc),
         token_hash = VALUES(token_hash), binding_id = VALUES(binding_id), app_version = VALUES(app_version),
         locale = VALUES(locale), revision = VALUES(revision), revoked_at = NULL, expires_at = VALUES(expires_at)`,
      [installationId, userId, platform, encryptToken(token), tokenHash, bindingId, appVersion, locale, revision]
    );
    return { bindingId, revision };
  });
}

/** 只撤销本人这个安装；没有绑定时也记下版本号，挡住晚到的旧注册。 */
async function revokeDevice(userId, installationId, revisionInput) {
  const revision = toRevision(revisionInput);
  if (!validInstallation(installationId) || !revision) return INVALID;
  return inTransaction(async (run) => {
    const row = await findDevice(run, installationId);
    if (!row) {
      await run(
        `INSERT INTO push_devices (installation_id, user_id, platform, binding_id, revision, revoked_at)
         VALUES (?, ?, '', ?, ?, NOW())`,
        [installationId, userId, crypto.randomBytes(16).toString('hex'), revision]
      );
      return {};
    }
    if (Number(row.user_id) !== Number(userId)) return {};
    if (revision < Number(row.revision)) return CONFLICT;
    await run(
      'UPDATE push_devices SET token_enc = NULL, token_hash = NULL, revoked_at = NOW(), revision = ? WHERE installation_id = ?',
      [revision, installationId]
    );
    return {};
  });
}

/** App 上报本机课前提醒排到了什么时候（#225）：远端只补之后的场次 */
async function setClassCoverage(userId, installationId, coveredUntil) {
  const at = typeof coveredUntil === 'string' ? Date.parse(coveredUntil) : NaN;
  if (!validInstallation(installationId) || !Number.isFinite(at)) return INVALID;
  await query(
    'UPDATE push_devices SET class_local_until = ? WHERE installation_id = ? AND user_id = ? AND revoked_at IS NULL',
    [new Date(at), installationId, userId]
  );
  return {};
}

/* ---------- 按类别静音（#227） ---------- */

/** 推送类型 → 用户可关的类别 */
const MUTE_CATEGORY = {
  marketplace_chat: 'chat',
  errand_taken: 'errand',
  activity_deadline_reminder: 'activity',
  class_reminder: 'class',
};
const CATEGORIES = Object.values(MUTE_CATEGORY);

async function listMuted(userId) {
  try {
    const rows = await query('SELECT category FROM push_mutes WHERE user_id = ?', [userId]);
    return (rows || []).map((row) => row.category).filter((c) => CATEGORIES.includes(c));
  } catch (error) {
    // 迁移 092 之前没有这张表：谁都没静音
    if (error.code === 'ER_NO_SUCH_TABLE') return [];
    throw error;
  }
}

async function setMuted(userId, category, muted) {
  if (!CATEGORIES.includes(category) || typeof muted !== 'boolean') return INVALID;
  if (muted) await query('INSERT IGNORE INTO push_mutes (user_id, category) VALUES (?, ?)', [userId, category]);
  else await query('DELETE FROM push_mutes WHERE user_id = ? AND category = ?', [userId, category]);
  return {};
}

/* ---------- 载荷 ---------- */

/** §4.3 的逻辑载荷 → FCM HTTP v1 消息。data 全是字符串。 */
function buildFcmMessage({ token, bindingId, locale }, event) {
  const data = payloadData(bindingId, event);
  const ttl = Math.max(0, Math.floor((Date.parse(data.expires_at) - Date.now()) / 1000));
  const android = {
    ttl: `${ttl}s`,
    notification: { channel_id: 'messages', sound: 'default' },
  };
  if (event.collapseKey) android.collapse_key = `${event.collapseKey}`;
  if (Number.isSafeInteger(event.badge) && event.badge >= 0) android.notification.notification_count = event.badge;
  return { token, notification: { title: 'XMUMDorm', body: localized(event, locale) }, data, android };
}

/* ---------- FCM ---------- */

let cachedAccessToken = null;

function serviceAccount() {
  try {
    const account = JSON.parse(process.env.FCM_SERVICE_ACCOUNT_JSON || '');
    return account.project_id && account.client_email && account.private_key ? account : null;
  } catch {
    return null;
  }
}

async function accessToken(account) {
  const now = Math.floor(Date.now() / 1000);
  if (cachedAccessToken && cachedAccessToken.email === account.client_email && cachedAccessToken.exp > now + 60) {
    return cachedAccessToken.value;
  }
  const assertion = jwt.sign(
    { scope: 'https://www.googleapis.com/auth/firebase.messaging' },
    account.private_key,
    { algorithm: 'RS256', issuer: account.client_email, audience: 'https://oauth2.googleapis.com/token', expiresIn: 3600 }
  );
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) throw new Error(`FCM 授权失败 ${res.status}`);
  cachedAccessToken = { email: account.client_email, value: body.access_token, exp: now + Number(body.expires_in || 3600) };
  return body.access_token;
}

/** @returns {'sent'|'invalid'|'retry'|'dropped'} */
async function postToFcm(account, message) {
  try {
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${await accessToken(account)}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message }),
    });
    if (res.ok) return 'sent';
    const body = await res.json().catch(() => ({}));
    const codes = (body?.error?.details || []).map((d) => d.errorCode);
    if (res.status === 404 || codes.includes('UNREGISTERED')) return 'invalid';
    if (res.status === 429 || res.status >= 500) return 'retry';
    console.warn('[native-push] FCM 拒绝', res.status, codes.join(','));
    return 'dropped';
  } catch (error) {
    console.warn('[native-push] FCM 请求失败:', error.message);
    return 'retry';
  }
}

const liveDevice = async (installationId, userId) =>
  (
    await query(
      `SELECT installation_id, platform, token_enc, token_hash, binding_id, locale FROM push_devices
        WHERE installation_id = ? AND user_id = ? AND revoked_at IS NULL AND expires_at > NOW() LIMIT 1`,
      [installationId, userId]
    )
  )?.[0];

/** 已配置的通道：平台 → 把事件发给一个设备 */
function channels() {
  const out = {};
  const account = serviceAccount();
  if (account) out.android = (target, event) => postToFcm(account, buildFcmMessage(target, event));
  const apple = apns.config();
  if (apple) out.ios = (target, event) => apns.send(apple, apns.buildMessage(target, event));
  return out;
}

async function deliver(send, userId, installationId, event, attempt) {
  if (Date.parse(event.expiresAt) <= Date.now()) return 'expired';
  const device = await liveDevice(installationId, userId);
  if (!device) return 'revoked';
  const post = send[device.platform];
  if (!post) return 'dropped';
  const token = decryptToken(device.token_enc);
  if (!token) return 'revoked';
  const outcome = await post({ token, bindingId: device.binding_id, locale: device.locale }, event);
  if (outcome === 'invalid') {
    // 只停用这一版令牌：期间换过令牌的话不受影响
    await query(
      `UPDATE push_devices SET token_enc = NULL, token_hash = NULL, revoked_at = NOW()
        WHERE installation_id = ? AND token_hash = ?`,
      [installationId, device.token_hash]
    );
  }
  if (outcome === 'retry' && attempt < RETRY_DELAYS_MS.length) {
    const timer = setTimeout(() => {
      deliver(send, userId, installationId, event, attempt + 1).catch((e) => console.warn('[native-push] 重试失败:', e.message));
    }, RETRY_DELAYS_MS[attempt]);
    timer.unref?.();
  }
  return outcome;
}

/**
 * 给一个用户的全部设备发一条事件。永不抛错（推送失败不能回滚业务）。
 * event: { eventId, type, deepLink, targetId, body:{zh,en}, expiresAt, notificationId?, commentId?, badge?, collapseKey? }
 */
async function sendToUser(userId, event, only = {}) {
  const send = channels();
  const platforms = Object.keys(send);
  if (!platforms.length) return { sent: 0, skipped: 'unconfigured' };
  try {
    if ((await listMuted(userId)).includes(MUTE_CATEGORY[event.type])) return { sent: 0, skipped: 'muted' };
    const rows = await query(
      `SELECT installation_id FROM push_devices
        WHERE user_id = ? AND platform IN (${platforms.map(() => '?').join(', ')})
          AND revoked_at IS NULL AND expires_at > NOW()`,
      [userId, ...platforms]
    );
    let sent = 0;
    for (const row of rows || []) {
      if (only.installationId && row.installation_id !== only.installationId) continue;
      if ((await deliver(send, userId, row.installation_id, event, 0)) === 'sent') sent += 1;
    }
    return { sent };
  } catch (error) {
    console.warn('[native-push] 发送失败:', error.message);
    return { sent: 0, skipped: 'error' };
  }
}

module.exports = { listMuted, setMuted, registerDevice, revokeDevice, setClassCoverage, sendToUser, buildFcmMessage, encryptToken, decryptToken };
