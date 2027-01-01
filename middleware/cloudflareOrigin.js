'use strict';
/**
 * 后端放在 Cloudflare 后面时用。Cloudflare 转发时带上密钥头，只有密钥对得上才信它传来的用户 IP。
 * - CF_ORIGIN_SECRET：和 Cloudflare 规则里填的一致；没配就完全不启用
 * - CF_ONLY=1：不带密钥的请求一律拒绝（堵住直连 Railway 地址）。旧版 App 直连，更新完再开
 */
const { createHash, timingSafeEqual } = require('node:crypto');
const { isIP } = require('node:net');

const SECRET_HEADER = 'x-origin-secret';
// 这些是 Railway 探测、收信、支付通知和内部服务直接打过来的，各自有校验，不经过 Cloudflare
const DIRECT_PATHS = /^\/(health$|internal\/|api\/inbound\/|api\/md-pay\/(codepay\/notify|dodo\/webhook)$)/;

const digest = (value) => createHash('sha256').update(String(value)).digest();

function createCloudflareOrigin({ secret = process.env.CF_ORIGIN_SECRET, only = process.env.CF_ONLY === '1' } = {}) {
  const expected = String(secret || '').trim();
  if (!expected) {
    if (only) console.error('[cloudflare] 开了 CF_ONLY 但没配 CF_ORIGIN_SECRET，不生效');
    return (req, res, next) => next();
  }
  const expectedDigest = digest(expected);
  return (req, res, next) => {
    if (timingSafeEqual(digest(req.get(SECRET_HEADER) || ''), expectedDigest)) {
      if (req.path === '/health') res.set('X-Origin-Verified', '1'); // 开 CF_ONLY 前用它确认两边密钥一致
      const ip = String(req.get('cf-connecting-ip') || '').trim();
      if (isIP(ip)) Object.defineProperty(req, 'ip', { value: ip, configurable: true });
      return next();
    }
    if (only && !DIRECT_PATHS.test(req.path)) return res.status(403).end();
    return next();
  };
}

module.exports = { SECRET_HEADER, createCloudflareOrigin };
