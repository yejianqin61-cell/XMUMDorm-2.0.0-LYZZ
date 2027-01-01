'use strict';
/** Cloudflare Turnstile 人机验证：发验证码前核对。两个密钥都配了才启用。 */
const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const TIMEOUT_MS = 8000;

const env = (name) => String(process.env[name] || '').trim();
/** 页面显示验证框要用的公开 key；没启用时是空字符串 */
const captchaSiteKey = () => (env('TURNSTILE_SECRET_KEY') ? env('TURNSTILE_SITE_KEY') : '');

/** 返回 'ok' | 'failed'（没做或没通过）| 'unavailable'（连不上 Cloudflare 或密钥填错，此时不放行） */
async function checkCaptcha(token) {
  if (!captchaSiteKey()) return 'ok';
  if (typeof token !== 'string' || !token || token.length > 2048) return 'failed';
  try {
    const res = await fetch(VERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: env('TURNSTILE_SECRET_KEY'), response: token }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const data = await res.json();
    if (data.success === true) return 'ok';
    const codes = Array.isArray(data['error-codes']) ? data['error-codes'] : [];
    if (codes.some((code) => /secret|internal-error|bad-request/.test(code))) {
      console.error('人机验证核对异常:', codes.join(','));
      return 'unavailable';
    }
    return 'failed';
  } catch (error) {
    console.error('人机验证核对失败:', error.message);
    return 'unavailable';
  }
}

module.exports = { captchaSiteKey, checkCaptcha };
