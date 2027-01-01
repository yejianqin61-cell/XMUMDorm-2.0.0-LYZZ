'use strict';
/**
 * 防猜密码。核对密码很占 CPU，必须先挡住（2027-01-01 一千多个 IP 轮流猜，按 IP 限流挡不住，全站卡顿）。
 * 平时不打扰；同一账号连续输错，或全站短时间大量输错时，要先过人机验证。
 * 计数在内存里，重启清零。没配人机验证时不启用。
 */
const { captchaSiteKey, checkCaptcha } = require('./captcha');
const { record } = require('./attackAlert');

const ACCOUNT_FAILS = 5;
const ACCOUNT_WINDOW_MS = 15 * 60 * 1000;
const SITE_FAILS = 30; // 每分钟；平时全站一小时也没有这么多
const SITE_WINDOW_MS = 60 * 1000;
const ALERT_MS = 15 * 60 * 1000;
const MAX_ACCOUNTS = 10000;

function createLoginGuard({ now = Date.now } = {}) {
  const accounts = new Map();
  let site = { count: 0, until: 0 };
  let alertUntil = 0;

  const keyOf = (identifier) => String(identifier ?? '').trim().toLowerCase().replace(/@xmu\.edu\.my$/, '').slice(0, 100);

  function countSite(ip) {
    record('login', ip);
    const t = now();
    if (t >= site.until) site = { count: 0, until: t + SITE_WINDOW_MS };
    site.count += 1;
    if (site.count < SITE_FAILS) return;
    if (t >= alertUntil) console.warn('[login-guard] 全站大量登录失败，登录要先过人机验证');
    alertUntil = t + ALERT_MS;
  }

  function accountLocked(key) {
    const entry = accounts.get(key);
    return Boolean(entry && now() < entry.until && entry.count >= ACCOUNT_FAILS);
  }

  return {
    /** 不能继续时已经回了响应，返回 false */
    async pass(req, res, identifier) {
      if (!captchaSiteKey()) return true;
      if (now() >= alertUntil && !accountLocked(keyOf(identifier))) return true;
      const result = await checkCaptcha(req.body?.captcha_token);
      if (result === 'ok') return true;
      if (result === 'unavailable') {
        res.status(503).json({ status: -1, code: 'CAPTCHA_UNAVAILABLE', message: '人机验证暂时不可用，请稍后再试 / Security check unavailable. Try again later.' });
        return false;
      }
      countSite(req.ip); // 攻击没停就一直保持
      res.status(400).json({ status: -1, code: 'CAPTCHA', message: '请先完成人机验证，看不到就刷新页面或更新 App / Complete the security check first. Refresh or update the app if you do not see it.' });
      return false;
    },
    fail(identifier, ip) {
      countSite(ip);
      const key = keyOf(identifier);
      const t = now();
      const entry = accounts.get(key);
      if (entry && t < entry.until) {
        entry.count += 1;
        return;
      }
      if (accounts.size >= MAX_ACCOUNTS) {
        for (const [k, v] of accounts) if (t >= v.until) accounts.delete(k);
        if (accounts.size >= MAX_ACCOUNTS) accounts.delete(accounts.keys().next().value);
      }
      accounts.set(key, { count: 1, until: t + ACCOUNT_WINDOW_MS });
    },
    success(identifier) {
      accounts.delete(keyOf(identifier));
    },
  };
}

module.exports = { ACCOUNT_FAILS, ACCOUNT_WINDOW_MS, SITE_FAILS, ALERT_MS, createLoginGuard };
